import type { CueKind } from "@/lib/types";

export const CUE_STYLE: Record<CueKind, { color: string; label: string }> = {
  start: { color: "#dff27a", label: "Briefing" },
  climb: { color: "#ff8a50", label: "Climb" },
  descent: { color: "#8ec5d6", label: "Descent" },
  "false-summit": { color: "#ffd166", label: "False summit" },
  water: { color: "#6fe3cf", label: "Water" },
  exposure: { color: "#ff5d7a", label: "Exposure" },
  summit: { color: "#ffffff", label: "Summit" },
  finish: { color: "#dff27a", label: "Finish" },
  note: { color: "#c9b6ff", label: "Your note" },
  photo: { color: "#ff9a6b", label: "Your photo" },
};

/** Accent: traveled route glow, profile fill, primary buttons. */
export const LIME = "#dff27a";
/** Traveled part of the route. */
export const ROUTE_DONE = "#fbfff0";
/** The route still ahead, drawn dashed. */
export const ROUTE_AHEAD = "#ffffff";
/** Page background behind the flyover (dark in both themes). */
export const INK = "#0a0d0b";
