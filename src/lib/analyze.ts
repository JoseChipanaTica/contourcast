import { cameraProbePoints, cameraRig, planCameraAltitudes, type CameraRig } from "./camera";
import { buildCues } from "./captions";
import { lateralSlopes, sampleElevations } from "./dem";
import { parseGpx } from "./gpx";
import { buildProfile, withElevation } from "./profile";
import { detectSegments } from "./segments";
import type { Cue, Profile, Segments } from "./types";

export interface AnalyzedTrack {
  name: string;
  profile: Profile;
  segments: Segments;
  cues: Cue[];
  rig: CameraRig;
  /** Planned camera altitude per profile sample, metres above sea level. */
  cameraAlt: number[];
  bounds: [[number, number], [number, number]];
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
  };
}

/** Ask Claude to rewrite the template captions. Resolves to only the cues it improved. */
export async function fetchAiCaptions(
  track: AnalyzedTrack,
  signal?: AbortSignal,
): Promise<Map<string, { text: string; detail: string }>> {
  const res = await fetch("/api/captions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    signal,
    body: JSON.stringify({
      routeName: track.name,
      cues: track.cues.map((c) => ({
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
