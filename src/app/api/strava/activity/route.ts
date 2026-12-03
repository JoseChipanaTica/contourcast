import { connection } from "next/server";
import { activityToTrack, photosOf, type RawActivity, type RawPhoto, type RawStreams } from "@/lib/strava";
import { clientIp, createRateLimiter, isSameOrigin } from "../../guard";
import { accessToken, clearSession, stravaConfig, stravaGet } from "../session";

const allow = createRateLimiter({ limit: 30, windowMs: 15 * 60_000 });

/** One activity as a track (GPS, elevation and times) plus its photos. `?id=` */
export async function GET(request: Request) {
  // Per request, never prerendered: whether Strava is set up is read from the environment at run time.
  await connection();
  const config = stravaConfig();
  if (!config) return Response.json({ error: "Strava isn't set up" }, { status: 404 });
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden" }, { status: 403 });
  if (!allow(clientIp(request))) return Response.json({ error: "Too many requests" }, { status: 429 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^\d{1,20}$/.test(id)) return Response.json({ error: "Invalid activity" }, { status: 400 });
  const token = await accessToken(config);
  if (!token) return Response.json({ error: "Not connected" }, { status: 401 });
  try {
    const [activity, streams, photos] = await Promise.all([
      stravaGet<RawActivity>(token, `/activities/${id}`),
      stravaGet<RawStreams>(token, `/activities/${id}/streams?keys=latlng,altitude,time&key_by_type=true`),
      stravaGet<RawPhoto[]>(token, `/activities/${id}/photos?size=1600&photo_sources=true`).catch(() => [] as RawPhoto[]),
    ]);
    return Response.json({ track: activityToTrack(activity, streams), photos: photosOf(photos) });
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 401) await clearSession();
    const message = e instanceof Error && !status ? e.message : "Strava didn't answer";
    return Response.json({ error: message }, { status: status === 401 ? 401 : status ? 502 : 422 });
  }
}
