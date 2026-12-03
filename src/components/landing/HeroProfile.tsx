import type { CSSProperties } from "react";
import { LOOKS } from "@/components/looks";
import type { getSampleStats } from "@/app/sample-stats";

type Hero = Awaited<ReturnType<typeof getSampleStats>>["hero"];

const ROUTE = LOOKS.ember.accent;
/** Room above the line for the cards and below it for the km axis, in % of the graph's height. */
const TOP = 30;
const BOTTOM = 9;
/** Side padding, in % of the width. */
const SIDE = 3;
/** Stops closer than this get their labels stacked so they don't overlap. */
const CROWDED_M = 1200;
/** Points the travelling dot passes through per loop. */
const DOT_STEPS = 48;

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

const CALLOUT = {
  water: { label: "Water", color: "text-aqua", dot: "bg-aqua" },
  "false-summit": { label: "False summit", color: "text-amber", dot: "bg-amber" },
} as const;

/**
 * The landing hero's graphic: the sample's real elevation profile drawn as one Ember line, its stops
 * labelled, and two of the moments Contourcast narrates there as caption cards. Everything is placed in
 * percentages, so it renders on the server and scales to any width without script.
 */
export function HeroProfile({ hero }: { hero: Hero }) {
  const lo = hero.minEle - (hero.maxEle - hero.minEle) * 0.1;
  const hi = hero.maxEle + (hero.maxEle - hero.minEle) * 0.04;
  const x = (d: number) => SIDE + (d / hero.total) * (100 - 2 * SIDE);
  const y = (e: number) => TOP + (1 - (e - lo) / (hi - lo)) * (100 - TOP - BOTTOM);
  const pt = (d: number, e: number) => `${x(d).toFixed(2)},${y(e).toFixed(2)}`;

  const line = "M" + hero.line.map(([d, e]) => pt(d, e)).join("L");
  const area = `${line}L${x(hero.total)},${100 - BOTTOM}L${x(0)},${100 - BOTTOM}Z`;
  const grid = [];
  for (let e = Math.ceil(lo / 500) * 500; e < hi; e += 500) grid.push(e);
  const kms = Math.floor(hero.total / 1000);
  const ticks = Array.from({ length: Math.floor(kms / 4) + 1 }, (_, i) => i * 4);

  // The camera, flying the route on a loop.
  const every = Math.max(1, Math.floor(hero.line.length / DOT_STEPS));
  const path = hero.line.filter((_, i) => i % every === 0 || i === hero.line.length - 1);
  const keyframes = path.map(([d, e], i) => `${((i / (path.length - 1)) * 100).toFixed(2)}%{left:${x(d).toFixed(2)}%;top:${y(e).toFixed(2)}%;opacity:1}`).join("");

  const stops: (Hero["stops"][number] & { lift: number; edge: "start" | "middle" | "end"; inner: boolean })[] = [];
  hero.stops.forEach((s, i) => {
    const prev = stops[i - 1];
    const lift = prev && s.at - prev.at < CROWDED_M ? prev.lift + 1 : 0;
    const edge = i === 0 ? "start" : i === hero.stops.length - 1 ? "end" : "middle";
    stops.push({ ...s, lift, edge, inner: edge === "middle" });
  });

  return (
    <div className="hero-graph relative mt-4 h-[clamp(320px,36vw,470px)] select-none sm:mt-8" role="img" aria-label={`Elevation profile of the sample: ${(hero.total / 1000).toFixed(1)} km from ${fmt(hero.stops[0].ele)} m to ${fmt(hero.maxEle)} m`}>
      <style>{`@keyframes hero-fly{${keyframes}}`}</style>
      <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <defs>
          <linearGradient id="hero-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={ROUTE} stopOpacity=".28" />
            <stop offset="1" stopColor={ROUTE} stopOpacity="0" />
          </linearGradient>
        </defs>
        {grid.map((e) => (
          <line key={e} x1={SIDE} x2={100 - SIDE} y1={y(e)} y2={y(e)} stroke="var(--line)" vectorEffect="non-scaling-stroke" />
        ))}
        <path className="hero-fade" d={area} fill="url(#hero-fill)" />
        <g className="hero-draw">
          <path d={line} fill="none" stroke={ROUTE} strokeOpacity=".18" strokeWidth="12" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          <path d={line} fill="none" stroke={ROUTE} strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </g>
      </svg>

      {grid.map((e) => (
        <span key={e} className="absolute hidden -translate-y-[calc(100%+3px)] whitespace-nowrap font-mono text-[11px] text-faint sm:block" style={{ top: `${y(e)}%`, right: `${SIDE}%` }}>
          {fmt(e)} m
        </span>
      ))}
      {ticks.map((km, i) => (
        <span
          key={km}
          className={`absolute bottom-0 -translate-x-1/2 whitespace-nowrap font-mono text-[11px] text-faint ${i % 2 ? "max-sm:hidden" : ""}`}
          style={{ left: `${x(km * 1000)}%` }}
        >
          {km} km
        </span>
      ))}

      {stops.map((s, i) => (
        <div key={s.name} className={`hero-pop absolute ${s.inner ? "max-md:hidden" : ""}`} style={{ left: `${x(s.at)}%`, top: `${y(s.ele)}%`, animationDelay: `${1.1 + i * 0.2}s` }}>
          <i className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] bg-panel" style={{ borderColor: ROUTE }} />
          <span className="absolute bottom-2 w-px -translate-x-1/2 border-l border-dashed border-fg/35" style={{ height: 22 + s.lift * 40 }} />
          <span
            className={`absolute whitespace-nowrap leading-tight ${s.edge === "start" ? "-translate-x-2 text-left" : s.edge === "end" ? "-translate-x-[calc(100%-8px)] text-right" : "-translate-x-1/2 text-center"}`}
            style={{ bottom: 26 + s.lift * 40 }}
          >
            <b className={`block font-semibold ${s.edge === "end" ? "text-base" : "text-[13.5px]"}`}>{s.name}</b>
            <span className="font-mono text-[11.5px] text-muted">{fmt(s.ele)} m</span>
          </span>
        </div>
      ))}

      {hero.callouts.map((c, i) => {
        const k = CALLOUT[c.kind];
        return (
          <div key={c.kind} className={i > 0 ? "max-sm:hidden" : ""}>
            <i className={`hero-pop absolute z-[1] h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-panel ${k.dot}`} style={{ left: `${x(c.at)}%`, top: `${y(c.ele)}%`, animationDelay: `${2.2 + i * 0.35}s` }} />
            <span
              className="hero-pop absolute w-px border-l border-fg/40"
              style={{ left: `${x(c.at)}%`, top: `calc(${y(c.ele)}% - 40px)`, height: 34, animationDelay: `${2.2 + i * 0.35}s` }}
            />
            <div
              className="hero-pop hero-callout absolute z-[2] rounded-2xl border border-line-2 bg-panel/80 px-3.5 pb-3 pt-2.5 shadow-[0_18px_50px_var(--shadow)] backdrop-blur-md"
              style={
                {
                  "--x": `${x(c.at)}%`,
                  bottom: `calc(${100 - y(c.ele)}% + 40px)`,
                  animationDelay: `${2.2 + i * 0.35}s`,
                } as CSSProperties
              }
            >
              <div className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.16em]">
                <i className={`h-2 w-2 rotate-45 rounded-[1px] ${k.dot}`} />
                <span className={k.color}>{k.label}</span>
                <span className="ml-auto flex items-center gap-1.5 font-sans normal-case tracking-normal text-muted">
                  <span className="voice-bars" aria-hidden>
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  Narrating
                </span>
              </div>
              <b className="mt-1.5 block font-display text-[19px] font-bold leading-tight tracking-tight">{c.text}</b>
              {c.detail && <span className="mt-1 block text-[12.5px] text-muted">{c.detail}</span>}
            </div>
          </div>
        );
      })}

      <i
        className="hero-dot absolute z-[1] h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_2px_8px_rgb(0_0_0/0.4)]"
        style={{ background: ROUTE, left: `${x(0)}%`, top: `${y(hero.line[0][1])}%` }}
        aria-hidden
      />
    </div>
  );
}
