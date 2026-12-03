// Turns a pasted Strava or AllTrails link into the shortest way to that track's file. Neither site
// lets another site fetch your track for you, so the file still comes through the browser: Strava has a
// direct GPX download for your own activities; AllTrails exports from the recording's own page.

export type TrackLink =
  | { service: "strava"; id: string; exportUrl: string; pageUrl: string }
  | { service: "alltrails"; pageUrl: string }
  /** A share link from the app ("strava.app.link/…"): the server follows it to the real page. */
  | { service: "short"; url: string };

/** Short-link hosts the server may follow to find the real activity page. */
export const SHORT_LINK_HOSTS = ["strava.app.link", "alltrails.page.link", "alltrails.io"];

export function parseTrackLink(input: string): TrackLink | null {
  const text = input.trim().match(/https?:\/\/\S+|(?:www\.)?(?:strava\.com|alltrails\.com|strava\.app\.link)\S*/i)?.[0];
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(/^https?:/i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  if (SHORT_LINK_HOSTS.includes(host)) return { service: "short", url: url.href };
  if (host === "strava.com") {
    const id = url.pathname.match(/^\/activities\/(\d+)/)?.[1];
    if (!id) return null;
    return { service: "strava", id, pageUrl: `https://www.strava.com/activities/${id}`, exportUrl: `https://www.strava.com/activities/${id}/export_gpx` };
  }
  if (host === "alltrails.com" || host.endsWith(".alltrails.com")) {
    // Recordings and trails both export from their own page.
    if (!/\/(explore\/)?(recording|trail|map)\//.test(url.pathname)) return null;
    return { service: "alltrails", pageUrl: `https://www.alltrails.com${url.pathname}` };
  }
  return null;
}
