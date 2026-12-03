import { describe, expect, test } from "bun:test";
import { parseTrackLink } from "./links";

describe("parseTrackLink", () => {
  test("a Strava activity gives its GPX download", () => {
    expect(parseTrackLink("https://www.strava.com/activities/12884471234?utm_source=share")).toEqual({
      service: "strava",
      id: "12884471234",
      pageUrl: "https://www.strava.com/activities/12884471234",
      exportUrl: "https://www.strava.com/activities/12884471234/export_gpx",
    });
  });

  test("finds the link inside shared text, with or without the scheme", () => {
    expect(parseTrackLink("Check out my hike! strava.com/activities/42")).toMatchObject({ service: "strava", id: "42" });
    expect(parseTrackLink("Morning Hike https://strava.app.link/AbCd123")).toEqual({ service: "short", url: "https://strava.app.link/AbCd123" });
  });

  test("an AllTrails recording or trail exports from its own page", () => {
    expect(parseTrackLink("https://www.alltrails.com/explore/recording/morning-hike-abc123?sh=x")).toEqual({
      service: "alltrails",
      pageUrl: "https://www.alltrails.com/explore/recording/morning-hike-abc123",
    });
    expect(parseTrackLink("https://www.alltrails.com/trail/us/california/mount-whitney-trail")).toMatchObject({ service: "alltrails" });
  });

  test("ignores anything else", () => {
    expect(parseTrackLink("")).toBeNull();
    expect(parseTrackLink("https://www.strava.com/athletes/123")).toBeNull();
    expect(parseTrackLink("https://example.com/activities/42")).toBeNull();
    expect(parseTrackLink("not a link")).toBeNull();
  });
});
