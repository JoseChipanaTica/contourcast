#!/usr/bin/env node
// Builds public/samples/mount-whitney.gpx from OpenStreetMap trail geometry (via Overpass)
// plus AWS Terrarium DEM elevations. No dependencies beyond Node 20+ (fetch, zlib).
//
//   node scripts/make-sample-gpx.mjs
//
// Track geometry © OpenStreetMap contributors (ODbL). Elevation: Mapzen/AWS Terrain Tiles.

import { inflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";

const OUT = "public/samples/mount-whitney.gpx";
const PORTAL = { lat: 36.5869, lon: -118.2401 };
// 04:30 PDT (UTC−7): an alpine start.
const START_TIME = Date.parse("2026-07-18T11:30:00Z");
const MIN_SPACING_M = 4; // larger values cut corners off the switchbacks
const DEM_ZOOM = 14;

// Portal → Outpost Camp → Mirror Lake → Trail Camp → 99 switchbacks → Trail Crest →
// JMT junction → summit. Way ids pinned so the output is reproducible.
const TRAIL_WAYS = [539706278, 837506176, 837506177, 70653369, 1015911445, 243279207];
const WATER = [
  { way: 40996937, name: "Mirror Lake" },
  { way: 41350561, name: "Trail Camp — tarn (last reliable water)" },
];
const OVERPASS = [
  "https://overpass-api.de/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function overpass(query) {
  let wait = 10_000;
  const deadline = Date.now() + 5 * 60_000;
  while (Date.now() < deadline) {
    for (const url of OVERPASS) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "User-Agent": "contourcast-dev", "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ data: query }),
          signal: AbortSignal.timeout(100_000),
        });
        const text = await res.text();
        if (res.ok && text.startsWith("{")) return JSON.parse(text);
        console.warn(`overpass ${url}: HTTP ${res.status}`);
      } catch (err) {
        console.warn(`overpass ${url}: ${err.message}`);
      }
    }
    await sleep(wait);
    wait *= 2;
  }
  throw new Error("All Overpass mirrors failed");
}

// --- geometry helpers -------------------------------------------------------

const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;
function haversine(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function stitch(ways, start) {
  const remaining = ways.map((w) => w.geometry.map(({ lat, lon }) => ({ lat, lon })));
  const line = [];
  let cursor = start;
  while (remaining.length) {
    let best = { i: -1, rev: false, d: Infinity };
    remaining.forEach((g, i) => {
      const d0 = haversine(cursor, g[0]);
      const d1 = haversine(cursor, g[g.length - 1]);
      if (d0 < best.d) best = { i, rev: false, d: d0 };
      if (d1 < best.d) best = { i, rev: true, d: d1 };
    });
    if (best.d > 30) throw new Error(`Gap of ${best.d.toFixed(0)} m while stitching`);
    const [g] = remaining.splice(best.i, 1);
    if (best.rev) g.reverse();
    line.push(...(line.length ? g.slice(1) : g));
    cursor = line[line.length - 1];
  }
  return line;
}

function decimate(points, minSpacing) {
  const out = [points[0]];
  for (const p of points.slice(1, -1)) {
    if (haversine(out[out.length - 1], p) >= minSpacing) out.push(p);
  }
  out.push(points[points.length - 1]);
  return out;
}

function nearestIndex(points, target) {
  let best = 0;
  let bestD = Infinity;
  points.forEach((p, i) => {
    const d = haversine(p, target);
    if (d < bestD) [best, bestD] = [i, d];
  });
  return { index: best, distance: bestD };
}

// --- Terrarium DEM ----------------------------------------------------------

function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error("not a PNG");
  let off = 8;
  let width = 0, height = 0, colorType = 0, bitDepth = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      if (data[12] !== 0) throw new Error("interlaced PNG unsupported");
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    off += 12 + len;
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) throw new Error(`unsupported PNG ${bitDepth}/${colorType}`);
  const bpp = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const px = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = px.subarray(y * stride, (y + 1) * stride);
    const prev = y ? px.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? row[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = src[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      row[x] = v & 0xff;
    }
  }
  return { width, height, bpp, px };
}

const tiles = new Map();
async function tile(x, y) {
  const key = `${x}/${y}`;
  if (!tiles.has(key)) {
    const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${DEM_ZOOM}/${x}/${y}.png`);
    if (!res.ok) throw new Error(`DEM tile ${key}: HTTP ${res.status}`);
    tiles.set(key, decodePng(Buffer.from(await res.arrayBuffer())));
  }
  return tiles.get(key);
}

async function elevationAt({ lat, lon }) {
  const n = 2 ** DEM_ZOOM * 256;
  // Pixel centres sit at +0.5, so shift by half a pixel for bilinear interpolation.
  const fx = ((lon + 180) / 360) * n - 0.5;
  const fy = ((1 - Math.log(Math.tan(rad(lat)) + 1 / Math.cos(rad(lat))) / Math.PI) / 2) * n - 0.5;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const sample = async (px, py) => {
    const t = await tile(Math.floor(px / 256), Math.floor(py / 256));
    const i = ((py % 256) * t.width + (px % 256)) * t.bpp;
    return t.px[i] * 256 + t.px[i + 1] + t.px[i + 2] / 256 - 32768;
  };
  const [e00, e10, e01, e11] = await Promise.all([
    sample(x0, y0), sample(x0 + 1, y0), sample(x0, y0 + 1), sample(x0 + 1, y0 + 1),
  ]);
  const tx = fx - x0, ty = fy - y0;
  return (e00 * (1 - tx) + e10 * tx) * (1 - ty) + (e01 * (1 - tx) + e11 * tx) * ty;
}

// Deterministic GPS-ish noise so the file looks recorded rather than synthesized.
let seed = 42;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

// --- main -------------------------------------------------------------------

const ids = [...TRAIL_WAYS, ...WATER.map((w) => w.way)].join(",");
const data = await overpass(
  `[out:json][timeout:90];(way(id:${ids});nwr["name"~"Outpost Camp"](36.56,-118.27,36.58,-118.25););out geom;`,
);
const byId = new Map(data.elements.filter((e) => e.type === "way").map((e) => [e.id, e]));
const missing = TRAIL_WAYS.filter((id) => !byId.has(id));
if (missing.length) throw new Error(`Missing trail ways: ${missing.join(", ")}`);

const stitched = stitch(TRAIL_WAYS.map((id) => byId.get(id)), PORTAL);
const rawLengthKm = stitched.slice(1).reduce((s, p, i) => s + haversine(stitched[i], p), 0) / 1000;
const line = decimate(stitched, MIN_SPACING_M);

const track = [];
for (const p of line) track.push({ ...p, ele: (await elevationAt(p)) + (rand() - 0.5) * 2 });

// Timestamps: Tobler-style pace, normalized to ~3 km/h on the flat, slower uphill.
let t = START_TIME;
track[0].time = t;
for (let i = 1; i < track.length; i++) {
  const d = haversine(track[i - 1], track[i]);
  const slope = d > 0 ? (track[i].ele - track[i - 1].ele) / d : 0;
  const kmh = (3.0 * Math.exp(-3.5 * Math.abs(slope + 0.05))) / Math.exp(-3.5 * 0.05);
  t += (d / 1000 / kmh) * 3_600_000 * (0.9 + rand() * 0.2);
  track[i].time = t;
}

// Water waypoints: lake shoreline point closest to the trail; Outpost Camp from its OSM feature.
const waypoints = [];
const outpost = data.elements.find((e) => e.tags?.name?.includes("Outpost Camp"));
const outpostPos = outpost
  ? outpost.lat != null
    ? { lat: outpost.lat, lon: outpost.lon }
    : outpost.geometry?.[0] ?? { lat: (outpost.bounds.minlat + outpost.bounds.maxlat) / 2, lon: (outpost.bounds.minlon + outpost.bounds.maxlon) / 2 }
  : { lat: 36.5722, lon: -118.2566 };
{
  const { index } = nearestIndex(track, outpostPos);
  waypoints.push({ lat: track[index].lat, lon: track[index].lon, name: "Outpost Camp — stream" });
}
for (const w of WATER) {
  const lake = byId.get(w.way);
  if (!lake) continue;
  let best = { p: lake.geometry[0], d: Infinity };
  for (const p of lake.geometry) {
    const { distance } = nearestIndex(track, p);
    if (distance < best.d) best = { p, d: distance };
  }
  waypoints.push({ lat: best.p.lat, lon: best.p.lon, name: w.name });
}
for (const w of waypoints) w.ele = await elevationAt(w);

const iso = (ms) => new Date(Math.round(ms / 1000) * 1000).toISOString().replace(".000Z", "Z");
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Contourcast sample generator" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">
  <metadata>
    <name>Mount Whitney Trail</name>
    <desc>Whitney Portal to the summit of Mount Whitney. Track geometry © OpenStreetMap contributors (ODbL). Elevation from AWS Terrain Tiles. Timestamps are synthetic.</desc>
    <copyright author="OpenStreetMap contributors">
      <license>https://opendatacommons.org/licenses/odbl/</license>
    </copyright>
    <time>${iso(START_TIME)}</time>
  </metadata>
${waypoints
  .map(
    (w) => `  <wpt lat="${w.lat.toFixed(6)}" lon="${w.lon.toFixed(6)}">
    <ele>${w.ele.toFixed(1)}</ele>
    <name>${esc(w.name)}</name>
    <type>water</type>
  </wpt>`,
  )
  .join("\n")}
  <trk>
    <name>Mount Whitney Trail</name>
    <type>hiking</type>
    <trkseg>
${track
  .map((p) => `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"><ele>${p.ele.toFixed(1)}</ele><time>${iso(p.time)}</time></trkpt>`)
  .join("\n")}
    </trkseg>
  </trk>
</gpx>
`;

mkdirSync("public/samples", { recursive: true });
writeFileSync(OUT, gpx);

let length = 0, ascent = 0;
for (let i = 1; i < track.length; i++) {
  length += haversine(track[i - 1], track[i]);
}
// Ascent on a lightly smoothed profile so the GPS noise doesn't inflate it.
const smooth = track.map((_, i) => {
  const win = track.slice(Math.max(0, i - 3), i + 4);
  return win.reduce((s, p) => s + p.ele, 0) / win.length;
});
for (let i = 1; i < smooth.length; i++) ascent += Math.max(0, smooth[i] - smooth[i - 1]);
const eles = track.map((p) => p.ele);
console.log({
  out: OUT,
  points: track.length,
  lengthKm: +(length / 1000).toFixed(2),
  osmLengthKm: +rawLengthKm.toFixed(2),
  osmNodes: stitched.length,
  minEle: Math.round(Math.min(...eles)),
  maxEle: Math.round(Math.max(...eles)),
  startEle: Math.round(eles[0]),
  endEle: Math.round(eles[eles.length - 1]),
  ascentM: Math.round(ascent),
  durationH: +((t - START_TIME) / 3_600_000).toFixed(1),
  waypoints: waypoints.map((w) => `${w.name} @ km ${(nearestKm(w)).toFixed(1)}`),
});

function nearestKm(w) {
  const { index } = nearestIndex(track, w);
  let d = 0;
  for (let i = 1; i <= index; i++) d += haversine(track[i - 1], track[i]);
  return d / 1000;
}
