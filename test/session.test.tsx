// The running extension against Safelight: which photo is the reference, what
// is rendered and committed, the options it remembers, and the panel.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConsistencyPanel } from "../src/Panel";
import { initRuntime } from "../src/rt";
import { createSession } from "../src/session";
import { fakeApi, type FakePhoto } from "./support/fake-api";
import { scene } from "./support/sim";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The kit Text whose whole text, names set apart in it included, is `text`. */
const byText = (text: string) => (_: string, el: Element | null) =>
  el instanceof HTMLElement && el.dataset.tone !== undefined && el.textContent?.replace(/ /g, " ") === text;

const photos: FakePhoto[] = [
  { id: "ref", pixels: scene(1), bag: { "x.s.on": true } },
  { id: "dark", pixels: scene(0.4, [1.15, 1, 0.85]), bag: { "x.s.amount": 3 } },
  { id: "bright", pixels: scene(2) },
];

const LINE_HEIGHT = 18;

const padding = (el: HTMLElement) => (parseFloat(el.style.paddingLeft) || 0) + (parseFloat(el.style.paddingRight) || 0);

/**
 * Lines `nodes` take set in a line `width` px wide, `char` px a character: words
 * break after a space or hyphen. An inline-block that fits moves whole; one wider
 * than the line starts a line, wraps inside itself and ends its last line.
 */
function flowLines(nodes: Node[], width: number, char: number): number {
  let lines = 1;
  let x = 0;
  const put = (text: string) => {
    if (x > 0 && x + text.trimEnd().length * char > width) {
      lines++;
      x = 0;
    }
    x += text.length * char;
  };
  const place = (node: Node) => {
    if (node instanceof HTMLElement && node.style.display === "inline-block") {
      const text = node.textContent ?? "";
      if (text.length * char <= width) return put(text);
      if (x > 0) lines++;
      lines += flowLines([...node.childNodes], width, char) - 1;
      x = width;
    } else if (node.nodeType === Node.TEXT_NODE) {
      for (const word of (node.textContent ?? "").split(/(?<=[ -])/)) put(word);
    } else {
      node.childNodes.forEach(place);
    }
  };
  nodes.forEach(place);
  return lines;
}

/** Lines `el` takes in `width` px: spans flow, other elements and a stack's children stack. */
function blockLines(el: HTMLElement, width: number, char: number): number {
  const inner = width - padding(el);
  const stacked = el.dataset.kit === "stack";
  let lines = 0;
  let run: Node[] = [];
  const close = () => {
    if (run.some((n) => n.textContent?.trim())) lines += flowLines(run, inner, char);
    run = [];
  };
  for (const child of el.childNodes) {
    if (child instanceof HTMLElement && (stacked || child.tagName !== "SPAN")) {
      close();
      lines += child.tagName === "SPAN" ? flowLines([child], inner, char) : blockLines(child, inner, char);
    } else run.push(child);
  }
  close();
  return lines;
}

/**
 * Lays the panel out in a dock `width` px wide whose text sets `char` px a
 * character, as jsdom has none: a name measured on one line is its length in
 * characters, and an element is as tall as the lines its text wraps to.
 * `resize` narrows or widens the dock and tells the observers.
 */
function layout(width: number, char = 7) {
  const observers: ResizeObserverCallback[] = [];
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.style.whiteSpace === "nowrap") return DOMRect.fromRect({ width: (this.textContent?.length ?? 0) * char, height: LINE_HEIGHT });
    return DOMRect.fromRect({ width, height: blockLines(this, width, char) * LINE_HEIGHT });
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: ResizeObserverCallback) {
        observers.push(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  return {
    resize(px: number) {
      width = px;
      act(() => {
        for (const callback of observers) callback([], {} as ResizeObserver);
      });
    },
  };
}

const LONG_NAME = "2026-06-11 203349-0230";

function setup(list = photos) {
  const rig = fakeApi(list);
  initRuntime(rig.api);
  const session = createSession(rig.api);
  return { rig, session };
}

describe("session", () => {
  it("matches the selection to the active photo and commits the others in one step each", async () => {
    const { rig, session } = setup();
    rig.select(["dark", "ref", "bright"], "ref");
    await session.run();
    expect(rig.commits).toHaveLength(1);
    expect(rig.commits[0].label).toBe("Match exposure and colour");
    expect(rig.commits[0].patches.map((p) => p.photoId).sort()).toEqual(["bright", "dark"]);
    expect(rig.lookOf("dark").exposure).toBeGreaterThan(0.8);
    expect(rig.lookOf("dark").temperature).toBeLessThan(5500);
    expect(rig.lookOf("ref").exposure).toBe(0);
    expect(session.store.getState().status).toBe("Matched 2\u00a0photos to ref.NEF.");
  });

  it("measures each photo as shown, with its own extension settings", async () => {
    const { rig, session } = setup();
    rig.select(["dark", "ref"], "ref");
    await session.run();
    const dark = rig.renders.find((r) => r.photoId === "dark")!;
    expect(dark.options).toEqual({ point: "output", paramBag: { "x.s.amount": 3 } });
  });

  it("takes the first selected photo as the reference when the active one isn't selected", () => {
    const { rig, session } = setup();
    rig.select(["bright", "dark"], "ref");
    expect(session.referenceId()).toBe("bright");
    rig.select(["bright", "ref"], "ref");
    expect(session.referenceId()).toBe("ref");
    rig.select([], "ref");
    expect(session.referenceId()).toBeNull();
  });

  it("takes the photo selected first as the reference when Reference photo is set to it, though Ctrl+click made the last one active", () => {
    const rig = fakeApi(photos);
    rig.settings.reference = "first";
    initRuntime(rig.api);
    const session = createSession(rig.api);
    rig.select(["ref", "dark", "bright"], "bright");
    expect(session.referenceId()).toBe("ref");
  });

  it("follows Reference photo as soon as it changes in Preferences", () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark", "bright"], "bright");
    expect(session.referenceId()).toBe("bright");
    rig.api.settings.set("reference", "first");
    expect(session.store.getState().referenceRule).toBe("first");
    expect(session.referenceId()).toBe("ref");
  });

  it("says when nothing needed changing", async () => {
    const { rig, session } = setup([
      { id: "a", pixels: scene(1) },
      { id: "b", pixels: scene(1) },
    ]);
    rig.select(["a", "b"], "a");
    await session.run();
    expect(rig.commits).toHaveLength(0);
    expect(session.store.getState().status).toBe("Every photo already matches a.NEF.");
  });

  it("says nothing was matched when no photo could be rendered", async () => {
    const { rig, session } = setup([
      { id: "a", pixels: scene(1) },
      { id: "b", pixels: scene(1) },
    ]);
    rig.select(["a", "b"], "a");
    const render = rig.api.develop.renderPhotoFloatFrame;
    (rig.api.develop as { renderPhotoFloatFrame: typeof render }).renderPhotoFloatFrame = async (id, params, options) =>
      id === "a" ? render(id, params, options) : null;
    await session.run();
    expect(session.store.getState().status).toBe("No photos were matched. 1\u00a0couldn't be matched.");
  });

  it("smooths a sequence in capture order", async () => {
    const list: FakePhoto[] = [1, 0.95, 1.7, 0.85, 0.8].map((level, i) => ({
      id: `f${i}`,
      pixels: scene(level),
      exif: { dateTimeOriginal: `2026:05:01 18:30:0${i}` },
    }));
    const { rig, session } = setup(list);
    session.setMode("sequence");
    session.setWindow(3);
    rig.select(["f4", "f2", "f0", "f3", "f1"]);
    await session.run();
    expect(rig.commits[0].label).toBe("Smooth exposure and colour");
    expect(rig.lookOf("f2").exposure).toBeLessThan(-0.3);
    expect(rig.lookOf("f0").exposure).toBe(0);
  });

  it("remembers its options", () => {
    const first = setup();
    first.session.setMode("sequence");
    first.session.setColour(false);
    first.session.setWindow(9);
    const again = createSession(first.rig.api).store.getState();
    expect(again).toMatchObject({ mode: "sequence", exposure: true, colour: false, window: 9 });
  });

  it("keeps its options while a run is busy", async () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark", "bright"], "ref");
    const release = rig.hold();
    const running = session.run();
    session.setMode("sequence");
    session.setExposure(false);
    session.setColour(false);
    session.setWindow(15);
    release();
    await running;
    expect(session.store.getState()).toMatchObject({ mode: "reference", exposure: true, colour: true, window: 7 });
    expect(session.store.getState().status).toBe("Matched 2\u00a0photos to ref.NEF.");
  });

  it("clears the last run's summary when the selection or the active photo changes", async () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark", "bright"], "ref");
    await session.run();
    expect(session.store.getState().status).not.toBe("");
    rig.select(["ref", "dark", "bright"], "ref");
    expect(session.store.getState().status).not.toBe("");
    rig.select(["ref", "dark", "bright"], "dark");
    expect(session.store.getState()).toMatchObject({ status: "", failures: [] });

    await session.run();
    rig.select(["ref", "dark"], "dark");
    expect(session.store.getState().status).toBe("");
  });

  it("clears the last run's summary when the mode changes", async () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark", "bright"], "ref");
    await session.run();
    session.setMode("sequence");
    expect(session.store.getState().status).toBe("");
  });

  it("reports a run in a notice, not under the panel, when the selection changed during it", async () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark", "bright"], "ref");
    const release = rig.hold();
    const running = session.run();
    rig.select(["dark", "bright"], "dark");
    release();
    await running;
    expect(session.store.getState()).toMatchObject({ status: "", failures: [] });
    expect(rig.notices).toEqual([{ message: "Matched 2\u00a0photos to ref.NEF.", tone: "info" }]);
  });

  it("keeps the summary under the panel when the selection is back to the run's by the end", async () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark", "bright"], "ref");
    const release = rig.hold();
    const running = session.run();
    rig.select(["dark", "bright"], "dark");
    rig.select(["ref", "dark", "bright"], "ref");
    release();
    await running;
    expect(session.store.getState().status).toBe("Matched 2\u00a0photos to ref.NEF.");
    expect(rig.notices).toEqual([]);
  });

  it("keeps the notice up when a photo of a run whose selection changed couldn't be matched", async () => {
    const { rig, session } = setup([
      { id: "a", pixels: scene(1) },
      { id: "b", pixels: scene(1) },
      { id: "c", pixels: scene(1) },
    ]);
    const render = rig.api.develop.renderPhotoFloatFrame;
    (rig.api.develop as { renderPhotoFloatFrame: typeof render }).renderPhotoFloatFrame = async (id, params, options) =>
      id === "c" ? null : render(id, params, options);
    rig.select(["a", "b", "c"], "a");
    const release = rig.hold();
    const running = session.run();
    rig.select(["b"], "b");
    release();
    await running;
    expect(rig.notices).toEqual([{ message: "Nothing was changed. 1\u00a0couldn't be matched.", tone: "warning" }]);
  });

  it("clears the last run's summary when the smoothing window or an option changes", async () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark", "bright"], "ref");
    session.setMode("sequence");
    for (const change of [() => session.setWindow(3), () => session.setExposure(false), () => session.setColour(false)]) {
      session.setExposure(true);
      session.setColour(true);
      await session.run();
      expect(session.store.getState().status).not.toBe("");
      session.setWindow(session.store.getState().window);
      expect(session.store.getState().status).not.toBe("");
      change();
      expect(session.store.getState().status).toBe("");
    }
  });

  it("doesn't say every photo already matches when one is held at the end of a slider", async () => {
    const { rig, session } = setup([
      { id: "a", pixels: scene(1) },
      { id: "b", pixels: scene(0.0001) },
    ]);
    await rig.api.catalog.applyParamPatches([{ photoId: "b", params: { exposure: 5 } }], "setup");
    session.setColour(false);
    rig.select(["a", "b"], "a");
    await session.run();
    expect(rig.commits).toHaveLength(1);
    expect(session.store.getState().status).toBe("Nothing was changed. 1\u00a0photo reached the end of a slider before matching.");
  });

  it("doesn't say every photo already matches when one couldn't be matched", async () => {
    const { rig, session } = setup([
      { id: "a", pixels: scene(1) },
      { id: "b", pixels: scene(1) },
      { id: "c", pixels: scene(1) },
    ]);
    const render = rig.api.develop.renderPhotoFloatFrame;
    (rig.api.develop as { renderPhotoFloatFrame: typeof render }).renderPhotoFloatFrame = async (id, params, options) =>
      id === "c" ? null : render(id, params, options);
    rig.select(["a", "b", "c"], "a");
    await session.run();
    expect(session.store.getState().status).toBe("Nothing was changed. 1\u00a0couldn't be matched.");
  });

  it("names the photo the summary speaks of, so the panel can keep the name whole", async () => {
    const { rig, session } = setup([
      { id: "tl-01", pixels: scene(1) },
      { id: "tl-02", pixels: scene(0.5) },
    ]);
    rig.select(["tl-01", "tl-02"], "tl-01");
    await session.run();
    expect(session.store.getState()).toMatchObject({ status: "Matched 1 photo to tl-01.NEF.", statusName: "tl-01.NEF" });
    rig.select(["tl-02"], "tl-02");
    expect(session.store.getState().statusName).toBeNull();
  });

  it("binds each count to its word, so a line never ends on a lone number", async () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark", "bright"], "ref");
    await session.run();
    expect(session.store.getState().status).not.toMatch(/\d /);
  });

  it("stops between photos and changes nothing", async () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark", "bright"], "ref");
    const release = rig.hold();
    const running = session.run();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
      session.stop();
      release();
      await running;
    });
    expect(rig.commits).toHaveLength(0);
    expect(session.store.getState()).toMatchObject({ busy: false, status: "Stopped. Nothing was changed." });
  });
});

describe("panel", () => {
  it("insets its content like the core panels", () => {
    const { session } = setup();
    const { container } = render(<ConsistencyPanel session={session} />);
    expect((container.firstElementChild as HTMLElement).style.padding).toBe("12px");
  });

  it("names the reference and the photos it will change", () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark", "bright"], "ref");
    render(<ConsistencyPanel session={session} />);
    expect(screen.getByText("ref.NEF")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Match 2 photos" })).toBeTruthy();
  });

  it("can't run with fewer photos than the mode needs", () => {
    const { rig, session } = setup();
    rig.select(["ref"], "ref");
    render(<ConsistencyPanel session={session} />);
    expect((screen.getByRole("button", { name: /Select two or more photos/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "Sequence" }));
    rig.select(["ref", "dark"]);
    expect((screen.getByRole("button", { name: /Select three or more photos/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("says to turn an option on when neither exposure nor colour is, and can't run", () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark"], "ref");
    render(<ConsistencyPanel session={session} />);
    fireEvent.click(screen.getByLabelText("Exposure"));
    fireEvent.click(screen.getByLabelText("White balance"));
    const button = screen.getByRole("button", { name: "Turn on Exposure or White balance" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toBe("Exposure and White balance are both off, so there is nothing to match");
    fireEvent.click(screen.getByRole("radio", { name: "Sequence" }));
    act(() => rig.select(["ref", "dark", "bright"]));
    expect(screen.getByRole("button", { name: "Turn on Exposure or White balance" }).title).toBe(
      "Exposure and White balance are both off, so there is nothing to smooth",
    );
  });

  it("describes the reference by the Reference photo preference", () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark", "bright"], "bright");
    render(<ConsistencyPanel session={session} />);
    act(() => rig.api.settings.set("reference", "first"));
    expect(screen.getByText("ref.NEF")).toBeTruthy();
    expect(screen.getByTitle("The photo selected first")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Reference" }).title).toBe("Match every selected photo to one of them: the photo selected first");
  });

  it("shows the smoothing window only for a sequence", () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark", "bright"]);
    render(<ConsistencyPanel session={session} />);
    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Sequence" }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "15" } });
    expect(session.store.getState().window).toBe(15);
    expect(screen.getByRole("button", { name: "Smooth 1 photo" })).toBeTruthy();
  });

  it("explains the smoothing window on the select itself", () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark", "bright"]);
    render(<ConsistencyPanel session={session} />);
    fireEvent.click(screen.getByRole("radio", { name: "Sequence" }));
    expect(screen.getByRole("combobox").title).toBe("How many frames each frame is averaged over. More evens out slower changes too");
  });

  it("puts each option's tooltip on its toggle", () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark"], "ref");
    render(<ConsistencyPanel session={session} />);
    expect(screen.getByLabelText("Exposure").closest("label")?.title).toBe("Match brightness with the Exposure slider");
    expect(screen.getByLabelText("White balance").closest("label")?.title).toBe("Match the colour cast with Temp and Tint");
  });

  it("names the reference in the kit's muted text, the name itself in primary", () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark"], "ref");
    render(<ConsistencyPanel session={session} />);
    const readout = screen.getByTitle("The active photo when it's selected, else the first selected");
    expect(readout.dataset.tone).toBe("muted");
    expect(screen.getByText("ref.NEF").dataset.tone).toBe("primary");
  });

  it("keeps the reference's name whole, so a narrow dock never breaks it at a hyphen", () => {
    const { rig, session } = setup([
      { id: "tl-01", pixels: scene(1) },
      { id: "tl-02", pixels: scene(1) },
    ]);
    rig.select(["tl-01", "tl-02"], "tl-01");
    render(<ConsistencyPanel session={session} />);
    expect(screen.getByText("tl-01.NEF").parentElement!.style).toMatchObject({ display: "inline-block", maxWidth: "100%" });
  });

  it("runs a reference name wider than the dock inline when a box would cost a line", () => {
    layout(171);
    const { rig, session } = setup([
      { id: LONG_NAME, pixels: scene(1) },
      { id: "tl-02", pixels: scene(1) },
    ]);
    rig.select([LONG_NAME, "tl-02"], LONG_NAME);
    render(<ConsistencyPanel session={session} />);
    expect(screen.getByText(`${LONG_NAME}.NEF`).parentElement!.style).toMatchObject({ display: "inline", overflowWrap: "anywhere" });
  });

  it("keeps a reference name whole while it fits, and runs it inline once the dock narrows past it and a box would cost a line", () => {
    const dock = layout(300);
    const { rig, session } = setup([
      { id: LONG_NAME, pixels: scene(1) },
      { id: "tl-02", pixels: scene(1) },
    ]);
    rig.select([LONG_NAME, "tl-02"], LONG_NAME);
    render(<ConsistencyPanel session={session} />);
    const name = () => screen.getByText(`${LONG_NAME}.NEF`).parentElement!.style;
    expect(name()).toMatchObject({ display: "inline-block", maxWidth: "100%" });
    dock.resize(171);
    expect(name().display).toBe("inline");
    dock.resize(300);
    expect(name()).toMatchObject({ display: "inline-block", maxWidth: "100%" });
  });

  it("names the photo the reference is drawn from in its tooltip", () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark"], "ref");
    render(<ConsistencyPanel session={session} />);
    expect(screen.getByRole("radio", { name: "Reference" }).title).toBe(
      "Match every selected photo to one of them: the active photo when it's selected, else the first selected",
    );
  });

  it("gives each toggle its own line, so a narrow dock doesn't push one past the edge", () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark"], "ref");
    render(<ConsistencyPanel session={session} />);
    for (const name of ["Exposure", "White balance"]) {
      const holder = screen.getByLabelText(name).closest("label")!.parentElement!;
      expect(holder.dataset.kit).toBe("stack");
    }
  });

  it("holds every option and the reference while a run is busy", async () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark", "bright"], "ref");
    render(<ConsistencyPanel session={session} />);
    const release = rig.hold();
    let running!: Promise<void>;
    act(() => {
      running = session.run();
    });
    for (const name of ["Reference", "Sequence"]) expect((screen.getByRole("radio", { name }) as HTMLButtonElement).disabled).toBe(true);
    for (const name of ["Exposure", "White balance"]) expect((screen.getByLabelText(name) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Stop" }) as HTMLButtonElement).disabled).toBe(false);
    act(() => rig.select(["dark", "bright"], "dark"));
    expect(screen.getByText("ref.NEF")).toBeTruthy();
    await act(async () => {
      release();
      await running;
    });
    expect((screen.getByRole("radio", { name: "Sequence" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows a sliding bar until the first step is done, then the share done", async () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark", "bright"], "ref");
    render(<ConsistencyPanel session={session} />);
    const release = rig.hold();
    let running!: Promise<void>;
    act(() => {
      running = session.run();
    });
    expect(document.querySelector("progress")!.hasAttribute("value")).toBe(false);
    act(() => session.store.setState({ progress: { done: 1, total: 3 } }));
    expect(Number(document.querySelector("progress")!.getAttribute("value"))).toBeCloseTo(1 / 3);
    await act(async () => {
      release();
      await running;
    });
  });

  it("sets the bar and Stop side by side in the kit's row, with no wrapper of its own", async () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark"], "ref");
    render(<ConsistencyPanel session={session} />);
    const release = rig.hold();
    let running!: Promise<void>;
    act(() => {
      running = session.run();
    });
    expect(document.querySelector("progress")!.parentElement!.dataset.kit).toBe("row");
    await act(async () => {
      release();
      await running;
    });
  });

  it("lists the photos that couldn't be matched in the kit's muted text", () => {
    const { session } = setup();
    session.store.setState({ status: "1 couldn't be matched.", failures: [{ filename: "gone.NEF", reason: "Couldn't render" }] });
    const { container } = render(<ConsistencyPanel session={session} />);
    expect(container.querySelector("ul, li, [style*='font-size']")).toBeNull();
    expect(screen.getByText(byText("gone.NEF: Couldn't render")).dataset.tone).toBe("muted");
  });

  it("keeps a file name in the summary whole with the stop after it, so a narrow dock never breaks it at a hyphen", () => {
    const { session } = setup();
    const status = "Matched 1 photo to 2026-06-11 203349-0230.rw2. The colour of 2026-06-11 203349-0230.rw2 couldn't be read.";
    session.store.setState({ status, statusName: "2026-06-11 203349-0230.rw2" });
    render(<ConsistencyPanel session={session} />);
    const line = screen.getByText(byText(status.replace(/ /g, " ")));
    const names = [...line.querySelectorAll("span")];
    expect(names.map((n) => n.textContent)).toEqual(["2026-06-11 203349-0230.rw2.", "2026-06-11 203349-0230.rw2"]);
    for (const name of names) expect(name.style).toMatchObject({ display: "inline-block", maxWidth: "100%", overflowWrap: "anywhere" });
  });

  it("runs a summary name wider than the dock inline, so the text after it never starts a line of its own", () => {
    layout(150);
    const { session } = setup();
    const name = "2026-06-11 203349-0230.rw2";
    const status = `Matched 1 photo to ${name}. 1 photo reached the end.`;
    session.store.setState({ status, statusName: name });
    render(<ConsistencyPanel session={session} />);
    const [span] = [...screen.getByText(byText(status)).querySelectorAll("span")];
    expect(span.textContent).toBe(`${name}.`);
    expect(span.style).toMatchObject({ display: "inline", overflowWrap: "anywhere" });
  });

  it("keeps a summary name wider than the dock whole when it ends the text and a box costs no line", () => {
    layout(192);
    const { session } = setup();
    const name = "2026-06-11 203349-0232-broken.ARW";
    const status = `Couldn't render the reference photo, ${name}.`;
    session.store.setState({ status, statusName: name });
    render(<ConsistencyPanel session={session} />);
    const [span] = [...screen.getByText(byText(status)).querySelectorAll("span")];
    expect(span.textContent).toBe(`${name}.`);
    expect(span.style).toMatchObject({ display: "inline-block", maxWidth: "100%", overflowWrap: "anywhere" });
  });

  it("runs a summary name that ends the text inline when a box would cost a line", () => {
    layout(206);
    const { session } = setup();
    const name = "2026-06-11 203349-0232-broken.ARW";
    const status = `Couldn't render the reference photo, ${name}.`;
    session.store.setState({ status, statusName: name });
    render(<ConsistencyPanel session={session} />);
    const [span] = [...screen.getByText(byText(status)).querySelectorAll("span")];
    expect(span.style).toMatchObject({ display: "inline", overflowWrap: "anywhere" });
  });

  it("keeps each unmatched photo's name whole with its colon", () => {
    const { session } = setup();
    session.store.setState({ status: "1 couldn't be matched.", failures: [{ filename: "tl-03.png", reason: "Couldn't render" }] });
    render(<ConsistencyPanel session={session} />);
    const names = [...screen.getByText(byText("tl-03.png: Couldn't render")).querySelectorAll("span")];
    expect(names.map((n) => [n.textContent, n.style.display])).toEqual([["tl-03.png:", "inline-block"]]);
  });

  it("clears the last run's summary when another module is shown", async () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark"], "ref");
    render(<ConsistencyPanel session={session} />);
    await act(async () => {
      await session.run();
    });
    expect(screen.getByText(byText("Matched 1 photo to ref.NEF."))).toBeTruthy();
    act(() => rig.goTo("develop"));
    expect(screen.queryByText(byText("Matched 1 photo to ref.NEF."))).toBeNull();
    expect(session.store.getState().status).toBe("");
  });

  it("runs from its button and reports when done", async () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark"], "ref");
    render(<ConsistencyPanel session={session} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Match 1 photo" }));
      await new Promise((r) => setTimeout(r, 50));
    });
    const status = await screen.findByText(byText("Matched 1 photo to ref.NEF."));
    expect(status.dataset.tone).toBe("muted");
    expect(rig.commits).toHaveLength(1);
  });
});
