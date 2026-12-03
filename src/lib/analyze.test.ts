import { afterEach, describe, expect, mock, test } from "bun:test";
import { cueKey, withOsm, type AnalyzedTrack } from "./analyze";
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
    cameras: {
      wide: { rig: { back: 0, above: 0, ahead: 0, clearance: 0 }, alt: [] },
      cinematic: { rig: { back: 0, above: 0, ahead: 0, clearance: 0 }, alt: [] },
      low: { rig: { back: 0, above: 0, ahead: 0, clearance: 0 }, alt: [] },
      high: { rig: { back: 0, above: 0, ahead: 0, clearance: 0 }, alt: [] },
    },
    bounds: [[7, 45], [7, 45.1]],
    waterSource: "none",
    waypoints: [],
    lateralSlope: null,
    places: [],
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
    const after = await withOsm(before);
    expect(after?.waterSource).toBe("osm");
    expect(after?.segments.water.map((w) => w.name)).toEqual(["Source du Pic"]);
    expect(after?.cues.some((c) => c.id === "water-none")).toBe(false);
    expect(after?.cues.some((c) => c.kind === "water" && `${c.text} ${c.detail}`.includes("Source du Pic"))).toBe(true);
  });

  test("leaves the track alone when OSM has nothing near the route", async () => {
    overpassReturns([{ type: "node", lat: 45.05, lon: 7.2, tags: { natural: "spring" } }]);
    expect(await withOsm(trackWithoutWater(12_000))).toBeNull();
  });

  test("keeps the GPX's own water but still adds named landmarks", async () => {
    // A different length from the other tests: fetchOsm caches per query, i.e. per route.
    const len = 9_000;
    overpassReturns([
      { type: "node", lat: 45 + 4000 / 111_195, lon: 7.0004, tags: { natural: "spring", name: "Ignored spring" } },
      { type: "node", lat: 45 + len / 111_195, lon: 7.0002, tags: { natural: "peak", name: "Pic Test", ele: "1800" } },
    ]);
    const after = await withOsm({ ...trackWithoutWater(len), waterSource: "gpx" });
    expect(after?.waterSource).toBe("gpx");
    expect(after?.segments.water).toHaveLength(0);
    expect(after?.places.map((p) => p.name)).toEqual(["Pic Test"]);
    const summit = after?.cues.find((c) => c.kind === "summit");
    expect(summit?.text.startsWith("Pic Test:")).toBe(true);
    expect(summit?.facts.peak_name).toBe("Pic Test");
  });

  test("a caption's key changes when its facts change, so stale Claude text isn't reused", () => {
    const [c] = trackWithoutWater().cues;
    expect(cueKey(c)).toBe(cueKey({ ...c }));
    expect(cueKey(c)).not.toBe(cueKey({ ...c, facts: { ...c.facts, extra: 1 } }));
  });
});
