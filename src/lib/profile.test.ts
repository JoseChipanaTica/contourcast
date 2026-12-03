import { describe, expect, test } from "bun:test";
import { buildProfile, cumulativeGain, pointAt, eleAt, nearestDistance } from "./profile";
import { knots, syntheticTrack } from "./test-utils";

describe("buildProfile", () => {
  test("resamples to a fixed step and measures total length", () => {
    const p = buildProfile(syntheticTrack(5000, () => 1000));
    expect(p.step).toBe(20);
    expect(p.total).toBeGreaterThan(4990);
    expect(p.total).toBeLessThan(5010);
    expect(p.dist[1] - p.dist[0]).toBeCloseTo(20, 5);
    expect(p.dist.at(-1)).toBeCloseTo(p.total, 5);
    expect(p.coords).toHaveLength(p.dist.length);
  });

  test("smooths GPS jitter so it doesn't count as climbing", () => {
    const noisy = syntheticTrack(5000, (d) => 1000 + (Math.round(d / 10) % 2 ? 4 : -4));
    const p = buildProfile(noisy);
    expect(p.gain).toBeLessThan(10);
  });

  test("measures gain and loss on a real hill", () => {
    const p = buildProfile(syntheticTrack(6000, knots([0, 1000], [3000, 1300], [6000, 1100])));
    expect(p.gain).toBeGreaterThan(280);
    expect(p.gain).toBeLessThan(310);
    expect(p.loss).toBeGreaterThan(180);
    expect(p.loss).toBeLessThan(210);
    expect(p.maxEle).toBeGreaterThan(1280);
  });

  test("interpolates over missing elevation and flags tracks with none", () => {
    const gappy = syntheticTrack(1000, (d) => (d > 200 && d < 800 ? null : 1000 + d / 10));
    const p = buildProfile(gappy);
    expect(p.hasElevation).toBe(true);
    expect(eleAt(p, 500)).toBeCloseTo(1050, -1);

    const none = buildProfile(syntheticTrack(1000, () => null));
    expect(none.hasElevation).toBe(false);
  });

  test("drops duplicate points instead of producing NaN", () => {
    const pts = syntheticTrack(500, () => 1000);
    pts.splice(10, 0, { ...pts[10] }, { ...pts[10] });
    const p = buildProfile(pts);
    expect(p.dist.every(Number.isFinite)).toBe(true);
    expect(p.ele.every(Number.isFinite)).toBe(true);
  });

  test("uses a coarser step for very long tracks to stay fast", () => {
    const p = buildProfile(syntheticTrack(200_000, () => 0, 200));
    expect(p.dist.length).toBeLessThanOrEqual(4001);
  });
});

describe("lookups", () => {
  const p = buildProfile(syntheticTrack(2000, knots([0, 0], [2000, 200])));

  test("pointAt interpolates position along the route", () => {
    const [lng, lat] = pointAt(p, 1000);
    expect(lng).toBeCloseTo(7, 6);
    expect(lat).toBeCloseTo(45 + 1000 / 111_195, 4);
  });

  test("pointAt clamps outside the route", () => {
    expect(pointAt(p, -50)).toEqual(p.coords[0]);
    expect(pointAt(p, 1e9)).toEqual(p.coords.at(-1)!);
  });

  test("nearestDistance snaps an off-route point to the closest sample", () => {
    const d = nearestDistance(p, [7.0005, 45 + 1500 / 111_195]);
    expect(d.dist).toBeCloseTo(1500, -2);
    expect(d.offset).toBeLessThan(60);
  });
});

test("cumulative gain climbs with the route and ends at the total gain", () => {
  const p = buildProfile(syntheticTrack(6000, (d) => 500 + Math.sin(d / 600) * 80 + d * 0.05));
  const c = cumulativeGain(p.ele);
  expect(c[0]).toBe(0);
  expect(c.at(-1)).toBeCloseTo(p.gain, 6);
  for (let i = 1; i < c.length; i++) expect(c[i]).toBeGreaterThanOrEqual(c[i - 1]);
});
