"use client";

import Link from "next/link";
import { useRef, useState } from "react";

const PROMISES = ["Works with Strava, AllTrails, Garmin", "8 languages", "Your files never leave your device"];

/**
 * The landing hero: what you get, in one sentence, beside the real thing playing on a phone. The reel
 * is a recording from the app (Mount Whitney, 9:16, narration + music + photos); it plays muted until
 * the visitor asks for sound.
 */
export function Hero() {
  const reel = useRef<HTMLVideoElement>(null);
  const device = useRef<HTMLDivElement>(null);
  const [sound, setSound] = useState(false);

  const listen = (on: boolean) => {
    const v = reel.current;
    if (!v) return;
    v.muted = !on;
    setSound(on);
    if (on) {
      v.currentTime = 0;
      void v.play().catch(() => {});
    }
  };

  return (
    <section className="mx-auto grid max-w-[1160px] items-center gap-10 px-5 pb-16 pt-10 sm:pt-16 lg:grid-cols-[1.15fr_0.85fr] lg:gap-16 lg:pb-20">
      <div>
        <span className="inline-flex items-center gap-2 rounded-full border border-line-2 bg-panel py-1.5 pl-2 pr-3.5 text-[13.5px] text-muted">
          <span className="grid h-5 w-5 place-items-center rounded-full bg-lime text-[11px] font-bold text-lime-ink">✓</span>
          Free · no sign-up · works on your phone
        </span>
        <h1 className="mt-5 text-balance font-display text-[clamp(42px,6.4vw,80px)] font-black leading-[0.96] tracking-[-0.035em] [font-stretch:110%]">
          Turn your hike into a <span className="text-headline-accent">3D video</span> with a voice-over.
        </h1>
        <p className="mt-5 max-w-[34em] text-[clamp(17px,1.6vw,20px)] text-muted">
          Add your GPS track. Contourcast flies your route over the real mountains, a narrator tells the story of the climb, and your
          photos appear where you took them. Ready to post in a few minutes.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link href="/fly" className="rounded-full bg-lime px-6 py-3.5 text-base font-bold text-lime-ink shadow-[0_0_40px_rgb(223_242_122/0.25)] hover:brightness-110">
            Make my flyover →
          </Link>
          <button
            type="button"
            onClick={() => {
              listen(true);
              device.current?.scrollIntoView({ block: "center", behavior: "smooth" });
            }}
            className="rounded-full border border-line-2 bg-panel-2 px-6 py-3.5 text-base font-bold hover:border-accent"
          >
            ▶ Watch with sound
          </button>
        </div>
        <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
          {PROMISES.map((p) => (
            <li key={p} className="before:mr-2 before:font-bold before:text-accent before:content-['✓']">
              {p}
            </li>
          ))}
        </ul>
      </div>

      <div ref={device} className="relative w-[min(330px,78vw)] justify-self-center">
        <div className="relative aspect-[9/16] overflow-hidden rounded-[42px] border-[10px] border-[#1b1f1c] bg-black shadow-[0_40px_100px_var(--shadow)]">
          <video
            ref={reel}
            src="/media/flyover-reel.mp4"
            poster="/media/flyover-reel.jpg"
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            aria-label="A Contourcast flyover of the Mount Whitney Trail, with captions, narration, music and photos"
            className="block h-full w-full object-cover"
          />
        </div>
        <button
          type="button"
          onClick={() => listen(!sound)}
          aria-pressed={sound}
          className={`absolute bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-4 py-2.5 text-sm font-semibold shadow-[0_10px_30px_rgb(0_0_0/0.45)] ${
            sound ? "border border-white/25 bg-black/70 text-white" : "bg-lime text-lime-ink"
          }`}
        >
          {sound ? "🔇 Mute" : "🔊 Tap for sound"}
        </button>
        <span className="absolute -right-7 top-[18%] hidden rounded-2xl border border-line-2 bg-panel px-3 py-2 text-sm shadow-[0_16px_40px_var(--shadow)] sm:block">
          <b className="block">“Last water for 6.9 km”</b>
          <span className="text-xs text-muted">The narrator warns you</span>
        </span>
        <span className="absolute -left-9 bottom-[26%] hidden rounded-2xl border border-line-2 bg-panel px-3 py-2 text-sm shadow-[0_16px_40px_var(--shadow)] sm:block">
          <b className="block">Your photo, on the spot</b>
          <span className="text-xs text-muted">Placed by GPS or time</span>
        </span>
      </div>
    </section>
  );
}
