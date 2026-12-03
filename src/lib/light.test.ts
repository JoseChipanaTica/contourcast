import { expect, test } from "bun:test";
import { lightName, lookFor, PRESET_SUN } from "./light";

test("full daylight has no tint and full brightness", () => {
  const l = lookFor(PRESET_SUN.midday);
  expect(l.tintOpacity).toBe(0);
  expect(l.brightness).toBe(1);
  expect(l.shadeFrom).toBe(180);
});

test("night is dark and blue; sunrise is warm", () => {
  const night = lookFor(PRESET_SUN.night);
  expect(night.brightness).toBeLessThan(0.6);
  expect(night.tintOpacity).toBeGreaterThan(0.5);
  const dawn = lookFor(PRESET_SUN.sunrise);
  const [r, , b] = [1, 3, 5].map((i) => parseInt(dawn.tint.slice(i, i + 2), 16));
  expect(r).toBeGreaterThan(b);
});

test("values change smoothly with the sun", () => {
  const a = lookFor({ elevation: 4.9, azimuth: 90 });
  const b = lookFor({ elevation: 5.1, azimuth: 90 });
  expect(Math.abs(a.brightness - b.brightness)).toBeLessThan(0.01);
  expect(lookFor({ elevation: 80, azimuth: -90 }).shadeFrom).toBe(270);
});

test("light names", () => {
  expect([-20, -3, 5, 40].map(lightName)).toEqual(["Night", "Blue hour", "Golden light", "Daylight"]);
});
