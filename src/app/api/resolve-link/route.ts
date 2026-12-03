import { SHORT_LINK_HOSTS } from "@/lib/links";
import { clientIp, createRateLimiter, isSameOrigin } from "../guard";

// Follows an app share link ("strava.app.link/…") to the activity page it points at, so a link pasted
// from the Strava or AllTrails app can be turned into a GPX download. Only those hosts, a few hops.

const MAX_HOPS = 5;
const allow = createRateLimiter({ limit: 30, windowMs: 10 * 60_000 });

export async function GET(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden" }, { status: 403 });
  if (!allow(clientIp(request))) return Response.json({ error: "Too many requests" }, { status: 429 });
  let url: URL;
  try {
    url = new URL(new URL(request.url).searchParams.get("url") ?? "");
  } catch {
    return Response.json({ error: "Invalid link" }, { status: 400 });
  }
  if (url.protocol !== "https:" || !SHORT_LINK_HOSTS.includes(url.hostname)) return Response.json({ error: "Unsupported link" }, { status: 400 });

  try {
    for (let hop = 0; hop < MAX_HOPS; hop++) {
      const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(5000) });
      const next = res.headers.get("location");
      if (!next || res.status < 300 || res.status >= 400) break;
      url = new URL(next, url);
      // Stop as soon as it reaches a real page; never fetch anything else.
      if (!SHORT_LINK_HOSTS.includes(url.hostname)) break;
    }
  } catch {
    return Response.json({ error: "Couldn't open the link" }, { status: 502 });
  }
  return Response.json({ url: url.href });
}
