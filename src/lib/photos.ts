// Puts the hiker's photos on the route: by the GPS tag when it's near the track, else by matching the
// capture time against the track's timestamps (working out the camera's time zone when the photo doesn't say). Pure, so the browser-only EXIF reading lives elsewhere.

import { formatDistance } from "./captions";
import { photoTitleIn, type LanguageCode } from "./languages";
import { nearestDistance } from "./profile";
import type { LngLat, Place, Profile } from "./types";

/** A GPS tag farther than this from the track is someone else's spot (or a bad fix): try the time instead. */
export const PHOTO_MAX_OFFSET_M = 300;
/** Photos up to this long before the start or after the finish still count (packing up, the drive home). */
export const PHOTO_TIME_SLACK_MS = 30 * 60_000;
/** A named place this close along the route gives a photo its default title. */
const PHOTO_NEAR_PLACE_M = 500;

export type PhotoPlacement = "gps" | "time";

export interface PhotoMeta {
  /** Where the camera says it was. */
  position?: LngLat;
  /** Capture time, epoch ms. */
  time?: number;
  /**
   * The camera's clock read as if it were UTC, when the photo doesn't say its time zone (exports and
   * messaging apps drop the tag). `placePhotos` works out the zone from the track.
   */
  clock?: number;
}

const HOUR_MS = 3_600_000;
/** UTC offsets in use: every whole hour from -12 to +14, and the few off the hour (India, Nepal, Newfoundland…). */
const ZONES_MS = [
  ...Array.from({ length: 27 }, (_, i) => (i - 12) * HOUR_MS),
  ...[-9.5, -3.5, 3.5, 4.5, 5.5, 5.75, 6.5, 8.75, 9.5, 10.5, 12.75, 13.75].map((h) => h * HOUR_MS),
];

/**
 * The camera's offset from UTC (ms, clock - UTC) that puts the most clocks on the hike. Ties go to the
 * one with more photos inside the walk itself, then to the zone the sun keeps at the track's longitude. Null when the track has no times or no zone fits any photo.
 */
export function cameraZone(profile: Profile, clocks: readonly number[]): number | null {
  const times = profile.time;
  if (!times?.length || !clocks.length) return null;
  const start = times[0];
  const end = times[times.length - 1];
  const lng = profile.coords[profile.coords.length >> 1][0];
  const solar = (lng / 15) * HOUR_MS;
  let best: { zone: number; score: number[] } | null = null;
  for (const zone of ZONES_MS) {
    const utc = clocks.map((c) => c - zone);
    const score = [
      utc.filter((t) => t >= start - PHOTO_TIME_SLACK_MS && t <= end + PHOTO_TIME_SLACK_MS).length,
      utc.filter((t) => t >= start && t <= end).length,
      -Math.abs(zone - solar),
    ];
    if (score[0] > 0 && (!best || outranks(score, best.score))) best = { zone, score };
  }
  return best?.zone ?? null;
}

/** Compares scores in order: the first that differs decides. */
function outranks(a: readonly number[], b: readonly number[]): boolean {
  const i = a.findIndex((v, j) => v !== b[j]);
  return i >= 0 && a[i] > b[i];
}

/**
 * Places a batch of photos. Photos without a time zone are zoned together, since they come from the
 * same camera on the same trip; this browser's zone says nothing about where they were taken.
 */
export function placePhotos(profile: Profile, metas: readonly PhotoMeta[]): ReturnType<typeof placePhoto>[] {
  const clocks = metas.flatMap((m) => (m.time == null && m.clock != null ? [m.clock] : []));
  const zone = cameraZone(profile, clocks);
  return metas.map((m) =>
    placePhoto(profile, { position: m.position, time: m.time ?? (m.clock != null && zone != null ? m.clock - zone : undefined) }),
  );
}

/** Distance along the route for a photo, and how it was found; null when neither GPS nor time fits. */
export function placePhoto(profile: Profile, meta: PhotoMeta): { at: number; by: PhotoPlacement } | null {
  if (meta.position) {
    const { dist, offset } = nearestDistance(profile, meta.position);
    if (offset <= PHOTO_MAX_OFFSET_M) return { at: dist, by: "gps" };
  }
  const times = profile.time;
  if (meta.time != null && times?.length) {
    const t = meta.time;
    if (t < times[0] - PHOTO_TIME_SLACK_MS || t > times[times.length - 1] + PHOTO_TIME_SLACK_MS) return null;
    // Times only grow along the track: binary search for the first sample at or after the photo.
    let lo = 0;
    let hi = times.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] < t) lo = mid + 1;
      else hi = mid;
    }
    return { at: profile.dist[lo], by: "time" };
  }
  return null;
}

/**
 * EXIF capture time ("2024:07:14 09:42:10"). With the offset tag ("-07:00") it's an exact `time`;
 * without it, only the camera's `clock` (read as UTC), for `placePhotos` to zone against the track.
 */
export function exifTime(raw: string | undefined, offset?: string): { time: number } | { clock: number } | null {
  const m = raw?.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  const clock = Date.UTC(y, mo - 1, d, h, mi, s);
  if (Number.isNaN(clock)) return null;
  const o = offset?.match(/^([+-])(\d{2}):?(\d{2})$/);
  if (!o) return { clock };
  const minutes = (o[1] === "-" ? -1 : 1) * (Number(o[2]) * 60 + Number(o[3]));
  return { time: clock - minutes * 60_000 };
}

/** "09:42" from the EXIF time, as the camera's clock showed it. */
export function exifClock(raw: string | undefined): string | undefined {
  return raw?.match(/[ T](\d{2}:\d{2})/)?.[1];
}

/** Default title for a photo until the user writes one: the nearest named place, else the distance. */
export function photoTitle(at: number, places: readonly Place[], lang: LanguageCode = "en"): string {
  const near = places.filter((p) => Math.abs(p.at - at) <= PHOTO_NEAR_PLACE_M).sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0];
  return photoTitleIn(lang, near?.name ?? null, formatDistance(at));
}
