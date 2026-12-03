import { nearestDistance } from "./profile";
import type { LngLat, Profile, Waypoint } from "./types";

// Water sources from OpenStreetMap (Overpass API), for tracks whose GPX has no water waypoints.
// The query builder and parser are pure so `bun test` covers them; only `fetchOsmWater` touches the network.

export const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
/** Pad the route's bounding box by this much, metres. segments.ts then keeps only sources within its snap distance. */
const BBOX_PAD_M = 300;

/** Point features that are a place to fill a bottle. */
const POINT_TAGS: [string, string][] = [
  ["natural", "spring"],
  ["amenity", "drinking_water"],
  ["amenity", "water_point"],
  ["man_made", "water_tap"],
  ["man_made", "water_well"],
];

const LABELS: Record<string, string> = {
  spring: "Spring",
  drinking_water: "Drinking water",
  water_point: "Water point",
  water_tap: "Water tap",
  water_well: "Well",
  water: "Lake",
};

/**
 * A bounding-box query: Overpass answers these in about a second, while `around:` a long polyline can
 * take half a minute. Sources far from the trail are dropped later by the snap distance in segments.ts.
 */
export function overpassWaterQuery(coords: LngLat[], pad = BBOX_PAD_M): string {
  let s = 90, w = 180, n = -90, e = -180;
  for (const [lng, lat] of coords) {
    s = Math.min(s, lat);
    n = Math.max(n, lat);
    w = Math.min(w, lng);
    e = Math.max(e, lng);
  }
  const dLat = pad / 111_195;
  const dLng = pad / (111_320 * Math.cos((((s + n) / 2) * Math.PI) / 180));
  const bbox = `(${(s - dLat).toFixed(5)},${(w - dLng).toFixed(5)},${(n + dLat).toFixed(5)},${(e + dLng).toFixed(5)})`;
  const parts = POINT_TAGS.map(([k, v]) => `node["${k}"="${v}"]${bbox};`);
  // Lakes and tarns, but not reservoirs behind dams or wastewater ponds.
  parts.push(`way["natural"="water"]["water"!~"reservoir|wastewater|basin"]${bbox};`);
  return `[out:json][timeout:15];(${parts.join("")});out tags geom qt;`;
}

interface OverpassElement {
  type: "node" | "way" | "relation";
  lat?: number;
  lon?: number;
  geometry?: { lat: number; lon: number }[];
  tags?: Record<string, string>;
}

export interface OsmWater {
  name: string;
  /** Candidate points: the node itself, or a lake's outline. */
  points: LngLat[];
}

export function parseOverpassWater(json: { elements?: OverpassElement[] }): OsmWater[] {
  const out: OsmWater[] = [];
  for (const el of json.elements ?? []) {
    const tags = el.tags ?? {};
    if (tags.drinking_water === "no" || tags.access === "private") continue;
    const kind = tags.natural ?? tags.amenity ?? tags.man_made ?? "";
    const name = tags.name ?? LABELS[kind] ?? "Water";
    if (el.type === "node" && el.lat != null && el.lon != null) out.push({ name, points: [[el.lon, el.lat]] });
    else if (el.geometry?.length) out.push({ name, points: el.geometry.map((g) => [g.lon, g.lat] as LngLat) });
  }
  return out;
}

/** One waypoint per source, at the point closest to the route (for a lake: the nearest shore). */
export function osmWaterWaypoints(p: Profile, sources: OsmWater[]): Waypoint[] {
  return sources.map((s) => {
    const step = Math.max(1, Math.floor(s.points.length / 60));
    let best = s.points[0];
    let bestOffset = Infinity;
    for (let i = 0; i < s.points.length; i += step) {
      const { offset } = nearestDistance(p, s.points[i]);
      if (offset < bestOffset) {
        bestOffset = offset;
        best = s.points[i];
      }
    }
    return { lng: best[0], lat: best[1], name: s.name, kind: "water", source: "osm" };
  });
}

const cache = new Map<string, Promise<OsmWater[]>>();

/** Water sources near the route. Cached per query for the session so replays don't hit Overpass again. */
export function fetchOsmWater(coords: LngLat[], signal?: AbortSignal): Promise<OsmWater[]> {
  const query = overpassWaterQuery(coords);
  let hit = cache.get(query);
  if (!hit) {
    hit = fetch(OVERPASS_URL, { method: "POST", body: new URLSearchParams({ data: query }), signal })
      .then((res) => {
        if (!res.ok) throw new Error(`Overpass ${res.status}`);
        return res.json();
      })
      .then(parseOverpassWater);
    hit.catch(() => cache.delete(query));
    cache.set(query, hit);
  }
  return hit;
}
