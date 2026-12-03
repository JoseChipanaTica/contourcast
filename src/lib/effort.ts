import type { Profile } from "./types";

// How long a route takes and how hard it is. Moving time only: no breaks.

/** Effort-km bands for the difficulty rating. Effort-km = km + metres of climbing / 100. */
const DIFFICULTY_BANDS: [number, Difficulty][] = [
  [12, "Easy"],
  [20, "Moderate"],
  [30, "Hard"],
  [Infinity, "Very strenuous"],
];
/** Above this the title card adds an altitude warning. */
const HIGH_ALTITUDE_M = 3500;

export type Difficulty = "Easy" | "Moderate" | "Hard" | "Very strenuous";

/** Tobler's hiking function: walking speed in km/h for a grade (rise/run). */
export function toblerKmh(grade: number): number {
  return 6 * Math.exp(-3.5 * Math.abs(grade + 0.05));
}

/** Cumulative moving time in hours at each profile sample, from Tobler's function. */
export function movingHours(p: Profile): number[] {
  const out = [0];
  for (let i = 1; i < p.dist.length; i++) {
    const run = p.dist[i] - p.dist[i - 1];
    const grade = run > 0 ? (p.ele[i] - p.ele[i - 1]) / run : 0;
    out.push(out[i - 1] + run / 1000 / toblerKmh(grade));
  }
  return out;
}

/** Naismith's rule: 1 h per 5 km plus 1 h per 600 m of climbing. */
export function naismithHours(p: Profile): number {
  return p.total / 5000 + p.gain / 600;
}

export function effortKm(p: Profile): number {
  return p.total / 1000 + p.gain / 100;
}

export function difficulty(effort: number): Difficulty {
  return DIFFICULTY_BANDS.find(([max]) => effort < max)![1];
}

export function isHighAltitude(p: Profile): boolean {
  return p.maxEle >= HIGH_ALTITUDE_M;
}

/** Value of a per-sample series at distance d, linearly interpolated. */
export function seriesAt(p: Profile, series: number[], d: number): number {
  const x = Math.min(Math.max(d, 0), p.total);
  const i = Math.min(Math.floor(x / p.step), p.dist.length - 2);
  const span = p.dist[i + 1] - p.dist[i];
  const t = span > 0 ? Math.min(1, (x - p.dist[i]) / span) : 0;
  return series[i] + t * (series[i + 1] - series[i]);
}

/** Real elapsed hours at distance d, from the GPX timestamps; null without them. */
export function elapsedHoursAt(p: Profile, d: number): number | null {
  if (!p.time) return null;
  return (seriesAt(p, p.time, d) - p.time[0]) / 3_600_000;
}

/** "45 min", "1 h 05", "12 h". */
export function formatHours(h: number): string {
  const m = Math.round(h * 60);
  if (m < 60) return `${m} min`;
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return mm ? `${hh} h ${String(mm).padStart(2, "0")}` : `${hh} h`;
}

/** Inverse of `elapsedHoursAt`: how far along the route the hiker was after `hours`. */
export function distanceAtElapsed(p: Profile, hours: number): number {
  if (!p.time) return 0;
  const t = p.time[0] + hours * 3_600_000;
  if (t <= p.time[0]) return 0;
  if (t >= p.time.at(-1)!) return p.total;
  let lo = 0, hi = p.time.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (p.time[mid] <= t) lo = mid;
    else hi = mid;
  }
  const span = p.time[hi] - p.time[lo];
  return p.dist[lo] + (span > 0 ? (t - p.time[lo]) / span : 0) * (p.dist[hi] - p.dist[lo]);
}
