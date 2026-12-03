import type { Cue } from "@/lib/types";
import { CUE_STYLE } from "./theme";

export function CaptionCard({ cue }: { cue: Cue }) {
  const { color, label } = CUE_STYLE[cue.kind];
  return (
    <div className="caption-in max-w-2xl">
      <div className="mb-2 flex items-center gap-2">
        <span className="h-2.5 w-2.5 rotate-45" style={{ background: color, boxShadow: `0 0 14px ${color}` }} />
        <span className="text-[11px] font-semibold uppercase tracking-[0.25em]" style={{ color }}>
          {label}
        </span>
      </div>
      <div className="text-balance text-2xl font-bold leading-tight tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.8)] sm:text-4xl">
        {cue.text}
      </div>
      {cue.detail && (
        <div className="mt-2 font-mono text-sm text-white/80 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)] sm:text-base">
          {cue.detail}
        </div>
      )}
    </div>
  );
}
