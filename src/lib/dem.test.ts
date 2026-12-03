import { expect, test } from "bun:test";
import { decodeTerrarium, tileCoords } from "./dem";

test("decodes Terrarium RGB to metres", () => {
  expect(decodeTerrarium(128, 0, 0)).toBe(0);
  expect(decodeTerrarium(145, 69, 128)).toBeCloseTo(4421.5, 1);
});

test("tile coordinates match the slippy-map scheme", () => {
  const { x, y } = tileCoords([0, 0], 1);
  expect(x).toBeCloseTo(1, 9);
  expect(y).toBeCloseTo(1, 9);
  const whitney = tileCoords([-118.2923, 36.5785], 14);
  expect(Math.floor(whitney.x)).toBe(2808);
  expect(Math.floor(whitney.y)).toBe(6401);
});
