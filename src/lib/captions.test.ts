import { describe, expect, test } from "bun:test";
import { buildCues, formatDistance } from "./captions";
import { buildProfile, pointAt } from "./profile";
import { detectSegments } from "./segments";
import { knots, syntheticTrack } from "./test-utils";

function scenario(len: number, k: [number, number][], waterAt: number[] = []) {
  const p = buildProfile(syntheticTrack(len, knots(...k)));
  const waypoints = waterAt.map((d, i) => {
    const [lng, lat] = pointAt(p, d);
    return { lng, lat, name: `Spring ${i + 1}`, kind: "water" as const };
  });
  return { p, cues: buildCues(p, detectSegments(p, { waypoints }), "Test Peak") };
}

describe("buildCues", () => {
  test("opens with a route summary and is sorted by position", () => {
    const { cues } = scenario(8000, [[0, 1000], [1000, 1000], [4000, 1350], [8000, 1000]]);
    expect(cues[0].kind).toBe("start");
    expect(cues[0].text).toContain("Test Peak");
    expect(cues.map((c) => c.at)).toEqual([...cues.map((c) => c.at)].sort((a, b) => a - b));
  });

  test("calls a big climb brutal and gives the numbers", () => {
    const { cues } = scenario(8000, [[0, 1000], [1000, 1000], [4000, 1350], [8000, 1000]]);
    const climb = cues.find((c) => c.kind === "climb")!;
    expect(climb.text).toMatch(/^Brutal 3[45]0 m climb starts here$/);
    expect(climb.detail).toMatch(/km at \d+% avg/);
    expect(climb.facts.gain_m).toBeGreaterThan(300);
    expect(climb.id).toBe("climb-1");
  });

  test("warns about the last water before a long dry stretch", () => {
    const { cues } = scenario(20_000, [[0, 1000], [20_000, 1000]], [2000, 18_000]);
    const last = cues.find((c) => c.kind === "water" && c.text.startsWith("Last water"));
    expect(last?.text).toBe("Last water for 16 km");
    expect(last?.at).toBeCloseTo(2000, -2);
  });

  test("warns at the start when the route has no water at all", () => {
    const { cues } = scenario(15_000, [[0, 1000], [15_000, 1000]]);
    expect(cues.some((c) => c.kind === "water" && /no water/i.test(c.text))).toBe(true);
  });

  test("flags a false summit with what's left to climb", () => {
    const { cues } = scenario(5000, [[0, 1000], [2000, 1200], [2300, 1180], [4000, 1400], [5000, 1400]]);
    const fs = cues.find((c) => c.kind === "false-summit")!;
    expect(fs.text).toBe("False summit ahead");
    expect(fs.detail).toMatch(/still \d+ m to climb/i);
  });

  test("no separate finish cue when the route ends on the summit", () => {
    const { cues } = scenario(4000, [[0, 1000], [4000, 1400]]);
    expect(cues.some((c) => c.kind === "summit")).toBe(true);
    expect(cues.some((c) => c.kind === "finish")).toBe(false);
  });

  test("caps the number of cues so captions stay readable", () => {
    const bumps: [number, number][] = [];
    for (let i = 0; i <= 40; i++) bumps.push([i * 1000, i % 2 ? 1200 : 1000]);
    const { cues } = scenario(40_000, bumps);
    expect(cues.length).toBeLessThanOrEqual(14);
    expect(cues[0].kind).toBe("start");
  });
});

test("formatDistance", () => {
  expect(formatDistance(850)).toBe("850 m");
  expect(formatDistance(1234)).toBe("1.2 km");
  expect(formatDistance(16_040)).toBe("16 km");
});

test("calls out at most three exposed sections, longest first", () => {
  const p = buildProfile(syntheticTrack(10_000, () => 2000));
  const slope = p.dist.map((d) => {
    const k = Math.floor(d / 1000);
    return d % 1000 < 100 + k * 30 ? 45 : 5;
  });
  const s = detectSegments(p, { lateralSlope: slope });
  expect(s.exposure.length).toBeGreaterThan(3);
  const cues = buildCues(p, s, "Ridge").filter((c) => c.kind === "exposure");
  expect(cues).toHaveLength(3);
  expect(Math.min(...cues.map((c) => c.at))).toBeGreaterThan(6000);
});
