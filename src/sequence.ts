// Batch Consistency, a Safelight extension (GPL-3.0-or-later).
//
// A time-lapse evened out against itself: frames in capture order, and each
// frame's target the average of the frames around it, so flicker goes and the
// slow change of the light stays.

import type { Cast, Metrics } from "./measure";

/** `items` by time, ties in their order, those without a time after the rest. */
export function inCaptureOrder<T>(items: readonly T[], timeOf: (item: T) => number | null): T[] {
  return items
    .map((item, index) => ({ item, index, time: timeOf(item) ?? Infinity }))
    .sort((a, b) => a.time - b.time || a.index - b.index)
    .map(({ item }) => item);
}

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

/** Each frame's target: the mean of the `window` frames centred on it. The
 *  window narrows evenly near the ends, so the first and last frames keep their
 *  own values. A cast is averaged over the frames in the window that have one;
 *  a frame without one gets none. */
export function smoothTargets(frames: readonly Metrics[], window: number): Metrics[] {
  const half = Math.max(0, Math.floor(window / 2));
  return frames.map((frame, i) => {
    const reach = Math.min(half, i, frames.length - 1 - i);
    const around = frames.slice(i - reach, i + reach + 1);
    const casts = around.map((f) => f.colour).filter((c): c is Cast => c !== null);
    return {
      lum: mean(around.map((f) => f.lum)),
      colour: frame.colour && casts.length ? { rb: mean(casts.map((c) => c.rb)), g: mean(casts.map((c) => c.g)) } : null,
    };
  });
}
