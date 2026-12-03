// Contourcast's service worker. Its one job is the Android share target: a track or photos shared to
// Contourcast arrive here as a POST. They're kept in a cache on the device (never uploaded) and the
// flyover opens to pick them up. A shared link (Strava and AllTrails share links, not files) is passed on
// in the URL. Everything else goes to the network as usual.

const SHARE_CACHE = "cc-share";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "POST" || url.pathname !== "/fly/share") return;
  event.respondWith(receiveShare(event.request));
});

async function receiveShare(request) {
  const form = await request.formData();
  const files = form.getAll("files").filter((f) => typeof f === "object" && f.size > 0);
  const text = ["title", "text", "url"].map((k) => form.get(k)).filter((v) => typeof v === "string" && v).join(" ");

  const cache = await caches.open(SHARE_CACHE);
  for (const key of await cache.keys()) await cache.delete(key);
  await Promise.all(
    files.map((f, i) =>
      cache.put(`/fly/share/${i}`, new Response(f, { headers: { "content-type": f.type || "application/octet-stream", "x-file-name": encodeURIComponent(f.name) } })),
    ),
  );

  const params = new URLSearchParams();
  if (files.length) params.set("shared", String(files.length));
  if (text) params.set("link", text.slice(0, 500));
  return Response.redirect(`/fly?${params}`, 303);
}
