import { LIME, ROUTE_AHEAD, ROUTE_DONE } from "./theme";

// Route looks: how the track is drawn on the map, the position marker, the stats block and the accent
// colour of the profile and recordings. "ember" is the default; "glow" and "classic" are kept as
// alternatives in View.

export type LookId = "ember" | "glow" | "classic";

interface Line {
  color: string;
  width: number;
  opacity: number;
  blur?: number;
  /** Dash pattern in line widths; omit for a solid line. */
  dash?: [number, number];
}

export interface Look {
  id: LookId;
  label: string;
  /** Profile fill, recorder accents, marker. */
  accent: string;
  /** The route still ahead: a casing/halo under a line. */
  aheadUnder: Line;
  ahead: Line;
  /** The part already flown, bottom to top. Each is drawn with a gradient that stops at the camera. */
  done: [Line, Line, Line];
  /** Head marker style: a frosted disc with an arrow, a solid dot or a glowing spark. */
  marker: "glass" | "dot" | "spark";
  /** Green dot where the route starts. */
  startDot: boolean;
  hud: "classic" | "stats" | "story";
}

const OFF: Line = { color: "#000000", width: 0, opacity: 0 };

export const LOOKS: Record<LookId, Look> = {
  ember: {
    id: "ember",
    label: "Ember",
    accent: "#ff6b2c",
    aheadUnder: { color: "#2a0d02", width: 7, opacity: 0.55 },
    ahead: { color: "#ff6b2c", width: 3.6, opacity: 0.6 },
    done: [{ color: "#2a0d02", width: 8, opacity: 0.6 }, { color: "#ff6b2c", width: 4.6, opacity: 1 }, OFF],
    marker: "dot",
    startDot: true,
    hud: "stats",
  },
  glow: {
    id: "glow",
    label: "Glow",
    accent: "#ff9a3c",
    aheadUnder: { color: "#ff9a3c", width: 6, opacity: 0.35, blur: 4 },
    ahead: { color: "#ffc27a", width: 1.8, opacity: 0.6 },
    done: [
      { color: "#ff8a2c", width: 14, opacity: 0.85, blur: 8 },
      { color: "#ffb347", width: 5, opacity: 1, blur: 1.5 },
      { color: "#fff6d6", width: 2.2, opacity: 1 },
    ],
    marker: "spark",
    startDot: false,
    hud: "story",
  },
  classic: {
    id: "classic",
    label: "Classic",
    accent: LIME,
    aheadUnder: { color: "#000000", width: 5, opacity: 0.35, blur: 1 },
    ahead: { color: ROUTE_AHEAD, width: 2.4, opacity: 0.92, dash: [1.6, 2.2] },
    done: [{ color: LIME, width: 10, opacity: 0.55, blur: 5 }, { color: ROUTE_DONE, width: 3.4, opacity: 1 }, OFF],
    marker: "glass",
    startDot: false,
    hud: "classic",
  },
};

export const LOOK_IDS: LookId[] = ["ember", "glow", "classic"];
export const DEFAULT_LOOK: LookId = "ember";
const STORAGE_KEY = "cc-look";

export function savedLook(): LookId {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === "ember" || v === "glow" || v === "classic") return v;
  } catch {}
  return DEFAULT_LOOK;
}

export function saveLook(id: LookId) {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {}
}
