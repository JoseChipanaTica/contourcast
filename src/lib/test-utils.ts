import type { TrackPoint } from "./types";

const M_PER_DEG_LAT = 111_195;

/**
 * A straight northbound track starting at (7°E, 45°N) with elevation given as a function of
 * distance — lets tests describe terrain shapes directly.
 */
export function syntheticTrack(
  lengthM: number,
  eleAt: (d: number) => number | null,
  spacing = 10,
): TrackPoint[] {
  const points: TrackPoint[] = [];
  for (let d = 0; d <= lengthM; d += spacing) {
    points.push({ lng: 7, lat: 45 + d / M_PER_DEG_LAT, ele: eleAt(d) });
  }
  return points;
}

/** Piecewise-linear elevation through [distance, elevation] knots. */
export function knots(...pts: [number, number][]): (d: number) => number {
  return (d) => {
    if (d <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      const [d1, e1] = pts[i];
      const [d0, e0] = pts[i - 1];
      if (d <= d1) return e0 + ((e1 - e0) * (d - d0)) / (d1 - d0);
    }
    return pts[pts.length - 1][1];
  };
}
