import { bearing } from "@turf/bearing";
import { eleAt, pointAt } from "./profile";
import type { LngLat, Profile } from "./types";

/** Direction of travel, averaged over a window so switchbacks don't whip the camera around. */
export function headingAt(p: Profile, d: number, behind = 150, ahead = 450): number {
  const from = pointAt(p, Math.max(0, d - behind));
  const to = pointAt(p, Math.min(p.total, d + ahead));
  if (from[0] === to[0] && from[1] === to[1]) return 0;
  return bearing(from, to);
}

/** Shortest-path angular interpolation, degrees. */
export function lerpAngle(from: number, to: number, t: number): number {
  const diff = ((((to - from) % 360) + 540) % 360) - 180;
  return from + diff * t;
}

/** Frame-rate independent exponential smoothing factor. */
export function smoothing(dtSeconds: number, halfLifeSeconds: number): number {
  return 1 - Math.pow(0.5, dtSeconds / halfLifeSeconds);
}

/** Flight length in seconds at cruise speed (captions slow it down further). */
export function flightSeconds(totalM: number): number {
  return Math.min(75, Math.max(40, 30 + (totalM / 1000) * 1.5));
}

/** Drone rig: the camera sits `back` metres behind a point `ahead` of the hiker, `above` metres up. */
export interface CameraRig {
  back: number;
  above: number;
  ahead: number;
  /** Minimum height over any ground between camera and target. */
  clearance: number;
}

export type CameraStyle = "wide" | "cinematic" | "low" | "high";

/**
 * How each style scales the cinematic drone rig. "wide" (the default) sits far back and only a little
 * higher, so the shot looks up the valley to the horizon; "low" chases just behind the hiker; "high"
 * looks down from above.
 */
export const CAMERA_STYLES: Record<CameraStyle, { label: string } & CameraRig> = {
  wide: { label: "Wide", back: 2.4, above: 1.1, ahead: 1.8, clearance: 1.2 },
  cinematic: { label: "Cinematic", back: 1, above: 1, ahead: 1, clearance: 1 },
  low: { label: "Low", back: 0.4, above: 0.32, ahead: 0.7, clearance: 0.45 },
  high: { label: "High", back: 1.7, above: 2.6, ahead: 1.2, clearance: 1.5 },
};

export const DEFAULT_CAMERA: CameraStyle = "wide";

export function cameraRig(totalM: number, style: CameraStyle = "cinematic"): CameraRig {
  const s = Math.sqrt(Math.min(6, Math.max(0.5, totalM / 17_000)));
  const k = CAMERA_STYLES[style];
  return { back: 1100 * s * k.back, above: 620 * s * k.above, ahead: 260 * s * k.ahead, clearance: 260 * s * k.clearance };
}

/** Ground points the camera passes over for each sample: [under camera, halfway to target]. */
export function cameraProbePoints(p: Profile, rig: CameraRig): LngLat[] {
  const out: LngLat[] = [];
  for (const d of p.dist) {
    const target = pointAt(p, Math.min(p.total, d + rig.ahead));
    const back = headingAt(p, d) + 180;
    out.push(offset(target, rig.back, back), offset(target, rig.back / 2, back));
  }
  return out;
}

/**
 * Camera altitude (metres above sea level) per sample: high enough to see the target over the
 * terrain, rising *before* a ridge rather than after it, and changing smoothly.
 */
export function planCameraAltitudes(p: Profile, rig: CameraRig, probeGround: number[] | null): number[] {
  const need = p.dist.map((d, i) => {
    const target = eleAt(p, Math.min(p.total, d + rig.ahead));
    let alt = target + rig.above;
    if (probeGround) {
      const under = probeGround[i * 2];
      const mid = probeGround[i * 2 + 1];
      if (Number.isFinite(under)) alt = Math.max(alt, under + rig.clearance);
      if (Number.isFinite(mid)) alt = Math.max(alt, mid + rig.clearance * 0.7);
    }
    return alt;
  });
  // Look ahead ~600 m (and a little behind) so the camera climbs early and settles late.
  const ahead = Math.max(1, Math.round(600 / p.step));
  const behind = Math.max(1, Math.round(200 / p.step));
  const envelope = need.map((_, i) => {
    let m = -Infinity;
    for (let j = Math.max(0, i - behind); j <= Math.min(need.length - 1, i + ahead); j++) m = Math.max(m, need[j]);
    return m;
  });
  const r = Math.max(1, Math.round(300 / p.step));
  return envelope.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - r); j <= Math.min(envelope.length - 1, i + r); j++) {
      sum += envelope[j];
      n++;
    }
    return sum / n;
  });
}

const M_PER_DEG = 111_320;

/** Fast flat-earth offset; plenty accurate over a couple of kilometres. */
export function offset([lng, lat]: LngLat, metres: number, bearingDeg: number): LngLat {
  const b = (bearingDeg * Math.PI) / 180;
  const dLat = (metres * Math.cos(b)) / M_PER_DEG;
  const dLng = (metres * Math.sin(b)) / (M_PER_DEG * Math.cos((lat * Math.PI) / 180));
  return [lng + dLng, lat + dLat];
}
