import { isSameOrigin } from "../../guard";
import { hasSession, STRAVA_BASE, stravaConfig } from "../session";

// Strava's photo files, passed through so the flyover can draw them into recordings (a picture from
// another site would block the canvas from being recorded). Only Strava's photo hosts, only when connected.

const MAX_BYTES = 15 * 1024 * 1024;
const allowedHost = (host: string) =>
  host.endsWith(".cloudfront.net") || host === "strava.com" || host.endsWith(".strava.com") || host === new URL(STRAVA_BASE).host;

export async function GET(request: Request) {
  if (!stravaConfig() || !(await hasSession())) return Response.json({ error: "Not connected" }, { status: 401 });
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden" }, { status: 403 });
  let url: URL;
  try {
    url = new URL(new URL(request.url).searchParams.get("url") ?? "");
  } catch {
    return Response.json({ error: "Invalid photo" }, { status: 400 });
  }
  if ((url.protocol !== "https:" && url.origin !== new URL(STRAVA_BASE).origin) || !allowedHost(url.host)) return Response.json({ error: "Not a Strava photo" }, { status: 400 });
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
  const type = res?.headers.get("content-type") ?? "";
  if (!res?.ok || !type.startsWith("image/") || Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) {
    return Response.json({ error: "Couldn't get the photo" }, { status: 502 });
  }
  return new Response(res.body, { headers: { "content-type": type, "cache-control": "private, max-age=3600" } });
}
