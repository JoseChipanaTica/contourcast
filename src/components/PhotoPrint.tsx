import type { Ref } from "react";
import { cueLabel, type LanguageCode } from "@/lib/languages";
import type { Cue } from "@/lib/types";
import { CUE_STYLE } from "./theme";

/**
 * A photo moment: the picture as a print, tilted a little, beside the spot it was taken. Takes the
 * caption card's place (and its leader line to the camera) while the camera passes.
 */
export function PhotoPrint({ cue, speaking = false, language = "en", ref }: { cue: Cue; speaking?: boolean; language?: LanguageCode; ref?: Ref<HTMLDivElement> }) {
  const photo = cue.photo;
  if (!photo) return null;
  const label = cueLabel(cue.kind, language) ?? CUE_STYLE.photo.label;
  return (
    <div
      ref={ref}
      className="caption-in w-[min(340px,calc(100vw-7rem))] -rotate-2 rounded-lg bg-[#fbfaf5] p-2.5 pb-3.5 text-[#151a13] shadow-[0_24px_60px_rgb(0_0_0/0.5)] sm:w-[380px]"
    >
      {/* An object URL from the user's own file: next/image can't optimise it and doesn't need to. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo.url} alt={cue.text} width={photo.width} height={photo.height} className="block aspect-[4/3] max-h-[34vh] w-full rounded object-cover" />
      <div className="mt-2.5 flex items-center gap-2 px-1 font-mono text-[10.5px] uppercase tracking-[0.16em] text-[#c4561f]">
        {label}
        {speaking && (
          <span className="ml-auto inline-flex items-center gap-2 font-sans normal-case tracking-normal text-[#566050]" aria-label="Narrating">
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
      <div className="mt-1 text-balance px-1 font-display text-xl font-bold leading-tight tracking-tight sm:text-2xl">{cue.text}</div>
      {cue.detail && <div className="mt-1 px-1 font-mono text-xs text-[#566050]">{cue.detail}</div>}
    </div>
  );
}
