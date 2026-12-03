import { describe, expect, test } from "bun:test";
import { difficulty, distanceAtElapsed, effortKm, elapsedHoursAt, formatHours, movingHours, naismithHours, toblerKmh } from "./effort";
import { buildProfile } from "./profile";
import { syntheticTrack } from "./test-utils";

describe("Tobler", () => {
  test("is fastest on a gentle downhill and slower on steep ground", () => {
    expect(toblerKmh(-0.05)).toBeCloseTo(6, 5);
    expect(toblerKmh(0)).toBeCloseTo(5.04, 2);
    expect(toblerKmh(0.2)).toBeLessThan(toblerKmh(0));
    expect(toblerKmh(-0.3)).toBeLessThan(toblerKmh(-0.05));
  });

  test("flat 10 km takes about two hours of moving time", () => {
    const p = buildProfile(syntheticTrack(10_000, () => 500));
    const h = movingHours(p);
    expect(h[0]).toBe(0);
    expect(h.at(-1)!).toBeCloseTo(10 / 5.04, 1);
  });

  test("a climb takes longer than the same distance on the flat", () => {
    const flat = movingHours(buildProfile(syntheticTrack(5000, () => 500))).at(-1)!;
    const steep = movingHours(buildProfile(syntheticTrack(5000, (d) => 500 + d * 0.15))).at(-1)!;
    expect(steep).toBeGreaterThan(flat * 1.5);
  });
});

describe("effort and difficulty", () => {
  test("effort-km adds a km for every 100 m of climbing", () => {
    const p = buildProfile(syntheticTrack(10_000, (d) => 500 + d * 0.1));
    expect(effortKm(p)).toBeCloseTo(p.total / 1000 + p.gain / 100, 9);
    expect(p.total).toBeCloseTo(10_000, -1);
    expect(naismithHours(p)).toBeCloseTo(p.total / 5000 + p.gain / 600, 9);
  });

  test("bands", () => {
    expect(difficulty(8)).toBe("Easy");
    expect(difficulty(15)).toBe("Moderate");
    expect(difficulty(25)).toBe("Hard");
    expect(difficulty(35.9)).toBe("Very strenuous");
  });
});

test("elapsed time comes from GPX timestamps, when there are any", () => {
  const points = syntheticTrack(2000, () => 100).map((p, i) => ({ ...p, time: Date.UTC(2026, 0, 1, 8) + i * 6000 }));
  const p = buildProfile(points);
  expect(p.time).toHaveLength(p.dist.length);
  expect(elapsedHoursAt(p, 0)).toBe(0);
  // 200 points × 6 s = 20 min for 2 km.
  expect(elapsedHoursAt(p, 2000)!).toBeCloseTo(1 / 3, 2);
  expect(elapsedHoursAt(buildProfile(syntheticTrack(2000, () => 100)), 1000)).toBeNull();
});

test("durations read naturally", () => {
  expect(formatHours(0.75)).toBe("45 min");
  expect(formatHours(1.09)).toBe("1 h 05");
  expect(formatHours(12)).toBe("12 h");
});

test("distance at an elapsed time inverts the elapsed time at a distance, through a long break", () => {
  // 1 km in 10 min, a 30-minute stop, then 1 km in 10 min.
  const pts = syntheticTrack(2000, () => 100).map((p, i) => {
    const d = i * 10;
    const min = d <= 1000 ? d / 100 : 40 + (d - 1000) / 100;
    return { ...p, time: Date.UTC(2026, 0, 1, 8) + min * 60_000 };
  });
  const p = buildProfile(pts);
  for (const d of [0, 400, 1500, 2000]) expect(distanceAtElapsed(p, elapsedHoursAt(p, d)!)).toBeCloseTo(d, -1);
  // Halfway through the break the hiker is standing near the 1 km mark.
  expect(distanceAtElapsed(p, 25 / 60)).toBeCloseTo(1000, -2);
});
