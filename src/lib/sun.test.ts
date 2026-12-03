import { expect, test } from "bun:test";
import { sunPosition } from "./sun";

test("overhead at the equator at noon on the March equinox", () => {
  const s = sunPosition(Date.UTC(2026, 2, 20, 12, 7), 0, 0);
  expect(s.elevation).toBeGreaterThan(87);
});

test("London at midsummer noon is about 62° up, due south", () => {
  const s = sunPosition(Date.UTC(2026, 5, 21, 12, 2), 51.5, 0);
  expect(s.elevation).toBeCloseTo(62, 0);
  expect(Math.abs(s.azimuth - 180)).toBeLessThan(3);
});

test("Mount Whitney: just risen in the east at 06:00 PDT, below the horizon at midnight", () => {
  const dawn = sunPosition(Date.UTC(2026, 6, 18, 13, 0), 36.58, -118.29);
  expect(dawn.elevation).toBeGreaterThan(0);
  expect(dawn.elevation).toBeLessThan(15);
  expect(dawn.azimuth).toBeGreaterThan(55);
  expect(dawn.azimuth).toBeLessThan(80);
  expect(sunPosition(Date.UTC(2026, 6, 18, 7, 0), 36.58, -118.29).elevation).toBeLessThan(-20);
});
