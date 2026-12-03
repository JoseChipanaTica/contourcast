import { connection } from "next/server";
import { hasSession, stravaConfig } from "../session";

/** Whether the Connect button shows (the app has a Strava API app) and whether this browser is connected. */
export async function GET() {
  // Per request, never prerendered: whether Strava is set up is read from the environment at run time.
  await connection();
  return Response.json({ configured: Boolean(stravaConfig()), connected: Boolean(stravaConfig()) && (await hasSession()) });
}
