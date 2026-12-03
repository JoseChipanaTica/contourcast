import { expect, test } from "bun:test";
import { CHORD_SECONDS, chordAt, DUCK_LEVEL, intensityAt, midiToHz, musicLevel, PROGRESSION } from "./music";
import { buildProfile } from "./profile";
import { syntheticTrack } from "./test-utils";

test("music pushes harder before a steep climb than on the flat", () => {
  const p = buildProfile(syntheticTrack(6000, (d) => (d < 3000 ? 500 : 500 + (d - 3000) * 0.15)));
  expect(intensityAt(p, 500)).toBeCloseTo(0.3, 1);
  expect(intensityAt(p, 3200)).toBeGreaterThan(0.9);
});

test("captions duck the music", () => {
  expect(musicLevel(1, true)).toBeCloseTo(musicLevel(1, false) * DUCK_LEVEL, 5);
  expect(musicLevel(0.3, false)).toBeLessThan(musicLevel(1, false));
});

test("the progression cycles every few bars", () => {
  expect(chordAt(0)).toBe(PROGRESSION[0]);
  expect(chordAt(CHORD_SECONDS * PROGRESSION.length + 1)).toBe(PROGRESSION[0]);
  expect(chordAt(CHORD_SECONDS + 0.1)).toBe(PROGRESSION[1]);
  expect(midiToHz(69)).toBe(440);
});
