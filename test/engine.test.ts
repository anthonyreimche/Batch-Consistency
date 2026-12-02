// A whole run over a selection: match every photo to the reference, or smooth a
// sequence; then commit every photo's new settings in one write, or nothing when
// stopped.

import { describe, expect, it, vi } from "vitest";
import { labelFor, run, type EngineDeps, type RunRequest } from "../src/engine";
import { measureFrame } from "../src/measure";
import type { DevelopParams } from "../src/safelight";
import { renderScene, scene, type Rgb } from "./support/sim";

interface Photo {
  pixels: Rgb[];
  look: Pick<DevelopParams, "exposure" | "temperature" | "tint">;
  time?: number;
  broken?: boolean;
}

function deps(photos: Record<string, Photo>) {
  const looks = new Map(Object.entries(photos).map(([id, p]) => [id, { ...p.look, contrast: 12 } as unknown as DevelopParams]));
  const commit = vi.fn(async (patches: { photoId: string; params: Partial<DevelopParams> }[], _label: string) => patches.length);
  const bags: unknown[] = [];
  const d: EngineDeps = {
    getLook: async (id) => ({ params: looks.get(id)!, paramBag: { [`bag.${id}`]: 1 } }),
    measure: async (id, params, bag) => {
      bags.push(bag);
      if (photos[id].broken) return null;
      return measureFrame(renderScene(photos[id].pixels, params));
    },
    commit,
    nameOf: (id) => `${id}.NEF`,
    timeOf: (id) => photos[id].time ?? null,
  };
  return { d, commit, bags };
}

const base = { exposure: 0, temperature: 5500, tint: 0 };
const req = (over: Partial<RunRequest>): RunRequest => ({
  mode: "reference",
  ids: [],
  exposure: true,
  colour: true,
  window: 5,
  ...over,
});

describe("run, matching a reference", () => {
  it("matches every other selected photo to the reference and commits them in one write", async () => {
    const { d, commit, bags } = deps({
      ref: { pixels: scene(1), look: base },
      dark: { pixels: scene(0.5, [1.1, 1, 0.9]), look: base },
      bright: { pixels: scene(1.8), look: base },
    });
    const res = await run(req({ ids: ["dark", "ref", "bright"], referenceId: "ref" }), d);
    expect(res).toMatchObject({ changed: 2, total: 2, failures: [], cancelled: false, unsettled: 0 });
    expect(commit).toHaveBeenCalledTimes(1);
    const [patches, label] = commit.mock.calls[0];
    expect(label).toBe("Match exposure and colour");
    expect(patches.map((p) => p.photoId)).toEqual(["dark", "bright"]);
    expect(patches[0].params.exposure).toBeGreaterThan(0.5);
    expect(patches[1].params.exposure).toBeLessThan(-0.5);
    expect(Object.keys(patches[1].params)).toEqual(["exposure"]);
    expect(bags).toContainEqual({ "bag.dark": 1 });
  });

  it("changes only what is ticked", async () => {
    const { d, commit } = deps({
      ref: { pixels: scene(1), look: base },
      other: { pixels: scene(0.5, [1.2, 1, 0.8]), look: base },
    });
    await run(req({ ids: ["ref", "other"], referenceId: "ref", exposure: false }), d);
    const [patches, label] = commit.mock.calls[0];
    expect(label).toBe("Match colour");
    expect(Object.keys(patches[0].params).sort()).toEqual(["temperature", "tint"]);
  });

  it("writes nothing for photos that already match", async () => {
    const { d, commit } = deps({ ref: { pixels: scene(1), look: base }, twin: { pixels: scene(1), look: base } });
    const res = await run(req({ ids: ["ref", "twin"], referenceId: "ref" }), d);
    expect(res.changed).toBe(0);
    expect(commit).not.toHaveBeenCalled();
  });

  it("records a photo that won't render by name and carries on", async () => {
    const { d, commit } = deps({
      ref: { pixels: scene(1), look: base },
      gone: { pixels: scene(1), look: base, broken: true },
      dark: { pixels: scene(0.5), look: base },
    });
    const res = await run(req({ ids: ["ref", "gone", "dark"], referenceId: "ref" }), d);
    expect(res.failures).toEqual([{ filename: "gone.NEF", reason: expect.stringMatching(/render/) }]);
    expect(commit.mock.calls[0][0].map((p) => p.photoId)).toEqual(["dark"]);
  });

  it("stops when asked and writes nothing", async () => {
    const { d, commit } = deps({
      ref: { pixels: scene(1), look: base },
      a: { pixels: scene(0.5), look: base },
      b: { pixels: scene(0.5), look: base },
    });
    const abort = new AbortController();
    const res = await run(
      req({ ids: ["ref", "a", "b"], referenceId: "ref", signal: abort.signal, onProgress: (done) => done === 1 && abort.abort() }),
      d,
    );
    expect(res.cancelled).toBe(true);
    expect(commit).not.toHaveBeenCalled();
  });

  it.each([
    { what: "nothing ticked", over: { exposure: false, colour: false }, error: /exposure, colour or both/i },
    { what: "one photo", over: { ids: ["ref"] }, error: /at least two/i },
  ])("refuses $what", async ({ over, error }) => {
    const { d } = deps({ ref: { pixels: scene(1), look: base }, a: { pixels: scene(1), look: base } });
    const res = await run(req({ ids: ["ref", "a"], referenceId: "ref", ...over }), d);
    expect(res.error).toMatch(error);
  });

  it("matches brightness alone, and says so, when the reference's colour can't be read", async () => {
    const blown: Rgb[] = Array.from({ length: 40 }, () => [50, 50, 50] as const);
    const { d, commit } = deps({ ref: { pixels: blown, look: base }, a: { pixels: scene(1, [1.2, 1, 0.8]), look: base } });
    const res = await run(req({ ids: ["ref", "a"], referenceId: "ref" }), d);
    expect(res.colourSkipped).toBe(true);
    expect(Object.keys(commit.mock.calls[0][0][0].params)).toEqual(["exposure"]);
  });

  it("reports progress that only moves forward, with a frame that won't render", async () => {
    const photos = Object.fromEntries([1, 1, 1, 1].map((l, i) => [`f${i}`, { pixels: scene(l), look: base, time: i, broken: i === 1 }]));
    const seen: [number, number][] = [];
    await run(req({ mode: "sequence", ids: Object.keys(photos), onProgress: (done, total) => seen.push([done, total]) }), deps(photos).d);
    expect(seen.map(([, total]) => total).every((t) => t === 8)).toBe(true);
    expect(seen.map(([done]) => done)).toEqual([...seen.map(([done]) => done)].sort((a, b) => a - b));
    expect(seen.at(-1)).toEqual([8, 8]);
  });

  it("counts rendering the reference as the first step", async () => {
    const { d } = deps({
      ref: { pixels: scene(1), look: base },
      a: { pixels: scene(0.5), look: base },
      b: { pixels: scene(2), look: base },
    });
    const seen: [number, number][] = [];
    await run(req({ ids: ["ref", "a", "b"], referenceId: "ref", onProgress: (done, total) => seen.push([done, total]) }), d);
    expect(seen).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it("says so when the reference won't render", async () => {
    const { d, commit } = deps({ ref: { pixels: scene(1), look: base, broken: true }, a: { pixels: scene(1), look: base } });
    const res = await run(req({ ids: ["ref", "a"], referenceId: "ref" }), d);
    expect(res.error).toMatch(/ref\.NEF/);
    expect(commit).not.toHaveBeenCalled();
  });
});

describe("run, smoothing a sequence", () => {
  it("evens out a flickering frame against its neighbours in capture order", async () => {
    const levels = [1, 0.95, 0.9, 1.6, 0.8, 0.75, 0.7];
    const photos = Object.fromEntries(levels.map((l, i) => [`f${i}`, { pixels: scene(l), look: base, time: i * 1000 }]));
    const { d, commit } = deps(photos);
    const ids = Object.keys(photos).reverse();
    const res = await run(req({ mode: "sequence", ids, window: 3, colour: false }), d);
    expect(res.total).toBe(7);
    const [patches, label] = commit.mock.calls[0];
    expect(label).toBe("Smooth exposure");
    const flicker = patches.find((p) => p.photoId === "f3")!;
    expect(flicker.params.exposure).toBeLessThan(-0.3);
    expect(patches.find((p) => p.photoId === "f0")).toBeUndefined();
    expect(patches.find((p) => p.photoId === "f6")).toBeUndefined();
  });

  it("needs at least three photos", async () => {
    const { d } = deps({ a: { pixels: scene(1), look: base }, b: { pixels: scene(1), look: base } });
    expect((await run(req({ mode: "sequence", ids: ["a", "b"] }), d)).error).toMatch(/three/);
  });
});

describe("labelFor", () => {
  it("names the step by what it changes", () => {
    expect(labelFor("reference", true, true)).toBe("Match exposure and colour");
    expect(labelFor("reference", true, false)).toBe("Match exposure");
    expect(labelFor("sequence", false, true)).toBe("Smooth colour");
  });
});
