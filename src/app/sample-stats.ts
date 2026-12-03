import { readFile } from "node:fs/promises";
import path from "node:path";
import { cacheLife } from "next/cache";
import { parseGpx } from "@/lib/gpx";
import { buildProfile, eleAt } from "@/lib/profile";
import { detectSegments } from "@/lib/segments";

/** Points kept for the hero's elevation line. */
const HERO_SAMPLES = 240;
/** The sample GPX doesn't name its ends. */
const SAMPLE_ENDS = { start: "Whitney Portal", end: "Mount Whitney" };

type Written = Record<string, { text: string; detail?: string }>;

async function readCaptions(): Promise<Written> {
  const json = await readFile(path.join(process.cwd(), "public/samples/mount-whitney.captions.json"), "utf8");
  return JSON.parse(json).captions;
}

const words = (w: Written[string] | undefined, fallback: string) => ({ text: w?.text ?? fallback, detail: w?.detail ?? "" });

/** Numbers for the landing page, computed from the bundled sample with the real analysis code. */
export async function getSampleStats() {
  "use cache";
  cacheLife("max");
  const xml = await readFile(path.join(process.cwd(), "public/samples/mount-whitney.gpx"), "utf8");
  const gpx = parseGpx(xml);
  const profile = buildProfile(gpx.points);
  const seg = detectSegments(profile, { waypoints: gpx.waypoints, lateralSlope: null });
  const biggest = [...seg.climbs].sort((a, b) => b.gain - a.gain)[0];
  const lastWater = seg.water.at(-1);
  const written = await readCaptions();
  const falseSummit = seg.falseSummits[0];
  // The hero's elevation line: the profile thinned to a few hundred points, with the stops and the two
  // moments it calls out, worded the way Claude captioned them for the demo.
  const step = Math.max(1, Math.floor(profile.ele.length / HERO_SAMPLES));
  const hero = {
    total: profile.total,
    minEle: profile.minEle,
    maxEle: profile.maxEle,
    line: profile.dist.filter((_, i) => i % step === 0 || i === profile.dist.length - 1).map((d) => [d, Math.round(eleAt(profile, d))] as const),
    stops: [
      { at: 0, name: SAMPLE_ENDS.start, ele: profile.ele[0] },
      // The last water stop gets a callout of its own instead of a label.
      ...seg.water.slice(0, -1).map((w) => ({ at: w.at, name: w.name.split(" — ")[0], ele: eleAt(profile, w.at) })),
      { at: seg.summit.at, name: SAMPLE_ENDS.end, ele: seg.summit.ele },
    ],
    callouts: [
      lastWater && { at: lastWater.at, ele: eleAt(profile, lastWater.at), kind: "water" as const, ...words(written[lastWater.id], `Last water for ${(lastWater.gapAfter / 1000).toFixed(1)} km`) },
      falseSummit && { at: falseSummit.at, ele: falseSummit.ele, kind: "false-summit" as const, ...words(written[falseSummit.id], "False summit") },
    ].filter((c) => !!c),
  };
  return {
    hero,
    points: gpx.points.length,
    samples: profile.dist.length,
    totalKm: profile.total / 1000,
    gain: profile.gain,
    maxEle: profile.maxEle,
    climb: biggest && { gain: biggest.gain, km: (biggest.end - biggest.start) / 1000, avg: biggest.avgGrade, max: biggest.maxGrade },
    falseSummit: seg.falseSummits[0] && { dip: seg.falseSummits[0].dip, remaining: seg.falseSummits[0].remainingGain, atKm: seg.falseSummits[0].at / 1000 },
    lastWater: lastWater && { name: lastWater.name, gapKm: lastWater.gapAfter / 1000 },
  };
}
