// Batch Consistency, a Safelight extension (GPL-3.0-or-later).
//
// A time-lapse evened out against itself: frames in capture order, and each
// frame's target the average of the frames around it, so flicker goes and the
// slow change of the light stays.

import type { Cast, Metrics } from "./measure";
import type { ExifData } from "./safelight";

const DATE_TIME = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/;

/** Milliseconds on one fixed clock, so only differences mean anything (EXIF has
 *  no time zone). Null for a photo without a usable time. */
export function captureTimeMs(exif: Pick<ExifData, "dateTimeOriginal" | "subSecTimeOriginal">): number | null {
  const match = exif.dateTimeOriginal ? DATE_TIME.exec(exif.dateTimeOriginal.trim()) : null;
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
  const digits = (exif.subSecTimeOriginal ?? "").replace(/\D/g, "").slice(0, 3).padEnd(3, "0");
  return Date.UTC(year, month - 1, day, hour, minute, second) + Number(digits);
}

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
