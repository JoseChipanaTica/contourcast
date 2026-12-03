import { nearestDistance } from "./profile";
import type { LngLat, Place, Profile, Waypoint } from "./types";

// Water sources and named landmarks from OpenStreetMap (Overpass API), in one query per track.
// Water is used only when the GPX has none; landmarks label the map and give captions real names.
// The query builder and parser are pure so `bun test` covers them; only `fetchOsm` touches the network.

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

/** Named landmarks worth a label. */
const PLACE_TAGS: [string, string, Place["kind"]][] = [
  ["natural", "peak", "peak"],
  ["natural", "saddle", "saddle"],
  ["mountain_pass", "yes", "pass"],
  ["tourism", "alpine_hut", "hut"],
  ["tourism", "wilderness_hut", "hut"],
];
/** A peak can be labelled from further away than a hut or a pass beside the trail. */
const MAX_PLACE_OFFSET_M: Record<Place["kind"], number> = { peak: 700, saddle: 300, pass: 300, hut: 300, lake: 300 };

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
export function overpassQuery(coords: LngLat[], pad = BBOX_PAD_M): string {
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
  for (const [k, v] of PLACE_TAGS) parts.push(`node["${k}"="${v}"]["name"]${bbox};`);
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

export interface OsmPlace {
  name: string;
  kind: Place["kind"];
  points: LngLat[];
  ele?: number;
}

export interface OsmData {
  water: OsmWater[];
  places: OsmPlace[];
}

export function parseOverpass(json: { elements?: OverpassElement[] }): OsmData {
  const water: OsmWater[] = [];
  const places: OsmPlace[] = [];
  for (const el of json.elements ?? []) {
    const tags = el.tags ?? {};
    const points: LngLat[] =
      el.type === "node" && el.lat != null && el.lon != null
        ? [[el.lon, el.lat]]
        : (el.geometry ?? []).map((g) => [g.lon, g.lat] as LngLat);
    if (!points.length) continue;

    const place = PLACE_TAGS.find(([k, v]) => tags[k] === v);
    if (place && tags.name) {
      const ele = Number.parseFloat(tags.ele ?? "");
      places.push({ name: tags.name, kind: place[2], points, ...(Number.isFinite(ele) ? { ele } : {}) });
      continue;
    }
    if (tags.drinking_water === "no" || tags.access === "private") continue;
    const kind = tags.natural ?? tags.amenity ?? tags.man_made ?? "";
    water.push({ name: tags.name ?? LABELS[kind] ?? "Water", points });
    // A named lake is also a landmark.
    if (tags.natural === "water" && tags.name) places.push({ name: tags.name, kind: "lake", points });
  }
  return { water, places };
}

/** Where a feature comes closest to the route; for a lake, its nearest shore. */
function closest(p: Profile, points: LngLat[]): { point: LngLat; dist: number; offset: number } {
  const step = Math.max(1, Math.floor(points.length / 60));
  let best = { point: points[0], dist: 0, offset: Infinity };
  for (let i = 0; i < points.length; i += step) {
    const { dist, offset } = nearestDistance(p, points[i]);
    if (offset < best.offset) best = { point: points[i], dist, offset };
  }
  return best;
}

/** Landmarks close enough to the route to name, in order along it, one per name. */
export function osmPlaces(p: Profile, sources: OsmPlace[]): Place[] {
  const seen = new Set<string>();
  return sources
    .map((s): Place => {
      const c = closest(p, s.points);
      return { name: s.name, kind: s.kind, lng: c.point[0], lat: c.point[1], at: c.dist, offset: c.offset, ...(s.ele != null ? { ele: s.ele } : {}) };
    })
    .filter((pl) => pl.offset <= MAX_PLACE_OFFSET_M[pl.kind])
    .sort((a, b) => a.offset - b.offset)
    .filter((pl) => !seen.has(pl.name) && seen.add(pl.name))
    .sort((a, b) => a.at - b.at);
}

/** One waypoint per source, at the point closest to the route (for a lake: the nearest shore). */
export function osmWaterWaypoints(p: Profile, sources: OsmWater[]): Waypoint[] {
  return sources.map((s) => {
    const { point } = closest(p, s.points);
    return { lng: point[0], lat: point[1], name: s.name, kind: "water", source: "osm" };
  });
}

const cache = new Map<string, Promise<OsmData>>();

/** Water and landmarks near the route. Cached per query for the session so replays don't hit Overpass again. */
export function fetchOsm(coords: LngLat[], signal?: AbortSignal): Promise<OsmData> {
  const query = overpassQuery(coords);
  let hit = cache.get(query);
  if (!hit) {
    hit = fetch(OVERPASS_URL, { method: "POST", body: new URLSearchParams({ data: query }), signal })
      .then((res) => {
        if (!res.ok) throw new Error(`Overpass ${res.status}`);
        return res.json();
      })
      .then(parseOverpass);
    hit.catch(() => cache.delete(query));
    cache.set(query, hit);
  }
  return hit;
}
