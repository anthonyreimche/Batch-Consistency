// What a photo is matched on: its brightness, the log average of the luminance
// it shows, and its colour cast, the balance of its mid-tones.

import { describe, expect, it } from "vitest";
import { measureFrame } from "../src/measure";
import { frameOf, type Rgb } from "./support/sim";

const grey = (v: number, n = 16): Rgb[] => Array.from({ length: n }, () => [v, v, v] as const);

describe("measureFrame", () => {
  it("reads brightness as the log2 of the frame's average luminance, so a stop brighter reads 1 more", () => {
    const a = measureFrame(frameOf(grey(0.18)))!;
    const b = measureFrame(frameOf(grey(0.36)))!;
    expect(a.lum).toBeCloseTo(Math.log2(0.18), 5);
    expect(b.lum - a.lum).toBeCloseTo(1, 5);
  });

  it("averages brightness in log, so a few bright pixels don't outweigh the scene", () => {
    const m = measureFrame(frameOf([...grey(0.1, 15), [1, 1, 1]]))!;
    expect(m.lum).toBeCloseTo((15 * Math.log2(0.1) + 0) / 16, 4);
  });

  it("reads a neutral frame as no cast", () => {
    const m = measureFrame(frameOf(grey(0.2)))!;
    expect(m.colour!.rb).toBeCloseTo(0, 6);
    expect(m.colour!.g).toBeCloseTo(0, 6);
  });

  it("reads a warm cast as red over blue, and a green one as green over the two", () => {
    const warm = measureFrame(frameOf(Array.from({ length: 8 }, () => [0.3, 0.2, 0.1] as const)))!;
    expect(warm.colour!.rb).toBeCloseTo(Math.log(3), 5);
    expect(warm.colour!.g).toBeCloseTo(Math.log(0.2 / Math.sqrt(0.03)), 5);
  });

  it("leaves clipped and near-black pixels out of the cast", () => {
    const pixels: Rgb[] = [...grey(0.2, 20), [1, 0.4, 0.1], [1, 1, 0.98], [0.001, 0, 0.003]];
    const m = measureFrame(frameOf(pixels))!;
    expect(m.colour!.rb).toBeCloseTo(0, 6);
    expect(m.colour!.g).toBeCloseTo(0, 6);
  });

  it("has no cast to read when nearly every pixel is clipped or black", () => {
    const m = measureFrame(frameOf([...grey(1, 30), [0.2, 0.2, 0.2]]))!;
    expect(m.colour).toBeNull();
    expect(Number.isFinite(m.lum)).toBe(true);
  });

  it("reads nothing from an empty frame", () => {
    expect(measureFrame(frameOf([]))).toBeNull();
  });
});
