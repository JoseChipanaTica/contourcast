import type { MetadataRoute } from "next";

/**
 * Makes Contourcast installable. Installed on Android, it shows up in the share menu: a GPX (or photos)
 * shared from any app, or a Strava/AllTrails link shared from theirs, opens straight in the flyover
 * (`public/sw.js` receives the share).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Contourcast",
    short_name: "Contourcast",
    description: "Drop in a GPX track and get a narrated 3D flyover.",
    start_url: "/fly",
    scope: "/",
    display: "standalone",
    background_color: "#0a0d0b",
    theme_color: "#0a0d0b",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    share_target: {
      action: "/fly/share",
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        title: "title",
        text: "text",
        url: "url",
        files: [
          {
            name: "files",
            // Android often labels GPX as octet-stream, so the extensions matter as much as the types.
            accept: [".gpx", ".tcx", ".kml", ".fit", "application/gpx+xml", "application/vnd.google-earth.kml+xml", "application/octet-stream", "image/*"],
          },
        ],
      },
    },
  };
}
