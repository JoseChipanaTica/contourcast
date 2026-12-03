// Strava activities as Contourcast tracks. Pure: the server routes fetch, these shape the data.
// Strava's API agreement allows showing an athlete's data only to that athlete and bars using it in AI, so
// Strava tracks fly with the built-in captions (no Claude) and can't be turned into share links.

import type { LngLat, ParsedGpx, TrackPoint } from "./types";

/** What the activity list shows, per activity. */
export interface StravaActivitySummary {
  id: number;
  name: string;
  /** ISO date-time. */
  date: string;
  distance: number;
  gain: number;
  photos: number;
  sport: string;
}

/** The fields of Strava's SummaryActivity we use. */
export interface RawActivity {
  id: number;
  name: string;
  start_date: string;
  distance: number;
  total_elevation_gain: number;
  total_photo_count?: number;
  sport_type?: string;
  type?: string;
  map?: { summary_polyline?: string | null };
}

/** Strava streams, requested with key_by_type=true. */
export interface RawStreams {
  latlng?: { data: [number, number][] };
  altitude?: { data: number[] };
  /** Seconds since the activity's start. */
  time?: { data: number[] };
}

/** The fields of a Strava activity photo we use. */
export interface RawPhoto {
  unique_id?: string;
  urls?: Record<string, string>;
  created_at?: string;
  /** [lat, lng] when Strava knows where it was taken. */
  location?: [number, number] | null;
}

export interface StravaPhoto {
  url: string;
  position?: LngLat;
  time?: number;
}

/** Only activities with a GPS route can fly; a treadmill run has nothing to show. */
export function summarize(list: RawActivity[]): StravaActivitySummary[] {
  return list
    .filter((a) => a.map?.summary_polyline)
    .map((a) => ({
      id: a.id,
      name: a.name,
      date: a.start_date,
      distance: a.distance,
      gain: a.total_elevation_gain,
      photos: a.total_photo_count ?? 0,
      sport: a.sport_type ?? a.type ?? "Activity",
    }));
}

/** The activity's streams as the same `ParsedGpx` a GPX file gives, times included. */
export function activityToTrack(activity: Pick<RawActivity, "name" | "start_date">, streams: RawStreams): ParsedGpx {
  const latlng = streams.latlng?.data ?? [];
  if (latlng.length < 2) throw new Error("This activity has no GPS route to fly (an indoor or manual activity?).");
  const start = Date.parse(activity.start_date);
  const ele = streams.altitude?.data;
  const secs = streams.time?.data;
  const points: TrackPoint[] = latlng.map(([lat, lng], i) => ({
    lng,
    lat,
    ele: ele?.[i] ?? null,
    ...(secs && Number.isFinite(start) ? { time: start + secs[i] * 1000 } : {}),
  }));
  return { name: activity.name, points, waypoints: [] };
}

/** The largest size of each photo, with where and when it was taken when Strava has it. */
export function photosOf(raw: RawPhoto[]): StravaPhoto[] {
  return raw.flatMap((p) => {
    const sizes = Object.entries(p.urls ?? {}).sort(([a], [b]) => Number(b) - Number(a));
    const url = sizes[0]?.[1];
    if (!url) return [];
    const time = p.created_at ? Date.parse(p.created_at) : NaN;
    return [
      {
        url,
        ...(p.location?.length === 2 ? { position: [p.location[1], p.location[0]] as LngLat } : {}),
        ...(Number.isFinite(time) ? { time } : {}),
      },
    ];
  });
}
