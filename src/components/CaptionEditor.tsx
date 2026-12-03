"use client";

import { useRef, useState } from "react";
import { formatDistance } from "@/lib/captions";
import type { Cue } from "@/lib/types";
import { CameraIcon } from "./icons";
import { CUE_STYLE } from "./theme";

export interface CaptionEdits {
  onEdit: (id: string, change: { text: string; detail?: string }) => void;
  onDelete: (id: string) => void;
  onAdd: (at: number, text: string) => void;
  /** Photos are placed by GPS or time; `at` is the fallback (the camera's position). */
  onAddPhotos: (files: File[], at: number) => void;
}

/** Side drawer: rewrite or remove any caption, or add your own at the camera's position. */
export function CaptionEditor({
  cues,
  getPosition,
  onClose,
  onEdit,
  onDelete,
  onAdd,
  onAddPhotos,
}: CaptionEdits & { cues: Cue[]; getPosition: () => number; onClose: () => void }) {
  const [draft, setDraft] = useState("");
  const photoInput = useRef<HTMLInputElement>(null);
  const placed = cues.filter((c) => c.kind === "photo");
  const field = "w-full rounded-lg border border-line-2 bg-ink/60 px-2.5 py-1.5 text-sm text-fg outline-none focus:border-lime/70";

  return (
    <aside className="glass absolute bottom-3 right-[64px] top-24 z-30 flex w-[min(380px,calc(100%-1.5rem))] flex-col rounded-2xl shadow-[0_20px_50px_rgb(0_0_0/0.5)] sm:right-[76px] max-sm:fixed max-sm:inset-x-0 max-sm:bottom-[var(--bar-h)] max-sm:top-[28dvh] max-sm:w-auto max-sm:rounded-b-none max-sm:bg-panel max-sm:backdrop-blur-none">
      <header className="flex items-center justify-between border-b border-line-2 px-4 py-3">
        <h2 className="font-display text-base font-bold">Captions</h2>
        <button onClick={onClose} className="rounded-full px-2.5 py-1 text-sm text-muted hover:bg-fg/10 hover:text-fg">
          Done
        </button>
      </header>

      <form
        className="grid gap-2 border-b border-line-2 px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          onAdd(getPosition(), draft.trim());
          setDraft("");
        }}
      >
        <label htmlFor="new-caption" className="text-xs text-muted">
          Add a caption where the camera is now (drag the profile to move it)
        </label>
        <div className="flex gap-2">
          <input id="new-caption" value={draft} maxLength={60} onChange={(e) => setDraft(e.target.value)} placeholder="Where I lost my sunglasses" className={field} />
          <button type="submit" className="shrink-0 rounded-lg bg-lime px-3 text-sm font-semibold text-lime-ink hover:brightness-110">
            Add
          </button>
        </div>
      </form>

      <div className="flex items-center gap-3 border-b border-line-2 px-4 py-3">
        <button
          type="button"
          onClick={() => photoInput.current?.click()}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-line-2 px-3 py-1.5 text-sm font-medium hover:border-lime/70"
        >
          <CameraIcon size={16} />
          Add photos
        </button>
        <p className="text-[11px] leading-snug text-muted">
          {placed.length ? `${placed.length} placed. ` : ""}Placed by GPS, or by time when your track has times; otherwise where the camera is. Or drop them on the flyover.
        </p>
        <input
          ref={photoInput}
          type="file"
          accept="image/*,.heic,.heif"
          multiple
          className="hidden"
          aria-label="Add photos"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            if (files.length) onAddPhotos(files, getPosition());
            e.target.value = "";
          }}
        />
      </div>

      <ol className="flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {cues.map((c) => (
          <li key={c.id} className="rounded-xl bg-fg/[0.04] p-2.5">
            <div className="mb-1.5 flex items-center gap-2 text-[11px]">
              <span className="h-2 w-2 rotate-45" style={{ background: CUE_STYLE[c.kind].color }} />
              <span className="font-mono uppercase tracking-[0.14em]" style={{ color: CUE_STYLE[c.kind].color }}>
                {CUE_STYLE[c.kind].label}
              </span>
              <span className="font-mono text-faint">
                {formatDistance(c.at)}
                {c.kind === "photo" && ` · ${c.facts.placed === "gps" ? "GPS" : c.facts.placed === "time" ? "by time" : "at the camera"}`}
              </span>
              <button onClick={() => onDelete(c.id)} className="ml-auto rounded px-1.5 text-faint hover:text-rose" aria-label={`Remove caption: ${c.text}`}>
                Remove
              </button>
            </div>
            {c.photo && (
              // eslint-disable-next-line @next/next/no-img-element -- an object URL from the user's own file
              <img src={c.photo.url} alt="" className="mb-1.5 h-24 w-full rounded-lg object-cover" />
            )}
            {/* Keyed on the text so a Claude rewrite arriving later refreshes the field. */}
            <input
              key={`t-${c.text}`}
              defaultValue={c.text}
              maxLength={60}
              aria-label="Caption"
              onBlur={(e) => e.target.value.trim() && e.target.value !== c.text && onEdit(c.id, { text: e.target.value.trim(), detail: c.detail })}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              className={`${field} font-semibold`}
            />
            <input
              key={`d-${c.detail ?? ""}`}
              defaultValue={c.detail ?? ""}
              maxLength={90}
              aria-label="Detail line"
              placeholder="Detail line (optional)"
              onBlur={(e) => e.target.value !== (c.detail ?? "") && onEdit(c.id, { text: c.text, detail: e.target.value.trim() || undefined })}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              className={`${field} mt-1.5 font-mono text-xs text-fg/80`}
            />
          </li>
        ))}
      </ol>
    </aside>
  );
}
