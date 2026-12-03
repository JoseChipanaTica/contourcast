import { describe, expect, test } from "bun:test";
import { activityToTrack, photosOf, summarize } from "./strava";

describe("activityToTrack", () => {
  test("turns streams into timed track points", () => {
    const t = activityToTrack(
      { name: "Morning Hike", start_date: "2026-07-18T11:30:00Z" },
      { latlng: { data: [[36.58, -118.24], [36.59, -118.25]] }, altitude: { data: [2541, 2560] }, time: { data: [0, 60] } },
    );
    expect(t.name).toBe("Morning Hike");
    expect(t.points).toEqual([
      { lng: -118.24, lat: 36.58, ele: 2541, time: Date.UTC(2026, 6, 18, 11, 30, 0) },
      { lng: -118.25, lat: 36.59, ele: 2560, time: Date.UTC(2026, 6, 18, 11, 31, 0) },
    ]);
  });

  test("works without altitude or times, and refuses an activity with no route", () => {
    const t = activityToTrack({ name: "x", start_date: "bad" }, { latlng: { data: [[1, 2], [1.1, 2.1]] } });
    expect(t.points[0]).toEqual({ lng: 2, lat: 1, ele: null });
    expect(() => activityToTrack({ name: "Treadmill", start_date: "2026-07-18T11:30:00Z" }, {})).toThrow(/no GPS route/);
  });
});

test("summarize keeps only activities with a route", () => {
  const list = summarize([
    { id: 1, name: "Hike", start_date: "2026-07-18T11:30:00Z", distance: 16550, total_elevation_gain: 1931, total_photo_count: 12, sport_type: "Hike", map: { summary_polyline: "abc" } },
    { id: 2, name: "Treadmill", start_date: "2026-07-17T11:30:00Z", distance: 5000, total_elevation_gain: 0, map: { summary_polyline: "" } },
  ]);
  expect(list).toEqual([{ id: 1, name: "Hike", date: "2026-07-18T11:30:00Z", distance: 16550, gain: 1931, photos: 12, sport: "Hike" }]);
});

test("photosOf takes the largest size, and the location and time when known", () => {
  expect(
    photosOf([
      { urls: { "100": "small.jpg", "1600": "big.jpg" }, created_at: "2026-07-18T14:15:00Z", location: [36.57, -118.25] },
      { urls: { "600": "only.jpg" } },
      { urls: {} },
    ]),
  ).toEqual([
    { url: "big.jpg", position: [-118.25, 36.57], time: Date.UTC(2026, 6, 18, 14, 15, 0) },
    { url: "only.jpg" },
  ]);
});
