import Link from "next/link";
import { CaptionsIcon, FilmIcon, MusicIcon, PeakIcon, ShareIcon, UploadIcon, ViewIcon, VoiceIcon } from "@/components/icons";
import { HeroFlyover } from "@/components/landing/HeroFlyover";
import { SampleRedirect } from "@/components/landing/SampleRedirect";
import { ThemeToggle } from "@/components/landing/ThemeToggle";
import { getSampleStats } from "./sample-stats";

const REPO = "https://github.com/JoseChipanaTica/contourcast";

const fmt = (n: number, digits = 0) => n.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });

const STEPS = [
  ["Parse and resample", "Your GPX, TCX, KML or FIT file is read in your browser and resampled every 20 m. Elevation is smoothed so GPS jitter isn't counted as climbing."],
  ["Find the moments", "Climbs and descents, false summits with a real dip after them, water gaps, and exposed sections measured from the terrain beside the trail."],
  ["Write the story", "Template captions are ready instantly. Claude gets only the facts for each moment and writes the captions and a spoken line for each, voiced through AI Gateway."],
  ["Fly", "A drone camera planned ahead from the terrain dives in, follows the route and slows down while you read each caption."],
  ["Record", "One click replays the flyover and saves an MP4 with the captions, profile, narration and music, in 16:9, 9:16 or 1:1."],
] as const;

const FEATURES = [
  { icon: <VoiceIcon />, title: "Narrated voice-over", text: "A guide's voice reads each moment as the camera reaches it, and the caption stays up until it's done." },
  { icon: <MusicIcon />, title: "Music that climbs", text: "A score generated in your browser builds before a steep climb and ducks under every caption." },
  { icon: <FilmIcon />, title: "Video in three shapes", text: "Record 16:9 for YouTube, 9:16 for Reels and TikTok, or 1:1 for feeds, with sound." },
  { icon: <ShareIcon />, title: "Share a link", text: "The whole flyover, captions included, lives in the link itself. Nothing is stored on a server." },
  { icon: <ViewIcon />, title: "Camera, light and pace", text: "Cinematic, low or high camera; the sun where and when you hiked; real pace from your timestamps." },
  { icon: <CaptionsIcon />, title: "Your words", text: "Rewrite any caption or add your own moments before you record." },
  { icon: <PeakIcon />, title: "Real landmarks", text: "Peaks, passes, huts and lakes from OpenStreetMap are labelled, and water stops filled in when your file has none." },
  { icon: <UploadIcon />, title: "Any track file", text: "GPX, TCX, KML or FIT from Strava, Garmin, Komoot, AllTrails or Google Earth." },
];

export default async function Home() {
  const s = await getSampleStats();
  const stats = [
    s.climb && { v: fmt(s.climb.gain), unit: "m", label: "Climb", color: "text-ember", text: `Biggest climb: ${fmt(s.climb.km, 1)} km at ${Math.round(s.climb.avg * 100)}% average, ${Math.round(s.climb.max * 100)}% at its steepest.` },
    s.falseSummit && { v: fmt(s.falseSummit.dip), unit: "m", label: "False summit", color: "text-amber", text: `Drop after the top at ${fmt(s.falseSummit.atKm, 1)} km, with ${fmt(s.falseSummit.remaining)} m still to climb.` },
    s.lastWater && { v: fmt(s.lastWater.gapKm, 1), unit: "km", label: "Last water", color: "text-aqua", text: `Dry after ${s.lastWater.name.replace(/\s*\(.*\)$/, "")}. The caption tells you to fill up there.` },
    { v: fmt(s.maxEle), unit: "m", label: "Summit", color: "text-fg", text: `High point, after +${fmt(s.gain)} m over ${fmt(s.totalKm, 1)} km.` },
  ].filter((x): x is NonNullable<typeof x> => Boolean(x));

  return (
    <div className="flex-1 overflow-x-clip">
      <SampleRedirect />
      <header className="sticky top-0 z-20 border-b border-line bg-ink/85 py-3 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1240px] items-center gap-4 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 font-display text-[17px] font-extrabold tracking-tight [font-stretch:115%]">
            <svg width="28" height="28" viewBox="0 0 28 28" className="text-accent" aria-hidden>
              <circle cx="14" cy="14" r="13" fill="none" stroke="currentColor" strokeOpacity=".35" />
              <path d="M5 18c3-1 4-6 7-6s3 4 5 4 3-6 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              <circle cx="23" cy="9" r="2.4" fill="currentColor" />
            </svg>
            Contourcast
          </Link>
          <nav className="mx-auto hidden gap-1 rounded-full border border-line bg-pill p-1.5 backdrop-blur md:flex" aria-label="Sections">
            {[["#flyover", "Flyover"], ["#features", "Features"], ["#how", "How it works"], ["#open-source", "Open source"]].map(([href, label]) => (
              <a key={href} href={href} className="rounded-full px-4 py-1.5 text-sm text-muted hover:bg-panel-2 hover:text-fg">
                {label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 md:ml-0">
            <ThemeToggle />
            <a href={REPO} className="hidden rounded-full border border-line-2 bg-panel-2 px-4 py-2.5 text-sm font-medium hover:border-accent sm:inline-flex">
              GitHub
            </a>
          </div>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-[1240px] px-4 pb-16 pt-8 sm:px-6">
          <div className="flex flex-col items-center gap-5 text-center">
            <span className="inline-flex items-center gap-2 rounded-full border border-line-2 bg-pill py-1.5 pl-2 pr-3.5 text-[13px] text-muted">
              <span className="grid h-[18px] w-[18px] place-items-center rounded-full bg-lime text-[10px] text-lime-ink">✓</span>
              Open source · MIT · runs in your browser
            </span>
            <h1 className="font-display text-[clamp(46px,10.5vw,148px)] font-black uppercase leading-[0.86] tracking-[-0.035em] [font-stretch:125%] [word-spacing:0.14em]">
              Fly your
              <br />
              <span className="text-headline-accent">GPX</span>
            </h1>
            <p className="max-w-[58ch] text-[clamp(15px,1.6vw,18px)] text-muted">
              Drop in a track. Contourcast dives into the 3D terrain, flies your route like a drone, and a narrator calls
              out the climbs, false summits and last water just before the camera gets there.
            </p>
            <div className="flex flex-wrap justify-center gap-2.5">
              <Link href="/fly?sample" className="rounded-full bg-lime px-5 py-2.5 text-sm font-semibold text-lime-ink shadow-[0_0_36px_rgb(223_242_122/0.22)] hover:brightness-110">
                Fly Mount Whitney →
              </Link>
              <Link href="/fly" className="rounded-full border border-line-2 bg-panel-2 px-5 py-2.5 text-sm font-medium hover:border-accent">
                Use your own GPX
              </Link>
            </div>
          </div>

          <div id="flyover" className="screen mt-11 overflow-hidden rounded-[28px] border border-line-2 bg-panel shadow-[0_40px_120px_var(--shadow)]">
            <div className="flex items-center gap-3 border-b border-line px-3.5 py-2.5 text-[13px] text-muted">
              <span className="flex gap-1.5" aria-hidden>
                <i className="h-2.5 w-2.5 rounded-full border border-line-2 bg-panel-2" />
                <i className="h-2.5 w-2.5 rounded-full border border-line-2 bg-panel-2" />
                <i className="h-2.5 w-2.5 rounded-full border border-line-2 bg-panel-2" />
              </span>
              contourcast / <b className="font-medium text-fg">Mount Whitney Trail</b>
              <span className="ml-auto hidden sm:inline">Live demo · drag the profile to move the camera</span>
            </div>
            <HeroFlyover />
          </div>
        </section>

        <section id="features" className="mx-auto max-w-[1240px] px-4 py-16 sm:px-6">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted">What it does</p>
          <h2 className="mt-3.5 text-balance font-display text-[clamp(30px,4.4vw,52px)] font-extrabold leading-[1.02] tracking-tight [font-stretch:112%]">
            A trailer for your hike,
            <br />
            not just a line on a map
          </h2>
          <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (
              <li key={f.title} className="grid content-start gap-2 rounded-[18px] border border-line bg-panel p-5">
                <span className="grid h-9 w-9 place-items-center rounded-full bg-lime/15 text-accent" aria-hidden>
                  {f.icon}
                </span>
                <b className="mt-1 font-semibold">{f.title}</b>
                <p className="text-[13.5px] text-muted">{f.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="how" className="mx-auto max-w-[1240px] px-4 py-16 sm:px-6">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted">How it works · real output for the bundled sample</p>
          <div className="mt-3.5 flex flex-wrap items-end justify-between gap-4">
            <h2 className="text-balance font-display text-[clamp(30px,4.4vw,52px)] font-extrabold leading-[1.02] tracking-tight [font-stretch:112%]">
              What it found on
              <br />
              Mount Whitney
            </h2>
            <p className="max-w-[60ch] text-muted">
              Computed at build time from <code className="font-mono text-[0.9em]">public/samples/mount-whitney.gpx</code>{" "}
              ({fmt(s.points)} GPS points, {fmt(s.samples)} samples) with the same code that runs in the app.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {stats.map((st) => (
              <div key={st.label} className="relative min-w-0 rounded-[18px] border border-line-2 bg-panel p-5">
                <div className="font-display text-[clamp(30px,3.6vw,44px)] font-bold leading-none tracking-tight tabular-nums [font-stretch:110%]">
                  {st.v}
                  <small className="ml-1 text-[0.45em] font-semibold text-muted">{st.unit}</small>
                </div>
                <p className="mt-2.5 text-[13.5px] text-muted">{st.text}</p>
                <span className={`mt-3.5 inline-block font-mono text-[10.5px] uppercase tracking-[0.14em] ${st.color}`}>{st.label}</span>
              </div>
            ))}
          </div>

          <ol className="mt-12 grid gap-3 md:grid-cols-5">
            {STEPS.map(([title, text], i) => (
              <li key={title} className="rounded-[18px] border border-line bg-panel p-5">
                <span className="grid h-8 w-8 place-items-center rounded-full border border-line-2 font-mono text-xs text-muted">0{i + 1}</span>
                <b className="mt-4 block font-semibold">{title}</b>
                <p className="mt-1.5 text-[13.5px] text-muted">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="open-source" className="mx-auto grid max-w-[1240px] items-start gap-7 px-4 py-16 sm:px-6 lg:grid-cols-[5fr_7fr]">
          <div className="grid gap-5">
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted">Open source · MIT license</p>
            <h2 className="font-display text-[clamp(30px,4.4vw,52px)] font-extrabold leading-[1.02] tracking-tight [font-stretch:112%]">
              Run it on your machine
            </h2>
            <p className="max-w-[60ch] text-muted">
              A small Next.js app. The route analysis is plain TypeScript with unit tests, the map runs on keyless tiles, and
              Claude captions are optional: without an API key you get the built-in templates.
            </p>
            <div className="rounded-[18px] border border-line-2 bg-panel p-5 text-sm text-muted">
              <b className="text-fg">Your GPX never leaves the browser.</b> Parsing, resampling and segment detection all run
              client-side. Claude receives only a short list of facts per moment.
            </div>
            <a href={REPO} className="justify-self-start rounded-full bg-lime px-5 py-2.5 text-sm font-semibold text-lime-ink hover:brightness-110">
              View on GitHub →
            </a>
          </div>
          <div className="screen min-w-0 overflow-hidden rounded-[18px] border border-line-2 bg-[#070907]">
            <div className="border-b border-line px-3.5 py-2.5 font-mono text-xs text-muted">terminal</div>
            <pre className="overflow-x-auto px-4 py-4 font-mono text-[13px] leading-7 text-[#d9e2cf]">
              <span className="text-lime">$ </span>git clone {REPO}.git{"\n"}
              <span className="text-lime">$ </span>cd contourcast && bun install{"\n"}
              <span className="text-lime">$ </span>cp .env.example .env.local <span className="text-faint"># optional: Claude captions</span>{"\n"}
              <span className="text-lime">$ </span>bun dev{"\n"}
              <span className="text-faint">  → http://localhost:3000/fly?sample</span>
            </pre>
          </div>
        </section>
      </main>

      <footer className="border-t border-line py-9 text-[12.5px] text-faint">
        <div className="mx-auto grid max-w-[1240px] gap-2 px-4 sm:px-6">
          <p>
            MIT © 2026 Jose Chipana ·{" "}
            <a href={REPO} className="underline underline-offset-2 hover:text-fg">
              GitHub
            </a>
          </p>
          <p>
            Imagery © Esri, Maxar, Earthstar Geographics. Terrain: Mapzen / AWS Terrain Tiles. Sample track © OpenStreetMap
            contributors (ODbL).
          </p>
        </div>
      </footer>
    </div>
  );
}
