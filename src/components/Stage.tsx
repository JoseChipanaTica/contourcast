"use client";

import type { ExpressionSpecification, StyleSpecification } from "@maplibre/maplibre-gl-style-spec";
import { getVersion, LngLat, Map as MapLibreMap, Marker, setWorkerUrl, type CameraOptions } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AnalyzedTrack } from "@/lib/analyze";
import { flightSeconds, headingAt, lerpAngle, offset, smoothing } from "@/lib/camera";
import { formatDistance } from "@/lib/captions";
import { TERRARIUM_URL } from "@/lib/dem";
import { narrationFor } from "@/lib/narration";
import { eleAt, pointAt } from "@/lib/profile";
import type { Cue } from "@/lib/types";
import { CaptionCard } from "./CaptionCard";
import { ElevationProfile, type ProfileHandle } from "./ElevationProfile";
import { createRecorder, VIDEO_FORMATS, type Recorder, type VideoFormat } from "./recorder";
import { LIME, ROUTE_AHEAD, ROUTE_DONE } from "./theme";

const EXAGGERATION = 1.35;
/** Degrees of slow side-to-side drift so long straight sections still feel alive. */
const SWAY_DEG = 7;
/** Camera slows to this fraction of cruise speed while a caption is on screen. */
const CAPTION_SLOWDOWN = 0.45;
const CAPTION_SECONDS = 3.8;
const CAPTION_MIN_SECONDS = 2.4;
/** Captions appear this many seconds (at cruise speed) before the camera reaches the spot. */
const CAPTION_LEAD_SECONDS = 1.2;
const DIVE_MS = 4500;
const OVERVIEW_HOLD_MS = 900;

setWorkerUrl(`/vendor/maplibre-gl-worker.mjs?v=${getVersion()}`);

type Phase = "loading" | "overview" | "dive" | "fly" | "outro" | "done";

const STYLE: StyleSpecification = {
  version: 8,
  sources: {
    imagery: {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 19,
      attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
    },
    terrain: {
      type: "raster-dem",
      tiles: [TERRARIUM_URL],
      encoding: "terrarium",
      tileSize: 256,
      maxzoom: 15,
      attribution: "Terrain: Mapzen / AWS Terrain Tiles",
    },
    hillshade: { type: "raster-dem", tiles: [TERRARIUM_URL], encoding: "terrarium", tileSize: 256, maxzoom: 15 },
  },
  layers: [
    { id: "imagery", type: "raster", source: "imagery", paint: { "raster-contrast": 0.08, "raster-saturation": -0.05 } },
    {
      id: "hillshade",
      type: "hillshade",
      source: "hillshade",
      paint: {
        "hillshade-exaggeration": 0.3,
        "hillshade-shadow-color": "#0a110c",
        "hillshade-highlight-color": "#f3f5ea",
        "hillshade-accent-color": "#1c261d",
      },
    },
  ],
  terrain: { source: "terrain", exaggeration: EXAGGERATION },
  sky: {
    "sky-color": "#0b120e",
    "horizon-color": "#7d8c74",
    "fog-color": "#2a332b",
    "sky-horizon-blend": 0.55,
    "horizon-fog-blend": 0.6,
    "fog-ground-blend": 0.7,
    "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 12, 0.2],
  },
};

/** Solid `color` up to the camera's progress, transparent after it (the dashed layer shows through). */
function doneGradient(frac: number, color: string): ExpressionSpecification {
  const t = Math.min(0.998, Math.max(0.002, frac));
  return ["interpolate", ["linear"], ["line-progress"], 0, color, t, color, t + 0.001, "rgba(0,0,0,0)", 1, "rgba(0,0,0,0)"];
}

export default function Stage({
  track,
  cues,
  aiStatus,
  onNewTrack,
  embedded = false,
}: {
  track: AnalyzedTrack;
  cues: Cue[];
  aiStatus: "pending" | "claude" | "template";
  onNewTrack?: () => void;
  /** Inside the landing page: fills its parent, loops, no recording and no keyboard shortcuts. */
  embedded?: boolean;
}) {
  const { profile } = track;
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const profileRef = useRef<ProfileHandle>(null);
  const hudDist = useRef<HTMLSpanElement>(null);
  const hudEle = useRef<HTMLSpanElement>(null);
  const stageEl = useRef<HTMLDivElement>(null);
  const captionBox = useRef<HTMLDivElement>(null);
  const leader = useRef<SVGGElement>(null);
  const headRef = useRef<{ marker: Marker; arrow: HTMLElement } | null>(null);
  const cuesRef = useRef(cues);
  const recorderRef = useRef<Recorder | null>(null);
  const [captionId, setCaptionId] = useState<string | null>(null);
  const [phase, setPhaseState] = useState<Phase>("loading");
  const [playing, setPlaying] = useState(true);
  const [recording, setRecording] = useState<"idle" | "recording" | "saving">("idle");
  const [format, setFormat] = useState<VideoFormat>("16:9");
  /** While recording 9:16 or 1:1, the map itself takes that shape so the video isn't a blurry crop. */
  const [framing, setFraming] = useState<VideoFormat | null>(null);

  const cruise = profile.total / flightSeconds(profile.total);

  /** Drone pose for a point on the route: behind and above, looking just ahead of the hiker. */
  const droneView = useCallback(
    (map: MapLibreMap, d: number, bearing: number): CameraOptions => {
      const { rig, cameraAlt } = track;
      const ahead = Math.min(profile.total, d + rig.ahead);
      const target = pointAt(profile, ahead);
      const cam = offset(target, rig.back, bearing + 180);
      const i = Math.min(cameraAlt.length - 1, Math.max(0, Math.round(d / profile.step)));
      return map.calculateCameraOptionsFromTo(
        new LngLat(cam[0], cam[1]),
        cameraAlt[i] * EXAGGERATION,
        new LngLat(target[0], target[1]),
        eleAt(profile, ahead) * EXAGGERATION,
      );
    },
    [profile, track],
  );

  const st = useRef({
    phase: "loading" as Phase,
    d: 0,
    playing: true,
    bearing: 0,
    speed: 1,
    clock: 0,
    lastT: 0,
    nextCue: 0,
    queue: [] as Cue[],
    shownId: null as string | null,
    minUntil: 0,
    until: 0,
    lastFrac: -1,
    leaderAt: null as { x: number; y: number } | null,
    narrate: false,
    /** A caption stays up (and the next one waits) while it's being read aloud. */
    speaking: false,
    speechId: 0,
  });

  useEffect(() => {
    cuesRef.current = cues;
    // The list can change mid-flight (water from OpenStreetMap): re-find the next cue by distance.
    const s = st.current;
    if (s.phase === "fly" || s.phase === "outro" || s.phase === "done") {
      const lead = cruise * CAPTION_LEAD_SECONDS;
      const next = cues.findIndex((c) => c.at - lead > s.d);
      s.nextCue = next < 0 ? cues.length : next;
    }
  }, [cues, cruise]);

  const setPhase = useCallback((p: Phase) => {
    st.current.phase = p;
    setPhaseState(p);
  }, []);

  const [narrate, setNarrate] = useState(false);

  const stopSpeech = useCallback(() => {
    st.current.speaking = false;
    st.current.speechId++;
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  }, []);

  /** Reads a caption aloud with the browser's speech engine. Not captured in recordings. */
  const speak = useCallback((cue: Cue) => {
    if (typeof speechSynthesis === "undefined") return;
    const s = st.current;
    speechSynthesis.cancel();
    const id = ++s.speechId;
    const done = () => {
      if (s.speechId === id) s.speaking = false;
    };
    const u = new SpeechSynthesisUtterance(narrationFor(cue));
    u.lang = "en-US";
    u.rate = 1.03;
    u.onend = done;
    u.onerror = done;
    s.speaking = true;
    speechSynthesis.speak(u);
    // Some engines never fire `end`; don't let a caption hang on screen forever.
    setTimeout(done, 15_000);
  }, []);

  const toggleNarration = useCallback(() => {
    const on = !st.current.narrate;
    st.current.narrate = on;
    setNarrate(on);
    if (!on) stopSpeech();
  }, [stopSpeech]);

  const showCaption = useCallback((id: string | null) => {
    if (st.current.shownId === id) return;
    st.current.shownId = id;
    setCaptionId(id);
  }, []);

  const resetCaptions = useCallback((fromD: number) => {
    const s = st.current;
    const lead = cruise * CAPTION_LEAD_SECONDS;
    s.nextCue = cuesRef.current.findIndex((c) => c.at - lead > fromD);
    if (s.nextCue < 0) s.nextCue = cuesRef.current.length;
    s.queue = [];
    s.until = 0;
    s.minUntil = 0;
    stopSpeech();
    showCaption(null);
  }, [cruise, showCaption, stopSpeech]);

  const startDive = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const s = st.current;
    s.d = 0;
    s.lastFrac = -1;
    s.bearing = headingAt(profile, 0);
    resetCaptions(-Infinity);
    // The route briefing plays over the dive.
    if (cuesRef.current[0]?.kind === "start") {
      s.queue.push(cuesRef.current[0]);
      s.nextCue = 1;
    }
    setPhase("dive");
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    map.flyTo({ ...droneView(map, 0, s.bearing), duration: DIVE_MS, curve: 1.5, essential: true });
    map.once("moveend", () => {
      if (st.current.phase === "dive") setPhase("fly");
    });
  }, [profile, droneView, resetCaptions, setPhase]);

  const replay = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    st.current.playing = true;
    setPlaying(true);
    setPhase("overview");
    map.fitBounds(track.bounds, { padding: 80, pitch: 20, bearing: 0, duration: 1500 });
    map.once("moveend", () => setTimeout(startDive, OVERVIEW_HOLD_MS / 2));
  }, [track.bounds, startDive, setPhase]);

  const seek = useCallback(
    (d: number) => {
      const map = mapRef.current;
      const s = st.current;
      if (!map || s.phase === "loading") return;
      map.stop();
      s.d = Math.min(profile.total - 1, Math.max(0, d));
      s.bearing = headingAt(profile, s.d);
      s.lastFrac = -1;
      resetCaptions(s.d);
      if (s.phase !== "fly") {
        map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
        setPhase("fly");
      }
    },
    [profile, resetCaptions, setPhase],
  );

  const togglePlay = useCallback(() => {
    const s = st.current;
    if (s.phase === "done") return replay();
    s.playing = !s.playing;
    setPlaying(s.playing);
    if (typeof speechSynthesis !== "undefined") {
      if (s.playing) speechSynthesis.resume();
      else speechSynthesis.pause();
    }
  }, [replay]);

  // Map setup + animation loop.
  useEffect(() => {
    if (!mapEl.current) return;
    const map = new MapLibreMap({
      container: mapEl.current,
      style: STYLE,
      bounds: track.bounds,
      fitBoundsOptions: { padding: 80 },
      maxPitch: 85,
      attributionControl: { compact: true },
      // Lets the recorder read the WebGL canvas at any time.
      canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    });
    mapRef.current = map;
    const s = st.current;

    map.on("load", () => {
      map.addSource("route", {
        type: "geojson",
        lineMetrics: true,
        data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: profile.coords } },
      });
      map.addSource("head", {
        type: "geojson",
        data: { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: profile.coords[0] } },
      });
      map.addLayer({
        id: "route-ahead-shadow",
        type: "line",
        source: "route",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": "#000", "line-width": 5, "line-opacity": 0.35, "line-blur": 1 },
      });
      map.addLayer({
        id: "route-ahead",
        type: "line",
        source: "route",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": ROUTE_AHEAD, "line-width": 2.4, "line-opacity": 0.92, "line-dasharray": [1.6, 2.2] },
      });
      map.addLayer({
        id: "route-done-glow",
        type: "line",
        source: "route",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-width": 10, "line-blur": 5, "line-opacity": 0.55, "line-gradient": doneGradient(0, LIME) },
      });
      map.addLayer({
        id: "route-done",
        type: "line",
        source: "route",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-width": 3.4, "line-gradient": doneGradient(0, ROUTE_DONE) },
      });

      const el = document.createElement("div");
      el.className = "head-marker";
      el.innerHTML = '<svg viewBox="-8 -8 16 16" width="16" height="16" aria-hidden="true"><path d="M0-7L6 6 0 3-6 6Z" fill="#fff"/></svg>';
      const marker = new Marker({ element: el, rotationAlignment: "viewport", pitchAlignment: "viewport" })
        .setLngLat(profile.coords[0])
        .addTo(map);
      headRef.current = { marker, arrow: el.firstElementChild as HTMLElement };

      setPhase("overview");
      let started = false;
      const go = () => {
        if (started) return;
        started = true;
        setTimeout(startDive, OVERVIEW_HOLD_MS);
      };
      map.once("idle", go);
      setTimeout(go, 3000);
    });

    // Thin line from the caption card to the spot on the map it talks about.
    const updateLeader = (m: MapLibreMap) => {
      const g = leader.current, card = captionBox.current, box = stageEl.current;
      const cue = s.shownId ? cuesRef.current.find((c) => c.id === s.shownId) : null;
      if (!g || !box) return;
      if (!cue || !card) {
        g.style.display = "none";
        s.leaderAt = null;
        return;
      }
      const raw = m.project(pointAt(profile, cue.at));
      const b = box.getBoundingClientRect(), r = card.getBoundingClientRect();
      const mr = m.getContainer().getBoundingClientRect();
      const p = { x: raw.x + mr.left - b.left, y: raw.y + mr.top - b.top };
      const ax = Math.min(r.right - b.left - 28, p.x - 20), ay = r.top - b.top;
      if (p.y > ay - 24 || p.x < mr.left - b.left || p.x > mr.right - b.left || p.y < 0) {
        g.style.display = "none";
        s.leaderAt = null;
        return;
      }
      g.style.display = "";
      const [line, dot, ring] = g.children as unknown as SVGElement[];
      line.setAttribute("x1", String(ax));
      line.setAttribute("y1", String(ay));
      line.setAttribute("x2", String(p.x));
      line.setAttribute("y2", String(p.y));
      dot.setAttribute("cx", String(ax));
      dot.setAttribute("cy", String(ay));
      ring.setAttribute("transform", `translate(${p.x} ${p.y})`);
      s.leaderAt = { x: raw.x, y: raw.y };
    };

    let raf = 0;
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      const dt = s.lastT ? Math.min(0.05, (t - s.lastT) / 1000) : 0;
      s.lastT = t;
      const now = performance.now();
      const list = cuesRef.current;

      if (s.phase === "fly" && s.playing) {
        const captionOn = now < s.until;
        s.speed += ((captionOn ? CAPTION_SLOWDOWN : 1) - s.speed) * smoothing(dt, 0.5);
        s.d = Math.min(profile.total, s.d + cruise * s.speed * dt);
        s.clock += dt;

        const sway = Math.sin(s.clock * 0.22) * SWAY_DEG;
        s.bearing = lerpAngle(s.bearing, headingAt(profile, s.d) + sway, smoothing(dt, 0.9));
        map.jumpTo(droneView(map, s.d, s.bearing));

        if (s.d >= profile.total) {
          setPhase("outro");
          map.fitBounds(track.bounds, { padding: 90, pitch: 52, bearing: s.bearing + 35, duration: 5500 });
          map.once("moveend", () => {
            setPhase("done");
            // The landing page loops the demo.
            if (embedded) setTimeout(replay, 2500);
          });
        }
      }

      if (s.phase === "fly" || s.phase === "dive" || s.phase === "outro") {
        // Captions: queue as the camera approaches, hold each long enough to read.
        if (s.phase === "fly") {
          const lead = cruise * CAPTION_LEAD_SECONDS;
          while (s.nextCue < list.length && list[s.nextCue].at - lead <= s.d) s.queue.push(list[s.nextCue++]);
          if (s.queue.length > 2) s.queue.splice(0, s.queue.length - 2);
        }
        if (s.queue.length && now >= s.minUntil && !s.speaking && s.playing) {
          const next = s.queue.shift()!;
          showCaption(next.id);
          if (s.narrate) speak(next);
          s.minUntil = now + CAPTION_MIN_SECONDS * 1000;
          s.until = now + CAPTION_SECONDS * 1000;
        } else if (s.shownId && now >= s.until && !s.speaking && s.playing) {
          showCaption(null);
        }
      }

      if (map.getLayer("route-done")) {
        const frac = s.d / profile.total;
        if (Math.abs(frac - s.lastFrac) > 0.0004) {
          s.lastFrac = frac;
          map.setPaintProperty("route-done", "line-gradient", doneGradient(frac, ROUTE_DONE));
          map.setPaintProperty("route-done-glow", "line-gradient", doneGradient(frac, LIME));
        }
      }
      const head = headRef.current;
      if (head) {
        head.marker.setLngLat(pointAt(profile, s.d));
        head.arrow.style.transform = `rotate(${headingAt(profile, s.d) - map.getBearing()}deg)`;
      }
      updateLeader(map);

      profileRef.current?.setProgress(s.d);
      if (hudDist.current) hudDist.current.textContent = `${formatDistance(s.d)} / ${formatDistance(profile.total)}`;
      if (hudEle.current) hudEle.current.textContent = `${Math.round(eleAt(profile, s.d)).toLocaleString()} m`;
      recorderRef.current?.drawFrame();
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
      recorderRef.current?.cancel();
      map.remove();
      mapRef.current = null;
    };
    // The map is created once per track; Stage is keyed by track in the parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Shortcuts only on the full-screen flyover; on the landing page Space must scroll.
    if (embedded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "r" || e.key === "R") replay();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [embedded, togglePlay, replay]);

  const caption = captionId ? cues.find((c) => c.id === captionId) ?? null : null;

  const record = useCallback(async () => {
    const map = mapRef.current;
    if (!map || recording !== "idle") return;
    setRecording("recording");
    if (format !== "16:9") {
      setFraming(format);
      // Let the container take its new shape, then size the WebGL canvas to it.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      map.resize();
    }
    const rec = createRecorder({
      map,
      profile,
      title: track.name,
      format,
      getState: () => {
        const s = st.current;
        const p = map.project(pointAt(profile, s.d));
        return {
          d: s.d,
          caption: s.shownId ? cuesRef.current.find((c) => c.id === s.shownId) ?? null : null,
          head: { x: p.x, y: p.y, rotation: headingAt(profile, s.d) - map.getBearing() },
          leaderTo: s.leaderAt,
        };
      },
    });
    recorderRef.current = rec;
    rec.start();
    replay();
    const waitForDone = () =>
      new Promise<void>((resolve) => {
        const check = () => (st.current.phase === "done" ? resolve() : setTimeout(check, 200));
        check();
      });
    await waitForDone();
    setRecording("saving");
    const suffix = format === "16:9" ? "" : `-${format.replace(":", "x")}`;
    await rec.stopAndDownload(`${track.name.replace(/[^\w-]+/g, "-").toLowerCase()}-contourcast${suffix}`);
    recorderRef.current = null;
    setFraming(null);
    setRecording("idle");
  }, [format, profile, recording, replay, track.name]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const raf = requestAnimationFrame(() => map.resize());
    return () => cancelAnimationFrame(raf);
  }, [framing]);

  return (
    <div className={`screen ${embedded ? "absolute" : "fixed"} inset-0 flex flex-col bg-ink`}>
      <div ref={stageEl} className="relative min-h-0 flex-1 overflow-hidden">
        {/* Inline style: maplibre-gl.css sets `.maplibregl-map { position: relative }`, which beats a class. */}
        <div
          ref={mapEl}
          style={
            framing && framing !== "16:9"
              ? { position: "absolute", top: 0, bottom: 0, left: "50%", transform: "translateX(-50%)", aspectRatio: framing.replace(":", " / "), maxWidth: "100%" }
              : { position: "absolute", inset: 0 }
          }
        />
        <div className="tilt-shift pointer-events-none absolute inset-0" />
        <div className="vignette pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/55 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-ink to-transparent" />

        <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
          <g ref={leader} style={{ display: "none" }}>
            <line stroke="white" strokeOpacity="0.75" strokeWidth="1.2" />
            <circle r="2.5" fill="white" />
            <g>
              <circle r="15" fill="rgb(18 22 18 / 0.5)" />
              <circle r="10" fill="#f3f1e6" />
              <circle r="4.5" fill="#26302a" />
            </g>
          </g>
        </svg>

        <div className="pointer-events-none absolute left-4 top-4 sm:left-6 sm:top-5">
          <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-lime">Contourcast</div>
          <div className="mt-1 font-display text-lg font-bold leading-tight drop-shadow sm:text-2xl">{track.name}</div>
          <div className="mt-1 flex gap-3 font-mono text-xs text-white/80 sm:text-sm">
            <span ref={hudDist} />
            <span ref={hudEle} className="text-lime" />
          </div>
        </div>

        <div className="absolute right-4 top-4 flex flex-wrap items-center justify-end gap-2 sm:right-6 sm:top-5">
          {!embedded && aiStatus !== "template" && (
            <span className="glass hidden rounded-full px-3 py-1.5 text-xs text-white/70 sm:inline">
              {aiStatus === "pending" ? "Claude is writing captions…" : "Captions by Claude"}
            </span>
          )}
          {!embedded && (
            <button
              onClick={toggleNarration}
              aria-pressed={narrate}
              title="Read captions aloud with your browser's voice. Recorded videos are silent for now."
              className={`rounded-full px-3.5 py-2 text-sm ${narrate ? "bg-lime font-semibold text-lime-ink" : "glass hover:bg-black/70"}`}
            >
              <span className="inline-flex items-center gap-1.5">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
                  {narrate ? <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /> : <path d="M16 9.5l5 5M21 9.5l-5 5" />}
                </svg>
                Narration
              </span>
            </button>
          )}
          <button onClick={togglePlay} className="glass rounded-full px-4 py-2 text-sm font-medium hover:bg-black/70">
            {phase === "done" ? "Replay" : playing ? "Pause" : "Play"}
          </button>
          {embedded ? (
            <a href="/fly?sample" className="rounded-full bg-lime px-4 py-2 text-sm font-semibold text-lime-ink hover:brightness-110">
              Open full screen
            </a>
          ) : (
            <>
              <div className="glass hidden rounded-full p-1 sm:flex" role="group" aria-label="Video format">
                {VIDEO_FORMATS.map((f) => (
                  <button
                    key={f}
                    onClick={() => setFormat(f)}
                    disabled={recording !== "idle"}
                    aria-pressed={format === f}
                    className={`rounded-full px-2.5 py-1 font-mono text-xs ${format === f ? "bg-lime text-lime-ink" : "text-white/70 hover:text-white"}`}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <button
                onClick={record}
                disabled={recording !== "idle" || phase === "loading"}
                className="rounded-full bg-rose/90 px-4 py-2 text-sm font-semibold text-[#1a0508] hover:bg-rose disabled:opacity-60"
              >
                {recording === "recording" ? "● Recording…" : recording === "saving" ? "Saving…" : "● Record video"}
              </button>
              {onNewTrack && (
                <button onClick={onNewTrack} className="glass rounded-full px-4 py-2 text-sm hover:bg-black/70">
                  New track
                </button>
              )}
            </>
          )}
        </div>

        <div className="pointer-events-none absolute bottom-6 left-4 right-4 sm:bottom-8 sm:left-8">
          {caption && <CaptionCard ref={captionBox} key={caption.id + caption.text} cue={caption} />}
        </div>

        {track.waterSource === "osm" && (
          <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-black/40 px-1.5 py-0.5 text-[10px] text-white/70">
            Water sources © OpenStreetMap contributors
          </div>
        )}

        {phase === "loading" && (
          <div className="absolute inset-0 grid place-items-center bg-ink">
            <div className="animate-pulse text-sm tracking-wide text-white/60">Loading terrain…</div>
          </div>
        )}
      </div>

      <div className={`${embedded ? "h-[104px]" : "h-[132px] sm:h-[150px]"} shrink-0 border-t border-line bg-ink`}>
        <ElevationProfile ref={profileRef} profile={profile} segments={track.segments} cues={cues} onSeek={seek} />
      </div>
    </div>
  );
}
