// Batch Consistency, a Safelight extension (GPL-3.0-or-later).
//
// The white balance model the colour match solves through: core's blackbody
// fit (src/rendering/blackbody.ts, as the White Balance extension copies it; an
// extension can't import core), and the Temp and Tint that move a photo's cast
// by a given amount. The as-shot light cancels out of every ratio here.

import type { Cast } from "./measure";

export const TEMPERATURE_MIN = 2000;
export const TEMPERATURE_MAX = 50000;
export const TINT_MIN = -150;
export const TINT_MAX = 150;
/** Tint ±150 moves the green gain by ∓0.6, as core's shader does. */
const TINT_GAIN_SPAN = 0.6;

export type Rgb = readonly [number, number, number];

export interface WhiteBalance {
  temperature: number;
  tint: number;
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Linear-light RGB of a blackbody radiator at `kelvin` (Tanner Helland's fit). */
export function blackbodyLinear(kelvin: number): Rgb {
  const t = Math.min(50000, Math.max(1000, kelvin)) / 100;
  let r: number, g: number, b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  }
  if (t >= 66) b = 255;
  else if (t <= 19) b = 0;
  else b = 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const encode = (v: number) => srgbToLinear(Math.min(1, Math.max(0.0008, v / 255)));
  return [encode(r), encode(g), encode(b)];
}

/** Green-normalized gain the Temp slider applies at `kelvin` over a photo balanced at `asShot`. */
export function whiteBalanceGain(kelvin: number, asShot: number): Rgb {
  const ref = blackbodyLinear(asShot);
  const bb = blackbodyLinear(kelvin);
  const green = ref[1] / bb[1];
  return [ref[0] / bb[0] / green, 1, ref[2] / bb[2] / green];
}

/** ln(red gain / blue gain) at `kelvin`, up to a constant: rises with Temp. */
function redOverBlue(kelvin: number): number {
  const [r, , b] = blackbodyLinear(kelvin);
  return Math.log(b / r);
}

/** ln(green gain / √(red gain · blue gain)) at `kelvin` before Tint, up to a constant. */
function greenOverPair(kelvin: number): number {
  const [r, g, b] = blackbodyLinear(kelvin);
  return Math.log(Math.sqrt(r * b) / g);
}

const greenGain = (tint: number) => 1 - (tint / TINT_MAX) * TINT_GAIN_SPAN;

/** How far moving the white balance `from` → `to` moves a photo's cast. */
export function castShift(from: WhiteBalance, to: WhiteBalance): Cast {
  const rb = redOverBlue(to.temperature) - redOverBlue(from.temperature);
  const g =
    Math.log(greenGain(to.tint) / greenGain(from.tint)) + (greenOverPair(to.temperature) - greenOverPair(from.temperature));
  return { rb, g };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The Temp whose red-over-blue sits `want` from `from`'s, by bisection in log Kelvin. */
function kelvinFor(from: number, want: number): number {
  const goal = redOverBlue(from) + want;
  let lo = Math.log(TEMPERATURE_MIN);
  let hi = Math.log(TEMPERATURE_MAX);
  if (goal <= redOverBlue(TEMPERATURE_MIN)) return TEMPERATURE_MIN;
  if (goal >= redOverBlue(TEMPERATURE_MAX)) return TEMPERATURE_MAX;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (redOverBlue(Math.exp(mid)) < goal) lo = mid;
    else hi = mid;
  }
  return Math.exp((lo + hi) / 2);
}

/** Below this a red-over-blue change is left to Tint's rounding: Temp stays put. */
const RB_STEP_MIN = 0.005;

/** The Temp and Tint that move a photo's cast by `dRB` and `dG` from `from`,
 *  on the sliders' ranges, Temp to 10 K and Tint to a whole step. Temp is left
 *  exactly as it was when red over blue needn't move. */
export function retarget(from: WhiteBalance, dRB: number, dG: number): WhiteBalance {
  const temperature =
    Math.abs(dRB) < RB_STEP_MIN
      ? from.temperature
      : clamp(Math.round(kelvinFor(from.temperature, dRB) / 10) * 10, TEMPERATURE_MIN, TEMPERATURE_MAX);
  const logGreen = Math.log(greenGain(from.tint)) + dG - (greenOverPair(temperature) - greenOverPair(from.temperature));
  const tint = clamp(Math.round((1 - Math.exp(logGreen)) * (TINT_MAX / TINT_GAIN_SPAN)), TINT_MIN, TINT_MAX);
  return { temperature, tint };
}
