import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { buildCues } from "./captions";
import { parseGpx } from "./gpx";
import { buildProfile } from "./profile";
import { detectSegments } from "./segments";
import { decodeShare, encodeShare, shareFragment } from "./share";

const gpx = parseGpx(readFileSync(new URL("../../public/samples/mount-whitney.gpx", import.meta.url), "utf8"));
const profile = buildProfile(gpx.points);
const segments = detectSegments(profile, { waypoints: gpx.waypoints });
const cues = [
  ...buildCues(profile, segments, "Mount Whitney Trail"),
  { id: "note-1", kind: "note" as const, at: 9700, text: "Lunch by the tarn", facts: {} },
  { id: "spoken", kind: "summit" as const, at: 16500, text: "Top", narration: "You made it to the top.", facts: {} },
];
const water = gpx.waypoints.filter((w) => w.kind === "water");

test("a shared flyover round-trips: track to within a metre, captions as shown, water, timestamps", async () => {
  const frag = await encodeShare("Mount Whitney Trail", profile, cues, water);
  const s = await decodeShare(frag);
  expect(s.name).toBe("Mount Whitney Trail");
  const q = s.profile;
  expect(q.coords).toHaveLength(profile.coords.length);
  const i = 400;
  expect(q.coords[i][0]).toBeCloseTo(profile.coords[i][0], 4);
  expect(q.coords[i][1]).toBeCloseTo(profile.coords[i][1], 4);
  expect(Math.abs(q.ele[i] - profile.ele[i])).toBeLessThanOrEqual(0.05);
  expect(Math.abs(q.time![i] - profile.time![i])).toBeLessThanOrEqual(500);
  expect(s.cues.map((c) => c.text)).toEqual(cues.map((c) => c.text));
  expect(s.cues.find((c) => c.id === "note-1")).toMatchObject({ kind: "note", at: 9700 });
  expect(s.cues.find((c) => c.id === "note-1")?.detail).toBeUndefined();
  expect(s.cues.find((c) => c.id === "spoken")?.narration).toBe("You made it to the top.");
  expect(s.water.map((w) => w.name)).toEqual(water.map((w) => w.name));

  // Same length, distances and climbing as the sharer saw, so captions land in the same places.
  expect(q.total).toBeCloseTo(profile.total, 0);
  expect(q.dist[i]).toBe(profile.dist[i]);
  expect(Math.abs(q.gain - profile.gain)).toBeLessThan(2);
});

test("the Mount Whitney link is short enough to paste anywhere", async () => {
  const frag = await encodeShare("Mount Whitney Trail", profile, cues, water);
  expect(frag).toMatch(/^[A-Za-z0-9_-]+$/);
  expect(frag.length).toBeLessThan(8000);
});

test("bad links explain themselves", async () => {
  await expect(decodeShare("not-a-real-link")).rejects.toThrow(/damaged/);
  expect(shareFragment("#t=abc_-9")).toBe("abc_-9");
  expect(shareFragment("#something")).toBeNull();
});
