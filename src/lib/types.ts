import type { LanguageCode } from "./languages";

/** [lng, lat] — GeoJSON order everywhere. */
export type LngLat = [number, number];

export interface TrackPoint {
  lng: number;
  lat: number;
  /** Metres; null when the GPX has no <ele> for this point. */
  ele: number | null;
  /** Epoch ms, when the GPX has <time>. */
  time?: number;
}

export interface Waypoint {
  lng: number;
  lat: number;
  name: string;
  kind: "water" | "other";
  /** Where it came from: the GPX file itself, or an OpenStreetMap lookup. Defaults to the GPX. */
  source?: "gpx" | "osm";
}

/** A named landmark near the route, from OpenStreetMap. */
export interface Place {
  name: string;
  kind: "peak" | "saddle" | "pass" | "hut" | "lake";
  lng: number;
  lat: number;
  /** Elevation from OSM's `ele` tag, metres, when tagged. */
  ele?: number;
  /** Distance along the route where it is closest, metres. */
  at: number;
  /** How far off the route it is, metres. */
  offset: number;
}

export interface ParsedGpx {
  name?: string;
  points: TrackPoint[];
  waypoints: Waypoint[];
}

/** The track resampled at a fixed step, with smoothed elevation. */
export interface Profile {
  /** Distance from start for each sample, metres. */
  dist: number[];
  /** Smoothed elevation per sample, metres. */
  ele: number[];
  /** Sample positions. */
  coords: LngLat[];
  /** Sample spacing, metres. */
  step: number;
  total: number;
  gain: number;
  loss: number;
  minEle: number;
  maxEle: number;
  /** False when the source track had no usable elevation (filled later from DEM). */
  hasElevation: boolean;
  /** Epoch ms per sample, when every GPX point had a <time>. */
  time?: number[];
}

export interface Climb {
  id: string;
  start: number;
  end: number;
  gain: number;
  avgGrade: number;
  maxGrade: number;
  topEle: number;
}

export interface Descent {
  id: string;
  start: number;
  end: number;
  loss: number;
  avgGrade: number;
  maxGrade: number;
}

export interface FalseSummit {
  id: string;
  at: number;
  ele: number;
  /** Elevation lost right after the fake top. */
  dip: number;
  /** Climbing still left before the real top. */
  remainingGain: number;
  /** Distance to the real top. */
  toTop: number;
}

export interface WaterStop {
  id: string;
  at: number;
  name: string;
  /** Distance to the next water stop (or to the finish). */
  gapAfter: number;
}

export interface Exposure {
  id: string;
  start: number;
  end: number;
  /** Steepest lateral slope beside the trail, degrees. */
  maxSlope: number;
}

export interface Segments {
  climbs: Climb[];
  descents: Descent[];
  falseSummits: FalseSummit[];
  water: WaterStop[];
  /** Distance before the first water stop (whole route if none). */
  waterGapAtStart: number;
  exposure: Exposure[];
  summit: { at: number; ele: number };
}

export type CueKind =
  | "start"
  | "climb"
  | "descent"
  | "false-summit"
  | "water"
  | "exposure"
  | "summit"
  | "finish"
  /** Written by the user in the caption editor. */
  | "note"
  /** One of the user's photos, placed on the route. */
  | "photo";

/** One caption tied to a position on the route. */
export interface Cue {
  id: string;
  kind: CueKind;
  /** Distance along the route where the moment happens, metres. */
  at: number;
  /** Headline, ~40 chars: "Brutal 300 m climb starts here". */
  text: string;
  /** Supporting stats line. */
  detail?: string;
  /** What the narrator says here (from Claude); without it the caption itself is read. */
  narration?: string;
  /** The language the text and narration are written in; English when unset (the templates). */
  lang?: LanguageCode;
  /** Facts handed to the LLM so it can rewrite the caption without inventing numbers. */
  facts: Record<string, string | number>;
  /** For a photo: the picture, scaled down and held in this browser as an object URL. */
  photo?: { url: string; width: number; height: number };
}
