"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { ThemeToggle } from "./landing/ThemeToggle";
import { Logo } from "./Logo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyzeGpx, analyzeProfile, analyzeTrack, cueKey, fetchAiCaptions, withOsm, type AnalyzedTrack } from "@/lib/analyze";
import { decodeShare, encodeShare, shareFragment } from "@/lib/share";
import { ACCEPTED_EXTENSIONS, parseTrackFile } from "@/lib/formats";
import type { Cue } from "@/lib/types";

const Stage = dynamic(() => import("./Stage"), {
  ssr: false,
  loading: () => (
    <div className="fixed inset-0 grid place-items-center bg-ink text-sm tracking-wide text-muted">
      Loading terrain…
    </div>
  ),
});

const SAMPLE = {
  url: "/samples/mount-whitney.gpx",
  /** Claude-written captions and narration, generated once and shipped with the site. */
  captions: "/samples/mount-whitney.captions.json",
  name: "Mount Whitney Trail",
};

type Written = Record<string, { text: string; detail?: string; narration?: string }>;

type State =
  | { status: "idle"; error?: string }
  | { status: "analyzing"; name: string }
  | {
      status: "ready";
      track: AnalyzedTrack;
      cues: Cue[];
      ai: "pending" | "claude" | "template";
      key: number;
      /** The user's rewrites (null = removed), applied on top of whatever the cues currently say. */
      overrides: Record<string, { text: string; detail?: string } | null>;
      /** Captions the user added; never sent to Claude. */
      notes: Cue[];
    };

type Ready = Extract<State, { status: "ready" }>;

/** What the flyover shows: generated captions with the user's edits on top, plus their own notes. */
function shownCues(s: Ready): Cue[] {
  const edited = s.cues.flatMap((c) => {
    const o = s.overrides[c.id];
    if (o === null) return [];
    // An edited caption is read as written, not with the narration Claude wrote for the old one.
    return o ? [{ ...c, text: o.text, detail: o.detail, narration: undefined }] : [c];
  });
  return [...edited, ...s.notes].sort((a, b) => a.at - b.at);
}

export default function App() {
  const [state, setState] = useState<State>({ status: "idle" });
  const [dragging, setDragging] = useState(false);
  const cues = useMemo(() => (state.status === "ready" ? shownCues(state) : []), [state]);

  const editReady = useCallback((fn: (s: Ready) => Partial<Ready>) => {
    setState((s) => (s.status === "ready" ? { ...s, ...fn(s) } : s));
  }, []);
  const edits = useMemo(
    () => ({
      onEdit: (id: string, change: { text: string; detail?: string }) =>
        editReady((s) =>
          s.notes.some((n) => n.id === id)
            ? { notes: s.notes.map((n) => (n.id === id ? { ...n, ...change } : n)) }
            : { overrides: { ...s.overrides, [id]: change } },
        ),
      onDelete: (id: string) =>
        editReady((s) =>
          s.notes.some((n) => n.id === id) ? { notes: s.notes.filter((n) => n.id !== id) } : { overrides: { ...s.overrides, [id]: null } },
        ),
      onAdd: (at: number, text: string) =>
        editReady((s) => ({ notes: [...s.notes, { id: `note-${Date.now()}`, kind: "note" as const, at, text, facts: {} }] })),
    }),
    [editReady],
  );
  const aiAbort = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  /**
   * `read` turns the input into an analysed track (plus, for a shared link, the captions as shared);
   * errors become a message on the upload screen.
   */
  const load = useCallback(async (read: () => Promise<{ track: AnalyzedTrack; sharedCues?: Cue[] }>, filename: string) => {
    aiAbort.current?.abort();
    setState({ status: "analyzing", name: filename });
    let track: AnalyzedTrack;
    let sharedCues: Cue[] | undefined;
    try {
      ({ track, sharedCues } = await read());
    } catch (e) {
      setState({ status: "idle", error: (e as Error).message });
      return;
    }
    const key = Date.now();
    // A shared link brings its captions exactly as the sharer saw them: no Claude call.
    setState({ status: "ready", track, cues: sharedCues ?? track.cues, ai: sharedCues ? "template" : "pending", key, overrides: {}, notes: [] });

    const abort = new AbortController();
    aiAbort.current = abort;
    const update = (fn: (s: Ready) => State) =>
      setState((s) => (s.status === "ready" && s.key === key ? fn(s) : s));

    // What Claude wrote, keyed by cue id + facts so it survives the cue list being rebuilt below.
    const written = new Map<string, { text: string; detail: string; narration?: string }>();
    const applyWritten = (cues: Cue[]) =>
      cues.map((c) => {
        const u = written.get(cueKey(c));
        return u ? { ...c, text: u.text, detail: u.detail || c.detail, narration: u.narration } : c;
      });
    const ask = async (t: AnalyzedTrack, cues: Cue[]) => {
      const upgrades = await fetchAiCaptions(t, abort.signal, cues);
      for (const c of cues) {
        const u = upgrades.get(c.id);
        if (u) written.set(cueKey(c), u);
      }
      return upgrades.size > 0;
    };

    if (sharedCues) {
      // Landmarks still come from OpenStreetMap; the captions stay as shared.
      withOsm(track, abort.signal)
        .then((upgraded) => upgraded && update((s) => ({ ...s, track: upgraded })))
        .catch(() => {});
      return;
    }

    const claude = ask(track, track.cues).catch(() => false);
    claude.then((ok) => update((s) => ({ ...s, ai: ok ? "claude" : "template", cues: applyWritten(s.cues) })));

    // No water in the GPX: look it up on OpenStreetMap, rebuild the cues, keep what Claude already
    // wrote and ask it only about the new ones.
    withOsm(track, abort.signal)
      .then(async (upgraded) => {
        if (!upgraded) return;
        update((s) => ({ ...s, track: upgraded, cues: applyWritten(upgraded.cues) }));
        if (!(await claude)) return;
        const fresh = upgraded.cues.filter((c) => !written.has(cueKey(c)));
        if (fresh.length && (await ask(upgraded, fresh).catch(() => false))) {
          update((s) => ({ ...s, cues: applyWritten(s.cues) }));
        }
      })
      .catch(() => {});
  }, []);

  const loadFile = useCallback(
    async (file: File) => {
      const buf = await file.arrayBuffer();
      load(async () => ({ track: await analyzeTrack(await parseTrackFile(file.name, buf), file.name) }), file.name);
    },
    [load],
  );

  // The sample flies with the captions shipped for it, so the demo never waits on (or pays for) Claude.
  const loadSample = useCallback(async () => {
    const [xml, written] = await Promise.all([
      fetch(SAMPLE.url).then((r) => r.text()),
      fetch(SAMPLE.captions)
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { captions?: Written } | null) => j?.captions ?? {})
        .catch((): Written => ({})),
    ]);
    load(async () => {
      const track = await analyzeGpx(xml, SAMPLE.name);
      // Same cue ids as the analysis produces; anything it no longer emits keeps its template text.
      return { track, sharedCues: track.cues.map((c) => (written[c.id] ? { ...c, ...written[c.id] } : c)) };
    }, SAMPLE.name);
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

  // `/fly?sample` jumps straight into the demo flyover; `/fly#t=…` opens a shared one.
  useEffect(() => {
    const fragment = shareFragment(window.location.hash);
    if (fragment) {
      const t = setTimeout(() => {
        load(async () => {
          const shared = await decodeShare(fragment);
          return { track: await analyzeProfile(shared.profile, shared.water, shared.name), sharedCues: shared.cues };
        }, "Shared flyover");
      }, 0);
      return () => clearTimeout(t);
    }
    if (!new URLSearchParams(window.location.search).has("sample")) return;
    const t = setTimeout(loadSample, 0);
    return () => clearTimeout(t);
  }, [load, loadSample]);

  /** A link that replays this flyover, captions as shown, with nothing stored on a server. */
  const share = useCallback(async () => {
    if (state.status !== "ready") return "";
    const water = state.track.waypoints.filter((w) => w.kind === "water");
    const fragment = await encodeShare(state.track.name, state.track.profile, shownCues(state), water);
    const url = `${window.location.origin}/fly#t=${fragment}`;
    window.history.replaceState(null, "", `/fly#t=${fragment}`);
    return url;
  }, [state]);

  return (
    <>
      {state.status === "ready" ? (
        <Stage
          key={state.key}
          track={state.track}
          cues={cues}
          aiStatus={state.ai}
          onNewTrack={() => {
            window.history.replaceState(null, "", "/fly");
            setState({ status: "idle" });
          }}
          edits={edits}
          onShare={share}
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
        accept={[...ACCEPTED_EXTENSIONS, "application/gpx+xml", "application/vnd.google-earth.kml+xml", "application/xml", "text/xml"].join(",")}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) loadFile(file);
          e.target.value = "";
        }}
      />

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-ink/80 backdrop-blur-sm">
          <div className="rounded-3xl border-2 border-dashed border-lime/70 px-16 py-12 text-center">
            <div className="text-3xl font-bold text-fg">Drop it.</div>
            <div className="mt-2 text-muted">We&apos;ll fly it.</div>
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
    <main className="relative flex min-h-dvh flex-col bg-ink">
      <header className="flex items-center justify-between px-4 py-4 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5 font-display text-[17px] font-extrabold tracking-tight [font-stretch:115%]">
          <Logo />
          Contourcast
        </Link>
        <div className="flex items-center gap-4">
          <a href="https://github.com/JoseChipanaTica/contourcast" className="text-sm text-muted hover:text-fg">
            GitHub
          </a>
          <ThemeToggle />
        </div>
      </header>
      <div className="flex flex-1 items-center justify-center px-4 pb-16">
        <div className="flex w-full max-w-xl flex-col items-center text-center">
          <h1 className="text-balance font-display text-4xl font-black uppercase leading-[0.9] tracking-tight [font-stretch:122%] [word-spacing:0.14em] sm:text-6xl">
            Fly your <span className="text-headline-accent">GPX</span>
          </h1>
          <p className="mt-4 max-w-md text-muted">
            Drop in a track. The camera dives into the terrain, flies your route and calls out the climbs, false
            summits and water stops.
          </p>

          <button
            onClick={onPick}
            disabled={analyzing}
            className="mt-9 w-full rounded-3xl border-[1.5px] border-dashed border-lime/35 bg-fg/[0.02] px-8 py-10 transition hover:border-lime/70 hover:bg-lime/[0.04] disabled:cursor-wait"
          >
            {analyzing ? (
              <div className="flex flex-col items-center gap-3">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-lime border-t-transparent" />
                <div className="text-fg/80">Reading the terrain…</div>
              </div>
            ) : (
              <>
                <div className="font-display text-xl font-bold">Drop a track file here</div>
                <div className="mt-1 text-sm text-muted">GPX, TCX, KML or FIT · or click to choose one</div>
              </>
            )}
          </button>

          {error && <div className="mt-4 text-sm text-rose">{error}</div>}

          <button
            onClick={onSample}
            disabled={analyzing}
            className="mt-6 rounded-full bg-lime px-6 py-3 text-sm font-semibold text-lime-ink shadow-[0_0_36px_rgb(223_242_122/0.22)] transition hover:brightness-110 disabled:opacity-60"
          >
            ▶ Try it with Mount Whitney
          </button>
          <p className="mt-10 text-xs text-faint">
            Your track stays in your browser. Only segment stats are sent to write captions.
          </p>
        </div>
      </div>
    </main>
  );
}
