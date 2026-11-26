// A stand-in for Safelight's render, for the solver's tests: a scene of linear
// colours, white balanced the way the White Balance stage does it (version 2
// photos: gains over the as-shot light, green tinted, normalized to keep luma),
// raised by the exposure and rolled off by a per-channel shoulder like a display
// transform's. Rendered to the float frame measureFrame reads.

import type { FloatFrame } from "../../src/safelight";
import type { Look } from "../../src/solve";
import { whiteBalanceGain } from "../../src/wb";

export type Rgb = readonly [number, number, number];

const luma = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Shoulder x / (1 + x) scaled so mid grey stays put. */
const shoulder = (x: number) => (1.18 * x) / (1 + x);

export function renderScene(scene: readonly Rgb[], look: Look, asShot = 5500): FloatFrame {
  const [wr, , wb] = whiteBalanceGain(look.temperature, asShot);
  const wg = 1 - (look.tint / 150) * 0.6;
  const norm = luma([wr, wg, wb]);
  const gain: Rgb = [wr / norm, wg / norm, wb / norm];
  const scale = 2 ** look.exposure;
  const data = new Float32Array(scene.length * 4);
  scene.forEach((px, i) => {
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.min(1, shoulder(px[c] * gain[c] * scale));
    data[i * 4 + 3] = 1;
  });
  return { data, width: scene.length, height: 1, space: { encoding: "linear", primaries: "rec709" }, point: "output" };
}

/** A small scene: a spread of tones under a light of colour `cast`, brightness `level`. */
export function scene(level: number, cast: Rgb = [1, 1, 1]): Rgb[] {
  const tones = [0.02, 0.05, 0.08, 0.12, 0.18, 0.25, 0.35, 0.5];
  const tints: Rgb[] = [
    [1, 1, 1],
    [1.2, 1, 0.8],
    [0.8, 1, 1.2],
    [1, 1.1, 0.9],
  ];
  return tones.flatMap((t) => tints.map((k) => [t * level * k[0] * cast[0], t * level * k[1] * cast[1], t * level * k[2] * cast[2]] as const));
}

export function frameOf(pixels: readonly Rgb[]): FloatFrame {
  const data = new Float32Array(pixels.length * 4);
  pixels.forEach(([r, g, b], i) => data.set([r, g, b, 1], i * 4));
  return { data, width: pixels.length, height: 1, space: { encoding: "linear", primaries: "rec709" }, point: "output" };
}
