"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CaptionsIcon, FilmIcon, MusicIcon, PauseIcon, PlayIcon, ReplayIcon, ViewIcon, VoiceIcon } from "./icons";
import { LANGUAGES, type LanguageCode } from "@/lib/languages";
import type { Voice } from "./narrator";
import { VIDEO_FORMATS, type VideoFormat } from "./recorder";
import { useIsPhone } from "./phone";
import { ViewPanel, type ViewSettings } from "./ViewControls";

/** Label that slides out to the left of a rail button on hover or keyboard focus. */
function Tip({ children }: { children: ReactNode }) {
  return (
    <span className="glass pointer-events-none absolute right-full top-1/2 mr-3 -translate-y-1/2 translate-x-1 whitespace-nowrap max-sm:hidden rounded-lg px-2.5 py-1 text-xs text-fg opacity-0 transition duration-150 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100">
      {children}
    </span>
  );
}

function RailButton({
  label,
  hint,
  icon,
  active,
  onClick,
  expanded,
  opensPanel = false,
}: {
  label: string;
  /** Longer explanation for the tooltip; the label is what screen readers hear. */
  hint?: string;
  icon: ReactNode;
  active?: boolean;
  onClick: () => void;
  expanded?: boolean;
  /** Opens a panel beside the rail: its tooltip would sit on top of that panel, so hide it while open. */
  opensPanel?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={expanded == null ? active : undefined}
      aria-expanded={expanded}
      className={`group relative grid h-10 w-10 place-items-center rounded-full transition-colors ${
        active ? "bg-lime text-lime-ink" : "text-fg/85 hover:bg-fg/10 hover:text-fg"
      }`}
    >
      {icon}
      {!(opensPanel && active) && <Tip>{hint ?? label}</Tip>}
    </button>
  );
}

const Rule = () => <span className="my-1 h-px w-6 bg-fg/15 max-sm:mx-0.5 max-sm:my-0 max-sm:h-6 max-sm:w-px" aria-hidden />;

function elapsed(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * The flyover's controls as a slim vertical rail on the map's right edge, grouped top to bottom:
 * playback | sound | view and captions | format and record. Icons only, with tooltips; panels open
 * to the left so they never cover the rail.
 */
export function Rail({
  playing,
  done,
  onTogglePlay,
  musicOn,
  onMusic,
  narrate,
  onNarrate,
  voice,
  language,
  onLanguage,
  view,
  editing,
  onEdit,
  format,
  onFormat,
  recording,
  onRecord,
}: {
  playing: boolean;
  done: boolean;
  onTogglePlay: () => void;
  musicOn: boolean;
  onMusic: () => void;
  narrate: boolean;
  onNarrate: () => void;
  /** The voice narration is actually using, once a line has played. */
  voice: Voice | null;
  /** What the captions and narration are written in. */
  language: LanguageCode;
  onLanguage: (code: LanguageCode) => void;
  view: ViewSettings;
  editing: boolean;
  onEdit?: () => void;
  format: VideoFormat;
  onFormat: (f: VideoFormat) => void;
  recording: "idle" | "recording" | "saving";
  onRecord: () => void;
}) {
  const [open, setOpen] = useState<"voice" | "view" | "format" | null>(null);
  const [recordedMs, setRecordedMs] = useState(0);
  const root = useRef<HTMLDivElement>(null);

  // Close an open panel on outside click or Escape.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(null);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  useEffect(() => {
    if (recording !== "recording") return;
    const start = Date.now();
    const t = setInterval(() => setRecordedMs(Date.now() - start), 250);
    return () => clearInterval(t);
  }, [recording]);

  const phone = useIsPhone();
  const toggle = (panel: "voice" | "view" | "format") => setOpen((o) => (o === panel ? null : panel));
  const playLabel = done ? "Replay" : playing ? "Pause" : "Play";

  return (
    <div ref={root} className="relative">
      {/* A vertical rail on the map's right edge; on a phone, a bar across the bottom within thumb reach. */}
      <div
        className="glass flex flex-col items-center gap-1 rounded-full p-1.5 shadow-[0_12px_36px_rgb(0_0_0/0.35)] max-sm:h-[var(--bar-h)] max-sm:w-full max-sm:flex-row max-sm:justify-around max-sm:rounded-none max-sm:border-x-0 max-sm:border-b-0 max-sm:bg-ink max-sm:px-2 max-sm:pb-[env(safe-area-inset-bottom)] max-sm:shadow-none"
        role="toolbar"
        aria-orientation={phone ? "horizontal" : "vertical"}
        aria-label="Flyover controls"
      >
        <RailButton label={playLabel} hint={`${playLabel} (Space)`} icon={done ? <ReplayIcon /> : playing ? <PauseIcon /> : <PlayIcon />} onClick={onTogglePlay} />
        <Rule />
        <RailButton label="Music" hint="Music: builds on climbs, ducks under captions" icon={<MusicIcon />} active={musicOn} onClick={onMusic} />
        <RailButton
          label="Narration and language"
          hint={voice === "browser" ? "Narration (browser voice: not in recordings)" : "Narration and language"}
          icon={<VoiceIcon />}
          active={narrate || open === "voice"}
          expanded={open === "voice"}
          onClick={() => toggle("voice")}
          opensPanel
        />
        <Rule />
        <RailButton label="View" hint="View: camera, light, pace" icon={<ViewIcon />} active={open === "view"} expanded={open === "view"} onClick={() => toggle("view")} opensPanel />
        {onEdit && <RailButton label="Edit captions" icon={<CaptionsIcon />} active={editing} onClick={onEdit} opensPanel />}
        <Rule />
        <RailButton label={`Video format: ${format}`} icon={<FilmIcon />} active={open === "format"} expanded={open === "format"} onClick={() => toggle("format")} opensPanel />
        <button
          type="button"
          onClick={() => {
            setRecordedMs(0);
            onRecord();
          }}
          disabled={recording !== "idle"}
          aria-label={recording === "recording" ? `Recording ${elapsed(recordedMs)}` : recording === "saving" ? "Saving video" : `Record a ${format} video`}
          className="group relative mt-1 grid h-10 w-10 place-items-center rounded-full bg-rose hover:brightness-110 disabled:cursor-default max-sm:mt-0"
        >
          <span className={`h-3 w-3 rounded-full bg-[#1a0508] ${recording === "recording" ? "animate-pulse" : ""}`} />
          {recording === "idle" ? (
            <Tip>Record a {format} video</Tip>
          ) : (
            // While recording, the timer stays visible instead of waiting for a hover.
            <span className="pointer-events-none absolute right-full top-1/2 mr-3 -translate-y-1/2 whitespace-nowrap rounded-full bg-rose px-3 py-1 font-mono text-xs font-semibold text-[#1a0508] max-sm:bottom-full max-sm:right-0 max-sm:top-auto max-sm:mb-2 max-sm:mr-0 max-sm:translate-y-0">
              {recording === "recording" ? `REC ${elapsed(recordedMs)}` : "Saving…"}
            </span>
          )}
        </button>
      </div>

      {open === "voice" && (
        <div className="glass absolute right-full top-1/2 z-30 mr-3 grid w-[300px] -translate-y-1/2 gap-3 rounded-2xl p-4 shadow-[0_20px_50px_rgb(0_0_0/0.45)] max-sm:fixed max-sm:inset-x-0 max-sm:bottom-[var(--bar-h)] max-sm:top-auto max-sm:right-0 max-sm:mr-0 max-sm:w-auto max-sm:bg-panel max-sm:backdrop-blur-none max-sm:translate-y-0 max-sm:max-h-[62dvh] max-sm:overflow-y-auto max-sm:rounded-b-none">
          <button type="button" role="switch" aria-checked={narrate} onClick={onNarrate} className="flex items-center justify-between text-sm font-semibold">
            Narration
            <span className={`relative h-6 w-10 rounded-full transition-colors ${narrate ? "bg-lime" : "bg-fg/20"}`} aria-hidden>
              <span className={`absolute top-1 h-4 w-4 rounded-full transition-all ${narrate ? "right-1 bg-lime-ink" : "left-1 bg-fg/70"}`} />
            </span>
          </button>
          <div role="group" aria-label="Language of captions and narration">
            <div className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted">Language · captions and voice</div>
            <div className="grid grid-cols-2 gap-1">
              {LANGUAGES.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  lang={l.code}
                  aria-pressed={language === l.code}
                  onClick={() => onLanguage(l.code)}
                  className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-sm ${language === l.code ? "bg-lime font-semibold text-lime-ink" : "hover:bg-fg/10"}`}
                >
                  {l.label}
                  <span className={`font-mono text-[10px] uppercase ${language === l.code ? "text-lime-ink/70" : "text-muted"}`}>{l.code}</span>
                </button>
              ))}
            </div>
          </div>
          <p className="text-[11px] text-muted">
            {voice === "browser" ? "Using the browser's voice, which recordings can't capture. " : ""}Units stay metric. Without Claude, captions use the built-in English ones.
          </p>
        </div>
      )}
      {open === "view" && (
        <div className="absolute right-full top-1/2 z-30 mr-3 -translate-y-1/2 max-sm:fixed max-sm:inset-x-0 max-sm:bottom-[var(--bar-h)] max-sm:top-auto max-sm:right-0 max-sm:mr-0 max-sm:w-auto max-sm:bg-panel max-sm:backdrop-blur-none max-sm:translate-y-0 max-sm:max-h-[62dvh] max-sm:overflow-y-auto max-sm:rounded-b-none">
          <ViewPanel {...view} />
        </div>
      )}
      {open === "format" && (
        <div className="glass absolute bottom-0 right-full z-30 mr-3 grid w-[200px] gap-1 rounded-2xl p-2 shadow-[0_20px_50px_rgb(0_0_0/0.45)] max-sm:fixed max-sm:inset-x-0 max-sm:bottom-[var(--bar-h)] max-sm:top-auto max-sm:right-0 max-sm:mr-0 max-sm:w-auto max-sm:bg-panel max-sm:backdrop-blur-none max-sm:translate-y-0 max-sm:max-h-[62dvh] max-sm:overflow-y-auto max-sm:rounded-b-none" role="group" aria-label="Video format">
          {VIDEO_FORMATS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => {
                onFormat(f);
                setOpen(null);
              }}
              disabled={recording !== "idle"}
              aria-pressed={format === f}
              className={`flex items-center justify-between rounded-xl px-3 py-2 text-left text-sm ${format === f ? "bg-lime font-semibold text-lime-ink" : "hover:bg-fg/10"}`}
            >
              <span className="font-mono">{f}</span>
              <span className={`text-xs ${format === f ? "text-lime-ink/70" : "text-muted"}`}>{f === "16:9" ? "YouTube, web" : f === "9:16" ? "Reels, TikTok" : "Feeds"}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
