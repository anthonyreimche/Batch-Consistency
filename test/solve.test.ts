// Matching one photo to a target: render, measure, move Exposure and Temp/Tint,
// and again, until the photo reads as the target does. Run against a simulated
// render whose shoulder compresses what each step does, as a real one's does.

import { describe, expect, it, vi } from "vitest";
import { measureFrame, type Metrics } from "../src/measure";
import { solve, type Look } from "../src/solve";
import { renderScene, scene, type Rgb } from "./support/sim";

const NEUTRAL: Look = { exposure: 0, temperature: 5500, tint: 0 };

function rig(pixels: Rgb[]) {
  const measure = vi.fn(async (look: Look) => measureFrame(renderScene(pixels, look)));
  return { measure };
}

const targetOf = (pixels: Rgb[], look: Look = NEUTRAL): Metrics => measureFrame(renderScene(pixels, look))!;

describe("solve", () => {
  it("brings a darker photo's brightness up to the target's", async () => {
    const target = targetOf(scene(1));
    const { measure } = rig(scene(0.4));
    const out = await solve(NEUTRAL, target, measure, { exposure: true, colour: false });
    expect(out.converged).toBe(true);
    expect(Math.abs(out.measured.lum - target.lum)).toBeLessThan(0.02);
    expect(out.look.exposure).toBeGreaterThan(1);
    expect(out.look.temperature).toBe(NEUTRAL.temperature);
    expect(out.look.tint).toBe(NEUTRAL.tint);
  });

  it("takes a brighter photo down", async () => {
    const target = targetOf(scene(1));
    const out = await solve(NEUTRAL, target, rig(scene(2.5)).measure, { exposure: true, colour: false });
    expect(out.converged).toBe(true);
    expect(out.look.exposure).toBeLessThan(-1);
  });

  it("matches a photo's cast to the target's, leaving Exposure alone", async () => {
    const target = targetOf(scene(1));
    const { measure } = rig(scene(1, [1.25, 1, 0.75]));
    const out = await solve(NEUTRAL, target, measure, { exposure: false, colour: true });
    expect(out.converged).toBe(true);
    expect(Math.abs(out.measured.colour!.rb - target.colour!.rb)).toBeLessThan(0.01);
    expect(Math.abs(out.measured.colour!.g - target.colour!.g)).toBeLessThan(0.01);
    expect(out.look.temperature).toBeLessThan(5500);
    expect(out.look.exposure).toBe(0);
  });

  it("matches a target that has a cast of its own, not neutral", async () => {
    const target = targetOf(scene(1), { exposure: 0, temperature: 7000, tint: 15 });
    const out = await solve(NEUTRAL, target, rig(scene(0.6, [0.9, 1.05, 1.1])).measure, { exposure: true, colour: true });
    expect(out.converged).toBe(true);
    expect(Math.abs(out.measured.lum - target.lum)).toBeLessThan(0.02);
    expect(Math.abs(out.measured.colour!.rb - target.colour!.rb)).toBeLessThan(0.01);
    expect(Math.abs(out.measured.colour!.g - target.colour!.g)).toBeLessThan(0.01);
  });

  it("stops at once for a photo that already matches", async () => {
    const target = targetOf(scene(1));
    const { measure } = rig(scene(1));
    const out = await solve(NEUTRAL, target, measure, { exposure: true, colour: true });
    expect(out.converged).toBe(true);
    expect(out.look).toEqual(NEUTRAL);
    expect(measure).toHaveBeenCalledTimes(1);
  });

  it("starts from a measurement it is handed rather than rendering again", async () => {
    const target = targetOf(scene(1));
    const { measure } = rig(scene(1));
    await solve(NEUTRAL, target, measure, { exposure: true, colour: true, first: target });
    expect(measure).not.toHaveBeenCalled();
  });

  it("gives up after its passes with what it reached, reported unsettled", async () => {
    const target = targetOf(scene(1));
    const out = await solve(NEUTRAL, target, rig(scene(0.001)).measure, { exposure: true, colour: false, cap: 3 });
    expect(out.converged).toBe(false);
    expect(out.look.exposure).toBeLessThanOrEqual(5);
  });

  it("stops when Exposure is at the end of its range and can't go further", async () => {
    const target = targetOf(scene(1));
    const { measure } = rig(scene(0.00001));
    const out = await solve({ ...NEUTRAL, exposure: 5 }, target, measure, { exposure: true, colour: false });
    expect(out.converged).toBe(false);
    expect(out.look.exposure).toBe(5);
    expect(measure).toHaveBeenCalledTimes(1);
  });

  it("matches brightness alone when the target has no cast to read", async () => {
    const target = { ...targetOf(scene(1)), colour: null };
    const out = await solve(NEUTRAL, target, rig(scene(0.5, [1.2, 1, 0.8])).measure, { exposure: true, colour: true });
    expect(out.converged).toBe(true);
    expect(out.look.temperature).toBe(5500);
  });

  it("hands back the closest look it measured when its passes run out, not an untried step", async () => {
    // A render that overshoots: the first step lands further off than the start.
    const lumAt = (exposure: number) => (exposure === 0 ? -1 : exposure > 0 ? 3 : -5);
    const out = await solve(NEUTRAL, { lum: 0, colour: null }, async (look) => ({ lum: lumAt(look.exposure), colour: null }), {
      exposure: true,
      colour: false,
      cap: 3,
    });
    expect(out.converged).toBe(false);
    expect(out.look.exposure).toBe(0);
    expect(out.measured.lum).toBe(-1);
  });

  it("fails when the photo can't be rendered", async () => {
    await expect(solve(NEUTRAL, targetOf(scene(1)), async () => null, { exposure: true, colour: true })).rejects.toThrow(/render/);
  });
});
