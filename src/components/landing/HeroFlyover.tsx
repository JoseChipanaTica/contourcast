"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { analyzeGpx, type AnalyzedTrack } from "@/lib/analyze";

const Stage = dynamic(() => import("../Stage"), { ssr: false });

const SAMPLE = { url: "/samples/mount-whitney.gpx", name: "Mount Whitney Trail" };

/**
 * The live demo in the landing hero. Shows a still frame until the hero scrolls into view, then
 * flies the sample with template captions (no Claude call per visitor).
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
      const xml = await (await fetch(SAMPLE.url)).text();
      const t = await analyzeGpx(xml, SAMPLE.name);
      if (!cancelled) setTrack(t);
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
