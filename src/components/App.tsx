"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { analyzeGpx, fetchAiCaptions, type AnalyzedTrack } from "@/lib/analyze";
import type { Cue } from "@/lib/types";

const Stage = dynamic(() => import("./Stage"), {
  ssr: false,
  loading: () => (
    <div className="fixed inset-0 grid place-items-center bg-[#05080d] text-sm tracking-wide text-white/60">
      Loading terrain…
    </div>
  ),
});

const SAMPLE = { url: "/samples/mount-whitney.gpx", name: "Mount Whitney Trail" };

type State =
  | { status: "idle"; error?: string }
  | { status: "analyzing"; name: string }
  | { status: "ready"; track: AnalyzedTrack; cues: Cue[]; ai: "pending" | "claude" | "template"; key: number };

export default function App() {
  const [state, setState] = useState<State>({ status: "idle" });
  const [dragging, setDragging] = useState(false);
  const aiAbort = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async (xml: string, filename: string) => {
    aiAbort.current?.abort();
    setState({ status: "analyzing", name: filename });
    let track: AnalyzedTrack;
    try {
      track = await analyzeGpx(xml, filename);
    } catch (e) {
      setState({ status: "idle", error: (e as Error).message });
      return;
    }
    const key = Date.now();
    setState({ status: "ready", track, cues: track.cues, ai: "pending", key });

    const abort = new AbortController();
    aiAbort.current = abort;
    try {
      const upgrades = await fetchAiCaptions(track, abort.signal);
      setState((s) =>
        s.status === "ready" && s.key === key
          ? {
              ...s,
              ai: upgrades.size ? "claude" : "template",
              cues: s.cues.map((c) => {
                const u = upgrades.get(c.id);
                return u ? { ...c, text: u.text, detail: u.detail || c.detail } : c;
              }),
            }
          : s,
      );
    } catch {
      setState((s) => (s.status === "ready" && s.key === key ? { ...s, ai: "template" } : s));
    }
  }, []);

  const loadFile = useCallback(
    async (file: File) => {
      if (!/\.gpx$/i.test(file.name) && !file.type.includes("gpx") && !file.type.includes("xml")) {
        setState({ status: "idle", error: "Drop a .gpx file — export one from Strava, Garmin, Komoot or AllTrails." });
        return;
      }
      load(await file.text(), file.name);
    },
    [load],
  );

  const loadSample = useCallback(async () => {
    const res = await fetch(SAMPLE.url);
    load(await res.text(), SAMPLE.name);
  }, [load]);

  // Drop a GPX anywhere, any time — including mid-flyover.
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      depth++;
      setDragging(true);
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const file = e.dataTransfer?.files[0];
      if (file) loadFile(file);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [loadFile]);

  // `/?sample` jumps straight into the demo flyover.
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("sample")) return;
    const t = setTimeout(loadSample, 0);
    return () => clearTimeout(t);
  }, [loadSample]);

  return (
    <>
      {state.status === "ready" ? (
        <Stage
          key={state.key}
          track={state.track}
          cues={state.cues}
          aiStatus={state.ai}
          onNewTrack={() => setState({ status: "idle" })}
        />
      ) : (
        <Landing
          analyzing={state.status === "analyzing"}
          error={state.status === "idle" ? state.error : undefined}
          onPick={() => fileInput.current?.click()}
          onSample={loadSample}
        />
      )}

      <input
        ref={fileInput}
        type="file"
        accept=".gpx,application/gpx+xml,application/xml,text/xml"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) loadFile(file);
          e.target.value = "";
        }}
      />

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-[#05080d]/80 backdrop-blur-sm">
          <div className="rounded-3xl border-2 border-dashed border-amber-300/70 px-16 py-12 text-center">
            <div className="text-3xl font-bold text-white">Drop it.</div>
            <div className="mt-2 text-white/60">We&apos;ll fly it.</div>
          </div>
        </div>
      )}
    </>
  );
}

function Landing({
  analyzing,
  error,
  onPick,
  onSample,
}: {
  analyzing: boolean;
  error?: string;
  onPick: () => void;
  onSample: () => void;
}) {
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-[#05080d] px-4 py-16 text-white">
      <Contours />
      <div className="relative z-10 flex w-full max-w-2xl flex-col items-center text-center">
        <div className="text-xs font-semibold uppercase tracking-[0.35em] text-amber-300/90">Contourcast</div>
        <h1 className="mt-5 text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl">
          Your GPX, as a<br />
          <span className="bg-gradient-to-r from-amber-200 via-amber-400 to-orange-500 bg-clip-text text-transparent">
            narrated 3D flyover
          </span>
        </h1>
        <p className="mt-5 max-w-lg text-base text-white/65 sm:text-lg">
          Drop in any track. The camera dives into the terrain and flies your route while AI calls out
          the climbs, false summits and water stops.
        </p>

        <button
          onClick={onPick}
          disabled={analyzing}
          className="group mt-10 w-full max-w-md rounded-3xl border-2 border-dashed border-white/15 bg-white/[0.03] px-8 py-10 transition hover:border-amber-300/60 hover:bg-white/[0.05] disabled:cursor-wait"
        >
          {analyzing ? (
            <div className="flex flex-col items-center gap-3">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-amber-300 border-t-transparent" />
              <div className="text-white/80">Reading the terrain…</div>
            </div>
          ) : (
            <>
              <div className="text-lg font-semibold">Drop a .gpx file here</div>
              <div className="mt-1 text-sm text-white/50">or click to choose one · Strava, Garmin, Komoot, AllTrails</div>
            </>
          )}
        </button>

        {error && <div className="mt-4 text-sm text-red-300">{error}</div>}

        <button
          onClick={onSample}
          disabled={analyzing}
          className="mt-6 rounded-full bg-amber-400 px-6 py-3 text-sm font-semibold text-black shadow-[0_0_40px_rgba(251,191,36,0.35)] transition hover:bg-amber-300 disabled:opacity-60"
        >
          ▶ Try it with Mount Whitney
        </button>

        <ul className="mt-12 grid gap-3 text-left text-sm text-white/55 sm:grid-cols-3 sm:gap-6">
          <li><span className="text-amber-300">Climbs & false summits</span> found from the elevation profile</li>
          <li><span className="text-amber-300">Trail-briefing captions</span> written by Claude from the stats</li>
          <li><span className="text-amber-300">Record a clip</span> of the flyover to share</li>
        </ul>
        <p className="mt-10 text-xs text-white/35">Your track stays in your browser — only segment stats are sent to write captions.</p>
      </div>
    </main>
  );
}

/** Slowly drifting topo lines behind the landing page. */
function Contours() {
  const rings = Array.from({ length: 18 }, (_, i) => i);
  return (
    <svg className="contours pointer-events-none absolute inset-0 h-full w-full opacity-[0.16]" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" aria-hidden>
      {rings.map((i) => {
        const r = 40 + i * 34;
        const wobble = (a: number) => r + Math.sin(a * 3 + i * 0.7) * (8 + i * 1.6) + Math.cos(a * 5 - i) * 6;
        let d = "";
        for (let k = 0; k <= 72; k++) {
          const a = (k / 72) * Math.PI * 2;
          d += `${k ? "L" : "M"}${(820 + Math.cos(a) * wobble(a) * 1.25).toFixed(1)},${(360 + Math.sin(a) * wobble(a)).toFixed(1)}`;
        }
        return <path key={i} d={d + "Z"} fill="none" stroke={i % 5 === 0 ? "#fbbf24" : "#ffffff"} strokeWidth={i % 5 === 0 ? 1.4 : 0.8} />;
      })}
    </svg>
  );
}
