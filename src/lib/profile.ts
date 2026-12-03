import { distance } from "@turf/distance";
import type { LngLat, Profile, TrackPoint } from "./types";

const BASE_STEP_M = 20;
const MAX_SAMPLES = 4000;
/** Half-width of the smoothing window. Two passes ≈ a 240 m triangular filter. */
const SMOOTH_RADIUS_M = 60;
/** Elevation changes smaller than this don't count towards gain/loss. */
const GAIN_HYSTERESIS_M = 3;

function fillMissingElevation(eles: (number | null)[], dist: number[]): number[] | null {
  const known = eles.flatMap((e, i) => (e === null ? [] : [i]));
  if (known.length === 0) return null;
  const out = new Array<number>(eles.length);
  let k = 0;
  for (let i = 0; i < eles.length; i++) {
    const e = eles[i];
    if (e !== null) {
      out[i] = e;
      continue;
    }
    while (k < known.length - 1 && known[k + 1] < i) k++;
    const a = known[k];
    const b = known.find((j) => j > i);
    if (a > i || b === undefined) {
      out[i] = eles[a > i ? a : known[known.length - 1]]!;
    } else {
      const t = (dist[i] - dist[a]) / (dist[b] - dist[a] || 1);
      out[i] = eles[a]! + t * (eles[b]! - eles[a]!);
    }
  }
  return out;
}

function movingAverage(values: number[], radius: number): number[] {
  if (radius < 1) return values.slice();
  const prefix = [0];
  for (const v of values) prefix.push(prefix[prefix.length - 1] + v);
  return values.map((_, i) => {
    const lo = Math.max(0, i - radius);
    const hi = Math.min(values.length - 1, i + radius);
    return (prefix[hi + 1] - prefix[lo]) / (hi - lo + 1);
  });
}

export function gainLoss(ele: number[], hysteresis = GAIN_HYSTERESIS_M) {
  let gain = 0;
  let loss = 0;
  let ref = ele[0];
  for (const e of ele) {
    if (e - ref >= hysteresis) {
      gain += e - ref;
      ref = e;
    } else if (ref - e >= hysteresis) {
      loss += ref - e;
      ref = e;
    }
  }
  return { gain, loss };
}

/** Climbing done so far at each sample, with the same hysteresis as `gainLoss` (last value = total gain). */
export function cumulativeGain(ele: number[], hysteresis = GAIN_HYSTERESIS_M): number[] {
  let gain = 0;
  let ref = ele[0];
  return ele.map((e) => {
    if (e - ref >= hysteresis) {
      gain += e - ref;
      ref = e;
    } else if (ref - e >= hysteresis) ref = e;
    return gain;
  });
}

export function buildProfile(points: TrackPoint[]): Profile {
  // Drop consecutive duplicates — they make zero-length steps and divide-by-zero grades.
  const pts = points.filter(
    (p, i) => i === 0 || p.lng !== points[i - 1].lng || p.lat !== points[i - 1].lat,
  );
  if (pts.length < 2) throw new Error("Track needs at least two distinct points.");

  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    const a: LngLat = [pts[i - 1].lng, pts[i - 1].lat];
    const b: LngLat = [pts[i].lng, pts[i].lat];
    cum.push(cum[i - 1] + distance(a, b, { units: "meters" }));
  }
  const total = cum[cum.length - 1];

  const filled = fillMissingElevation(
    pts.map((p) => p.ele),
    cum,
  );
  const srcEle = filled ?? pts.map(() => 0);

  const step = Math.max(BASE_STEP_M, total / MAX_SAMPLES);
  const n = Math.max(2, Math.floor(total / step) + 1);
  const dist: number[] = [];
  const coords: LngLat[] = [];
  const rawEle: number[] = [];
  // Timestamps only when every point has one; a partly-timed track can't be replayed in real time.
  const timed = pts.every((p) => p.time != null);
  const time: number[] = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const d = i === n - 1 ? total : i * step;
    while (j < cum.length - 2 && cum[j + 1] < d) j++;
    const span = cum[j + 1] - cum[j];
    const t = span > 0 ? Math.min(1, Math.max(0, (d - cum[j]) / span)) : 0;
    dist.push(d);
    coords.push([
      pts[j].lng + t * (pts[j + 1].lng - pts[j].lng),
      pts[j].lat + t * (pts[j + 1].lat - pts[j].lat),
    ]);
    rawEle.push(srcEle[j] + t * (srcEle[j + 1] - srcEle[j]));
    if (timed) time.push(pts[j].time! + t * (pts[j + 1].time! - pts[j].time!));
  }

  return withElevation({ dist, coords, step, total, ele: rawEle, ...(timed ? { time } : {}) }, filled !== null);
}

/** Re-smooth and re-measure a profile after its elevation changes (e.g. filled from a DEM). */
export function withElevation(
  base: Pick<Profile, "dist" | "coords" | "step" | "total" | "time"> & { ele: number[] },
  hasElevation: boolean,
): Profile {
  const radius = Math.round(SMOOTH_RADIUS_M / base.step);
  const ele = movingAverage(movingAverage(base.ele, radius), radius);
  const { gain, loss } = gainLoss(ele);
  return {
    ...base,
    ele,
    gain,
    loss,
    minEle: Math.min(...ele),
    maxEle: Math.max(...ele),
    hasElevation,
  };
}

function indexAt(p: Profile, d: number): [number, number] {
  const x = Math.min(Math.max(d, 0), p.total);
  const i = Math.min(Math.floor(x / p.step), p.dist.length - 2);
  const span = p.dist[i + 1] - p.dist[i];
  return [i, span > 0 ? Math.min(1, (x - p.dist[i]) / span) : 0];
}

export function pointAt(p: Profile, d: number): LngLat {
  if (d <= 0) return p.coords[0];
  if (d >= p.total) return p.coords[p.coords.length - 1];
  const [i, t] = indexAt(p, d);
  const a = p.coords[i];
  const b = p.coords[i + 1];
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}

export function eleAt(p: Profile, d: number): number {
  const [i, t] = indexAt(p, d);
  return p.ele[i] + t * (p.ele[i + 1] - p.ele[i]);
}

/** Grade (rise/run, as a fraction) between two distances. */
export function gradeBetween(p: Profile, from: number, to: number): number {
  const run = to - from;
  return run > 0 ? (eleAt(p, to) - eleAt(p, from)) / run : 0;
}

/** Snap an arbitrary point onto the route: distance along it and how far off it is, metres. */
export function nearestDistance(p: Profile, at: LngLat): { dist: number; offset: number } {
  const kx = 111_320 * Math.cos((at[1] * Math.PI) / 180);
  const ky = 110_540;
  let best = Infinity;
  let bestI = 0;
  for (let i = 0; i < p.coords.length; i++) {
    const dx = (p.coords[i][0] - at[0]) * kx;
    const dy = (p.coords[i][1] - at[1]) * ky;
    const d2 = dx * dx + dy * dy;
    if (d2 < best) {
      best = d2;
      bestI = i;
    }
  }
  return { dist: p.dist[bestI], offset: Math.sqrt(best) };
}
