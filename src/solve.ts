// Batch Consistency, a Safelight extension (GPL-3.0-or-later).
//
// Matching one photo to a target: render it, measure it, move Exposure and
// Temp/Tint by what is left, and again until it reads as the target does. The
// display transform's shoulder makes a step do less than asked, so after the
// first step the next is scaled by how much the last one did (a secant step).

import type { Metrics } from "./measure";
import type { DevelopParams } from "./safelight";
import { castShift, retarget } from "./wb";

/** The settings a match changes. */
export type Look = Pick<DevelopParams, "exposure" | "temperature" | "tint">;

export interface SolveOptions {
  exposure: boolean;
  colour: boolean;
  /** Renders at most. Default 8. */
  cap?: number;
  /** The photo already measured at `start`, which saves the first render. */
  first?: Metrics;
}

export interface Solved {
  look: Look;
  /** The last measurement, of `look` when converged. */
  measured: Metrics;
  converged: boolean;
}

export const EXPOSURE_MIN = -5;
export const EXPOSURE_MAX = 5;
/** Close enough: a fiftieth of a stop, and about 1 % in a colour ratio. */
const LUM_TOLERANCE = 0.02;
const CAST_TOLERANCE = 0.01;
/** A secant slope outside this is a measurement upset, not the shoulder. */
const SLOPE_MIN = 0.25;
const SLOPE_MAX = 1.5;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

/** How far a step moved the photo, over how far it was asked to; `previous`
 *  for a step too small to judge by (a rounding, not a move). */
function slope(moved: number, asked: number, previous: number, smallest: number): number {
  return Math.abs(asked) >= smallest ? clamp(moved / asked, SLOPE_MIN, SLOPE_MAX) : previous;
}

export async function solve(
  start: Look,
  target: Metrics,
  measure: (look: Look) => Promise<Metrics | null>,
  options: SolveOptions,
): Promise<Solved> {
  const cap = options.cap ?? 8;
  let look: Look = { exposure: start.exposure, temperature: start.temperature, tint: start.tint };
  let measured = options.first ?? null;
  let lumSlope = 1;
  let rbSlope = 1;
  let last: { look: Look; measured: Metrics } | null = null;
  let best: { look: Look; measured: Metrics; error: number } | null = null;

  for (let pass = 0; pass < cap; pass++) {
    measured ??= await measure(look);
    if (!measured) throw new Error("Couldn't render the photo to measure it.");

    if (last) {
      lumSlope = slope(measured.lum - last.measured.lum, look.exposure - last.look.exposure, lumSlope, 0.01);
      if (measured.colour && last.measured.colour)
        rbSlope = slope(measured.colour.rb - last.measured.colour.rb, castShift(last.look, look).rb, rbSlope, 0.02);
    }

    const dLum = target.lum - measured.lum;
    const cast = options.colour && target.colour && measured.colour ? { have: measured.colour, want: target.colour } : null;
    const dRB = cast ? cast.want.rb - cast.have.rb : 0;
    const dG = cast ? cast.want.g - cast.have.g : 0;
    const lumDone = !options.exposure || Math.abs(dLum) < LUM_TOLERANCE;
    const castDone = !cast || (Math.abs(dRB) < CAST_TOLERANCE && Math.abs(dG) < CAST_TOLERANCE);
    if (lumDone && castDone) return { look, measured, converged: true };
    const error = (options.exposure ? Math.abs(dLum) : 0) + Math.abs(dRB) + Math.abs(dG);
    if (!best || error < best.error) best = { look, measured, error };

    const next: Look = { ...look };
    if (!lumDone) next.exposure = clamp(round2(look.exposure + dLum / lumSlope), EXPOSURE_MIN, EXPOSURE_MAX);
    if (!castDone) Object.assign(next, retarget(look, dRB / rbSlope, dG));

    if (next.exposure === look.exposure && next.temperature === look.temperature && next.tint === look.tint) {
      return { look, measured, converged: false };
    }
    last = { look, measured };
    look = next;
    measured = null;
  }
  return { look: best!.look, measured: best!.measured, converged: false };
}
