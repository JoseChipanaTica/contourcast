import { gainLoss } from "./profile";
import type { Cue, LngLat, Profile, Waypoint } from "./types";

// Shareable links with no server: the measured profile and the captions as shown, compressed into the
// URL's #fragment. Browsers never send the fragment to the server, so nothing is stored anywhere.
// The profile travels as-is (not re-measured from its samples): straight lines between 20 m samples
// cut switchback corners, which would shorten the route and put every caption in the wrong place.

const VERSION = 1;
/** Fixed-point precision: 1e5 degrees ≈ 1 m; elevation in decimetres. */
const COORD_SCALE = 1e5;
const ELE_SCALE = 10;

export interface SharedFlyover {
  name: string;
  profile: Profile;
  water: Waypoint[];
  /** The captions exactly as the sharer saw them, edits and notes included. */
  cues: Cue[];
}

interface Wire {
  v: number;
  n: string;
  /** Sample spacing and total length, metres. */
  s: number;
  l: number;
  /** Delta-encoded fixed-point lng, lat; elevation in whole metres; time in seconds from t0. */
  x: number[];
  y: number[];
  z: number[];
  t0?: number;
  t?: number[];
  /** id, kind, distance, text, detail ("" if none), narration (optional; added later, so old links lack it). */
  c: [string, Cue["kind"], number, string, string?, string?][];
  w: [number, number, string][];
}

const delta = (a: number[]) => a.map((v, i) => (i ? v - a[i - 1] : v));
const undelta = (a: number[]) => {
  const out: number[] = [];
  a.forEach((v, i) => out.push(i ? out[i - 1] + v : v));
  return out;
};

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

export async function encodeShare(name: string, p: Profile, cues: Cue[], water: Waypoint[]): Promise<string> {
  const wire: Wire = {
    v: VERSION,
    n: name,
    s: p.step,
    l: Math.round(p.total * 10) / 10,
    x: delta(p.coords.map(([lng]) => Math.round(lng * COORD_SCALE))),
    y: delta(p.coords.map(([, lat]) => Math.round(lat * COORD_SCALE))),
    z: delta(p.ele.map((e) => Math.round(e * ELE_SCALE))),
    c: cues.map((c): Wire["c"][number] =>
      c.narration
        ? [c.id, c.kind, Math.round(c.at), c.text, c.detail ?? "", c.narration]
        : [c.id, c.kind, Math.round(c.at), c.text, c.detail ?? ""],
    ),
    w: water.map((w) => [Math.round(w.lng * COORD_SCALE), Math.round(w.lat * COORD_SCALE), w.name]),
  };
  if (p.time) {
    wire.t0 = Math.round(p.time[0] / 1000);
    wire.t = delta(p.time.map((t) => Math.round(t / 1000) - wire.t0!));
  }
  const json = new TextEncoder().encode(JSON.stringify(wire));
  return toBase64Url(await pipe(json, new CompressionStream("deflate-raw")));
}

export async function decodeShare(fragment: string): Promise<SharedFlyover> {
  let wire: Wire;
  try {
    const json = await pipe(fromBase64Url(fragment), new DecompressionStream("deflate-raw"));
    wire = JSON.parse(new TextDecoder().decode(json));
  } catch {
    throw new Error("This share link is damaged or incomplete. Ask for the link again.");
  }
  if (wire.v !== VERSION) throw new Error("This share link was made by a newer version of Contourcast.");
  const xs = undelta(wire.x), ys = undelta(wire.y), zs = undelta(wire.z);
  const ts = wire.t ? undelta(wire.t) : null;
  const coords: LngLat[] = xs.map((x, i) => [x / COORD_SCALE, ys[i] / COORD_SCALE]);
  const ele = zs.map((z) => z / ELE_SCALE);
  const dist = coords.map((_, i) => (i === coords.length - 1 ? wire.l : i * wire.s));
  const { gain, loss } = gainLoss(ele);
  const profile: Profile = {
    dist,
    coords,
    ele,
    step: wire.s,
    total: wire.l,
    gain,
    loss,
    minEle: Math.min(...ele),
    maxEle: Math.max(...ele),
    hasElevation: true,
    ...(ts ? { time: ts.map((t) => (wire.t0! + t) * 1000) } : {}),
  };
  const water: Waypoint[] = wire.w.map(([x, y, name]) => ({ lng: x / COORD_SCALE, lat: y / COORD_SCALE, name, kind: "water" }));
  const cues: Cue[] = wire.c.map(([id, kind, at, text, detail, narration]) => ({
    id,
    kind,
    at,
    text,
    ...(detail ? { detail } : {}),
    ...(narration ? { narration } : {}),
    facts: {},
  }));
  return { name: wire.n, profile, water, cues };
}

/** The part after `#` in a share link, or null. */
export function shareFragment(hash: string): string | null {
  const m = hash.match(/^#t=([A-Za-z0-9_-]+)$/);
  return m ? m[1] : null;
}

