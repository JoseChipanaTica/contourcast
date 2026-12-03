import { formatDistance } from "@/lib/captions";
import { difficulty, effortKm, elapsedHoursAt, formatHours, isHighAltitude, movingHours } from "@/lib/effort";
import type { Profile } from "@/lib/types";

/** Everything the intro card says, shared with the recorder so the video shows the same card. */
export function titleCardFacts(name: string, p: Profile) {
  const effort = effortKm(p);
  const real = elapsedHoursAt(p, p.total);
  return {
    name,
    rating: difficulty(effort),
    chips: [
      formatDistance(p.total),
      `+${Math.round(p.gain).toLocaleString("en-US")} m`,
      `High point ${Math.round(p.maxEle).toLocaleString("en-US")} m`,
      `${effort.toFixed(1)} effort-km`,
      real != null ? `${formatHours(real)} recorded` : `~${formatHours(movingHours(p).at(-1)!)} moving`,
      ...(isHighAltitude(p) ? ["High altitude"] : []),
    ],
  };
}

export const RATING_COLOR: Record<string, string> = {
  Easy: "#6fe3cf",
  Moderate: "#dff27a",
  Hard: "#ffd166",
  "Very strenuous": "#ff8a50",
};

/** Opening card over the overview and the dive: what the route is and how hard. */
export function TitleCard({ name, profile }: { name: string; profile: Profile }) {
  const f = titleCardFacts(name, profile);
  return (
    <div className="caption-in glass pointer-events-none max-w-[min(560px,calc(100%-2rem))] rounded-3xl px-6 pb-5 pt-5 shadow-[0_24px_60px_rgb(0_0_0/0.45)]">
      <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-lime">Contourcast</div>
      <div className="mt-2 text-balance font-display text-3xl font-black uppercase leading-[0.95] tracking-tight [font-stretch:118%] sm:text-4xl">
        {f.name}
      </div>
      <div className="mt-4 flex flex-wrap gap-1.5">
        <span className="rounded-md px-2 py-1 font-mono text-xs font-medium text-[#1d0c03]" style={{ background: RATING_COLOR[f.rating] }}>
          {f.rating}
        </span>
        {f.chips.map((c) => (
          <span key={c} className="rounded-md bg-white/[0.08] px-2 py-1 font-mono text-xs text-white/85">
            {c}
          </span>
        ))}
      </div>
    </div>
  );
}
