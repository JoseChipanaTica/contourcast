import { cameraProbePoints, cameraRig, planCameraAltitudes, type CameraRig } from "./camera";
import { buildCues } from "./captions";
import { lateralSlopes, sampleElevations } from "./dem";
import { parseGpx } from "./gpx";
import { fetchOsmWater, osmWaterWaypoints } from "./osm";
import { buildProfile, withElevation } from "./profile";
import { detectSegments } from "./segments";
import type { Cue, Profile, Segments, Waypoint } from "./types";

export interface AnalyzedTrack {
  name: string;
  profile: Profile;
  segments: Segments;
  cues: Cue[];
  rig: CameraRig;
  /** Planned camera altitude per profile sample, metres above sea level. */
  cameraAlt: number[];
  bounds: [[number, number], [number, number]];
  /** Where the water stops came from; "osm" means the map must credit OpenStreetMap. */
  waterSource: "gpx" | "osm" | "none";
  /** Kept so segments can be re-detected when OpenStreetMap water arrives later. */
  waypoints: Waypoint[];
  lateralSlope: number[] | null;
}

/** Terrain lookups are a bonus (exposure, missing elevation); never hold the flyover hostage. */
const DEM_TIMEOUT_MS = 4000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([promise, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

export async function analyzeGpx(xml: string, fallbackName: string): Promise<AnalyzedTrack> {
  const gpx = parseGpx(xml);
  let profile = buildProfile(gpx.points);

  if (!profile.hasElevation) {
    const ele = await withTimeout(sampleElevations(profile.coords), DEM_TIMEOUT_MS * 2);
    if (ele && ele.every(Number.isFinite)) profile = withElevation({ ...profile, ele }, true);
  }

  const rig = cameraRig(profile.total);
  const [lateralSlope, probeGround] = await Promise.all([
    withTimeout(lateralSlopes(profile).catch(() => null), DEM_TIMEOUT_MS),
    withTimeout(sampleElevations(cameraProbePoints(profile, rig)).catch(() => null), DEM_TIMEOUT_MS),
  ]);
  const segments = detectSegments(profile, { waypoints: gpx.waypoints, lateralSlope });
  const name = gpx.name ?? fallbackName.replace(/\.gpx$/i, "").replace(/[-_]+/g, " ");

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
    rig,
    cameraAlt: planCameraAltitudes(profile, rig, probeGround),
    bounds: [[minLng, minLat], [maxLng, maxLat]],
    waterSource: segments.water.length ? "gpx" : "none",
    waypoints: gpx.waypoints,
    lateralSlope,
  };
}

/**
 * For a track whose GPX has no water stops, look them up on OpenStreetMap. This can take tens of
 * seconds when Overpass is busy, so it runs after the flyover has started, like the Claude captions.
 * Resolves to the upgraded track, or null when the GPX already had water or OSM found none on the route.
 */
export async function withOsmWater(track: AnalyzedTrack, signal?: AbortSignal): Promise<AnalyzedTrack | null> {
  if (track.waterSource !== "none") return null;
  const sources = await fetchOsmWater(track.profile.coords, signal);
  const waypoints = [...track.waypoints, ...osmWaterWaypoints(track.profile, sources)];
  const segments = detectSegments(track.profile, { waypoints, lateralSlope: track.lateralSlope });
  if (!segments.water.length) return null;
  return { ...track, segments, cues: buildCues(track.profile, segments, track.name), waterSource: "osm", waypoints };
}

/** Identifies a caption's meaning: an upgrade only applies if the facts it was written from still match. */
export const cueKey = (c: Cue) => `${c.id}|${JSON.stringify(c.facts)}`;

/** Ask Claude to rewrite the template captions. Resolves to only the cues it improved. */
export async function fetchAiCaptions(
  track: AnalyzedTrack,
  signal?: AbortSignal,
  cues: Cue[] = track.cues,
): Promise<Map<string, { text: string; detail: string }>> {
  const res = await fetch("/api/captions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal,
    body: JSON.stringify({
      routeName: track.name,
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
  const body = (await res.json()) as { captions: { id: string; text: string; detail: string }[] };
  return new Map(body.captions.map((c) => [c.id, { text: c.text, detail: c.detail }]));
}
