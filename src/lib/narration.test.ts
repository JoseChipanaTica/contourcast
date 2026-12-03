import { describe, expect, test } from "bun:test";
import { narrationFor, speakable } from "./narration";

describe("speakable", () => {
  test("spells out units and drops symbols", () => {
    expect(speakable("13 km at 12% avg · max 26%")).toBe("13 kilometres at 12 percent average, maximum 26 percent");
    expect(speakable("+1931 m of climbing")).toBe("1931 metres of climbing");
    expect(speakable("260 m beside 50° drop-offs")).toBe("260 metres beside 50 degrees drop-offs");
    expect(speakable("Trail Camp — tarn")).toBe("Trail Camp, tarn");
    expect(speakable("reached at km 16.6")).toBe("reached at kilometre 16.6");
  });

  test("keeps words that only look like units", () => {
    expect(speakable("Mirror Lake: water stop")).toBe("Mirror Lake: water stop");
    expect(speakable("Summit: 4411 m")).toBe("Summit: 4411 metres");
  });

  test("uses the singular for one", () => {
    expect(speakable("1 km to go")).toBe("1 kilometre to go");
  });
});

test("narration reads the headline, then the detail, as sentences", () => {
  expect(narrationFor({ text: "False summit ahead", detail: "Drops 50 m, then still 300 m to climb" })).toBe(
    "False summit ahead. Drops 50 metres, then still 300 metres to climb.",
  );
  expect(narrationFor({ text: "Summit: 4411 m!" })).toBe("Summit: 4411 metres!");
});
