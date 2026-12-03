"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { analyzeGpx, type AnalyzedTrack } from "@/lib/analyze";

const Stage = dynamic(() => import("../Stage"), { ssr: false });

const SAMPLE = {
  url: "/samples/mount-whitney.gpx",
  /** Claude-written captions and narration, generated once and shipped with the site. */
  captions: "/samples/mount-whitney.captions.json",
  name: "Mount Whitney Trail",
};

type Written = Record<string, { text: string; detail?: string; narration?: string }>;

/**
 * The live demo in the landing hero. Shows a still frame until the hero scrolls into view, then
 * flies the sample with captions and narration Claude wrote once (no Claude call per visitor).
 */
export function HeroFlyover() {
  const box = useRef<HTMLDivElement>(null);
  const [track, setTrack] = useState<AnalyzedTrack | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let cancelled = false;
    const io = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting) return;
      io.disconnect();
      const [xml, written] = await Promise.all([
        fetch(SAMPLE.url).then((r) => r.text()),
        fetch(SAMPLE.captions)
          .then((r) => (r.ok ? r.json() : null))
          .then((j: { captions?: Written } | null) => j?.captions ?? {})
          .catch((): Written => ({})),
      ]);
      const t = await analyzeGpx(xml, SAMPLE.name);
      // Same cue ids as the app produces; anything the analysis no longer emits is simply ignored.
      const cues = t.cues.map((c) => (written[c.id] ? { ...c, ...written[c.id] } : c));
      if (!cancelled) setTrack({ ...t, cues });
    });
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, []);

  return (
    <div ref={box} className="relative aspect-[4/5] w-full sm:aspect-[16/9]">
      <Image
        src="/hero-poster.jpg"
        alt="Contourcast flying the Mount Whitney Trail"
        fill
        priority
        sizes="(min-width: 1280px) 1240px, 100vw"
        className="object-cover"
      />
      {track && <Stage track={track} cues={track.cues} aiStatus="template" embedded />}
    </div>
  );
}
