import { connection } from "next/server";
import { summarize, type RawActivity } from "@/lib/strava";
import { clientIp, createRateLimiter, isSameOrigin } from "../../guard";
import { accessToken, clearSession, stravaConfig, stravaGet } from "../session";

/** Strava allows an app 200 requests per 15 minutes in total; keep one person to a fair share. */
const allow = createRateLimiter({ limit: 30, windowMs: 15 * 60_000 });

/** The athlete's recent activities that have a route. */
export async function GET(request: Request) {
  // Per request, never prerendered: whether Strava is set up is read from the environment at run time.
  await connection();
  const config = stravaConfig();
  if (!config) return Response.json({ error: "Strava isn't set up" }, { status: 404 });
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden" }, { status: 403 });
  if (!allow(clientIp(request))) return Response.json({ error: "Too many requests" }, { status: 429 });
  const token = await accessToken(config);
  if (!token) return Response.json({ error: "Not connected" }, { status: 401 });
  try {
    return Response.json({ activities: summarize(await stravaGet<RawActivity[]>(token, "/athlete/activities?per_page=30")) });
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 401) await clearSession();
    return Response.json({ error: "Strava didn't answer" }, { status: status === 401 ? 401 : 502 });
  }
}
