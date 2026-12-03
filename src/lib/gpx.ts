import type { ParsedGpx, TrackPoint, Waypoint } from "./types";

// Regex-based on purpose: GPX is a tiny, regular format, and this keeps the parser runnable in
// `bun test` and on the server without a DOM.

export const WATER_WORDS =
  /\b(water|drinking|spring|fountain|tap|refill|creek|stream|brook|lake|tarn|river|well|brunnen|fuente|agua|eau|source|fontana)\b/i;

const POINT_RE = /<(trkpt|rtept)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g;
const WPT_RE = /<wpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/wpt>)/g;

function attr(attrs: string, name: string): number {
  const m = attrs.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`));
  return m ? Number(m[1]) : NaN;
}

export function tag(body: string | undefined, name: string): string | undefined {
  if (!body) return undefined;
  const m = body.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1].trim()) : undefined;
}

function decode(s: string): string {
  return s
    .replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function readPoints(xml: string, kind: "trkpt" | "rtept"): TrackPoint[] {
  const points: TrackPoint[] = [];
  for (const m of xml.matchAll(POINT_RE)) {
    if (m[1] !== kind) continue;
    const lat = attr(m[2], "lat");
    const lng = attr(m[2], "lon");
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const eleText = tag(m[3], "ele");
    const ele = eleText === undefined ? NaN : Number(eleText);
    const timeText = tag(m[3], "time");
    const time = timeText ? Date.parse(timeText) : NaN;
    const point: TrackPoint = { lng, lat, ele: Number.isFinite(ele) ? ele : null };
    if (Number.isFinite(time)) point.time = time;
    points.push(point);
  }
  return points;
}

export function parseGpx(xml: string): ParsedGpx {
  if (!/<gpx\b/i.test(xml)) throw new Error("That file doesn't look like GPX.");

  let points = readPoints(xml, "trkpt");
  if (points.length < 2) points = readPoints(xml, "rtept");
  if (points.length < 2) throw new Error("This GPX has no track or route with at least two points.");

  const waypoints: Waypoint[] = [];
  for (const m of xml.matchAll(WPT_RE)) {
    const lat = attr(m[1], "lat");
    const lng = attr(m[1], "lon");
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const name = tag(m[2], "name") ?? "Waypoint";
    const hints = [name, tag(m[2], "type"), tag(m[2], "sym"), tag(m[2], "desc")].join(" ");
    waypoints.push({ lng, lat, name, kind: WATER_WORDS.test(hints) ? "water" : "other" });
  }

  const metadata = xml.match(/<metadata\b[\s\S]*?<\/metadata>/)?.[0];
  const trk = xml.match(/<trk\b[\s\S]*?<\/trk>/)?.[0];
  const name = tag(metadata, "name") ?? tag(trk?.replace(/<trkseg[\s\S]*/, ""), "name");

  return { name, points, waypoints };
}
