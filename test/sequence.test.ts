// A time-lapse is evened out against itself: each frame is matched to the
// average of the frames around it in capture order, so flicker goes and the
// slow change of the light (a sunset) stays.

import { describe, expect, it } from "vitest";
import type { Metrics } from "../src/measure";
import { captureTimeMs, inCaptureOrder, smoothTargets } from "../src/sequence";

const m = (lum: number, rb = 0, g = 0): Metrics => ({ lum, colour: { rb, g } });

describe("captureTimeMs", () => {
  it("reads EXIF's date and its fractional seconds", () => {
    const a = captureTimeMs({ dateTimeOriginal: "2026:05:01 18:30:00", subSecTimeOriginal: "25" })!;
    const b = captureTimeMs({ dateTimeOriginal: "2026:05:01 18:30:01" })!;
    expect(b - a).toBe(750);
  });

  it("is null without a usable date", () => {
    expect(captureTimeMs({})).toBeNull();
    expect(captureTimeMs({ dateTimeOriginal: "soon" })).toBeNull();
  });
});

describe("inCaptureOrder", () => {
  it("sorts by time, keeps ties in their order, and puts photos without a time last", () => {
    const items = ["c", "nil1", "a", "b2", "b", "nil2"];
    const time: Record<string, number | null> = { a: 1, b: 2, b2: 2, c: 3, nil1: null, nil2: null };
    expect(inCaptureOrder(items, (id) => time[id])).toEqual(["a", "b2", "b", "c", "nil1", "nil2"]);
  });
});

describe("smoothTargets", () => {
  it("takes out a flicker and keeps a steady ramp", () => {
    const lum = [0, -0.1, -0.2, 0.3, -0.4, -0.5, -0.6];
    const out = smoothTargets(lum.map((v) => m(v)), 3).map((t) => t.lum);
    expect(out[3]).toBeCloseTo((-0.2 + 0.3 - 0.4) / 3, 10);
    expect(out[1]).toBeCloseTo(-0.1, 10);
    expect(out[5]).toBeCloseTo(-0.5, 10);
  });

  it("narrows the window at the ends so the first and last frames stay as they are", () => {
    const out = smoothTargets([m(1), m(0), m(5), m(0), m(2)], 5);
    expect(out[0].lum).toBe(1);
    expect(out[4].lum).toBe(2);
    expect(out[1].lum).toBeCloseTo((1 + 0 + 5) / 3, 10);
    expect(out[2].lum).toBeCloseTo(8 / 5, 10);
  });

  it("smooths the cast the same way, over the frames that have one", () => {
    const frames: Metrics[] = [m(0, 0.1, 0), { lum: 0, colour: null }, m(0, 0.3, 0.06)];
    const out = smoothTargets(frames, 3);
    expect(out[1].colour).toBeNull();
    expect(out[0].colour!.rb).toBeCloseTo(0.1, 10);
    expect(smoothTargets([m(0, 0.1), m(0, 0.2), m(0, 0.6)], 3)[1].colour!.rb).toBeCloseTo(0.3, 10);
  });

  it("leaves every frame alone with a window of one", () => {
    const frames = [m(1, 0.1), m(-1, 0.2)];
    expect(smoothTargets(frames, 1)).toEqual(frames);
  });
});
