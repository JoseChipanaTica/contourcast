import { describe, expect, test } from "bun:test";
import { osmPlaces, osmWaterWaypoints, overpassQuery, parseOverpass } from "./osm";
import { buildProfile } from "./profile";
import { detectSegments } from "./segments";
import { syntheticTrack } from "./test-utils";
import type { LngLat } from "./types";

const M_PER_DEG_LAT = 111_195;
// 10 km northbound from (7°E, 45°N), flat.
const profile = buildProfile(syntheticTrack(10_000, () => 1000));
const at = (d: number, eastM = 0): LngLat => [7 + eastM / (111_320 * Math.cos((45 * Math.PI) / 180)), 45 + d / M_PER_DEG_LAT];

describe("overpass query", () => {
  test("asks for springs, taps and lakes in the route's padded bounding box (south,west,north,east)", () => {
    const q = overpassQuery([[7.1, 45.2], [7.2, 45.3]], 0);
    expect(q).toContain('node["natural"="spring"](45.20000,7.10000,45.30000,7.20000);');
    expect(q).toContain('node["amenity"="drinking_water"]');
    expect(q).toContain('way["natural"="water"]["water"!~"reservoir|wastewater|basin"]');
    expect(q.startsWith("[out:json]")).toBe(true);
  });

  test("pads the box by roughly the requested distance", () => {
    const q = overpassQuery([[7, 45], [7, 45.1]], 300);
    const [south, west] = q.match(/\(([\d.]+),([\d.]+),/)!.slice(1).map(Number);
    expect((45 - south) * 111_195).toBeCloseTo(300, -1);
    expect((7 - west) * 111_320 * Math.cos((45.05 * Math.PI) / 180)).toBeCloseTo(300, -1);
  });
});

describe("parsing", () => {
  test("names unnamed sources by type and skips private or non-drinkable ones", () => {
    const { water } = parseOverpass({
      elements: [
        { type: "node", lat: 45.01, lon: 7, tags: { natural: "spring" } },
        { type: "node", lat: 45.02, lon: 7, tags: { amenity: "drinking_water", name: "Fontaine du col" } },
        { type: "node", lat: 45.03, lon: 7, tags: { man_made: "water_tap", drinking_water: "no" } },
        { type: "node", lat: 45.04, lon: 7, tags: { amenity: "drinking_water", access: "private" } },
        { type: "way", geometry: [{ lat: 45.05, lon: 7.001 }, { lat: 45.05, lon: 7.01 }], tags: { natural: "water" } },
      ],
    });
    expect(water.map((s) => s.name)).toEqual(["Spring", "Fontaine du col", "Lake"]);
    expect(water[2].points).toHaveLength(2);
  });

  test("named peaks, passes and huts are landmarks; a named lake is both water and a landmark", () => {
    const { water, places } = parseOverpass({
      elements: [
        { type: "node", lat: 45.01, lon: 7, tags: { natural: "peak", name: "Pic Blanc", ele: "3120" } },
        { type: "node", lat: 45.02, lon: 7, tags: { mountain_pass: "yes", name: "Col Noir" } },
        { type: "node", lat: 45.03, lon: 7, tags: { tourism: "alpine_hut", name: "Refuge" } },
        { type: "way", geometry: [{ lat: 45.05, lon: 7.001 }], tags: { natural: "water", name: "Lac Vert" } },
      ],
    });
    expect(places.map((p) => [p.name, p.kind, p.ele])).toEqual([
      ["Pic Blanc", "peak", 3120],
      ["Col Noir", "pass", undefined],
      ["Refuge", "hut", undefined],
      ["Lac Vert", "lake", undefined],
    ]);
    expect(water.map((w) => w.name)).toEqual(["Lac Vert"]);
  });

  test("copes with an empty or odd response", () => {
    expect(parseOverpass({})).toEqual({ water: [], places: [] });
    expect(parseOverpass({ elements: [{ type: "relation", tags: { natural: "water" } }] })).toEqual({ water: [], places: [] });
  });
});

describe("places", () => {
  test("keeps landmarks near the route, in order along it, dropping far ones and duplicate names", () => {
    const places = osmPlaces(profile, [
      { name: "Col Est", kind: "pass", points: [at(7000, 100)] },
      { name: "Pic Loin", kind: "peak", points: [at(5000, 650)] },
      { name: "Pic Trop Loin", kind: "peak", points: [at(5000, 1500)] },
      { name: "Refuge Ouest", kind: "hut", points: [at(2000, -400)] },
      { name: "Col Est", kind: "pass", points: [at(7100, 250)] },
    ]);
    expect(places.map((p) => p.name)).toEqual(["Pic Loin", "Col Est"]);
    expect(places[1].at).toBeCloseTo(7000, -2);
    expect(places[1].offset).toBeLessThan(150);
  });
});

describe("waypoints", () => {
  test("a lake becomes a waypoint at its shore nearest the trail", () => {
    const shore: LngLat[] = [at(3000, 900), at(3000, 120), at(3200, 600)];
    const [w] = osmWaterWaypoints(profile, [{ name: "Lac Vert", points: shore }]);
    expect(w).toMatchObject({ name: "Lac Vert", kind: "water", source: "osm" });
    expect([w.lng, w.lat]).toEqual(shore[1]);
  });

  test("OSM water feeds the existing water-gap analysis", () => {
    const waypoints = osmWaterWaypoints(profile, [
      { name: "Spring", points: [at(2000, 50)] },
      { name: "Far spring", points: [at(6000, 2000)] }, // too far off the trail to count
    ]);
    const { water, waterGapAtStart } = detectSegments(profile, { waypoints });
    expect(water).toHaveLength(1);
    expect(water[0].name).toBe("Spring");
    expect(waterGapAtStart).toBeGreaterThan(1900);
    expect(water[0].gapAfter).toBeGreaterThan(7900);
  });
});
