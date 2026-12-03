"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { ThemeToggle } from "./landing/ThemeToggle";
import { Logo } from "./Logo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyzeGpx, analyzeProfile, analyzeTrack, cueKey, fetchAiCaptions, withOsm, type AnalyzedTrack } from "@/lib/analyze";
import { decodeShare, encodeShare, shareFragment } from "@/lib/share";
import { formatDistance } from "@/lib/captions";
import { ACCEPTED_EXTENSIONS, parseTrackFile } from "@/lib/formats";
import { photoTitle, placePhoto } from "@/lib/photos";
import { eleAt } from "@/lib/profile";
import { isImageFile, readPhoto } from "./photos";
import { DEFAULT_LANGUAGE, isLanguage, preferredLanguage, type LanguageCode } from "@/lib/languages";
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

const LANGUAGE_KEY = "cc-lang";

/** The language picked on this browser before, else the browser's own if we support it. */
function savedLanguage(): LanguageCode {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    if (isLanguage(saved)) return saved;
  } catch {}
  return preferredLanguage(navigator.languages ?? [navigator.language]);
}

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
      overrides: Record<string, { text: string; detail?: string; lang: LanguageCode } | null>;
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
    return o ? [{ ...c, text: o.text, detail: o.detail, narration: undefined, lang: o.lang }] : [c];
  });
  return [...edited, ...s.notes].sort((a, b) => a.at - b.at);
}

export default function App() {
  const [state, setState] = useState<State>({ status: "idle" });
  const [dragging, setDragging] = useState(false);
  const cues = useMemo(() => (state.status === "ready" ? shownCues(state) : []), [state]);
  // Only the flyover shows the language, and it never renders on the server, so reading it here is safe.
  const [language, setLanguage] = useState<LanguageCode>(() => (typeof window === "undefined" ? DEFAULT_LANGUAGE : savedLanguage()));
  const languageRef = useRef(language);

  /**
   * The user's photos, placed by GPS or time; any that can't be placed go where the camera is (`at`).
   * They're kept with the notes: shown, edited and removed the same way, and never sent to Claude.
   */
  const addPhotos = useCallback(async (files: File[], at: number) => {
    const read = (await Promise.all(files.filter(isImageFile).map(readPhoto))).filter((p) => p !== null);
    if (!read.length) return;
    const stamp = Date.now();
    const lang = languageRef.current;
    setState((s) => {
      if (s.status === "idle") return { status: "idle", error: "Drop your track first, then your photos on top of the flyover." };
      if (s.status !== "ready") return s;
      const { profile, places } = s.track;
      const photos: Cue[] = read.map((p, i) => {
        const placed = placePhoto(profile, p.meta);
        const d = placed?.at ?? at;
        const text = photoTitle(d, places, lang);
        const detail = [p.clock, formatDistance(d), `${Math.round(eleAt(profile, d)).toLocaleString("en-US")} m`].filter(Boolean).join(" · ");
        return {
          id: `photo-${stamp}-${i}`,
          kind: "photo",
          at: d,
          text,
          detail,
          lang,
          // Kept so a language change can re-title it, unless the user has renamed it.
          facts: { placed: placed?.by ?? "camera", autoTitle: text },
          photo: { url: p.url, width: p.width, height: p.height },
        };
      });
      return { ...s, notes: [...s.notes, ...photos] };
    });
  }, []);

  const editReady = useCallback((fn: (s: Ready) => Partial<Ready>) => {
    setState((s) => (s.status === "ready" ? { ...s, ...fn(s) } : s));
  }, []);
  const edits = useMemo(
    () => ({
      // What the user writes is in the language they're using.
      onEdit: (id: string, change: { text: string; detail?: string }) =>
        editReady((s) =>
          s.notes.some((n) => n.id === id)
            ? { notes: s.notes.map((n) => (n.id === id ? { ...n, ...change, lang: languageRef.current } : n)) }
            : { overrides: { ...s.overrides, [id]: { ...change, lang: languageRef.current } } },
        ),
      onDelete: (id: string) =>
        editReady((s) =>
          s.notes.some((n) => n.id === id) ? { notes: s.notes.filter((n) => n.id !== id) } : { overrides: { ...s.overrides, [id]: null } },
        ),
      onAdd: (at: number, text: string) =>
        editReady((s) => ({ notes: [...s.notes, { id: `note-${Date.now()}`, kind: "note" as const, at, text, facts: {}, lang: languageRef.current }] })),
      onAddPhotos: (files: File[], at: number) => void addPhotos(files, at),
    }),
    [editReady, addPhotos],
  );
  const aiAbort = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  /** Where the flyover's camera is, for photos dropped without GPS or time; Stage fills it in. */
  const cameraAtRef = useRef<() => number>(() => 0);
  /** Rewrites the current track's captions in the new language; null when they're fixed (a shared link). */
  const relanguage = useRef<(() => void) | null>(null);

  /**
   * `read` turns the input into an analysed track (plus, for a shared link or the sample, captions that
   * are already written); errors become a message on the upload screen.
   */
  const load = useCallback(
    async (read: () => Promise<{ track: AnalyzedTrack; sharedCues?: Cue[]; fixed?: boolean }>, filename: string) => {
      aiAbort.current?.abort();
      relanguage.current = null;
      setState({ status: "analyzing", name: filename });
      let track: AnalyzedTrack;
      let sharedCues: Cue[] | undefined;
      let fixed = false;
      try {
        ({ track, sharedCues, fixed = false } = await read());
      } catch (e) {
        setState({ status: "idle", error: (e as Error).message });
        return;
      }
      const key = Date.now();
      // Captions that come with the track are shown as they are: no Claude call.
      setState({ status: "ready", track, cues: sharedCues ?? track.cues, ai: sharedCues ? "template" : "pending", key, overrides: {}, notes: [] });

      const abort = new AbortController();
      aiAbort.current = abort;
      const update = (fn: (s: Ready) => State) =>
        setState((s) => (s.status === "ready" && s.key === key ? fn(s) : s));
      /** The track as it is now: OpenStreetMap may upgrade it after the flyover starts. */
      let current = track;

      // What Claude wrote, keyed by cue id + facts so it survives the cue list being rebuilt below.
      const written = new Map<string, { text: string; detail: string; narration?: string; lang: LanguageCode }>();
      const applyWritten = (cues: Cue[]) =>
        cues.map((c) => {
          const u = written.get(cueKey(c));
          return u ? { ...c, text: u.text, detail: u.detail || c.detail, narration: u.narration, lang: u.lang } : c;
        });
      type Answer = { upgrades: Awaited<ReturnType<typeof fetchAiCaptions>>; lang: LanguageCode };
      const remember = (cues: Cue[], { upgrades, lang }: Answer) => {
        for (const c of cues) {
          const u = upgrades.get(c.id);
          if (u) written.set(cueKey(c), { ...u, lang });
        }
        return upgrades.size > 0;
      };
      const none = (): Answer => ({ upgrades: new Map(), lang: "en" });
      const ask = async (t: AnalyzedTrack, cues: Cue[]): Promise<Answer> => {
        const lang = languageRef.current;
        return { upgrades: await fetchAiCaptions(t, abort.signal, cues, lang), lang };
      };

      // A new language: ask again for every cue, keeping the old captions up until the new ones arrive.
      let asked = 0;
      const rewrite = async () => {
        const n = ++asked;
        const t = current;
        update((s) => ({ ...s, ai: "pending" }));
        const answer = await ask(t, t.cues).catch(none);
        if (n !== asked) return;
        written.clear();
        const ok = remember(t.cues, answer);
        update((s) => ({ ...s, ai: ok ? "claude" : "template", cues: applyWritten(s.track.cues) }));
      };
      if (!fixed) relanguage.current = rewrite;

      if (sharedCues) {
        // Landmarks still come from OpenStreetMap; the captions stay as they came.
        withOsm(track, abort.signal)
          .then((upgraded) => {
            if (!upgraded) return;
            current = upgraded;
            update((s) => ({ ...s, track: upgraded }));
          })
          .catch(() => {});
        return;
      }

      const claude = ask(track, track.cues)
        .then((u) => remember(track.cues, u))
        .catch(() => false);
      claude.then((ok) => update((s) => ({ ...s, ai: ok ? "claude" : "template", cues: applyWritten(s.cues) })));

      // No water in the GPX: look it up on OpenStreetMap, rebuild the cues, keep what Claude already
      // wrote and ask it only about the new ones.
      withOsm(track, abort.signal)
        .then(async (upgraded) => {
          if (!upgraded) return;
          current = upgraded;
          update((s) => ({ ...s, track: upgraded, cues: applyWritten(upgraded.cues) }));
          if (!(await claude)) return;
          const fresh = upgraded.cues.filter((c) => !written.has(cueKey(c)));
          if (fresh.length && remember(fresh, await ask(upgraded, fresh).catch(none))) {
            update((s) => ({ ...s, cues: applyWritten(s.cues) }));
          }
        })
        .catch(() => {});
    },
    [],
  );

  const chooseLanguage = useCallback((code: LanguageCode) => {
    if (code === languageRef.current) return;
    languageRef.current = code;
    setLanguage(code);
    try {
      localStorage.setItem(LANGUAGE_KEY, code);
    } catch {}
    // Photo titles that are still the default follow the language; ones the user wrote stay.
    setState((s) =>
      s.status !== "ready"
        ? s
        : {
            ...s,
            notes: s.notes.map((n) => {
              if (n.kind !== "photo" || n.facts.autoTitle !== n.text) return n;
              const text = photoTitle(n.at, s.track.places, code);
              return { ...n, text, lang: code, facts: { ...n.facts, autoTitle: text } };
            }),
          },
    );
    relanguage.current?.();
  }, []);

  const loadFile = useCallback(
    async (file: File) => {
      const buf = await file.arrayBuffer();
      return load(async () => ({ track: await analyzeTrack(await parseTrackFile(file.name, buf), file.name) }), file.name);
    },
    [load],
  );

  // The sample flies with the captions shipped for it, so the demo never waits on (or pays for) Claude.
  // They're in English; in any other language Claude writes them like for any other track.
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
      if (languageRef.current !== "en") return { track };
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
      // A track and photos can arrive together: fly the track, then place the photos on it.
      const files = [...(e.dataTransfer?.files ?? [])];
      const photos = files.filter(isImageFile);
      const track = files.find((f) => !isImageFile(f));
      if (track) void loadFile(track).then(() => (photos.length ? addPhotos(photos, 0) : undefined));
      else if (photos.length) void addPhotos(photos, cameraAtRef.current());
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
  }, [loadFile, addPhotos]);

  // `/fly?sample` jumps straight into the demo flyover; `/fly#t=…` opens a shared one.
  useEffect(() => {
    const fragment = shareFragment(window.location.hash);
    if (fragment) {
      const t = setTimeout(() => {
        load(async () => {
          const shared = await decodeShare(fragment);
          return { track: await analyzeProfile(shared.profile, shared.water, shared.name), sharedCues: shared.cues, fixed: true };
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
    // A link can't carry pictures: photos travel as their captions.
    const cues = shownCues(state).map((c) => (c.kind === "photo" ? { ...c, kind: "note" as const, photo: undefined } : c));
    const fragment = await encodeShare(state.track.name, state.track.profile, cues, water);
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
          language={language}
          onLanguage={chooseLanguage}
          cameraAtRef={cameraAtRef}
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
