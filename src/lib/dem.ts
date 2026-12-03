import { destination } from "@turf/destination";
import { headingAt } from "./camera";
import type { LngLat, Profile } from "./types";

export const TERRARIUM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
const TILE_SIZE = 256;
const DEM_ZOOM = 14;
const MAX_TILES = 150;
/** Distances either side of the trail where we look for a drop, metres. */
const SIDE_OFFSETS_M = [20, 40];

export function decodeTerrarium(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/** Fractional slippy-map tile coordinates. */
export function tileCoords([lng, lat]: LngLat, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const rad = (lat * Math.PI) / 180;
  return {
    x: ((lng + 180) / 360) * n,
    y: ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n,
  };
}

type Tile = Float32Array | null;

async function loadTile(z: number, x: number, y: number): Promise<Tile> {
  try {
    const url = TERRARIUM_URL.replace("{z}", `${z}`).replace("{x}", `${x}`).replace("{y}", `${y}`);
    const res = await fetch(url);
    if (!res.ok) return null;
    const bitmap = await createImageBitmap(await res.blob());
    const canvas = new OffscreenCanvas(TILE_SIZE, TILE_SIZE);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE);
    const out = new Float32Array(TILE_SIZE * TILE_SIZE);
    for (let i = 0; i < out.length; i++) {
      out[i] = decodeTerrarium(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    }
    return out;
  } catch {
    return null;
  }
}

/** Elevation for each point, sampled bilinearly from Terrarium tiles. NaN where unavailable. */
export async function sampleElevations(points: LngLat[]): Promise<number[]> {
  let z = DEM_ZOOM;
  let keys: Set<string>;
  for (;;) {
    keys = new Set(
      points.map((pt) => {
        const { x, y } = tileCoords(pt, z);
        return `${Math.floor(x)}/${Math.floor(y)}`;
      }),
    );
    if (keys.size <= MAX_TILES || z <= 8) break;
    z--;
  }

  const tiles = new Map<string, Tile>();
  await Promise.all(
    [...keys].map(async (key) => {
      const [x, y] = key.split("/").map(Number);
      tiles.set(key, await loadTile(z, x, y));
    }),
  );

  return points.map((pt) => {
    const { x, y } = tileCoords(pt, z);
    const tile = tiles.get(`${Math.floor(x)}/${Math.floor(y)}`);
    if (!tile) return NaN;
    const px = Math.min(TILE_SIZE - 1.001, Math.max(0, (x - Math.floor(x)) * TILE_SIZE - 0.5));
    const py = Math.min(TILE_SIZE - 1.001, Math.max(0, (y - Math.floor(y)) * TILE_SIZE - 0.5));
    const x0 = Math.floor(px);
    const y0 = Math.floor(py);
    const tx = px - x0;
    const ty = py - y0;
    const at = (cx: number, cy: number) => tile[cy * TILE_SIZE + cx];
    const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx;
    const bottom = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx;
    return top * (1 - ty) + bottom * ty;
  });
}

/**
 * Steepest drop beside the trail at each profile sample, degrees. A trail cut into a cliff or
 * running along a knife-edge ridge shows up as a big drop on one or both sides.
 */
export async function lateralSlopes(p: Profile): Promise<number[]> {
  const query: LngLat[] = [];
  for (let i = 0; i < p.coords.length; i++) {
    const heading = headingAt(p, p.dist[i], 40, 40);
    query.push(p.coords[i]);
    for (const side of [-90, 90]) {
      for (const off of SIDE_OFFSETS_M) {
        const pt = destination(p.coords[i], off, heading + side, { units: "meters" });
        query.push(pt.geometry.coordinates as LngLat);
      }
    }
  }
  const ele = await sampleElevations(query);
  const per = 1 + 2 * SIDE_OFFSETS_M.length;
  const slopes: number[] = [];
  for (let i = 0; i < p.coords.length; i++) {
    const center = ele[i * per];
    let worst = 0;
    let k = 1;
    for (let s = 0; s < 2; s++) {
      for (const off of SIDE_OFFSETS_M) {
        const drop = center - ele[i * per + k++];
        if (Number.isFinite(drop) && drop > 0) {
          worst = Math.max(worst, (Math.atan(drop / off) * 180) / Math.PI);
        }
      }
    }
    slopes.push(worst);
  }
  return slopes;
}
