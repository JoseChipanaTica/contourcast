@AGENTS.md

# Contourcast

Drop in a GPX track → narrated 3D flyover. Brief: `IDEA.md`. Build order: `PLAN.md`.

**North star:** the camera dives into terrain, flies the glowing route, captions pop at the right
moments, and the elevation profile fills in sync. When choosing between two things, pick the one
that makes that moment better.

## Commands

- `bun dev` — dev server on :3000
- `bun test` — unit tests (analysis core in `src/lib/**/*.test.ts`)
- `bun run test:e2e` — Playwright browser tests in `e2e/*.e2e.ts` (needs `bun run build`; CI runs them)
- The sample (`/fly?sample`) flies with `public/samples/mount-whitney.captions.json` (Claude captions +
  narration written once, no Claude call per visitor). Regenerate it after
  changing the analysis or the caption prompt.
- `bun run lint` / `bun run typecheck` — lint and typecheck (`next typegen` first, so it works on a clean clone)
- `bun run build` — production build

## Architecture

- `src/lib/` — pure, framework-free TypeScript. GPX parsing, resampling, segment detection,
  template captions, camera math. No DOM/MapLibre imports here so `bun test` can run it.
- Routes: `/` is the landing page, `/fly` is the app. Old `/?sample` links redirect client-side.
- The landing page is for hikers, not developers: one sentence, the result playing on a phone
  (`landing/Hero.tsx`, `public/media/flyover-reel.mp4`, a 9:16 recording from the app, muted until asked),
  three steps, what you get, an FAQ. Re-record the reel and stills in `public/media/` when the look changes.
- `src/components/` — client components. `Stage.tsx` owns the MapLibre map and the animation
  loop; it is loaded with `next/dynamic({ ssr: false })` from a client component.
- Theme: tokens in `globals.css`, dark-first with a light mode, on the landing page and /fly alike
  (`ThemeToggle`, saved as `cc-theme`). `.glass` overlays follow it; text drawn straight on the map stays
  white. `.screen` (code blocks) stays dark. Recordings keep the dark caption style.
- `src/app/api/captions/route.ts` — the only server code. Sends compact segment stats (never the
  raw track) to Claude and returns structured captions. Must degrade gracefully with no key.
- Data flow: GPX text → `parseGpx` → `buildProfile` (20 m resample, smoothed) → `detectSegments`
  → `templateCaptions` (instant) → `/api/captions` (upgrades text in place by cue id).
- Slow lookups upgrade in place and never block the flyover. With no water in the GPX,
  `withOsmWater` (`src/lib/osm.ts`, Overpass bbox query) can take ~35 s on the public server; it
  rebuilds the cues, keeps Claude text whose facts still match (`cueKey`), and asks Claude only
  about the new cues. `Stage` re-finds its next cue by distance when the list changes.
- Phase 3 pure modules: `effort.ts` (Tobler moving time, Naismith, effort-km, difficulty, real elapsed
  time from GPX timestamps), `sun.ts` (NOAA sun position), `light.ts` (sun → sky/tint/hillshade look),
  camera styles in `camera.ts` (`AnalyzedTrack.cameras` holds a rig + altitude plan per style).
  One Overpass query (`fetchOsm`) returns water and named places; `withOsm` upgrades the track.
- User caption edits live in `App` as overrides + notes on top of the generated cues, so Claude or
  OSM upgrades never overwrite them; notes (`kind: "note"`) are never sent to Claude.
- Phase 4: `formats.ts` turns TCX, KML and FIT (via `fit-file-parser`, MIT) into the same `ParsedGpx`;
  `analyzeTrack(parsed)` / `analyzeProfile(profile)` are the entry points. `share.ts` puts the measured
  profile + shown captions in the URL fragment (`/fly#t=…`); it ships the profile itself because
  re-measuring 20 m samples cuts switchback corners and shifts every caption. Music is generated with
  Web Audio (`lib/music.ts` plan, `components/music.ts` engine) and mixed into recordings.
- Don't add `@garmin/fitsdk`: its license limits use to internal business purposes.
- Narration: Claude returns a `narration` line per cue with the captions; `/api/narration` voices it
  through AI Gateway (`ai` SDK `generateSpeech`, ElevenLabs Flash v2.5, MP3) and the CDN caches each
  line by URL. Auth: `AI_GATEWAY_API_KEY`, else the Vercel OIDC token. Music and narration share one
  `AudioBus` (Web Audio) that also feeds the recorder. If the route fails, `Narrator` falls back to the
  Web Speech API, which recordings can't capture. Edited captions drop Claude's narration.
- Languages (`lib/languages.ts`): captions and narration in 8 languages, picked in the rail's narration panel
  (default: the browser's language, saved as `cc-lang`). `/api/captions` gets `language` and Claude writes all
  three lines in it; `/api/narration?lang=` tells the voice. Changing it re-asks Claude for the whole track;
  shared links keep their captions. Template captions and the UI stay English; the caption kind label follows.
- Photos: `lib/photos.ts` places them (GPS within 300 m of the track, else EXIF time against the track's times — with
  no zone tag, `cameraZone` picks the offset that fits the batch to the hike, never the browser's zone —
  else the camera's position); `components/photos.ts` reads EXIF with `exifr` (HEIC outside Safari decodes with `heic-to`, LGPL, loaded on demand) and keeps a scaled copy as an object
  URL (never uploaded). They're `kind: "photo"` cues kept with the notes, so never sent to Claude or narrated;
  `PhotoPrint` shows only the picture in its own slot (photos have their own queue, beside the captions),
  `.photo-pin` markers mark them on the map, and recordings draw both.
- Caption timing: nothing is dropped. The camera holds just short of the next caption/photo until the current one
  has been read (`speaking`) or shown its minimum time, and slows to `NARRATION_SLOWDOWN` while a line plays, so
  narration stays with its place.
  Share links carry them as text notes.
- Import (`ImportScreen.tsx`): a track file or a pasted Strava/AllTrails link (`lib/links.ts` turns it into the
  site's own GPX download; `/api/resolve-link` follows app share links like strava.app.link), optional photos,
  then "Fly it". Neither site lets us fetch the track for the user, so the file still comes through the browser.
- Strava (option A): `api/strava/*` routes do OAuth and keep the tokens in an AES-GCM-sealed HttpOnly cookie
  (`session.ts`, no database); `lib/strava.ts` turns streams into a `ParsedGpx`, photos come through the
  `/api/strava/photo` proxy so the recorder canvas isn't tainted. Strava tracks load with `strava: true`: no
  Claude and no share link (Strava's API agreement). Routes that read env call `connection()` or Next
  prerenders them. Browser tests run against `e2e/strava-mock.ts` via `STRAVA_BASE_URL`.
- Installable (`app/manifest.ts`). On Android the installed app is a share target: `public/sw.js` takes the POST to
  `/fly/share`, keeps files in the `cc-share` cache (never uploaded) and redirects to `/fly?shared=N` or `?link=…`;
  `App.openShare` flies a shared track or prefills the import screen. The SW registers in production only.
- Phones (below `sm`, `components/phone.ts`): the rail becomes a bottom bar (`--bar-h`), its panels and the caption
  editor open as solid sheets above it, the strip is shorter, the map credit starts collapsed and videos default to
  9:16. `.glass` lives in `@layer components` so per-element utilities can override it.
- The /fly controls live in `Rail.tsx`: a vertical icon rail on the map's right edge (playback | music,
  narration | view, captions | format, record), tooltips to the left, panels open to its left. Share and
  New track sit top-right; the caption and the caption editor leave room for the rail.
- Route looks live in `components/looks.ts` ("ember" default, "glow", "classic"): five line layers
  (`route-ahead-under`, `route-ahead`, `route-done-0..2`) are painted per look, the flown layers via
  gradients cut at the camera; the look also picks the head marker (`.head-marker--dot|spark|glass`),
  the start dot, the stats block (`hud`) and the accent colour of the profile and recordings. The
  choice is saved per browser. The default camera is "wide".
- The recorder takes a `VideoFormat` (16:9, 9:16, 1:1); `Stage` reframes the map to that shape while
  recording.

## Conventions

- Distances in metres, elevations in metres, coordinates `[lng, lat]` (GeoJSON order).
- The animation loop must not trigger React re-renders per frame — update the map and the profile
  imperatively through refs; React state is for things that change a few times per flyover.
- Tile sources are keyless (AWS Terrarium DEM, Esri World Imagery). Keep attribution visible.
- Claude model: `claude-opus-5-5` via `@anthropic-ai/sdk`, structured output with zod.
  `ANTHROPIC_API_KEY` lives in `.env.local` (never commit it).
- Keep analysis thresholds as named constants at the top of `segments.ts` — they get tuned a lot.

## Gotchas (learned the hard way)

- MapLibre v6 locates its web worker next to its own module URL, which bundling breaks. `bun dev`/`bun run build`
  copy it to `public/vendor/` (`scripts/copy-maplibre-worker.mjs`) and `Stage.tsx` calls `setWorkerUrl`.
- `maplibre-gl.css` sets `.maplibregl-map { position: relative }`, which beats Tailwind classes on the map
  container — size the container with an inline style or the canvas collapses to 300 px.
- The camera is a planned drone (`cameraRig` / `planCameraAltitudes` in `src/lib/camera.ts`), aimed with
  `map.calculateCameraOptionsFromTo`. Altitudes are multiplied by the terrain exaggeration in `Stage.tsx`.
- Recordings keep going in a background tab: while recording and hidden, `Stage` drives frames from a worker
  timer (`components/ticker.ts`) and calls `map.redraw()`, since rAF stops there; music chords use the same ticker.
  Playwright can't hide a tab (it disables backgrounding), so test this by stubbing rAF and `document.hidden`.
- Recording A/V sync: Chrome sends no audio frames from a MediaStreamDestination while nothing plays, and
  MediaRecorder then joins the sounds back to back (the audio ends early). `AudioBus` keeps a silent
  ConstantSource on the tap for that. Video frames are pushed with `requestFrame()` after each draw
  (`captureStream(0)`). Check a recording with `ffprobe` stream durations, music off.
- Recording needs `preserveDrawingBuffer: true` on the map canvas; Chrome only respects the bitrate with
  `videoBitrateMode: "variable"`.
- Headless check: Playwright Chromium with `--use-angle=metal` renders the terrain fine on macOS.
