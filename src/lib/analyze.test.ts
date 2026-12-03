import { afterEach, describe, expect, mock, test } from "bun:test";
import { cueKey, withOsmWater, type AnalyzedTrack } from "./analyze";
import { buildCues } from "./captions";
import { buildProfile } from "./profile";
import { detectSegments } from "./segments";
import { syntheticTrack } from "./test-utils";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function trackWithoutWater(len = 10_000): AnalyzedTrack {
  const profile = buildProfile(syntheticTrack(len, (d) => 1000 + d * 0.08));
  const segments = detectSegments(profile);
  return {
    name: "Test",
    profile,
    segments,
    cues: buildCues(profile, segments, "Test"),
    rig: { back: 0, above: 0, ahead: 0, clearance: 0 },
    cameraAlt: [],
    bounds: [[7, 45], [7, 45.1]],
    waterSource: "none",
    waypoints: [],
    lateralSlope: null,
  };
}

const overpassReturns = (elements: unknown[]) => {
  globalThis.fetch = mock(async () => new Response(JSON.stringify({ elements }))) as unknown as typeof fetch;
};

describe("water from OpenStreetMap", () => {
  test("adds water stops and rebuilds the cues", async () => {
    // A spring 4 km along the northbound test track, 30 m east of it.
    overpassReturns([{ type: "node", lat: 45 + 4000 / 111_195, lon: 7.0004, tags: { natural: "spring", name: "Source du Pic" } }]);
    const before = trackWithoutWater();
    expect(before.cues.some((c) => c.id === "water-none")).toBe(true);
    const after = await withOsmWater(before);
    expect(after?.waterSource).toBe("osm");
    expect(after?.segments.water.map((w) => w.name)).toEqual(["Source du Pic"]);
    expect(after?.cues.some((c) => c.id === "water-none")).toBe(false);
    expect(after?.cues.some((c) => c.kind === "water" && `${c.text} ${c.detail}`.includes("Source du Pic"))).toBe(true);
  });

  test("leaves the track alone when OSM has nothing near the route", async () => {
    overpassReturns([{ type: "node", lat: 45.05, lon: 7.2, tags: { natural: "spring" } }]);
    expect(await withOsmWater(trackWithoutWater(12_000))).toBeNull();
  });

  test("never queries OSM when the GPX already has water", async () => {
    const fetchSpy = mock(async () => new Response("{}"));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    expect(await withOsmWater({ ...trackWithoutWater(), waterSource: "gpx" })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test("a caption's key changes when its facts change, so stale Claude text isn't reused", () => {
    const [c] = trackWithoutWater().cues;
    expect(cueKey(c)).toBe(cueKey({ ...c }));
    expect(cueKey(c)).not.toBe(cueKey({ ...c, facts: { ...c.facts, extra: 1 } }));
  });
});
