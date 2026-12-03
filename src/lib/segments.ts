import { gradeBetween, nearestDistance } from "./profile";
import type {
  Climb,
  Descent,
  Exposure,
  FalseSummit,
  Profile,
  Segments,
  WaterStop,
  Waypoint,
} from "./types";

// Tuning knobs. Elevations in metres, grades as fractions, distances in metres.

/** Reversal needed to end a climb/descent — dips smaller than this stay inside one climb. */
const MAJOR_HYSTERESIS_M = 40;
const CLIMB_MIN_GAIN_M = 40;
const CLIMB_MIN_GRADE = 0.03;
/** Leading/trailing stretches flatter than this are trimmed off a climb or descent. */
const TRIM_GRADE = 0.02;
const TRIM_WINDOW_M = 100;
const MAX_GRADE_WINDOW_M = 100;

/** Reversal that counts as a local top when hunting for false summits. */
const MINOR_HYSTERESIS_M = 8;
const FALSE_SUMMIT_MIN_DIP_M = 10;
/** Climbing into the fake top — it has to feel like you're arriving somewhere. */
const FALSE_SUMMIT_MIN_APPROACH_M = 40;
const FALSE_SUMMIT_MIN_REMAINING_M = 30;
const FALSE_SUMMIT_LOOKAHEAD_M = 5000;
const FALSE_SUMMIT_MIN_SPACING_M = 1500;

const WATER_SNAP_M = 250;
const WATER_MERGE_M = 300;

const EXPOSURE_MIN_SLOPE_DEG = 38;
const EXPOSURE_MIN_LENGTH_M = 100;
const EXPOSURE_MERGE_GAP_M = 60;

/** Indices of alternating minima/maxima, always including the first and last sample. */
export function extrema(ele: number[], hysteresis: number): number[] {
  const out = [0];
  let dir = 0;
  let cand = 0;
  let lo = 0;
  let hi = 0;
  for (let i = 1; i < ele.length; i++) {
    if (dir === 0) {
      if (ele[i] < ele[lo]) lo = i;
      if (ele[i] > ele[hi]) hi = i;
      if (ele[i] - ele[lo] >= hysteresis) {
        if (lo !== 0) out.push(lo);
        dir = 1;
        cand = i;
      } else if (ele[hi] - ele[i] >= hysteresis) {
        if (hi !== 0) out.push(hi);
        dir = -1;
        cand = i;
      }
    } else if (dir === 1) {
      if (ele[i] > ele[cand]) cand = i;
      else if (ele[cand] - ele[i] >= hysteresis) {
        out.push(cand);
        dir = -1;
        cand = i;
      }
    } else {
      if (ele[i] < ele[cand]) cand = i;
      else if (ele[i] - ele[cand] >= hysteresis) {
        out.push(cand);
        dir = 1;
        cand = i;
      }
    }
  }
  if (dir !== 0 && cand !== out[out.length - 1]) out.push(cand);
  if (out[out.length - 1] !== ele.length - 1) out.push(ele.length - 1);
  return out;
}

/** Shrink [start, end] past flat lead-ins and run-outs. `sign` is +1 for climbs, -1 for descents. */
function trim(p: Profile, start: number, end: number, sign: 1 | -1): [number, number] {
  let s = start;
  let e = end;
  while (s + TRIM_WINDOW_M < e && sign * gradeBetween(p, s, s + TRIM_WINDOW_M) < TRIM_GRADE) {
    s += p.step;
  }
  while (e - TRIM_WINDOW_M > s && sign * gradeBetween(p, e - TRIM_WINDOW_M, e) < TRIM_GRADE) {
    e -= p.step;
  }
  return [s, e];
}

function steepest(p: Profile, start: number, end: number, sign: 1 | -1): number {
  let best = 0;
  for (let d = start; d + MAX_GRADE_WINDOW_M <= end + 1e-6; d += p.step) {
    const g = gradeBetween(p, d, d + MAX_GRADE_WINDOW_M);
    if (sign * g > sign * best) best = g;
  }
  return best === 0 ? gradeBetween(p, start, end) : best;
}

function climbsAndDescents(p: Profile) {
  const ext = extrema(p.ele, MAJOR_HYSTERESIS_M);
  const climbs: Climb[] = [];
  const descents: Descent[] = [];
  for (let k = 0; k < ext.length - 1; k++) {
    const a = ext[k];
    const b = ext[k + 1];
    const delta = p.ele[b] - p.ele[a];
    if (Math.abs(delta) < CLIMB_MIN_GAIN_M) continue;
    const sign = delta > 0 ? 1 : -1;
    const [start, end] = trim(p, p.dist[a], p.dist[b], sign);
    const avgGrade = gradeBetween(p, start, end);
    if (sign * avgGrade < CLIMB_MIN_GRADE) continue;
    const maxGrade = steepest(p, start, end, sign);
    if (sign > 0) {
      climbs.push({
        id: `climb-${climbs.length + 1}`,
        start,
        end,
        gain: delta,
        avgGrade,
        maxGrade,
        topEle: p.ele[b],
      });
    } else {
      descents.push({
        id: `descent-${descents.length + 1}`,
        start,
        end,
        loss: -delta,
        avgGrade,
        maxGrade,
      });
    }
  }
  return { climbs, descents };
}

function falseSummits(p: Profile): FalseSummit[] {
  const ext = extrema(p.ele, MINOR_HYSTERESIS_M);
  const found: FalseSummit[] = [];
  // Maxima sit at odd or even positions depending on how the track starts; check each extremum.
  for (let k = 1; k < ext.length - 1; k++) {
    const m = ext[k];
    const after = ext[k + 1];
    if (p.ele[m] <= p.ele[ext[k - 1]] || p.ele[m] <= p.ele[after]) continue; // not a max
    const dip = p.ele[m] - p.ele[after];
    if (dip < FALSE_SUMMIT_MIN_DIP_M) continue;

    let approachLow = p.ele[m];
    for (let i = m; i >= 0 && p.dist[m] - p.dist[i] <= FALSE_SUMMIT_LOOKAHEAD_M; i--) {
      approachLow = Math.min(approachLow, p.ele[i]);
    }
    if (p.ele[m] - approachLow < FALSE_SUMMIT_MIN_APPROACH_M) continue;

    let top = after;
    for (let i = after; i < p.ele.length && p.dist[i] - p.dist[m] <= FALSE_SUMMIT_LOOKAHEAD_M; i++) {
      if (p.ele[i] > p.ele[top]) top = i;
    }
    if (p.ele[top] - p.ele[m] < FALSE_SUMMIT_MIN_REMAINING_M) continue;

    found.push({
      id: "",
      at: p.dist[m],
      ele: p.ele[m],
      dip,
      remainingGain: p.ele[top] - p.ele[after],
      toTop: p.dist[top] - p.dist[m],
    });
  }

  // Keep the most convincing fake top in any stretch.
  const kept: FalseSummit[] = [];
  for (const fs of [...found].sort((a, b) => b.dip - a.dip)) {
    if (kept.every((k) => Math.abs(k.at - fs.at) >= FALSE_SUMMIT_MIN_SPACING_M)) kept.push(fs);
  }
  return kept
    .sort((a, b) => a.at - b.at)
    .map((fs, i) => ({ ...fs, id: `false-summit-${i + 1}` }));
}

function waterStops(p: Profile, waypoints: Waypoint[]) {
  const snapped = waypoints
    .filter((w) => w.kind === "water")
    .map((w) => ({ name: w.name, ...nearestDistance(p, [w.lng, w.lat]) }))
    .filter((w) => w.offset <= WATER_SNAP_M)
    .sort((a, b) => a.dist - b.dist);

  const merged: { name: string; at: number }[] = [];
  for (const w of snapped) {
    const last = merged[merged.length - 1];
    if (last && w.dist - last.at < WATER_MERGE_M) continue;
    merged.push({ name: w.name, at: w.dist });
  }

  const water: WaterStop[] = merged.map((w, i) => ({
    id: `water-${i + 1}`,
    at: w.at,
    name: w.name,
    gapAfter: (merged[i + 1]?.at ?? p.total) - w.at,
  }));
  return { water, waterGapAtStart: merged[0]?.at ?? p.total };
}

function exposedSections(p: Profile, lateralSlope: number[]): Exposure[] {
  const runs: { a: number; b: number; max: number }[] = [];
  for (let i = 0; i < p.dist.length; i++) {
    const s = lateralSlope[i] ?? 0;
    if (s < EXPOSURE_MIN_SLOPE_DEG) continue;
    const last = runs[runs.length - 1];
    if (last && p.dist[i] - p.dist[last.b] <= EXPOSURE_MERGE_GAP_M) {
      last.b = i;
      last.max = Math.max(last.max, s);
    } else {
      runs.push({ a: i, b: i, max: s });
    }
  }
  return runs
    .filter((r) => p.dist[r.b] - p.dist[r.a] >= EXPOSURE_MIN_LENGTH_M)
    .map((r, i) => ({
      id: `exposure-${i + 1}`,
      start: p.dist[r.a],
      end: p.dist[r.b],
      maxSlope: Math.round(r.max),
    }));
}

export function detectSegments(
  p: Profile,
  opts: { waypoints?: Waypoint[]; lateralSlope?: number[] | null } = {},
): Segments {
  let top = 0;
  for (let i = 1; i < p.ele.length; i++) if (p.ele[i] > p.ele[top]) top = i;

  return {
    ...climbsAndDescents(p),
    falseSummits: falseSummits(p),
    ...waterStops(p, opts.waypoints ?? []),
    exposure: opts.lateralSlope ? exposedSections(p, opts.lateralSlope) : [],
    summit: { at: p.dist[top], ele: p.ele[top] },
  };
}
