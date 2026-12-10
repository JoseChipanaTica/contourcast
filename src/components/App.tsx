"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyzeGpx, analyzeProfile, analyzeTrack, cueKey, fetchAiCaptions, withOsm, type AnalyzedTrack } from "@/lib/analyze";
import { decodeShare, encodeShare, shareFragment } from "@/lib/share";
import { formatDistance } from "@/lib/captions";
import { parseTrackFile } from "@/lib/formats";
import { photoTitle, placePhotos, type PhotoMeta } from "@/lib/photos";
import type { StravaPhoto } from "@/lib/strava";
import { eleAt } from "@/lib/profile";
import { ImportScreen } from "./ImportScreen";
import { isImageFile, readPhoto } from "./photos";
import { DEFAULT_LANGUAGE, isLanguage, preferredLanguage, type LanguageCode } from "@/lib/languages";
import type { Cue, ParsedGpx } from "@/lib/types";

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
/** Where the service worker keeps files shared to the installed app (public/sw.js). */
const SHARE_CACHE = "cc-share";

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
      /** From Strava: no Claude captions and no share link (Strava's API agreement). */
      strava?: boolean;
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
  const addPhotos = useCallback(async (files: File[], at: number, known: PhotoMeta[] = []) => {
    const read = (
      await Promise.all(
        files.map(async (f, i) => {
          if (!isImageFile(f)) return null;
          const p = await readPhoto(f);
          // EXIF first; what the source told us (Strava's location and time) fills the gaps.
          return p && { ...p, meta: { ...p.meta, position: p.meta.position ?? known[i]?.position, time: p.meta.time ?? known[i]?.time } };
        }),
      )
    ).filter((p) => p !== null);
    if (!read.length) return;
    const stamp = Date.now();
    const lang = languageRef.current;
    setState((s) => {
      if (s.status === "idle") return { status: "idle", error: "Drop your track first, then your photos on top of the flyover." };
      if (s.status !== "ready") return s;
      const { profile, places } = s.track;
      const placements = placePhotos(profile, read.map((p) => p.meta));
      const photos: Cue[] = read.map((p, i) => {
        const placed = placements[i];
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
  /** Where the flyover's camera is, for photos dropped without GPS or time; Stage fills it in. */
  const cameraAtRef = useRef<() => number>(() => 0);
  /** Rewrites the current track's captions in the new language; null when they're fixed (a shared link). */
  const relanguage = useRef<(() => void) | null>(null);

  /**
   * `read` turns the input into an analysed track (plus, for a shared link or the sample, captions that
   * are already written); errors become a message on the upload screen.
   */
  const load = useCallback(
    async (
      read: () => Promise<{
        track: AnalyzedTrack;
        sharedCues?: Cue[];
        fixed?: boolean;
        /** Strava data: built-in captions only (no Claude) and no share link, per Strava's API agreement. */
        strava?: boolean;
      }>,
      filename: string,
    ) => {
      aiAbort.current?.abort();
      relanguage.current = null;
      setState({ status: "analyzing", name: filename });
      let track: AnalyzedTrack;
      let sharedCues: Cue[] | undefined;
      let fixed = false;
      let strava = false;
      try {
        ({ track, sharedCues, fixed = false, strava = false } = await read());
      } catch (e) {
        setState({ status: "idle", error: (e as Error).message });
        return;
      }
      const key = Date.now();
      // Captions that come with the track are shown as they are: no Claude call.
      setState({ status: "ready", track, cues: sharedCues ?? track.cues, ai: sharedCues || strava ? "template" : "pending", key, overrides: {}, notes: [], strava });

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
      if (!fixed && !strava) relanguage.current = rewrite;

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

      const claude = strava
        ? Promise.resolve(false)
        : ask(track, track.cues)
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

  /** What a share brought to the import screen when it can't fly straight away (photos only, or a link),
   *  or how the trip to Strava's sign-in went. */
  const [prefill, setPrefill] = useState<{ key: number; link?: string; photos?: File[]; strava?: string }>({ key: 0 });

  /** A Strava activity: its GPS track and times, then its photos placed by Strava's location and time. */
  const loadStrava = useCallback(
    async (id: number, name: string) => {
      let photos: StravaPhoto[] = [];
      await load(async () => {
        const res = await fetch(`/api/strava/activity?id=${id}`);
        const body = (await res.json().catch(() => ({}))) as { track?: ParsedGpx; photos?: StravaPhoto[]; error?: string };
        if (!res.ok || !body.track) throw new Error(res.status === 401 ? "Strava needs you to connect again." : (body.error ?? "Couldn't read that activity from Strava."));
        photos = body.photos ?? [];
        return { track: await analyzeTrack(body.track, name), strava: true };
      }, name);
      if (!photos.length) return;
      // Through our own route: a picture straight from Strava's servers would block the video recorder.
      const files = await Promise.all(
        photos.map(async (p, i) => {
          const res = await fetch(`/api/strava/photo?url=${encodeURIComponent(p.url)}`).catch(() => null);
          return res?.ok ? new File([await res.blob()], `strava-${i + 1}.jpg`, { type: res.headers.get("content-type") ?? "image/jpeg" }) : null;
        }),
      );
      const got = photos.flatMap((p, i) => (files[i] ? [{ file: files[i]!, meta: { position: p.position, time: p.time } }] : []));
      if (got.length) await addPhotos(got.map((g) => g.file), 0, got.map((g) => g.meta));
    },
    [load, addPhotos],
  );

  const openShare = useCallback(
    async (link: string | undefined, hasFiles: boolean) => {
      let files: File[] = [];
      if (hasFiles && "caches" in window) {
        const cache = await caches.open(SHARE_CACHE);
        const keys = await cache.keys();
        files = await Promise.all(
          keys.map(async (req) => {
            const res = (await cache.match(req))!;
            const name = decodeURIComponent(res.headers.get("x-file-name") ?? "shared");
            return new File([await res.blob()], name, { type: res.headers.get("content-type") ?? "" });
          }),
        );
        await caches.delete(SHARE_CACHE);
      }
      const photos = files.filter(isImageFile);
      const track = files.find((f) => !isImageFile(f));
      if (track) {
        await loadFile(track);
        if (photos.length) await addPhotos(photos, 0);
        return;
      }
      setPrefill({ key: Date.now(), link, photos });
    },
    [loadFile, addPhotos],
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
    const params = new URLSearchParams(window.location.search);
    // Shared to the installed app (Android): the service worker kept the files on the device; a shared
    // link (what the Strava and AllTrails apps share) comes in the URL.
    // Back from Strava's sign-in page.
    if (params.has("strava")) {
      window.history.replaceState(null, "", "/fly");
      const t = setTimeout(() => setPrefill({ key: Date.now(), strava: params.get("strava") ?? undefined }), 0);
      return () => clearTimeout(t);
    }
    if (params.has("shared") || params.has("link")) {
      window.history.replaceState(null, "", "/fly");
      const t = setTimeout(() => void openShare(params.get("link") ?? undefined, params.has("shared")), 0);
      return () => clearTimeout(t);
    }
    if (!params.has("sample")) return;
    const t = setTimeout(loadSample, 0);
    return () => clearTimeout(t);
  }, [load, loadSample, openShare]);

  // The service worker only receives shares (see public/sw.js); development runs without it.
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);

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
          onShare={state.strava ? undefined : share}
          language={language}
          onLanguage={chooseLanguage}
          cameraAtRef={cameraAtRef}
        />
      ) : (
        <ImportScreen
          key={prefill.key}
          initialLink={prefill.link}
          initialPhotos={prefill.photos}
          stravaReturn={prefill.strava}
          onStrava={loadStrava}
          analyzing={state.status === "analyzing"}
          error={state.status === "idle" ? state.error : undefined}
          onFly={(track, photos) => void loadFile(track).then(() => (photos.length ? addPhotos(photos, 0) : undefined))}
          onSample={loadSample}
        />
      )}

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

