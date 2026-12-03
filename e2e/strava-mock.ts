// A stand-in for Strava's OAuth and API, for the browser tests (`STRAVA_BASE_URL` points the app at it).
// One athlete, one activity with a route and a photo, one indoor activity without a route.
import { readFileSync } from "node:fs";

const port = Number(process.env.MOCK_PORT ?? 3199);
const photo = readFileSync(new URL("./fixtures/photo-gps.jpg", import.meta.url));
const start = Date.UTC(2026, 6, 18, 14, 0, 0);
// A short line north-east from Whitney Portal, every 50 m or so, climbing.
const latlng = Array.from({ length: 60 }, (_, i) => [36.5865 + i * 0.0004, -118.2401 - i * 0.0003]);

Bun.serve({
  port,
  fetch(req) {
    const url = new URL(req.url);
    const json = (body: unknown) => Response.json(body);
    switch (url.pathname) {
      case "/oauth/authorize": {
        const back = new URL(url.searchParams.get("redirect_uri")!);
        back.search = new URLSearchParams({ code: "mock-code", state: url.searchParams.get("state")!, scope: "read,activity:read_all" }).toString();
        return Response.redirect(back.href, 302);
      }
      case "/oauth/token":
        return json({ access_token: "mock-access", refresh_token: "mock-refresh", expires_at: Math.floor(Date.now() / 1000) + 21_600 });
      case "/oauth/deauthorize":
        return json({});
      case "/api/v3/athlete/activities":
        return json([
          { id: 101, name: "Portal Ridge Hike", start_date: new Date(start).toISOString(), distance: 3000, total_elevation_gain: 240, total_photo_count: 1, sport_type: "Hike", map: { summary_polyline: "x" } },
          { id: 102, name: "Treadmill", start_date: new Date(start).toISOString(), distance: 5000, total_elevation_gain: 0, sport_type: "Run", map: { summary_polyline: null } },
        ]);
      case "/api/v3/activities/101":
        return json({ id: 101, name: "Portal Ridge Hike", start_date: new Date(start).toISOString(), distance: 3000, total_elevation_gain: 240 });
      case "/api/v3/activities/101/streams":
        return json({ latlng: { data: latlng }, altitude: { data: latlng.map((_, i) => 2541 + i * 4) }, time: { data: latlng.map((_, i) => i * 60) } });
      case "/api/v3/activities/101/photos":
        return json([{ unique_id: "p1", urls: { "1600": `http://localhost:${port}/photo.jpg` }, created_at: new Date(start + 20 * 60_000).toISOString(), location: latlng[20] }]);
      case "/photo.jpg":
        return new Response(photo, { headers: { "content-type": "image/jpeg" } });
      default:
        return new Response("not found", { status: 404 });
    }
  },
});
console.log(`strava mock on ${port}`);
