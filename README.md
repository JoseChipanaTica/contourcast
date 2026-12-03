# Contourcast

**Drop in any GPX track and get a narrated 3D flyover, with AI calling out the climbs, false summits and water stops.**

Turn a flat Strava line into a short cinematic trailer of your hike or run that you can share before or after a big trip.

## Demo

![Contourcast flying the Mount Whitney Trail](docs/demo.gif)

*Mount Whitney Trail: the camera climbs the switchbacks above Trail Camp as the narrator warns "Last water for 6.9 km: fill every bottle at the Trail Camp tarn". The route ahead is dashed, the part already flown glows, and the elevation profile fills in below. Recorded with Contourcast's own Record button (the GIF is silent; the MP4 has narration and music).*

## What it does

- **3D flyover from a track file.** Drop a GPX, TCX, KML or FIT file (exports from Strava, Garmin, Komoot, AllTrails, Google Earth) onto the page. The camera starts with a view of the whole route, dives into real 3D terrain and follows the route like a drone, rising early to clear ridges.
- **Finds the key moments on the route:** sustained climbs and descents, false summits (a top that dips before the climbing starts again), exposed sections with steep drop-offs beside the trail, and the gaps between water sources. If the GPX has no water waypoints, springs, taps and lakes near the route are looked up on OpenStreetMap while the flyover is already playing.
- **Writes trail-briefing captions.** Each key moment gets a caption that appears just before the camera gets there, and the camera slows down while you read it. Claude rewrites the captions in a trail guide's voice using only the numbers it was given.
- **Named places and effort.** Peaks, passes, huts and lakes near the route are labelled on the map from OpenStreetMap, and Claude can use their real names. An opening title card rates the route (effort-km = km + metres climbed ÷ 100) and the HUD shows estimated moving time from Tobler's hiking function.
- **Route looks.** The default **Ember** look draws the route as a bold orange line with a green start and an orange position dot, under large Distance / Time / Elevation stats. **Glow** (a glowing trail with a stats card and a mini elevation line) and **Classic** (dashed white ahead, lime behind) are one click away under **View**, and recordings follow the chosen look.
- **Camera, light and pace.** Under **View**: a wide (default), cinematic, low or high camera; light that follows the sun at the time and place your GPX was recorded (or a fixed sunrise, midday, golden hour or night); and, for GPX files with timestamps, a real-pace mode where the camera slows where you slowed.
- **Edit the captions.** Rewrite or remove any caption, or add your own at the camera's position, before you record.
- **Music.** Turn on **Music** for a score generated in your browser: it builds on climbs and ducks under every caption, and it's included in recorded videos.
- **Share a link.** **Share** copies a link that replays the flyover with your captions. The route is compressed into the link itself (after the `#`), so nothing is stored on a server.
- **Narration.** Turn on **Narration** for a voice-over: Claude writes a spoken line for each moment and an ElevenLabs voice through [Vercel AI Gateway](https://vercel.com/ai-gateway) reads it as the camera arrives, with the music ducking underneath. It's included in recorded videos. Each line is generated once and cached. Without gateway access it falls back to your browser's voice.
- **Elevation profile synced with the camera.** Click or drag the profile to jump the camera anywhere on the route.
- **Record a video.** One click replays the flyover and saves an MP4 (WebM in browsers that can't record MP4) with the captions and profile in the frame. Pick 16:9, 9:16 for Reels and TikTok, or 1:1.

## Run it locally

You need [Bun](https://bun.sh) (or Node.js 22+ with npm) and a modern desktop browser with WebGL.

```bash
git clone https://github.com/JoseChipanaTica/contourcast.git
cd contourcast
bun install
bun dev
```

Open http://localhost:3000 for the landing page, or go straight to http://localhost:3000/fly to drop in your own GPX file. http://localhost:3000/fly?sample flies the Mount Whitney demo straight away.

**AI captions (optional).** Without an API key you get the built-in template captions. To have Claude write them:

```bash
cp .env.example .env.local
# then put your key from https://console.anthropic.com/ in .env.local
```

**Connect with Strava (optional).** Create an API app at [strava.com/settings/api](https://www.strava.com/settings/api), set its Authorization Callback Domain to your site (or `localhost`), and put `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` in `.env.local`. A new Strava app can connect only one athlete (you) until Strava reviews it, so request more capacity before opening it to others. Strava's API agreement allows showing an athlete's data only to them and bars using it in AI, so Strava tracks get the built-in captions and can't be shared as links. Without the keys the button doesn't show; Strava and AllTrails tracks can still be imported by pasting a link, which leads to each site's own GPX download.

Other commands: `bun test` (unit tests for the route analysis), `bun run lint`, `bun run build`.

Want to help? See [CONTRIBUTING.md](CONTRIBUTING.md).

## How it works

1. **Parse and resample.** The GPX is parsed in the browser and resampled every 20 m with [turf.js](https://turfjs.org). The elevation is smoothed so GPS jitter isn't counted as climbing.
2. **Find the moments.** The route is split into climbs and descents wherever the elevation reverses by more than 40 m. A false summit is a local top on a climb with a real dip after it and more climbing still to come. Water waypoints are snapped onto the route to measure the dry stretches. Exposure is measured by sampling the terrain 20–40 m to each side of the trail.
3. **Write captions.** Template captions are ready instantly. In parallel, a compact list of segment stats (never the raw track) goes to Claude, and the improved captions replace the templates as soon as they arrive. The flyover never waits for the AI.
4. **Fly.** [MapLibre GL](https://maplibre.org) renders satellite imagery over 3D terrain. The flight path is planned ahead from the terrain data so the camera clears ridges.
5. **Record.** Each frame, the map, captions and profile are painted onto one canvas, and `MediaRecorder` turns that canvas into a video.

Your GPX never leaves your browser. Only the summary stats are sent to write captions.

## Credits

- Satellite imagery © Esri, Maxar, Earthstar Geographics, via Esri World Imagery tiles.
- Elevation data: [Mapzen / AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/).
- Water sources looked up from [OpenStreetMap](https://www.openstreetmap.org/copyright) via the Overpass API (ODbL), when the GPX has none.
- Sample track geometry © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL), regenerated with `node scripts/make-sample-gpx.mjs`.
- Built with Next.js, MapLibre GL JS, turf.js and Claude.

The public tile services are fine for personal use and demos. Before running Contourcast as a public service, check each provider's terms or switch to your own tile host.

## License

Contourcast is open source under the [MIT License](LICENSE). You can use, modify and share it, including commercially, as long as you keep the copyright notice.
