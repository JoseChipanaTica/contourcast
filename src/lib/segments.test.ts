import { describe, expect, test } from "bun:test";
import { buildProfile, pointAt } from "./profile";
import { detectSegments } from "./segments";
import { knots, syntheticTrack } from "./test-utils";
import type { Waypoint } from "./types";

const profileOf = (len: number, ...k: [number, number][]) =>
  buildProfile(syntheticTrack(len, knots(...k)));

describe("climbs and descents", () => {
  test("finds a single sustained climb with its stats", () => {
    const p = profileOf(5000, [0, 1000], [1000, 1000], [4000, 1300], [5000, 1300]);
    const { climbs } = detectSegments(p);
    expect(climbs).toHaveLength(1);
    const [c] = climbs;
    expect(c.gain).toBeGreaterThan(280);
    expect(c.start).toBeGreaterThan(800);
    expect(c.start).toBeLessThan(1200);
    expect(c.end).toBeGreaterThan(3800);
    expect(c.end).toBeLessThan(4200);
    expect(c.avgGrade).toBeCloseTo(0.1, 1);
    expect(c.maxGrade).toBeGreaterThanOrEqual(c.avgGrade);
  });

  test("ignores flat and rolling terrain", () => {
    const rolling = profileOf(6000, [0, 500], [1000, 515], [2000, 500], [3000, 512], [6000, 505]);
    expect(detectSegments(rolling).climbs).toHaveLength(0);
    expect(detectSegments(rolling).descents).toHaveLength(0);
  });

  test("finds a steep descent", () => {
    const p = profileOf(4000, [0, 1300], [500, 1300], [2500, 1000], [4000, 1000]);
    const { descents, climbs } = detectSegments(p);
    expect(climbs).toHaveLength(0);
    expect(descents).toHaveLength(1);
    expect(descents[0].loss).toBeGreaterThan(280);
    expect(descents[0].avgGrade).toBeLessThan(-0.13);
  });

  test("a shallow dip doesn't split one long climb in two", () => {
    const p = profileOf(5000, [0, 1000], [2000, 1200], [2300, 1180], [4000, 1400], [5000, 1400]);
    expect(detectSegments(p).climbs).toHaveLength(1);
  });
});

describe("false summits", () => {
  test("flags a fake top followed by a dip and more climbing", () => {
    const p = profileOf(5000, [0, 1000], [2000, 1200], [2300, 1180], [4000, 1400], [5000, 1400]);
    const { falseSummits } = detectSegments(p);
    expect(falseSummits).toHaveLength(1);
    const [fs] = falseSummits;
    expect(fs.at).toBeGreaterThan(1800);
    expect(fs.at).toBeLessThan(2200);
    expect(fs.dip).toBeGreaterThan(10);
    expect(fs.remainingGain).toBeGreaterThan(180);
    expect(fs.toTop).toBeGreaterThan(1600);
  });

  test("tiny bumps on a climb are not false summits", () => {
    const p = profileOf(4000, [0, 1000], [1500, 1150], [1600, 1147], [3000, 1300], [4000, 1300]);
    expect(detectSegments(p).falseSummits).toHaveLength(0);
  });

  test("the real top is not a false summit", () => {
    const p = profileOf(4000, [0, 1000], [2000, 1300], [4000, 1000]);
    expect(detectSegments(p).falseSummits).toHaveLength(0);
  });
});

describe("water", () => {
  const p = profileOf(10_000, [0, 1000], [10_000, 1000]);
  const wp = (d: number, name: string, offsetDeg = 0): Waypoint => {
    const [lng, lat] = pointAt(p, d);
    return { lng: lng + offsetDeg, lat, name, kind: "water" };
  };

  test("snaps water waypoints to the route and measures the gaps", () => {
    const s = detectSegments(p, {
      waypoints: [wp(9000, "Lake"), wp(1000, "Spring"), wp(5000, "Far away", 0.05)],
    });
    expect(s.water.map((w) => w.name)).toEqual(["Spring", "Lake"]);
    expect(s.water[0].at).toBeCloseTo(1000, -2);
    expect(s.water[0].gapAfter).toBeCloseTo(8000, -2);
    expect(s.water[1].gapAfter).toBeCloseTo(1000, -2);
    expect(s.waterGapAtStart).toBeCloseTo(1000, -2);
  });

  test("non-water waypoints are ignored; no water means the whole route is a gap", () => {
    const s = detectSegments(p, { waypoints: [{ ...wp(3000, "Hut"), kind: "other" }] });
    expect(s.water).toHaveLength(0);
    expect(s.waterGapAtStart).toBeCloseTo(p.total, 0);
  });
});

describe("exposure", () => {
  test("turns runs of steep lateral slope into exposed sections, ignoring blips", () => {
    const p = profileOf(5000, [0, 2000], [5000, 2000]);
    const slope = p.dist.map((d) => (d > 1000 && d < 1400 ? 45 : d > 3000 && d < 3040 ? 50 : 10));
    const { exposure } = detectSegments(p, { lateralSlope: slope });
    expect(exposure).toHaveLength(1);
    expect(exposure[0].start).toBeCloseTo(1000, -2);
    expect(exposure[0].end).toBeCloseTo(1400, -2);
    expect(exposure[0].maxSlope).toBe(45);
  });
});

test("reports the high point", () => {
  const p = profileOf(4000, [0, 1000], [2500, 1500], [4000, 1200]);
  const { summit } = detectSegments(p);
  expect(summit.at).toBeCloseTo(2500, -2);
  expect(summit.ele).toBeGreaterThan(1450);
});
