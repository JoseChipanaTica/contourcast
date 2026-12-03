"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CaptionsIcon, MusicIcon, PauseIcon, PlayIcon, ReplayIcon, ViewIcon, VoiceIcon } from "./icons";
import type { Voice } from "./narrator";
import { VIDEO_FORMATS, type VideoFormat } from "./recorder";
import { ViewPanel, type ViewSettings } from "./ViewControls";

/** One control in the dock: a pill with an icon and, on wide screens, a label. Lime when on. */
function DockButton({
  label,
  icon,
  active,
  onClick,
  title,
  showLabel = true,
  ...rest
}: {
  label: string;
  icon: ReactNode;
  active?: boolean;
  onClick: () => void;
  title?: string;
  showLabel?: boolean;
  "aria-expanded"?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      title={title ?? label}
      className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full text-[13px] transition-colors ${showLabel ? "w-9 sm:w-auto sm:px-3" : "w-9"} ${
        active ? "bg-lime font-semibold text-lime-ink" : "text-white/85 hover:bg-white/10 hover:text-white"
      }`}
      {...rest}
    >
      {icon}
      {showLabel && <span className="hidden sm:inline">{label}</span>}
    </button>
  );
}

const Divider = () => <span className="mx-0.5 h-5 w-px shrink-0 bg-white/15" aria-hidden />;

function elapsed(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * The flyover's controls in one bar, grouped as: playback | sound | how it looks and what it says |
 * recording. Panels (View) open below it.
 */
export function Dock({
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
  const [viewOpen, setViewOpen] = useState(false);
  const [recordedMs, setRecordedMs] = useState(0);
  const root = useRef<HTMLDivElement>(null);

  // Close the View panel on outside click or Escape.
  useEffect(() => {
    if (!viewOpen) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setViewOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setViewOpen(false);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [viewOpen]);

  // Recording timer.
  useEffect(() => {
    if (recording !== "recording") return;
    const start = Date.now();
    const t = setInterval(() => setRecordedMs(Date.now() - start), 250);
    return () => clearInterval(t);
  }, [recording]);

  const voiceNote =
    voice === "browser"
      ? "Narration is using your browser's voice (studio voice unavailable). Recordings won't include it."
      : "Read each caption aloud with a narrator voice. Included in recordings.";

  return (
    <div ref={root} className="relative min-w-0 max-w-full">
      <div className="glass flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1.5 shadow-[0_12px_36px_rgb(0_0_0/0.35)] [scrollbar-width:none]" role="toolbar" aria-label="Flyover controls">
        <DockButton
          label={done ? "Replay" : playing ? "Pause" : "Play"}
          icon={done ? <ReplayIcon /> : playing ? <PauseIcon /> : <PlayIcon />}
          onClick={onTogglePlay}
          showLabel={false}
          title={`${done ? "Replay" : playing ? "Pause" : "Play"} (Space)`}
        />
        <Divider />
        <DockButton label="Music" icon={<MusicIcon />} active={musicOn} onClick={onMusic} title="A generated score that builds on climbs and ducks under captions. Included in recordings." />
        <DockButton label="Narration" icon={<VoiceIcon />} active={narrate} onClick={onNarrate} title={voiceNote} />
        <Divider />
        <DockButton label="View" icon={<ViewIcon />} active={viewOpen} onClick={() => setViewOpen((o) => !o)} aria-expanded={viewOpen} title="Camera, light and pace" />
        {onEdit && <DockButton label="Captions" icon={<CaptionsIcon />} active={editing} onClick={onEdit} title="Rewrite, remove or add captions" />}
        <Divider />
        <div className="hidden shrink-0 items-center rounded-full bg-black/25 p-0.5 sm:flex" role="group" aria-label="Video format">
          {VIDEO_FORMATS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => onFormat(f)}
              disabled={recording !== "idle"}
              aria-pressed={format === f}
              className={`h-8 rounded-full px-2.5 font-mono text-[11px] ${format === f ? "bg-white/90 text-black" : "text-white/65 hover:text-white"} disabled:opacity-50`}
            >
              {f}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            setRecordedMs(0);
            onRecord();
          }}
          disabled={recording !== "idle"}
          className="ml-0.5 inline-flex h-9 shrink-0 items-center gap-2 rounded-full bg-rose px-3.5 text-[13px] font-semibold text-[#1a0508] hover:brightness-110 disabled:cursor-default"
        >
          <span className={`h-2.5 w-2.5 rounded-full bg-[#1a0508] ${recording === "recording" ? "animate-pulse" : ""}`} />
          {recording === "recording" ? `Recording ${elapsed(recordedMs)}` : recording === "saving" ? "Saving…" : "Record"}
        </button>
      </div>
      {viewOpen && (
        <div className="absolute left-1/2 top-full z-30 mt-2 -translate-x-1/2">
          <ViewPanel {...view} />
        </div>
      )}
    </div>
  );
}
