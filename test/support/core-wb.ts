// A stand-in for core's white-balance model (api.develop.whiteBalance), with
// core's numbers from src/rendering/blackbody.ts, for the fake API and the
// simulated render. The extension itself only ever reads core's.

import type { WhiteBalanceModel } from "../../src/safelight";

type Rgb = readonly [number, number, number];

const TEMPERATURE_MIN = 2000;
const TEMPERATURE_MAX = 50000;
const TINT_RANGE = 150;
const TINT_GAIN_SPAN = 0.6;

const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

function blackbodyLinear(kelvin: number): Rgb {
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

function gain(kelvin: number, asShotKelvin: number): Rgb {
  const ref = blackbodyLinear(asShotKelvin);
  const bb = blackbodyLinear(kelvin);
  const green = ref[1] / bb[1];
  return [ref[0] / bb[0] / green, 1, ref[2] / bb[2] / green];
}

const tintGain = (tint: number) => 1 - (tint / TINT_RANGE) * TINT_GAIN_SPAN;

function gains(kelvin: number, tint: number, asShotKelvin: number, processVersion: number): Rgb {
  const [r, , b] = gain(kelvin, asShotKelvin);
  const g = tintGain(tint);
  if (processVersion < 2) return [r, g, b];
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [r / y, g / y, b / y];
}

function kelvinForGainRatio(logRedOverBlue: number, asShotKelvin = 6500): number {
  const ref = blackbodyLinear(asShotKelvin);
  let best = asShotKelvin;
  let bestErr = Infinity;
  for (let i = 0; i <= 240; i++) {
    const k = TEMPERATURE_MIN * Math.pow(TEMPERATURE_MAX / TEMPERATURE_MIN, i / 240);
    const bb = blackbodyLinear(k);
    const err = Math.abs(Math.log(ref[0] / bb[0] / (ref[2] / bb[2])) - logRedOverBlue);
    if (err < bestErr) {
      bestErr = err;
      best = k;
    }
  }
  return best;
}

export const coreWhiteBalance: WhiteBalanceModel = {
  TEMPERATURE_MIN,
  TEMPERATURE_MAX,
  TINT_RANGE,
  blackbodyLinear,
  gain,
  gains,
  tintGain,
  tintForGreenGain: (g) => (1 - g) * (TINT_RANGE / TINT_GAIN_SPAN),
  kelvinForGainRatio,
  kelvinFromGains: (r, g, b) =>
    r > 0 && g > 0 && b > 0 ? Math.round(kelvinForGainRatio(Math.log(r / g / (b / g))) / 10) * 10 : undefined,
};
