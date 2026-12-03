import { isSameOrigin } from "../../guard";
import { accessToken, clearSession, STRAVA_BASE, stravaConfig } from "../session";

/** Forgets the connection here and revokes it at Strava. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Forbidden" }, { status: 403 });
  const config = stravaConfig();
  const token = config ? await accessToken(config) : null;
  if (token) await fetch(`${STRAVA_BASE}/oauth/deauthorize`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {});
  await clearSession();
  return Response.json({ connected: false });
}
