import { checkState, saveSession, stravaConfig, tokenRequest } from "../session";

/** Strava sends the athlete back here with a one-time code; trade it for their tokens. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const back = (status: string) => Response.redirect(new URL(`/fly?strava=${status}`, request.url), 303);
  const config = stravaConfig();
  const code = url.searchParams.get("code");
  if (!config || !code || !(await checkState(url.searchParams.get("state")))) return back("denied");
  if (!url.searchParams.get("scope")?.includes("activity:read")) return back("denied");
  const session = await tokenRequest(config, { code, grant_type: "authorization_code" });
  if (!session) return back("failed");
  await saveSession(session, config);
  return back("connected");
}
