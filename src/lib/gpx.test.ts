import { describe, expect, test } from "bun:test";
import { parseGpx } from "./gpx";

const SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>Ridge &amp; Back</name></metadata>
  <wpt lat="45.01" lon="7.01"><name>Spring</name><type>water</type></wpt>
  <wpt lon="7.02" lat="45.02"><name>Hut</name></wpt>
  <wpt lat="45.03" lon="7.03"><name>Rifugio</name><sym>Drinking Water</sym></wpt>
  <trk><name>Track name</name><trkseg>
    <trkpt lat="45.0" lon="7.0"><ele>1000.5</ele><time>2026-07-18T04:30:00Z</time></trkpt>
    <trkpt lon="7.001" lat="45.001"><ele>1010</ele></trkpt>
    <trkpt lat="45.002" lon="7.002"/>
  </trkseg><trkseg>
    <trkpt lat='45.003' lon='7.003'><ele>1030</ele></trkpt>
  </trkseg></trk>
</gpx>`;

describe("parseGpx", () => {
  test("reads track points across segments in order, any attribute order/quote style", () => {
    const gpx = parseGpx(SAMPLE);
    expect(gpx.points.map((p) => [p.lng, p.lat])).toEqual([
      [7.0, 45.0],
      [7.001, 45.001],
      [7.002, 45.002],
      [7.003, 45.003],
    ]);
  });

  test("keeps elevation and time, null when missing", () => {
    const gpx = parseGpx(SAMPLE);
    expect(gpx.points.map((p) => p.ele)).toEqual([1000.5, 1010, null, 1030]);
    expect(gpx.points[0].time).toBe(Date.parse("2026-07-18T04:30:00Z"));
    expect(gpx.points[1].time).toBeUndefined();
  });

  test("prefers metadata name and decodes entities", () => {
    expect(parseGpx(SAMPLE).name).toBe("Ridge & Back");
  });

  test("classifies water waypoints by type, sym or name", () => {
    const kinds = parseGpx(SAMPLE).waypoints.map((w) => [w.name, w.kind]);
    expect(kinds).toEqual([
      ["Spring", "water"],
      ["Hut", "other"],
      ["Rifugio", "water"],
    ]);
  });

  test("falls back to route points when there is no track", () => {
    const gpx = parseGpx(
      `<gpx><rte><rtept lat="1" lon="2"><ele>5</ele></rtept><rtept lat="1.1" lon="2.1"/></rte></gpx>`,
    );
    expect(gpx.points).toHaveLength(2);
    expect(gpx.points[0]).toMatchObject({ lng: 2, lat: 1, ele: 5 });
  });

  test("throws a readable error for non-GPX input", () => {
    expect(() => parseGpx("hello")).toThrow(/GPX/);
  });
});
