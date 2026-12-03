import { CAMERA_STYLES, cameraProbePoints, cameraRig, planCameraAltitudes, type CameraRig, type CameraStyle } from "./camera";
import { buildCues } from "./captions";
import { lateralSlopes, sampleElevations } from "./dem";
import { parseGpx } from "./gpx";
import type { LanguageCode } from "./languages";
import { fetchOsm, osmPlaces, osmWaterWaypoints } from "./osm";
import { buildProfile, withElevation } from "./profile";
import { detectSegments } from "./segments";
import type { Cue, ParsedGpx, Place, Profile, Segments, Waypoint } from "./types";

export interface AnalyzedTrack {
  name: string;
  profile: Profile;
  segments: Segments;
  cues: Cue[];
  /** Per camera style: the rig and its planned altitude per profile sample, metres above sea level. */
  cameras: Record<CameraStyle, { rig: CameraRig; alt: number[] }>;
  bounds: [[number, number], [number, number]];
  /** Where the water stops came from; "osm" means the map must credit OpenStreetMap. */
  waterSource: "gpx" | "osm" | "none";
  /** Kept so segments can be re-detected when OpenStreetMap water arrives later. */
  waypoints: Waypoint[];
  lateralSlope: number[] | null;
  /** Named landmarks near the route, once OpenStreetMap has answered. */
  places: Place[];
}

/** Terrain lookups are a bonus (exposure, missing elevation); never hold the flyover hostage. */
const DEM_TIMEOUT_MS = 4000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([promise, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

export function analyzeGpx(xml: string, fallbackName: string): Promise<AnalyzedTrack> {
  return analyzeTrack(parseGpx(xml), fallbackName);
}

/** Analyse a track from any format (see formats.ts). */
export async function analyzeTrack(gpx: ParsedGpx, fallbackName: string): Promise<AnalyzedTrack> {
  let profile = buildProfile(gpx.points);

  if (!profile.hasElevation) {
    const ele = await withTimeout(sampleElevations(profile.coords), DEM_TIMEOUT_MS * 2);
    if (ele && ele.every(Number.isFinite)) profile = withElevation({ ...profile, ele }, true);
  }
  const name = gpx.name ?? fallbackName.replace(/\.(gpx|tcx|kml|fit)$/i, "").replace(/[-_]+/g, " ");
  return analyzeProfile(profile, gpx.waypoints, name);
}

/** Analyse an already-built profile (a shared link carries one, so distances match the sharer's exactly). */
export async function analyzeProfile(profile: Profile, waypoints: Waypoint[], name: string): Promise<AnalyzedTrack> {
  const gpx = { waypoints };

  // One terrain lookup for every style's probe points, so switching style mid-flight is instant.
  const styles = Object.keys(CAMERA_STYLES) as CameraStyle[];
  const rigs = styles.map((st) => cameraRig(profile.total, st));
  const probes = rigs.map((rig) => cameraProbePoints(profile, rig));
  const [lateralSlope, probeGround] = await Promise.all([
    withTimeout(lateralSlopes(profile).catch(() => null), DEM_TIMEOUT_MS),
    withTimeout(sampleElevations(probes.flat()).catch(() => null), DEM_TIMEOUT_MS),
  ]);
  const segments = detectSegments(profile, { waypoints: gpx.waypoints, lateralSlope });

  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  for (const [lng, lat] of profile.coords) {
    minLng = Math.min(minLng, lng);
    minLat = Math.min(minLat, lat);
    maxLng = Math.max(maxLng, lng);
    maxLat = Math.max(maxLat, lat);
  }

  return {
    name,
    profile,
    segments,
    cues: buildCues(profile, segments, name),
    cameras: Object.fromEntries(
      styles.map((st, i) => {
        const from = probes.slice(0, i).reduce((n, pr) => n + pr.length, 0);
        const ground = probeGround ? probeGround.slice(from, from + probes[i].length) : null;
        return [st, { rig: rigs[i], alt: planCameraAltitudes(profile, rigs[i], ground) }];
      }),
    ) as AnalyzedTrack["cameras"],
    bounds: [[minLng, minLat], [maxLng, maxLat]],
    waterSource: segments.water.length ? "gpx" : "none",
    waypoints: gpx.waypoints,
    lateralSlope,
    places: [],
  };
}

/**
 * Ask OpenStreetMap for named landmarks near the route and, when the GPX has no water stops, for
 * water. Overpass can take tens of seconds when busy, so this runs after the flyover has started,
 * like the Claude captions. Resolves to the upgraded track, or null when OSM added nothing.
 */
export async function withOsm(track: AnalyzedTrack, signal?: AbortSignal): Promise<AnalyzedTrack | null> {
  const data = await fetchOsm(track.profile.coords, signal);
  const places = osmPlaces(track.profile, data.places);
  let { segments, waypoints, waterSource } = track;
  if (waterSource === "none" && data.water.length) {
    const withWater = [...waypoints, ...osmWaterWaypoints(track.profile, data.water)];
    const s = detectSegments(track.profile, { waypoints: withWater, lateralSlope: track.lateralSlope });
    if (s.water.length) {
      segments = s;
      waypoints = withWater;
      waterSource = "osm";
    }
  }
  if (!places.length && waterSource === track.waterSource) return null;
  return { ...track, segments, waypoints, waterSource, places, cues: buildCues(track.profile, segments, track.name, places) };
}

/** Identifies a caption's meaning: an upgrade only applies if the facts it was written from still match. */
export const cueKey = (c: Cue) => `${c.id}|${JSON.stringify(c.facts)}`;

/** Ask Claude to rewrite the template captions. Resolves to only the cues it improved. */
export async function fetchAiCaptions(
  track: AnalyzedTrack,
  signal?: AbortSignal,
  cues: Cue[] = track.cues,
  language: LanguageCode = "en",
): Promise<Map<string, { text: string; detail: string; narration?: string }>> {
  const res = await fetch("/api/captions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal,
    body: JSON.stringify({
      routeName: track.name,
      language,
      cues: cues.map((c) => ({
        id: c.id,
        kind: c.kind,
        at_km: Math.round(c.at / 100) / 10,
        draft: c.text,
        draft_detail: c.detail,
        facts: c.facts,
      })),
    }),
  });
  if (!res.ok) return new Map();
  const body = (await res.json()) as { captions: { id: string; text: string; detail: string; narration?: string }[] };
  return new Map(body.captions.map((c) => [c.id, { text: c.text, detail: c.detail, narration: c.narration || undefined }]));
}
