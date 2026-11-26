// The white balance model the colour match solves through: the White Balance
// extension's (core's) blackbody gains, and the Temp and Tint that move a
// photo's cast by a given amount.

import { describe, expect, it } from "vitest";
import { TEMPERATURE_MAX, TEMPERATURE_MIN, TINT_MAX, castShift, retarget, whiteBalanceGain } from "../src/wb";

describe("whiteBalanceGain", () => {
  it("matches core's blackbody gains (pinned to the White Balance extension's numbers)", () => {
    const [r, g, b] = whiteBalanceGain(8400, 7350);
    expect(r).toBeCloseTo(1.0776595251020518, 12);
    expect(g).toBe(1);
    expect(b).toBeCloseTo(0.9063564761281175, 12);
  });
});

describe("castShift", () => {
  // Core's shader: blackbody gains over the as-shot light, normalized to green,
  // then green times 1 - tint/150 · 0.6.
  const gains = (kelvin: number, tint: number, asShot: number) => {
    const [r, , b] = whiteBalanceGain(kelvin, asShot);
    return [r, 1 - (tint / 150) * 0.6, b];
  };
  const cast = ([r, g, b]: number[]) => ({ rb: Math.log(r / b), g: Math.log(g / Math.sqrt(r * b)) });

  it.each([
    { from: { temperature: 5500, tint: 0 }, to: { temperature: 3200, tint: 20 }, asShot: 5000 },
    { from: { temperature: 9000, tint: -30 }, to: { temperature: 6500, tint: 5 }, asShot: 7200 },
  ])("is the change in core's gains from $from.temperature K to $to.temperature K", ({ from, to, asShot }) => {
    const a = cast(gains(from.temperature, from.tint, asShot));
    const b = cast(gains(to.temperature, to.tint, asShot));
    const shift = castShift(from, to);
    expect(shift.rb).toBeCloseTo(b.rb - a.rb, 10);
    expect(shift.g).toBeCloseTo(b.g - a.g, 10);
  });
});

describe("retarget", () => {
  it.each([
    { from: { temperature: 5500, tint: 0 }, dRB: 0.2, dG: 0 },
    { from: { temperature: 5500, tint: 0 }, dRB: -0.3, dG: 0.05 },
    { from: { temperature: 3200, tint: 10 }, dRB: 0.1, dG: -0.04 },
    { from: { temperature: 9000, tint: -20 }, dRB: -0.15, dG: 0.02 },
  ])("moves the cast by the asked amount from $from.temperature K", ({ from, dRB, dG }) => {
    const to = retarget(from, dRB, dG);
    const shift = castShift(from, to);
    expect(shift.rb).toBeCloseTo(dRB, 2);
    expect(shift.g).toBeCloseTo(dG, 2);
  });

  it("warms with a higher Temp, as the slider does", () => {
    expect(retarget({ temperature: 5500, tint: 0 }, 0.1, 0).temperature).toBeGreaterThan(5500);
    expect(retarget({ temperature: 5500, tint: 0 }, -0.1, 0).temperature).toBeLessThan(5500);
  });

  it("keeps Temp and Tint on their sliders' ranges", () => {
    expect(retarget({ temperature: 48000, tint: 0 }, 5, 0).temperature).toBe(TEMPERATURE_MAX);
    expect(retarget({ temperature: 2100, tint: 0 }, -5, 0).temperature).toBe(TEMPERATURE_MIN);
    expect(retarget({ temperature: 5500, tint: 140 }, 0, -2).tint).toBe(TINT_MAX);
  });

  it("leaves Temp exactly as it was when only Tint needs to move", () => {
    expect(retarget({ temperature: 5237, tint: 0 }, 0, 0.02).temperature).toBe(5237);
  });

  it("rounds Temp to 10 K and Tint to a whole step, as Auto does", () => {
    const to = retarget({ temperature: 5500, tint: 0 }, 0.123, 0.0123);
    expect(to.temperature % 10).toBe(0);
    expect(Number.isInteger(to.tint)).toBe(true);
  });
});
