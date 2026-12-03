"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CaptionsIcon, FilmIcon, MusicIcon, PauseIcon, PlayIcon, ReplayIcon, ViewIcon, VoiceIcon } from "./icons";
import type { Voice } from "./narrator";
import { VIDEO_FORMATS, type VideoFormat } from "./recorder";
import { ViewPanel, type ViewSettings } from "./ViewControls";

/** Label that slides out to the left of a rail button on hover or keyboard focus. */
function Tip({ children }: { children: ReactNode }) {
  return (
    <span className="glass pointer-events-none absolute right-full top-1/2 mr-3 -translate-y-1/2 translate-x-1 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs text-white opacity-0 transition duration-150 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100">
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
        active ? "bg-lime text-lime-ink" : "text-white/85 hover:bg-white/10 hover:text-white"
      }`}
    >
      {icon}
      {!(opensPanel && active) && <Tip>{hint ?? label}</Tip>}
    </button>
  );
}

const Rule = () => <span className="my-1 h-px w-6 bg-white/15" aria-hidden />;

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
  view: ViewSettings;
  editing: boolean;
  onEdit?: () => void;
  format: VideoFormat;
  onFormat: (f: VideoFormat) => void;
  recording: "idle" | "recording" | "saving";
  onRecord: () => void;
}) {
  const [open, setOpen] = useState<"view" | "format" | null>(null);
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

  const toggle = (panel: "view" | "format") => setOpen((o) => (o === panel ? null : panel));
  const playLabel = done ? "Replay" : playing ? "Pause" : "Play";

  return (
    <div ref={root} className="relative">
      <div className="glass flex flex-col items-center gap-1 rounded-full p-1.5 shadow-[0_12px_36px_rgb(0_0_0/0.35)]" role="toolbar" aria-orientation="vertical" aria-label="Flyover controls">
        <RailButton label={playLabel} hint={`${playLabel} (Space)`} icon={done ? <ReplayIcon /> : playing ? <PauseIcon /> : <PlayIcon />} onClick={onTogglePlay} />
        <Rule />
        <RailButton label="Music" hint="Music: builds on climbs, ducks under captions" icon={<MusicIcon />} active={musicOn} onClick={onMusic} />
        <RailButton
          label="Narration"
          hint={voice === "browser" ? "Narration (browser voice: not in recordings)" : "Narration: a voice reads each moment"}
          icon={<VoiceIcon />}
          active={narrate}
          onClick={onNarrate}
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
          className="group relative mt-1 grid h-10 w-10 place-items-center rounded-full bg-rose hover:brightness-110 disabled:cursor-default"
        >
          <span className={`h-3 w-3 rounded-full bg-[#1a0508] ${recording === "recording" ? "animate-pulse" : ""}`} />
          {recording === "idle" ? (
            <Tip>Record a {format} video</Tip>
          ) : (
            // While recording, the timer stays visible instead of waiting for a hover.
            <span className="pointer-events-none absolute right-full top-1/2 mr-3 -translate-y-1/2 whitespace-nowrap rounded-full bg-rose px-3 py-1 font-mono text-xs font-semibold text-[#1a0508]">
              {recording === "recording" ? `REC ${elapsed(recordedMs)}` : "Saving…"}
            </span>
          )}
        </button>
      </div>

      {open === "view" && (
        <div className="absolute right-full top-1/2 z-30 mr-3 -translate-y-1/2">
          <ViewPanel {...view} />
        </div>
      )}
      {open === "format" && (
        <div className="glass absolute bottom-0 right-full z-30 mr-3 grid w-[200px] gap-1 rounded-2xl p-2 shadow-[0_20px_50px_rgb(0_0_0/0.45)]" role="group" aria-label="Video format">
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
              className={`flex items-center justify-between rounded-xl px-3 py-2 text-left text-sm ${format === f ? "bg-lime font-semibold text-lime-ink" : "hover:bg-white/10"}`}
            >
              <span className="font-mono">{f}</span>
              <span className={`text-xs ${format === f ? "text-lime-ink/70" : "text-white/55"}`}>{f === "16:9" ? "YouTube, web" : f === "9:16" ? "Reels, TikTok" : "Feeds"}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
