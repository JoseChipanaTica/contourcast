// Puts the hiker's photos on the route: by the GPS tag when it's near the track, else by matching the
// capture time against the track's timestamps. Pure, so the browser-only EXIF reading lives elsewhere.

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
 * EXIF capture time ("2024:07:14 09:42:10") to epoch ms. With the offset tag ("-07:00") it's exact;
 * without it the camera's clock is read as this browser's local time, which is right when the photos are
 * viewed in the time zone they were taken in.
 */
export function exifTime(raw: string | undefined, offset?: string): number | null {
  const m = raw?.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  const o = offset?.match(/^([+-])(\d{2}):?(\d{2})$/);
  if (o) {
    const minutes = (o[1] === "-" ? -1 : 1) * (Number(o[2]) * 60 + Number(o[3]));
    return Date.UTC(y, mo - 1, d, h, mi, s) - minutes * 60_000;
  }
  const local = new Date(y, mo - 1, d, h, mi, s).getTime();
  return Number.isNaN(local) ? null : local;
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
