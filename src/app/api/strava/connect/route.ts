import { newState, STRAVA_BASE, stravaConfig } from "../session";

/** Sends the athlete to Strava to allow Contourcast to read their activities. */
export async function GET(request: Request) {
  const config = stravaConfig();
  if (!config) return Response.redirect(new URL("/fly", request.url), 303);
  const authorize = new URL(`${STRAVA_BASE}/oauth/authorize`);
  authorize.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: new URL("/api/strava/callback", request.url).href,
    response_type: "code",
    approval_prompt: "auto",
    // Private activities too: they're the athlete's own, and only they will see the flyover.
    scope: "activity:read_all",
    state: await newState(),
  }).toString();
  return Response.redirect(authorize, 303);
}
