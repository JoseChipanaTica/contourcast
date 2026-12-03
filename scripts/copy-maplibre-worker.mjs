// MapLibre v6 finds its worker next to its own module URL, which a bundled chunk breaks.
// Serve the worker from /public instead; Stage.tsx points setWorkerUrl at it.
import { copyFileSync, mkdirSync } from "node:fs";

mkdirSync("public/vendor", { recursive: true });
copyFileSync("node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", "public/vendor/maplibre-gl-worker.mjs");
