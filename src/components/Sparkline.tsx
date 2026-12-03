import { useMemo, type Ref } from "react";
import type { Profile } from "@/lib/types";

const W = 300;
const H = 84;
/** Plot area: the line sits between these y values; labels use the rest. */
const TOP = 12;
const BOTTOM = 64;

/**
 * A small labelled elevation line for the "glow" look's stats card: start and summit marked, total
 * climb in the middle. The current-position dot is moved by the animation loop through `dot`.
 */
export function Sparkline({ profile, accent, dot }: { profile: Profile; accent: string; dot: Ref<SVGCircleElement> }) {
  const { line, area, top } = useMemo(() => {
    const range = Math.max(profile.maxEle - profile.minEle, 30);
    const x = (d: number) => (d / profile.total) * W;
    const y = (e: number) => BOTTOM - ((e - profile.minEle) / range) * (BOTTOM - TOP);
    const step = Math.max(1, Math.floor(profile.dist.length / 150));
    let l = "";
    for (let i = 0; i < profile.dist.length; i += step) l += `${i ? "L" : "M"}${x(profile.dist[i]).toFixed(1)},${y(profile.ele[i]).toFixed(1)}`;
    const hi = profile.ele.indexOf(profile.maxEle);
    return { line: l, area: `${l}L${W},${BOTTOM}L0,${BOTTOM}Z`, top: { x: x(profile.dist[hi]), y: y(profile.maxEle) } };
  }, [profile]);
  const grad = `spark-${accent.slice(1)}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 hidden h-[84px] w-[300px] overflow-visible sm:block" aria-hidden>
      <defs>
        <linearGradient id={grad} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={accent} stopOpacity="0.5" />
          <stop offset="1" stopColor={accent} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${grad})`} />
      <path d={line} fill="none" stroke={accent} strokeWidth="2.2" />
      <circle cx={top.x} cy={top.y} r="3.5" fill="#fff" stroke={accent} strokeWidth="1.5" />
      <circle ref={dot} cx="0" cy={BOTTOM} r="5" fill="#fff6d6" stroke={accent} strokeWidth="2" />
      <text x="0" y={H - 2} fill="#fff" fontSize="11">
        Start {Math.round(profile.ele[0]).toLocaleString("en-US")} m
      </text>
      <text x={Math.min(top.x, W)} y={Math.max(10, top.y - 8)} textAnchor="end" fill="#fff" fontSize="11">
        High point {Math.round(profile.maxEle).toLocaleString("en-US")} m
      </text>
      <text x={W / 2} y={H - 2} textAnchor="middle" fill={accent} fontSize="11" fontWeight="600">
        +{Math.round(profile.gain).toLocaleString("en-US")} m
      </text>
    </svg>
  );
}
