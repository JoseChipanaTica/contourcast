"use client";

import { useId, useImperativeHandle, useMemo, useRef, type Ref } from "react";
import { formatDistance } from "@/lib/captions";
import { eleAt } from "@/lib/profile";
import type { Cue, Profile, Segments } from "@/lib/types";
import { CameraIcon } from "./icons";
import { CUE_STYLE, LIME } from "./theme";

export interface ProfileHandle {
  setProgress(d: number): void;
}

const W = 1000;
const H = 100;
const PAD_TOP = 8;

export function ElevationProfile({
  profile,
  segments,
  cues,
  onSeek,
  accent = LIME,
  ref,
}: {
  profile: Profile;
  segments: Segments;
  cues: Cue[];
  onSeek?: (d: number) => void;
  /** Colour of the flown part, following the route look. */
  accent?: string;
  ref?: Ref<ProfileHandle>;
}) {
  const clipId = useId();
  const gradId = useId();
  const clipRect = useRef<SVGRectElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  const readout = useRef<HTMLSpanElement>(null);
  const container = useRef<HTMLDivElement>(null);

  const range = Math.max(profile.maxEle - profile.minEle, 30);
  const x = (d: number) => (d / profile.total) * W;
  const y = (e: number) => H - ((e - profile.minEle) / range) * (H - PAD_TOP);

  const { area, line } = useMemo(() => {
    const step = Math.max(1, Math.floor(profile.dist.length / 1200));
    let l = "";
    for (let i = 0; i < profile.dist.length; i += step) {
      l += `${i === 0 ? "M" : "L"}${x(profile.dist[i]).toFixed(2)},${y(profile.ele[i]).toFixed(2)}`;
    }
    l += `L${W},${y(profile.ele[profile.ele.length - 1]).toFixed(2)}`;
    return { line: l, area: `${l}L${W},${H}L0,${H}Z` };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

  useImperativeHandle(ref, () => ({
    setProgress(d: number) {
      const frac = Math.min(1, Math.max(0, d / profile.total));
      clipRect.current?.setAttribute("width", `${frac * W}`);
      const left = `${frac * 100}%`;
      if (cursor.current) cursor.current.style.left = left;
      if (dot.current) {
        dot.current.style.left = left;
        dot.current.style.top = `${(y(eleAt(profile, d)) / H) * 100}%`;
      }
      if (readout.current) {
        readout.current.textContent = `${formatDistance(d)} · ${Math.round(eleAt(profile, d))} m`;
      }
    },
  }));

  const seekFromEvent = (e: React.PointerEvent) => {
    if (!onSeek || !container.current) return;
    const rect = container.current.getBoundingClientRect();
    onSeek(((e.clientX - rect.left) / rect.width) * profile.total);
  };

  const kmTicks = useMemo(() => {
    const target = profile.total / 6;
    const nice = [500, 1000, 2000, 5000, 10_000, 20_000, 50_000].find((n) => n >= target) ?? 100_000;
    const ticks: number[] = [];
    for (let d = nice; d < profile.total - nice / 3; d += nice) ticks.push(d);
    return ticks;
  }, [profile.total]);

  return (
    <div className="relative h-full w-full select-none px-4 pb-6 pt-3 sm:px-6">
      <div className="pointer-events-none absolute left-4 top-1 z-10 flex gap-3 font-mono text-[11px] text-muted sm:left-6">
        <span>{Math.round(profile.maxEle)} m</span>
        <span ref={readout} className="text-fg" />
      </div>
      <div
        ref={container}
        className="relative h-full w-full cursor-crosshair"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          seekFromEvent(e);
        }}
        onPointerMove={(e) => e.buttons === 1 && seekFromEvent(e)}
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          <defs>
            <clipPath id={clipId}>
              <rect ref={clipRect} x="0" y="-10" width="0" height={H + 20} />
            </clipPath>
            <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={accent} stopOpacity="0.45" />
              <stop offset="100%" stopColor={accent} stopOpacity="0.03" />
            </linearGradient>
          </defs>
          {segments.climbs.map((c) => (
            <rect key={c.id} x={x(c.start)} width={x(c.end) - x(c.start)} y="0" height={H} fill="#ff8a50" opacity="0.08" />
          ))}
          {segments.descents.map((c) => (
            <rect key={c.id} x={x(c.start)} width={x(c.end) - x(c.start)} y="0" height={H} fill="#8ec5d6" opacity="0.14" />
          ))}
          {segments.exposure.map((c) => (
            <rect key={c.id} x={x(c.start)} width={Math.max(2, x(c.end) - x(c.start))} y={H - 4} height="4" fill="#ff5d7a" />
          ))}
          <path d={area} style={{ fill: "var(--muted)" }} opacity="0.1" />
          <path d={line} fill="none" style={{ stroke: "var(--muted)" }} strokeOpacity="0.5" strokeWidth="1.25" vectorEffect="non-scaling-stroke" />
          <g clipPath={`url(#${clipId})`}>
            <path d={area} fill={`url(#${gradId})`} />
            <path d={line} fill="none" stroke={accent} strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </g>
        </svg>

        {cues
          .filter((c) => c.kind !== "start")
          .map((c) => (
            <div
              key={c.id}
              title={c.text}
              className="pointer-events-none absolute -translate-x-1/2"
              style={{ left: `${(c.at / profile.total) * 100}%`, top: `${(y(eleAt(profile, c.at)) / H) * 100}%` }}
            >
              {c.kind === "photo" ? (
                // A photo sits just above the line as a small camera chip.
                <div className="grid h-5 w-5 -translate-y-[calc(100%+3px)] place-items-center rounded-full bg-white text-[#151a13] shadow-[0_2px_6px_rgb(0_0_0/0.35)]">
                  <CameraIcon size={12} />
                </div>
              ) : (
                <div className="h-2 w-2 -translate-y-1/2 rotate-45 ring-1 ring-black/40" style={{ background: CUE_STYLE[c.kind].color }} />
              )}
            </div>
          ))}

        <div ref={cursor} className="pointer-events-none absolute inset-y-0 w-px bg-fg/70" style={{ left: 0 }} />
        <div
          ref={dot}
          className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink bg-lime shadow-[0_0_12px_3px_rgb(223_242_122/0.55)]"
          style={{ left: 0, top: "100%" }}
        />

        <div className="pointer-events-none absolute inset-x-0 top-full mt-1.5 font-mono text-[10px] text-faint">
          {kmTicks.map((d) => (
            <span key={d} className="absolute -translate-x-1/2" style={{ left: `${(d / profile.total) * 100}%` }}>
              {formatDistance(d)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
