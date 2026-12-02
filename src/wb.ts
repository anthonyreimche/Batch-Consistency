// Batch Consistency, a Safelight extension (GPL-3.0-or-later).
//
// The Temp and Tint that move a photo's cast by a given amount, through core's
// white-balance model, so a solved Temp means what the render does with it. The
// as-shot light cancels out of every ratio here.

import type { Cast } from "./measure";
import { api } from "./rt";
import type { WhiteBalanceModel } from "./safelight";

export interface WhiteBalance {
  temperature: number;
  tint: number;
}

const model = (): WhiteBalanceModel => api.develop.whiteBalance;

/** ln(red gain / blue gain) at `kelvin`, up to a constant: rises with Temp. */
function redOverBlue(wb: WhiteBalanceModel, kelvin: number): number {
  const [r, , b] = wb.blackbodyLinear(kelvin);
  return Math.log(b / r);
}

/** ln(green gain / √(red gain · blue gain)) at `kelvin` before Tint, up to a constant. */
function greenOverPair(wb: WhiteBalanceModel, kelvin: number): number {
  const [r, g, b] = wb.blackbodyLinear(kelvin);
  return Math.log(Math.sqrt(r * b) / g);
}

/** How far moving the white balance `from` → `to` moves a photo's cast. */
export function castShift(from: WhiteBalance, to: WhiteBalance): Cast {
  const wb = model();
  const rb = redOverBlue(wb, to.temperature) - redOverBlue(wb, from.temperature);
  const g =
    Math.log(wb.tintGain(to.tint) / wb.tintGain(from.tint)) +
    (greenOverPair(wb, to.temperature) - greenOverPair(wb, from.temperature));
  return { rb, g };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The Temp whose red-over-blue sits `want` from `from`'s, by bisection in log
 *  Kelvin: kelvinForGainRatio's grid is coarser than the 10 K Temp steps in. */
function kelvinFor(wb: WhiteBalanceModel, from: number, want: number): number {
  const goal = redOverBlue(wb, from) + want;
  let lo = Math.log(wb.TEMPERATURE_MIN);
  let hi = Math.log(wb.TEMPERATURE_MAX);
  if (goal <= redOverBlue(wb, wb.TEMPERATURE_MIN)) return wb.TEMPERATURE_MIN;
  if (goal >= redOverBlue(wb, wb.TEMPERATURE_MAX)) return wb.TEMPERATURE_MAX;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (redOverBlue(wb, Math.exp(mid)) < goal) lo = mid;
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
  const wb = model();
  const temperature =
    Math.abs(dRB) < RB_STEP_MIN
      ? from.temperature
      : clamp(Math.round(kelvinFor(wb, from.temperature, dRB) / 10) * 10, wb.TEMPERATURE_MIN, wb.TEMPERATURE_MAX);
  const logGreen =
    Math.log(wb.tintGain(from.tint)) + dG - (greenOverPair(wb, temperature) - greenOverPair(wb, from.temperature));
  const tint = clamp(Math.round(wb.tintForGreenGain(Math.exp(logGreen))), -wb.TINT_RANGE, wb.TINT_RANGE);
  return { temperature, tint };
}
