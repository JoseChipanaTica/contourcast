import { describe, expect, test } from "bun:test";
import { cameraZone, exifClock, exifTime, photoTitle, placePhoto, placePhotos } from "./photos";
import type { LngLat, Place, Profile } from "./types";

// A straight 2 km track heading north, one sample every 500 m, walked at 1 m/s from 08:00 UTC.
const START = Date.UTC(2024, 6, 14, 8, 0, 0);
const coords: LngLat[] = [0, 1, 2, 3, 4].map((i) => [-118.25, 36.5 + (i * 500) / 110_540]);
const profile: Profile = {
  dist: [0, 500, 1000, 1500, 2000],
  ele: [2500, 2550, 2600, 2650, 2700],
  coords,
  step: 500,
  total: 2000,
  gain: 200,
  loss: 0,
  minEle: 2500,
  maxEle: 2700,
  hasElevation: true,
  time: [0, 1, 2, 3, 4].map((i) => START + i * 500_000),
};

describe("placePhoto", () => {
  test("uses the GPS tag when it's on the route", () => {
    expect(placePhoto(profile, { position: coords[2] })).toEqual({ at: 1000, by: "gps" });
  });

  test("falls back to the time when the GPS tag is far away", () => {
    const far: LngLat = [-118.2, 36.5];
    expect(placePhoto(profile, { position: far, time: START + 1_400_000 })).toEqual({ at: 1500, by: "time" });
  });

  test("matches the time to the first sample at or after it", () => {
    expect(placePhoto(profile, { time: START })).toEqual({ at: 0, by: "time" });
    expect(placePhoto(profile, { time: START + 600_000 })).toEqual({ at: 1000, by: "time" });
  });

  test("keeps photos a little before the start or after the finish", () => {
    expect(placePhoto(profile, { time: START - 10 * 60_000 })?.at).toBe(0);
    expect(placePhoto(profile, { time: START + 2_000_000 + 10 * 60_000 })?.at).toBe(2000);
  });

  test("gives up on photos from another day, or with nothing to go on", () => {
    expect(placePhoto(profile, { time: START + 86_400_000 })).toBeNull();
    expect(placePhoto(profile, {})).toBeNull();
    expect(placePhoto({ ...profile, time: undefined }, { time: START })).toBeNull();
  });
});

const HOUR = 3_600_000;

describe("camera time zone", () => {
  // The camera showed 10:00 at 08:00 UTC (UTC+2), and nothing says so.
  const clockAt = (t: number) => t + 2 * HOUR;

  test("is the offset that puts the photos on the hike", () => {
    const clocks = [START + 300_000, START + 1_000_000, START + 1_900_000].map(clockAt);
    expect(cameraZone(profile, clocks)).toBe(2 * HOUR);
  });

  test("is null when no zone fits, or the track has no times", () => {
    expect(cameraZone(profile, [clockAt(START + 3 * 86_400_000)])).toBeNull();
    expect(cameraZone({ ...profile, time: undefined }, [clockAt(START)])).toBeNull();
    expect(cameraZone(profile, [])).toBeNull();
  });

  test("placePhotos zones the clocks together, whatever this browser's zone is", () => {
    const placed = placePhotos(profile, [{ clock: clockAt(START + 600_000) }, { clock: clockAt(START + 1_900_000) }, { position: coords[1] }]);
    expect(placed).toEqual([
      { at: 1000, by: "time" },
      { at: 2000, by: "time" },
      { at: 500, by: "gps" },
    ]);
  });

  test("an exact time wins over the camera's clock", () => {
    expect(placePhotos(profile, [{ time: START, clock: clockAt(START + 1_900_000) }])).toEqual([{ at: 0, by: "time" }]);
  });
});

describe("exifTime", () => {
  test("is exact with the offset tag", () => {
    expect(exifTime("2024:07:14 01:00:00", "-07:00")).toEqual({ time: START });
    expect(exifTime("2024:07:14 10:00:00", "+0200")).toEqual({ time: START });
  });

  test("keeps the bare clock without one, read as UTC until the zone is known", () => {
    expect(exifTime("2024:07:14 08:00:00")).toEqual({ clock: START });
    expect(exifTime("2024:07:14 08:00:00", "bogus")).toEqual({ clock: START });
  });

  test("rejects anything else", () => {
    expect(exifTime(undefined)).toBeNull();
    expect(exifTime("yesterday")).toBeNull();
  });

  test("exifClock shows the camera's hours and minutes", () => {
    expect(exifClock("2024:07:14 09:42:10")).toBe("09:42");
    expect(exifClock(undefined)).toBeUndefined();
  });
});

test("photoTitle names the nearest place, else the distance", () => {
  const places: Place[] = [
    { name: "Lone Pine Lake", kind: "lake", lng: 0, lat: 0, at: 4600, offset: 80 },
    { name: "Outpost Camp", kind: "hut", lng: 0, lat: 0, at: 6040, offset: 20 },
  ];
  expect(photoTitle(4800, places)).toBe("Near Lone Pine Lake");
  expect(photoTitle(5900, places)).toBe("Near Outpost Camp");
  expect(photoTitle(5300, places)).toBe("At 5.3 km");
  expect(photoTitle(4800, places, "es")).toBe("Cerca de Lone Pine Lake");
  expect(photoTitle(5300, places, "ja")).toBe("5.3 km地点");
});
