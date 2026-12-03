import { readFile } from "node:fs/promises";
import path from "node:path";
import { cacheLife } from "next/cache";
import { parseGpx } from "@/lib/gpx";
import { buildProfile } from "@/lib/profile";
import { detectSegments } from "@/lib/segments";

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
  return {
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
