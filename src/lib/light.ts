// How the flyover is lit for a sun position: sky colours, a tint over the satellite imagery, and the
// direction of the hillshade. Pure so it can be tested and reused by the recorder.

export type LightMode = "auto" | "sunrise" | "midday" | "golden" | "night";

export const LIGHT_MODES: { id: LightMode; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "sunrise", label: "Sunrise" },
  { id: "midday", label: "Midday" },
  { id: "golden", label: "Golden hour" },
  { id: "night", label: "Night" },
];

/** Fixed sun positions for the manual modes; "auto" uses the GPX time instead. */
export const PRESET_SUN: Record<Exclude<LightMode, "auto">, { elevation: number; azimuth: number }> = {
  sunrise: { elevation: 2, azimuth: 70 },
  midday: { elevation: 60, azimuth: 180 },
  golden: { elevation: 6, azimuth: 280 },
  night: { elevation: -15, azimuth: 200 },
};

export interface Look {
  sky: string;
  horizon: string;
  fog: string;
  /** Colour washed over the imagery with a blend mode; opacity 0 means none. */
  tint: string;
  tintOpacity: number;
  /** Max brightness of the satellite imagery, 0–1. */
  brightness: number;
  saturation: number;
  /** Compass direction the hillshade is lit from. */
  shadeFrom: number;
}

type Rgb = [number, number, number];
interface Key {
  elevation: number;
  sky: Rgb;
  horizon: Rgb;
  fog: Rgb;
  tint: Rgb;
  tintOpacity: number;
  brightness: number;
  saturation: number;
}

/** Keyframes by sun elevation; values in between are interpolated so "auto" changes smoothly. */
const KEYS: Key[] = [
  { elevation: -12, sky: [4, 6, 12], horizon: [27, 36, 64], fog: [12, 18, 34], tint: [27, 42, 85], tintOpacity: 0.55, brightness: 0.55, saturation: -0.4 },
  { elevation: -3, sky: [20, 26, 53], horizon: [232, 144, 94], fog: [74, 59, 72], tint: [255, 138, 92], tintOpacity: 0.42, brightness: 0.8, saturation: -0.15 },
  { elevation: 5, sky: [29, 44, 68], horizon: [255, 196, 138], fog: [201, 162, 126], tint: [255, 170, 100], tintOpacity: 0.36, brightness: 0.95, saturation: 0 },
  { elevation: 15, sky: [11, 18, 14], horizon: [125, 140, 116], fog: [42, 51, 43], tint: [255, 255, 255], tintOpacity: 0, brightness: 1, saturation: -0.05 },
];

const hex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function lookFor(sun: { elevation: number; azimuth: number }): Look {
  const e = Math.min(KEYS.at(-1)!.elevation, Math.max(KEYS[0].elevation, sun.elevation));
  let i = 0;
  while (i < KEYS.length - 2 && e > KEYS[i + 1].elevation) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const t = (e - a.elevation) / (b.elevation - a.elevation);
  const n = (x: number, y: number) => x + (y - x) * t;
  return {
    sky: hex(mix(a.sky, b.sky, t)),
    horizon: hex(mix(a.horizon, b.horizon, t)),
    fog: hex(mix(a.fog, b.fog, t)),
    tint: hex(mix(a.tint, b.tint, t)),
    tintOpacity: n(a.tintOpacity, b.tintOpacity),
    brightness: n(a.brightness, b.brightness),
    saturation: n(a.saturation, b.saturation),
    shadeFrom: ((sun.azimuth % 360) + 360) % 360,
  };
}

/** A short name for the light, for the HUD. */
export function lightName(elevation: number): string {
  if (elevation < -6) return "Night";
  if (elevation < 0) return "Blue hour";
  if (elevation < 10) return "Golden light";
  return "Daylight";
}
