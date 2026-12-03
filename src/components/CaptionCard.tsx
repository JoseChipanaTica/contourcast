import type { Ref } from "react";
import type { Cue } from "@/lib/types";
import { cueLabel, type LanguageCode } from "@/lib/languages";
import { CUE_STYLE } from "./theme";

export function CaptionCard({ cue, speaking = false, language = "en", ref }: { cue: Cue; speaking?: boolean; language?: LanguageCode; ref?: Ref<HTMLDivElement> }) {
  const { color } = CUE_STYLE[cue.kind];
  const label = cueLabel(cue.kind, language) ?? CUE_STYLE[cue.kind].label;
  return (
    <div
      ref={ref}
      className="caption-in glass max-w-xl rounded-2xl border-lime/25 px-5 pb-4 pt-3.5 shadow-[0_20px_50px_rgb(0_0_0/0.4)]"
    >
      <div className="mb-1.5 flex items-center gap-2">
        <span className="h-2.5 w-2.5 rotate-45 rounded-[1px]" style={{ background: color, boxShadow: `0 0 12px ${color}` }} />
        <span className="font-mono text-[11px] uppercase tracking-[0.18em]" style={{ color: `color-mix(in srgb, ${color} 62%, var(--fg))` }}>
          {label}
        </span>
        {speaking && (
          <span className="ml-auto inline-flex items-center gap-2 text-[11px] text-muted" aria-label="Narrating">
            <span className="voice-bars" aria-hidden>
              <i />
              <i />
              <i />
              <i />
            </span>
            Narrating
          </span>
        )}
      </div>
      <div className="text-balance font-display text-2xl font-bold leading-[1.08] tracking-tight text-fg sm:text-[30px]">
        {cue.text}
      </div>
      {cue.detail && <div className="mt-1.5 font-mono text-[13px] text-muted">{cue.detail}</div>}
    </div>
  );
}
