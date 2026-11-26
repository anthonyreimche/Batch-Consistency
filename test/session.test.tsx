// The running extension against Safelight: which photo is the reference, what
// is rendered and committed, the options it remembers, and the panel.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { ConsistencyPanel } from "../src/Panel";
import { initRuntime } from "../src/rt";
import { createSession } from "../src/session";
import { fakeApi, type FakePhoto } from "./support/fake-api";
import { scene } from "./support/sim";

afterEach(cleanup);

const photos: FakePhoto[] = [
  { id: "ref", pixels: scene(1), bag: { "x.s.on": true } },
  { id: "dark", pixels: scene(0.4, [1.15, 1, 0.85]), bag: { "x.s.amount": 3 } },
  { id: "bright", pixels: scene(2) },
];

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
    expect(session.store.getState().status).toBe("Matched 2 photos to ref.NEF.");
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
    expect(session.store.getState().status).toBe("No photos were matched. 1 couldn't be matched.");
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

  it("can't run with neither exposure nor colour", () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark"], "ref");
    render(<ConsistencyPanel session={session} />);
    fireEvent.click(screen.getByLabelText("Exposure"));
    fireEvent.click(screen.getByLabelText("White balance"));
    expect((screen.getByRole("button", { name: /Match 1 photo/ }) as HTMLButtonElement).disabled).toBe(true);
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

  it("runs from its button and reports when done", async () => {
    const { rig, session } = setup();
    rig.select(["ref", "dark"], "ref");
    render(<ConsistencyPanel session={session} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Match 1 photo" }));
      await new Promise((r) => setTimeout(r, 50));
    });
    await screen.findByText("Matched 1 photo to ref.NEF.");
    expect(rig.commits).toHaveLength(1);
  });
});
