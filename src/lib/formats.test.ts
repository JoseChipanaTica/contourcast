import { describe, expect, test } from "bun:test";
import { FitBaseType, FitEncoder } from "fit-file-parser/encoder";
import { detectFormat, parseKml, parseTcx, parseTrackFile } from "./formats";

const bytes = (s: string) => new TextEncoder().encode(s);
const buffer = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

const TCX = `<?xml version="1.0"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
  <Courses><Course><Name>Col Loop</Name><Track>
    <Trackpoint><Time>2026-07-01T06:00:00Z</Time><Position><LatitudeDegrees>45.0</LatitudeDegrees><LongitudeDegrees>7.0</LongitudeDegrees></Position><AltitudeMeters>1000</AltitudeMeters></Trackpoint>
    <Trackpoint><Time>2026-07-01T06:01:00Z</Time></Trackpoint>
    <Trackpoint><Time>2026-07-01T06:02:00Z</Time><Position><LatitudeDegrees>45.001</LatitudeDegrees><LongitudeDegrees>7.0</LongitudeDegrees></Position><AltitudeMeters>1010</AltitudeMeters></Trackpoint>
  </Track>
  <CoursePoint><Name>Fontaine</Name><Position><LatitudeDegrees>45.0005</LatitudeDegrees><LongitudeDegrees>7.0</LongitudeDegrees></Position><PointType>Water</PointType></CoursePoint>
  </Course></Courses>
</TrainingCenterDatabase>`;

const KML = `<?xml version="1.0"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><name>Lake walk</name>
  <Placemark><name>Spring</name><Point><coordinates>7.0005,45.0005,0</coordinates></Point></Placemark>
  <Placemark><name>Short</name><LineString><coordinates>7,45 7,45.0001</coordinates></LineString></Placemark>
  <Placemark><name>Track</name><gx:Track>
    <when>2026-07-01T06:00:00Z</when><when>2026-07-01T06:05:00Z</when><when>2026-07-01T06:10:00Z</when>
    <gx:coord>7.0 45.0 1000</gx:coord><gx:coord>7.0 45.001 1010</gx:coord><gx:coord>7.0 45.002 1020</gx:coord>
  </gx:Track></Placemark>
</Document></kml>`;

describe("TCX", () => {
  test("reads positions, elevation and time, skipping points without GPS, and water course points", () => {
    const t = parseTcx(TCX);
    expect(t.name).toBe("Col Loop");
    expect(t.points).toHaveLength(2);
    expect(t.points[1]).toMatchObject({ lng: 7, lat: 45.001, ele: 1010, time: Date.parse("2026-07-01T06:02:00Z") });
    expect(t.waypoints).toEqual([{ lng: 7, lat: 45.0005, name: "Fontaine", kind: "water" }]);
  });
});

describe("KML", () => {
  test("takes the longest line or gx:Track, with times, and named points as waypoints", () => {
    const k = parseKml(KML);
    expect(k.name).toBe("Lake walk");
    expect(k.points).toHaveLength(3);
    expect(k.points[2]).toMatchObject({ lng: 7, lat: 45.002, ele: 1020, time: Date.parse("2026-07-01T06:10:00Z") });
    expect(k.waypoints[0]).toMatchObject({ name: "Spring", kind: "water" });
  });

  test("a plain LineString without altitude still works", () => {
    const k = parseKml(`<kml><Placemark><LineString><coordinates>7,45 7,45.001 7,45.002</coordinates></LineString></Placemark></kml>`);
    expect(k.points.map((p) => p.ele)).toEqual([null, null, null]);
  });
});

describe("FIT", () => {
  function fitFile(points: { lat: number; lng: number; ele: number; t: Date }[]) {
    const semi = (deg: number) => Math.round((deg * 2 ** 31) / 180);
    const enc = new FitEncoder();
    for (const p of points) {
      enc.writeMessage(20, [
        { number: 253, size: 4, baseType: FitBaseType.Uint32, value: FitEncoder.toFitTimestamp(p.t) },
        { number: 0, size: 4, baseType: FitBaseType.Sint32, value: semi(p.lat) },
        { number: 1, size: 4, baseType: FitBaseType.Sint32, value: semi(p.lng) },
        { number: 2, size: 2, baseType: FitBaseType.Uint16, value: Math.round((p.ele + 500) * 5) },
      ]);
    }
    return enc.close();
  }

  test("decodes record messages into a timed track", async () => {
    const start = Date.UTC(2026, 6, 1, 6);
    const file = fitFile([0, 1, 2].map((i) => ({ lat: 45 + i * 0.001, lng: 7, ele: 1000 + i * 10, t: new Date(start + i * 60_000) })));
    expect(detectFormat("ride", file)).toBe("fit");
    const t = await parseTrackFile("activity.fit", buffer(file));
    expect(t.points).toHaveLength(3);
    expect(t.points[2].lat).toBeCloseTo(45.002, 5);
    expect(t.points[2].lng).toBeCloseTo(7, 5);
    expect(t.points[2].ele).toBeCloseTo(1020, 0);
    expect(t.points[2].time).toBe(start + 120_000);
  });
});

test("routes by extension or content, and explains unknown files", async () => {
  expect(detectFormat("x.TCX", bytes(""))).toBe("tcx");
  expect(detectFormat("noext", bytes(KML))).toBe("kml");
  expect((await parseTrackFile("route.tcx", buffer(bytes(TCX)))).points).toHaveLength(2);
  await expect(parseTrackFile("notes.txt", buffer(bytes("hello")))).rejects.toThrow(/GPX, TCX, KML or FIT/);
});
