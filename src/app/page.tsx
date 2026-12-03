import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { MusicIcon } from "@/components/icons";
import { Hero } from "@/components/landing/Hero";
import { SampleRedirect } from "@/components/landing/SampleRedirect";
import { ThemeToggle } from "@/components/landing/ThemeToggle";
import { Logo } from "@/components/Logo";

const REPO = "https://github.com/JoseChipanaTica/contourcast";

const SOURCES = ["Strava", "AllTrails", "Garmin", "Komoot", "Coros", "GPX · FIT · TCX · KML"];

const FAQ = [
  ["Is it free?", "Yes. Contourcast is free and open source. There's no account and nothing to install."],
  [
    "Where do I get my track?",
    "From the app or watch you recorded with. In Strava or AllTrails, copy the activity's link and paste it here; we open its GPX download for you. Garmin, Komoot and most watches export GPX or FIT files directly.",
  ],
  [
    "Do my track and photos get uploaded?",
    "No. Your track and photos are read in your browser and stay on your device. To write the captions, only a short summary of the climbs and water stops is sent, never your track or your pictures.",
  ],
  ["Can I use it on my phone?", "Yes. It works in your phone's browser, with the controls at your thumb, and records vertical videos for Reels and TikTok."],
  ["Can I change what the narrator says?", "Yes. Rewrite any caption, delete it, or add your own moments before you record."],
] as const;

const h2 = "mt-2.5 text-balance font-display text-[clamp(30px,4.4vw,50px)] font-extrabold leading-[1.02] tracking-[-0.025em] [font-stretch:108%]";
const eyebrow = "font-mono text-xs uppercase tracking-[0.16em] text-muted";
const card = "rounded-3xl border border-line-2 bg-panel";

export default function Home() {
  return (
    <div className="flex-1 overflow-x-clip">
      <SampleRedirect />
      <header className="sticky top-0 z-20 border-b border-line bg-ink/85 py-3 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1160px] items-center gap-5 px-5">
          <Link href="/" className="flex shrink-0 items-center gap-2.5 font-display text-[18px] font-extrabold tracking-tight [font-stretch:112%]">
            <Logo size={30} />
            Contourcast
          </Link>
          <nav className="ml-auto hidden gap-6 text-sm text-muted md:flex" aria-label="Sections">
            <a href="#how" className="hover:text-fg">
              How it works
            </a>
            <a href="#get" className="hover:text-fg">
              What you get
            </a>
            <a href="#faq" className="hover:text-fg">
              FAQ
            </a>
          </nav>
          <div className="ml-auto flex items-center gap-2 md:ml-0">
            <ThemeToggle />
            <Link href="/fly" className="whitespace-nowrap rounded-full bg-lime px-4 py-2.5 text-sm font-bold text-lime-ink hover:brightness-110">
              Make my flyover
            </Link>
          </div>
        </div>
      </header>

      <main>
        <Hero />

        <section id="how" className="border-t border-line py-[clamp(56px,8vw,104px)]">
          <div className="mx-auto max-w-[1160px] px-5 text-center">
            <p className={eyebrow}>How it works</p>
            <h2 className={h2}>Three steps. No editing.</h2>
            <p className="mx-auto mt-3.5 max-w-[40em] text-[17px] text-muted">If you recorded it with an app or a watch, you can fly it.</p>
            <ol className="mt-11 grid gap-4 text-left md:grid-cols-3">
              <li className={`${card} grid content-start gap-3.5 p-6`}>
                <Step n={1} title="Add your track">
                  Pick the file, or paste a Strava or AllTrails link and we take you to its download.
                </Step>
                <ul className="flex flex-wrap gap-1.5">
                  {SOURCES.map((s) => (
                    <li key={s} className="rounded-full border border-line bg-panel-2 px-2.5 py-1 text-[12.5px]">
                      {s}
                    </li>
                  ))}
                </ul>
              </li>
              <li className={`${card} grid content-start gap-3.5 p-6`}>
                <Step n={2} title="Add photos (optional)">
                  Pick photos from the day. Each one pops up at the spot where you took it.
                </Step>
                <div className="flex gap-1.5">
                  {[2, 3, 4].map((i) => (
                    <Image key={i} src={`/media/photo-${i}.jpg`} alt="" width={52} height={52} className="h-[52px] w-[52px] rounded-[10px] object-cover" />
                  ))}
                </div>
              </li>
              <li className={`${card} grid content-start gap-3.5 p-6`}>
                <Step n={3} title="Watch, then record">
                  The flyover starts right away. Hit record to save a video for Reels, TikTok or YouTube.
                </Step>
                <div className="flex items-end gap-2 font-mono text-[11px] font-semibold text-muted" aria-label="Video shapes: 9:16, 1:1, 16:9">
                  <span className="grid h-[58px] w-[34px] place-items-center rounded-lg border-[1.5px] border-lime bg-lime/10 text-fg">9:16</span>
                  <span className="grid h-[46px] w-[46px] place-items-center rounded-lg border-[1.5px] border-line-2">1:1</span>
                  <span className="grid h-[42px] w-[72px] place-items-center rounded-lg border-[1.5px] border-line-2">16:9</span>
                </div>
              </li>
            </ol>
          </div>
        </section>

        <section id="get" className="border-t border-line py-[clamp(56px,8vw,104px)]">
          <div className="mx-auto max-w-[1160px] px-5">
            <div className="text-center">
              <p className={eyebrow}>What you get</p>
              <h2 className={h2}>A trailer for your hike, not just a line on a map</h2>
            </div>
            <div className="mt-11 grid gap-4 md:grid-cols-2">
              <Shot src="/media/narrator.jpg" alt="A caption on the flyover: Water: Outpost Camp stream" title="A guide's voice tells the story">
                The climbs, the false summit, the last water. It speaks as the camera gets there, in English, Spanish, French, German, Italian,
                Portuguese, Japanese or Chinese.
              </Shot>
              <Shot src="/media/photo-moment.jpg" alt="A photo appearing in the flyover where it was taken" title="Your photos, where you took them">
                Every picture appears at its spot on the trail, in the flyover and in the video.
              </Shot>
              <div className={`${card} p-6`}>
                <span className="mb-3 grid h-11 w-11 place-items-center rounded-full bg-lime/15 text-accent" aria-hidden>
                  <MusicIcon />
                </span>
                <h3 className="font-display text-[21px] font-extrabold">Music that climbs with you</h3>
                <p className="mt-1.5 text-[15px] text-muted">A soundtrack made for your route: it builds on the steep parts and goes quiet when the narrator speaks.</p>
              </div>
              <div className={`${card} p-6`}>
                <span className="mb-3 grid h-11 w-11 place-items-center rounded-full bg-lime/15 text-accent" aria-hidden>
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                    <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
                    <path d="M10.5 18.5h3" />
                  </svg>
                </span>
                <h3 className="font-display text-[21px] font-extrabold">Made for your phone</h3>
                <p className="mt-1.5 text-[15px] text-muted">Works in your phone&apos;s browser, no app to install. Videos come out vertical for Reels and TikTok.</p>
              </div>
            </div>
          </div>
        </section>

        <section id="faq" className="border-t border-line py-[clamp(56px,8vw,104px)]">
          <div className="mx-auto max-w-[1160px] px-5">
            <div className="text-center">
              <p className={eyebrow}>Questions</p>
              <h2 className={h2}>Good to know</h2>
            </div>
            <div className="mx-auto mt-10 grid max-w-[760px] gap-2.5">
              {FAQ.map(([q, a], i) => (
                <details key={q} open={i === 0} className="group rounded-[18px] border border-line-2 bg-panel px-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-4 text-[17px] font-semibold [&::-webkit-details-marker]:hidden">
                    {q}
                    <span className="text-[22px] leading-none text-accent group-open:hidden" aria-hidden>
                      +
                    </span>
                    <span className="hidden text-[22px] leading-none text-accent group-open:inline" aria-hidden>
                      –
                    </span>
                  </summary>
                  <p className="pb-[18px] text-muted">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="border-t border-line py-[clamp(56px,8vw,104px)] text-center">
          <div className="mx-auto max-w-[1160px] px-5">
            <h2 className={`${h2} mx-auto max-w-[16em]`}>Your last hike deserves more than a line on a map.</h2>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <Link href="/fly" className="rounded-full bg-lime px-6 py-3.5 text-base font-bold text-lime-ink shadow-[0_0_40px_rgb(223_242_122/0.25)] hover:brightness-110">
                Make my flyover →
              </Link>
              <Link href="/fly?sample" className="rounded-full border border-line-2 bg-panel-2 px-6 py-3.5 text-base font-bold hover:border-accent">
                Try it with Mount Whitney
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line py-9 text-[13.5px] text-faint">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-x-7 gap-y-3 px-5">
          <p>
            <b className="font-semibold text-fg">Contourcast</b> · open source, MIT ·{" "}
            <a href={REPO} className="underline underline-offset-2 hover:text-fg">
              GitHub
            </a>{" "}
            ·{" "}
            <a href={`${REPO}#run-it-locally`} className="underline underline-offset-2 hover:text-fg">
              Run it yourself
            </a>
          </p>
          <p>Imagery © Esri, Maxar, Earthstar Geographics · Terrain: Mapzen / AWS · Sample track © OpenStreetMap contributors (ODbL)</p>
        </div>
      </footer>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <>
      <span className="grid h-9 w-9 place-items-center rounded-full bg-lime font-display font-extrabold text-lime-ink">{n}</span>
      <h3 className="font-display text-[22px] font-extrabold tracking-tight">{title}</h3>
      <p className="text-[15px] text-muted">{children}</p>
    </>
  );
}

function Shot({ src, alt, title, children }: { src: string; alt: string; title: string; children: ReactNode }) {
  return (
    <div className={`${card} overflow-hidden`}>
      <Image src={src} alt={alt} width={1280} height={720} sizes="(min-width: 768px) 560px, 100vw" className="aspect-[16/10] w-full object-cover" />
      <div className="p-6">
        <h3 className="font-display text-[21px] font-extrabold">{title}</h3>
        <p className="mt-1.5 text-[15px] text-muted">{children}</p>
      </div>
    </div>
  );
}
