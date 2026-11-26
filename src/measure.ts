// Batch Consistency, a Safelight extension (GPL-3.0-or-later).
//
// What a photo is matched on, read from a float frame of it as shown (linear
// Rec.709): its brightness, the log2 of the log average of its luminance, and
// its colour cast, the balance of its mid-tones' red, green and blue.

import type { FloatFrame } from "./safelight";

/** A photo's cast: ln(red / blue) and ln(green / √(red · blue)) of its mid-tones. */
export interface Cast {
  rb: number;
  g: number;
}

export interface Metrics {
  /** log2 of the frame's log-average luminance. */
  lum: number;
  /** Null when too few pixels are neither clipped nor near black to read one. */
  colour: Cast | null;
}

/** Darker than this counts as black in the log average (12 stops under white). */
const LUM_FLOOR = 2 ** -12;
/** A pixel with a channel at this or above is clipped and tells nothing of the cast. */
const CLIPPED = 0.98;
/** A pixel darker than this is noise and the black point, not the cast. */
const NEAR_BLACK = 0.01;
/** The fewest mid-tone pixels a cast is read from, and the smallest share of the frame. */
const MIN_CAST_PIXELS = 8;
const MIN_CAST_SHARE = 0.02;

export function measureFrame(frame: Pick<FloatFrame, "data" | "width" | "height">): Metrics | null {
  const n = frame.width * frame.height;
  if (n === 0) return null;
  const { data } = frame;
  let logSum = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  let mid = 0;
  for (let i = 0; i < n; i++) {
    const R = data[i * 4];
    const G = data[i * 4 + 1];
    const B = data[i * 4 + 2];
    const y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
    logSum += Math.log2(Math.max(y, LUM_FLOOR));
    if (y > NEAR_BLACK && Math.max(R, G, B) < CLIPPED && Math.min(R, G, B) > 0) {
      r += R;
      g += G;
      b += B;
      mid++;
    }
  }
  const castReadable = mid >= Math.max(MIN_CAST_PIXELS, n * MIN_CAST_SHARE);
  return {
    lum: logSum / n,
    colour: castReadable ? { rb: Math.log(r / b), g: Math.log(g / Math.sqrt(r * b)) } : null,
  };
}
