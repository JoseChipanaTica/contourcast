import { describe, expect, test } from "bun:test";
import {
  cameraProbePoints,
  cameraRig,
  flightSeconds,
  headingAt,
  lerpAngle,
  offset,
  planCameraAltitudes,
  smoothing,
} from "./camera";
import { buildProfile } from "./profile";
import { syntheticTrack } from "./test-utils";

describe("camera math", () => {
  test("headingAt follows a northbound track", () => {
    const p = buildProfile(syntheticTrack(3000, () => 0));
    expect(Math.abs(headingAt(p, 1500))).toBeLessThan(1);
  });

  test("lerpAngle takes the short way across north", () => {
    expect(lerpAngle(350, 10, 0.5)).toBeCloseTo(360, 6);
    expect(lerpAngle(10, 350, 0.5)).toBeCloseTo(0, 6);
    expect(lerpAngle(-170, 170, 0.5)).toBeCloseTo(-180, 6);
  });

  test("smoothing is frame-rate independent", () => {
    const twoHalfFrames = 1 - (1 - smoothing(1 / 120, 0.5)) ** 2;
    expect(twoHalfFrames).toBeCloseTo(smoothing(1 / 60, 0.5), 10);
  });

  test("flight duration stays in sane ranges", () => {
    expect(flightSeconds(1000)).toBe(40);
    expect(flightSeconds(500_000)).toBe(75);
  });
});

describe("drone camera plan", () => {
  // Flat valley floor at 1000 m with a 1600 m ridge right behind the hiker's position at 3 km.
  const p = buildProfile(syntheticTrack(6000, () => 1000));
  const rig = cameraRig(p.total);

  test("probe points sit behind the target, against the direction of travel", () => {
    const probes = cameraProbePoints(p, rig);
    expect(probes).toHaveLength(p.dist.length * 2);
    const i = Math.round(3000 / p.step);
    expect(probes[i * 2][1]).toBeLessThan(p.coords[i][1]); // northbound track → camera to the south
  });

  test("flat terrain: camera holds a constant height above the target", () => {
    const alts = planCameraAltitudes(p, rig, null);
    expect(alts[Math.round(3000 / p.step)]).toBeCloseTo(1000 + rig.above, 0);
  });

  test("climbs over a ridge under the camera, and starts climbing before reaching it", () => {
    const ground = cameraProbePoints(p, rig).map((_, k) => {
      const i = Math.floor(k / 2);
      return p.dist[i] > 2900 && p.dist[i] < 3100 ? 1600 : 1000;
    });
    const alts = planCameraAltitudes(p, rig, ground);
    const at = (d: number) => alts[Math.round(d / p.step)];
    expect(at(3000)).toBeGreaterThan(1600 + rig.clearance * 0.6);
    expect(at(2600)).toBeGreaterThan(1000 + rig.above + 50);
    expect(at(5000)).toBeCloseTo(1000 + rig.above, 0);
  });

  test("offset moves the right way", () => {
    const [lng, lat] = offset([7, 45], 1000, 90);
    expect(lat).toBeCloseTo(45, 6);
    expect(lng).toBeGreaterThan(7.012);
  });
});

test("camera styles: low sits closer and lower than cinematic, high further and higher", () => {
  const [low, cin, high] = (["low", "cinematic", "high"] as const).map((s) => cameraRig(17_000, s));
  expect(low.back).toBeLessThan(cin.back);
  expect(low.above).toBeLessThan(cin.above);
  expect(high.back).toBeGreaterThan(cin.back);
  expect(high.above).toBeGreaterThan(cin.above);
  expect(cameraRig(17_000)).toEqual(cin);
});

test("the wide camera sits further back and looks flatter, toward the horizon", () => {
  const cin = cameraRig(17_000, "cinematic"), wide = cameraRig(17_000, "wide");
  expect(wide.back).toBeGreaterThan(cin.back * 2);
  expect(wide.above / wide.back).toBeLessThan(cin.above / cin.back);
});
