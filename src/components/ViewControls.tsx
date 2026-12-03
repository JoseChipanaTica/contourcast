"use client";

import { CAMERA_STYLES, type CameraStyle } from "@/lib/camera";
import { LIGHT_MODES, type LightMode } from "@/lib/light";
import { LOOK_IDS, LOOKS, type LookId } from "./looks";

export type Pace = "steady" | "real";

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted">{label}</div>
      <div className="flex flex-wrap gap-1" role="group" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.id}
            onClick={() => onChange(o.id)}
            aria-pressed={value === o.id}
            className={`rounded-full px-3 py-1 text-xs ${value === o.id ? "bg-lime font-semibold text-lime-ink" : "bg-fg/[0.06] text-fg/80 hover:bg-fg/[0.12]"}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export interface ViewSettings {
  look: LookId;
  onLook: (l: LookId) => void;
  camera: CameraStyle;
  onCamera: (c: CameraStyle) => void;
  light: LightMode;
  onLight: (l: LightMode) => void;
  /** What "Auto" is doing right now, e.g. "Golden light · from GPX time". */
  lightNote: string;
  pace: Pace;
  onPace: (p: Pace) => void;
  hasTimes: boolean;
}

/** Camera style, lighting and pace: changes how the flyover looks, not what it says. */
export function ViewPanel({ look, onLook, camera, onCamera, light, onLight, lightNote, pace, onPace, hasTimes }: ViewSettings) {
  return (
    <div className="glass grid w-[300px] gap-4 rounded-2xl p-4 shadow-[0_20px_50px_rgb(0_0_0/0.45)] max-sm:w-full max-sm:rounded-b-none max-sm:bg-panel max-sm:backdrop-blur-none">
      <Segmented label="Look" value={look} onChange={onLook} options={LOOK_IDS.map((id) => ({ id, label: LOOKS[id].label }))} />
      <Segmented
        label="Camera"
        value={camera}
        onChange={onCamera}
        options={(Object.keys(CAMERA_STYLES) as CameraStyle[]).map((id) => ({ id, label: CAMERA_STYLES[id].label }))}
      />
      <div>
        <Segmented label="Light" value={light} onChange={onLight} options={LIGHT_MODES} />
        <p className="mt-1.5 text-[11px] text-muted">{lightNote}</p>
      </div>
      <div>
        <Segmented
          label="Pace"
          value={hasTimes ? pace : "steady"}
          onChange={onPace}
          options={hasTimes ? [{ id: "steady", label: "Steady" }, { id: "real", label: "Real pace" }] : [{ id: "steady", label: "Steady" }]}
        />
        <p className="mt-1.5 text-[11px] text-muted">
          {hasTimes
            ? "Real pace follows your GPX timestamps: the camera slows where you slowed."
            : "This GPX has no timestamps, so the camera flies at a steady pace."}
        </p>
      </div>
    </div>
  );
}
