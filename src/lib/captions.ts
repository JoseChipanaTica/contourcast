import { formatHours, movingHours, seriesAt } from "./effort";
import type { Cue, CueKind, Place, Profile, Segments } from "./types";

const MAX_CUES = 14;
/** Steep switchback terrain can light up many short sections; call out only the longest. */
const MAX_EXPOSURE_CUES = 3;
/** A water stop counts as "last water" when the next one is at least this far. */
const LONG_DRY_STRETCH_M = 5000;
/** Big climbs and long descents earn a caption; small ones only colour the profile. */
const CAPTION_MIN_CLIMB_M = 60;
const CAPTION_MIN_DESCENT_M = 150;
const CAPTION_STEEP_DESCENT = -0.12;
const CAPTION_MIN_STEEP_DESCENT_M = 100;
/** A landmark this close (along and off the route) can be named in a caption. */
const PLACE_NEAR_M = 350;
/** Climbs that take at least this long say how long. */
const SAY_DURATION_H = 0.25;

/** Lower number wins when there are too many cues. */
const PRIORITY: Record<CueKind, number> = {
  start: 0,
  summit: 1,
  "false-summit": 2,
  climb: 3,
  water: 4,
  exposure: 5,
  descent: 6,
  finish: 7,
  note: 8,
  photo: 9,
};

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  const km = m / 1000;
  return km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`;
}

const roundGain = (m: number) => (m >= 100 ? Math.round(m / 10) * 10 : Math.round(m));
const pct = (g: number) => `${Math.round(Math.abs(g) * 100)}%`;
const km1 = (m: number) => Math.round(m / 100) / 10;

function climbAdjective(gain: number, avgGrade: number): string {
  if (avgGrade >= 0.15) return "Wall-steep";
  if (gain >= 600) return "Monster";
  if (gain >= 250) return "Brutal";
  if (gain >= 120) return "Solid";
  return "Short";
}

/** The landmark nearest a point on the route, if one is close enough to name. */
function placeNear(places: Place[], at: number, kinds?: Place["kind"][]): Place | undefined {
  return places
    .filter((pl) => (!kinds || kinds.includes(pl.kind)) && Math.abs(pl.at - at) <= PLACE_NEAR_M && pl.offset <= PLACE_NEAR_M)
    .sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0];
}

export function buildCues(p: Profile, s: Segments, name?: string, places: Place[] = []): Cue[] {
  const cues: Cue[] = [];
  const title = name?.trim() || "This route";
  const hours = movingHours(p);
  const hoursBetween = (a: number, b: number) => seriesAt(p, hours, b) - seriesAt(p, hours, a);

  cues.push({
    id: "start",
    kind: "start",
    at: 0,
    text: `${title}: ${formatDistance(p.total)}, +${roundGain(p.gain)} m`,
    detail: `High point ${Math.round(p.maxEle)} m`,
    facts: {
      route_name: title,
      distance_km: km1(p.total),
      total_gain_m: Math.round(p.gain),
      total_loss_m: Math.round(p.loss),
      high_point_m: Math.round(p.maxEle),
      low_point_m: Math.round(p.minEle),
    },
  });

  for (const c of s.climbs) {
    if (c.gain < CAPTION_MIN_CLIMB_M) continue;
    const h = hoursBetween(c.start, c.end);
    const top = placeNear(places, c.end, ["peak", "saddle", "pass", "hut"]);
    cues.push({
      id: c.id,
      kind: "climb",
      at: c.start,
      text: `${climbAdjective(c.gain, c.avgGrade)} ${roundGain(c.gain)} m climb starts here`,
      detail:
        `${formatDistance(c.end - c.start)} at ${pct(c.avgGrade)} avg · max ${pct(c.maxGrade)}` +
        (h >= SAY_DURATION_H ? ` · ~${formatHours(h)}` : ""),
      facts: {
        gain_m: Math.round(c.gain),
        length_km: km1(c.end - c.start),
        avg_grade_pct: Math.round(c.avgGrade * 100),
        max_grade_pct: Math.round(c.maxGrade * 100),
        top_elevation_m: Math.round(c.topEle),
        moving_time_min: Math.round(h * 60),
        ...(top ? { top_place_name: top.name } : {}),
      },
    });
  }

  for (const d of s.descents) {
    const steep = d.avgGrade <= CAPTION_STEEP_DESCENT;
    if (d.loss < (steep ? CAPTION_MIN_STEEP_DESCENT_M : CAPTION_MIN_DESCENT_M)) continue;
    cues.push({
      id: d.id,
      kind: "descent",
      at: d.start,
      text: steep ? `Knee-burner: ${roundGain(d.loss)} m straight down` : `Long ${roundGain(d.loss)} m descent`,
      detail: `${formatDistance(d.end - d.start)} at ${pct(d.avgGrade)} avg · max ${pct(d.maxGrade)}`,
      facts: {
        loss_m: Math.round(d.loss),
        length_km: km1(d.end - d.start),
        avg_grade_pct: Math.round(d.avgGrade * 100),
        max_grade_pct: Math.round(d.maxGrade * 100),
      },
    });
  }

  for (const f of s.falseSummits) {
    cues.push({
      id: f.id,
      kind: "false-summit",
      at: f.at,
      text: "False summit ahead",
      detail: `Drops ${Math.round(f.dip)} m, then still ${roundGain(f.remainingGain)} m to climb`,
      facts: {
        fake_top_elevation_m: Math.round(f.ele),
        dip_after_m: Math.round(f.dip),
        still_to_climb_m: Math.round(f.remainingGain),
        distance_to_real_top_km: km1(f.toTop),
      },
    });
  }

  if (s.water.length === 0 && p.total >= LONG_DRY_STRETCH_M) {
    cues.push({
      id: "water-none",
      kind: "water",
      at: 0,
      text: "No water marked on this route",
      detail: `Carry enough for ${formatDistance(p.total)}`,
      facts: { dry_distance_km: km1(p.total), water_sources_on_route: 0 },
    });
  } else if (s.waterGapAtStart >= LONG_DRY_STRETCH_M) {
    cues.push({
      id: "water-start",
      kind: "water",
      at: 0,
      text: `No water for the first ${formatDistance(s.waterGapAtStart)}`,
      detail: `First source: ${s.water[0].name}`,
      facts: { dry_distance_km: km1(s.waterGapAtStart), first_source_name: s.water[0].name },
    });
  }
  for (const w of s.water) {
    const last = w.gapAfter >= LONG_DRY_STRETCH_M && p.total - w.at > LONG_DRY_STRETCH_M / 2;
    cues.push({
      id: w.id,
      kind: "water",
      at: w.at,
      text: last ? `Last water for ${formatDistance(w.gapAfter)}` : `Water: ${w.name}`,
      detail: last ? `${w.name} — fill up here` : `Next source in ${formatDistance(w.gapAfter)}`,
      facts: { source_name: w.name, distance_to_next_water_km: km1(w.gapAfter), is_last_before_long_dry_stretch: last ? "yes" : "no" },
    });
  }

  const longestExposure = [...s.exposure]
    .sort((a, b) => b.end - b.start - (a.end - a.start))
    .slice(0, MAX_EXPOSURE_CUES);
  for (const e of longestExposure) {
    cues.push({
      id: e.id,
      kind: "exposure",
      at: e.start,
      text: "Exposed section — watch your footing",
      detail: `${formatDistance(e.end - e.start)} beside ${e.maxSlope}° slopes`,
      facts: { length_m: Math.round(e.end - e.start), max_side_slope_deg: e.maxSlope },
    });
  }

  const peak = placeNear(places, s.summit.at, ["peak"]);
  cues.push({
    id: "summit",
    kind: "summit",
    at: s.summit.at,
    text: peak ? `${peak.name}: ${Math.round(s.summit.ele)} m` : `High point: ${Math.round(s.summit.ele)} m`,
    facts: {
      elevation_m: Math.round(s.summit.ele),
      at_km: km1(s.summit.at),
      moving_time_from_start_min: Math.round(seriesAt(p, hours, s.summit.at) * 60),
      ...(peak ? { peak_name: peak.name } : {}),
    },
  });

  // Let Claude use real landmark names near other moments (a pass at a false summit, a hut by water).
  for (const cue of cues) {
    if (cue.kind === "start" || cue.kind === "summit") continue;
    const near = placeNear(places, cue.at);
    if (near && near.name !== cue.facts.source_name) cue.facts.nearby_place = `${near.name} (${near.kind})`;
  }

  if (p.total - s.summit.at > 300) {
    cues.push({
      id: "finish",
      kind: "finish",
      at: p.total,
      text: `Done: ${formatDistance(p.total)}, +${roundGain(p.gain)} m`,
      facts: { distance_km: km1(p.total), total_gain_m: Math.round(p.gain) },
    });
  }

  const kept = [...cues]
    .sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || a.at - b.at)
    .slice(0, MAX_CUES);
  return kept.sort((a, b) => a.at - b.at || PRIORITY[a.kind] - PRIORITY[b.kind]);
}
