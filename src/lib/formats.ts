import FitParser from "fit-file-parser";
import { parseGpx, tag, WATER_WORDS } from "./gpx";
import type { ParsedGpx, TrackPoint, Waypoint } from "./types";

// Other track formats, all converted to the same ParsedGpx so the rest of the pipeline doesn't care.
// Regex-based like gpx.ts for the XML formats; FIT is binary and goes through fit-file-parser (MIT).

export type TrackFormat = "gpx" | "tcx" | "kml" | "fit";
export const ACCEPTED_EXTENSIONS = [".gpx", ".tcx", ".kml", ".fit"];

export function detectFormat(fileName: string, bytes: Uint8Array): TrackFormat | null {
  const ext = fileName.toLowerCase().match(/\.(gpx|tcx|kml|fit)$/)?.[1] as TrackFormat | undefined;
  if (ext) return ext;
  // No useful extension: sniff. FIT files carry ".FIT" at byte 8.
  if (bytes.length > 12 && String.fromCharCode(...bytes.slice(8, 12)) === ".FIT") return "fit";
  const head = new TextDecoder().decode(bytes.slice(0, 2000));
  if (/<gpx\b/i.test(head)) return "gpx";
  if (/<TrainingCenterDatabase\b/.test(head)) return "tcx";
  if (/<kml\b/i.test(head)) return "kml";
  return null;
}

const num = (s: string | undefined) => (s == null ? NaN : Number.parseFloat(s));
const waypoint = (lng: number, lat: number, name: string, hints = ""): Waypoint => ({
  lng,
  lat,
  name,
  kind: WATER_WORDS.test(`${name} ${hints}`) ? "water" : "other",
});

/** Garmin Training Center: activities (Trackpoint) and courses (plus CoursePoint for waypoints). */
export function parseTcx(xml: string): ParsedGpx {
  if (!/<TrainingCenterDatabase\b/.test(xml)) throw new Error("That file doesn't look like TCX.");
  const points: TrackPoint[] = [];
  for (const m of xml.matchAll(/<Trackpoint\b[^>]*>([\s\S]*?)<\/Trackpoint>/g)) {
    const lat = num(tag(m[1], "LatitudeDegrees"));
    const lng = num(tag(m[1], "LongitudeDegrees"));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue; // pauses and indoor samples
    const ele = num(tag(m[1], "AltitudeMeters"));
    const time = Date.parse(tag(m[1], "Time") ?? "");
    points.push({ lng, lat, ele: Number.isFinite(ele) ? ele : null, ...(Number.isFinite(time) ? { time } : {}) });
  }
  if (points.length < 2) throw new Error("This TCX has no track with at least two GPS points.");
  const waypoints: Waypoint[] = [];
  for (const m of xml.matchAll(/<CoursePoint\b[^>]*>([\s\S]*?)<\/CoursePoint>/g)) {
    const lat = num(tag(m[1], "LatitudeDegrees"));
    const lng = num(tag(m[1], "LongitudeDegrees"));
    if (Number.isFinite(lat) && Number.isFinite(lng)) waypoints.push(waypoint(lng, lat, tag(m[1], "Name") ?? "Waypoint", tag(m[1], "PointType")));
  }
  const name = tag(xml.match(/<Course\b[\s\S]*?<\/Course>/)?.[0], "Name") ?? tag(xml, "Notes");
  return { name, points, waypoints };
}

/** KML/Google Earth: the longest LineString or gx:Track becomes the track; named Points are waypoints. */
export function parseKml(xml: string): ParsedGpx {
  if (!/<kml\b/i.test(xml)) throw new Error("That file doesn't look like KML.");
  const lines: TrackPoint[][] = [];
  for (const m of xml.matchAll(/<LineString\b[^>]*>([\s\S]*?)<\/LineString>/g)) {
    const coords = tag(m[1], "coordinates") ?? "";
    lines.push(
      coords
        .trim()
        .split(/\s+/)
        .map((c) => c.split(",").map(Number))
        .filter(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat))
        .map(([lng, lat, ele]) => ({ lng, lat, ele: Number.isFinite(ele) ? ele : null })),
    );
  }
  for (const m of xml.matchAll(/<gx:Track\b[^>]*>([\s\S]*?)<\/gx:Track>/g)) {
    const whens = [...m[1].matchAll(/<when>([^<]*)<\/when>/g)].map((w) => Date.parse(w[1]));
    const coords = [...m[1].matchAll(/<gx:coord>([^<]*)<\/gx:coord>/g)].map((c) => c[1].trim().split(/\s+/).map(Number));
    lines.push(
      coords
        .map(([lng, lat, ele], i) => ({ lng, lat, ele: Number.isFinite(ele) ? ele : null, ...(Number.isFinite(whens[i]) ? { time: whens[i] } : {}) }))
        .filter((p) => Number.isFinite(p.lng) && Number.isFinite(p.lat)),
    );
  }
  const points = lines.sort((a, b) => b.length - a.length)[0] ?? [];
  if (points.length < 2) throw new Error("This KML has no line or track with at least two points.");

  const waypoints: Waypoint[] = [];
  for (const m of xml.matchAll(/<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/g)) {
    const point = m[1].match(/<Point\b[^>]*>([\s\S]*?)<\/Point>/)?.[1];
    if (!point) continue;
    const [lng, lat] = (tag(point, "coordinates") ?? "").trim().split(",").map(Number);
    if (Number.isFinite(lng) && Number.isFinite(lat)) waypoints.push(waypoint(lng, lat, tag(m[1], "name") ?? "Waypoint", tag(m[1], "description")));
  }
  const name = tag(xml.match(/<Document\b[\s\S]*?(?=<Placemark|<Folder)/)?.[0], "name") ?? tag(xml, "name");
  return { name, points, waypoints };
}

/** Garmin FIT activity or course: the `record` messages with a position. */
export async function parseFit(buf: ArrayBuffer): Promise<ParsedGpx> {
  const fit = await new FitParser({ force: true, lengthUnit: "m", mode: "list" }).parseAsync(buf);
  const points: TrackPoint[] = [];
  for (const r of fit.records ?? []) {
    const lat = r.position_lat;
    const lng = r.position_long;
    if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const extra = r as { enhanced_altitude?: number; timestamp?: Date | string };
    const ele = extra.enhanced_altitude ?? r.altitude;
    const time = extra.timestamp ? new Date(extra.timestamp).getTime() : NaN;
    points.push({ lng, lat, ele: ele != null && Number.isFinite(ele) ? ele : null, ...(Number.isFinite(time) ? { time } : {}) });
  }
  if (points.length < 2) throw new Error("This FIT file has no GPS track (indoor activities don't have one).");
  return { points, waypoints: [] };
}

/** Any supported file → the common track shape. */
export async function parseTrackFile(fileName: string, buf: ArrayBuffer): Promise<ParsedGpx> {
  const bytes = new Uint8Array(buf);
  const format = detectFormat(fileName, bytes);
  if (!format) throw new Error("Drop a GPX, TCX, KML or FIT file: export one from Strava, Garmin, Komoot or AllTrails.");
  if (format === "fit") return parseFit(buf);
  const text = new TextDecoder().decode(bytes);
  return format === "gpx" ? parseGpx(text) : format === "tcx" ? parseTcx(text) : parseKml(text);
}
