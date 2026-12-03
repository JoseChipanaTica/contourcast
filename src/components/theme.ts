import type { CueKind } from "@/lib/types";

export const CUE_STYLE: Record<CueKind, { color: string; label: string }> = {
  start: { color: "#ffb347", label: "Briefing" },
  climb: { color: "#ff7a45", label: "Climb" },
  descent: { color: "#4cc3ff", label: "Descent" },
  "false-summit": { color: "#ffd166", label: "False summit" },
  water: { color: "#5ee6c8", label: "Water" },
  exposure: { color: "#ff4d6d", label: "Exposure" },
  summit: { color: "#ffffff", label: "Summit" },
  finish: { color: "#ffb347", label: "Finish" },
};

export const ROUTE_GLOW = "#ffb347";
export const ROUTE_TRAVELED = "#fff4d6";
