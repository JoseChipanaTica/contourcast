"use client";

import type { ExpressionSpecification, SkySpecification, StyleSpecification } from "@maplibre/maplibre-gl-style-spec";
import { getVersion, LngLat, Map as MapLibreMap, Marker, setWorkerUrl, type CameraOptions } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Ref, type RefObject } from "react";
import type { AnalyzedTrack } from "@/lib/analyze";
import { DEFAULT_CAMERA, flightSeconds, headingAt, lerpAngle, offset, smoothing, type CameraStyle } from "@/lib/camera";
import { distanceAtElapsed, elapsedHoursAt, formatHours, movingHours, seriesAt } from "@/lib/effort";
import { lightName, lookFor, PRESET_SUN, type LightMode, type Look } from "@/lib/light";
import { sunPosition } from "@/lib/sun";
import { formatDistance } from "@/lib/captions";
import { TERRARIUM_URL } from "@/lib/dem";
import type { LanguageCode } from "@/lib/languages";
import { narrationFor } from "@/lib/narration";
import { cumulativeGain, eleAt, pointAt } from "@/lib/profile";
import type { Cue } from "@/lib/types";
import { CaptionCard } from "./CaptionCard";
import { PhotoPrint } from "./PhotoPrint";
import { CaptionEditor, type CaptionEdits } from "./CaptionEditor";
import { TitleCard } from "./TitleCard";
import { Rail } from "./Rail";
import { ThemeToggle } from "./landing/ThemeToggle";
import { LOOKS, savedLook, saveLook, type Look as RouteLook, type LookId } from "./looks";
import { BootIcon, ClockIcon, PeakIcon, PinIcon, ShareIcon, UploadIcon } from "./icons";
import { Sparkline } from "./Sparkline";
import type { Pace } from "./ViewControls";
import { ElevationProfile, type ProfileHandle } from "./ElevationProfile";
import { AudioBus } from "./audio";
import { MusicBed } from "./music";
import { Narrator, type Voice } from "./narrator";
import { isPhone } from "./phone";
import { startTicker } from "./ticker";
import { createRecorder, type Recorder, type VideoFormat } from "./recorder";
import { intensityAt } from "@/lib/music";

const EXAGGERATION = 1.35;
/** Degrees of slow side-to-side drift so long straight sections still feel alive. */
const SWAY_DEG = 7;
/** A photo's pin stays in the video until the camera is this far past it. */
const PHOTO_PIN_BEHIND_M = 60;
/** Frame rate of a recording while its tab is in the background (the video is captured at 30). */
const BACKGROUND_FPS = 30;
/** Camera slows to this fraction of cruise speed while a caption is on screen. */
const CAPTION_SLOWDOWN = 0.45;
const CAPTION_SECONDS = 3.8;
const CAPTION_MIN_SECONDS = 2.4;
/** A photo is shown this long, and the camera waits at the next one until it's been up the minimum. */
const PHOTO_SECONDS = 3.6;
const PHOTO_MIN_SECONDS = 2.2;
/** Captions appear this many seconds (at cruise speed) before the camera reaches the spot. */
const CAPTION_LEAD_SECONDS = 1.2;
/** Photos appear as the camera reaches the spot they were taken. */
const PHOTO_LEAD_SECONDS = 0.25;
/** While a line is read aloud the camera lingers, so the words stay with the place they're about. */
const NARRATION_SLOWDOWN = 0.15;
const DIVE_MS = 4500;
const OVERVIEW_HOLD_MS = 900;
/** Seconds to glide between camera styles. */
const STYLE_BLEND_S = 1.2;
/** In real-pace mode the camera may not go slower or faster than this share of cruise speed. */
const REAL_PACE_MIN = 0.3;
const REAL_PACE_MAX = 3;
/** How often "Auto" light follows the sun along the GPX timeline. */
const LIGHT_UPDATE_MS = 500;

setWorkerUrl(`/vendor/maplibre-gl-worker.mjs?v=${getVersion()}`);

type Phase = "loading" | "overview" | "dive" | "fly" | "outro" | "done";

const SKY: SkySpecification = {
  "sky-color": "#0b120e",
  "horizon-color": "#7d8c74",
  "fog-color": "#2a332b",
  "sky-horizon-blend": 0.55,
  "horizon-fog-blend": 0.6,
  "fog-ground-blend": 0.7,
  "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 12, 0.2],
};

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
  sky: SKY,
};

/** Solid `color` up to the camera's progress, transparent after it (the dashed layer shows through). */
function doneGradient(frac: number, color: string): ExpressionSpecification {
  const t = Math.min(0.998, Math.max(0.002, frac));
  return ["interpolate", ["linear"], ["line-progress"], 0, color, t, color, t + 0.001, "rgba(0,0,0,0)", 1, "rgba(0,0,0,0)"];
}

const ROUTE_LAYERS = ["route-ahead-under", "route-ahead", "route-done-0", "route-done-1", "route-done-2"] as const;

/** Paint the route layers for a look; the flown layers' colours live in their gradients (see doneGradient). */
function paintRoute(map: MapLibreMap, look: RouteLook) {
  const lines = [look.aheadUnder, look.ahead, ...look.done];
  ROUTE_LAYERS.forEach((id, i) => {
    const l = lines[i];
    if (i < 2) map.setPaintProperty(id, "line-color", l.color);
    map.setPaintProperty(id, "line-width", l.width);
    map.setPaintProperty(id, "line-opacity", l.opacity);
    map.setPaintProperty(id, "line-blur", l.blur ?? 0);
    if (i === 1) map.setPaintProperty(id, "line-dasharray", l.dash ?? [1, 0]);
  });
}

/** One line of the "glow" look's stats card; the animation loop fills the value through refs. */
function StoryRow({ icon, label, value, sub }: { icon: ReactNode; label: string; value: Ref<HTMLSpanElement>; sub?: Ref<HTMLSpanElement> }) {
  return (
    <li className="grid grid-cols-[28px_1fr] items-start gap-2.5">
      <span className="mt-0.5 text-white/90">{icon}</span>
      <span>
        <span className="block text-[11px] text-white/75 sm:text-xs">{label}</span>
        <span ref={value} className="block text-base font-bold tabular-nums leading-tight sm:text-[22px]" />
        {sub && <span ref={sub} className="block text-[11px] text-white/70 sm:text-xs" />}
      </span>
    </li>
  );
}

/** Camera halfway (t) between two poses, for gliding between camera styles. */
function blendPose(a: CameraOptions, b: CameraOptions, t: number): CameraOptions {
  const e = t * t * (3 - 2 * t);
  const lerp = (x = 0, y = 0) => x + (y - x) * e;
  const ca = LngLat.convert(a.center!), cb = LngLat.convert(b.center!);
  return {
    center: [lerp(ca.lng, cb.lng), lerp(ca.lat, cb.lat)],
    zoom: lerp(a.zoom, b.zoom),
    pitch: lerp(a.pitch, b.pitch),
    bearing: lerpAngle(a.bearing ?? 0, b.bearing ?? 0, e),
    ...(a.elevation != null && b.elevation != null ? { elevation: lerp(a.elevation, b.elevation) } : {}),
  };
}

/** Index of the first caption (or photo) still ahead of `d`, given how far ahead it appears. */
function firstAhead(list: Cue[], d: number, photo: boolean, lead: number): number {
  const i = list.findIndex((c) => (c.kind === "photo") === photo && c.at - lead > d);
  return i < 0 ? list.length : i;
}

export default function Stage({
  track,
  cues,
  aiStatus,
  onNewTrack,
  edits,
  onShare,
  language,
  onLanguage,
  cameraAtRef,
}: {
  track: AnalyzedTrack;
  cues: Cue[];
  aiStatus: "pending" | "claude" | "template";
  onNewTrack?: () => void;
  /** Caption editing callbacks; without them there's no editor. */
  edits?: CaptionEdits;
  /** Builds a share link for this flyover. */
  onShare?: () => Promise<string>;
  /** What the captions and narration are written in. */
  language: LanguageCode;
  onLanguage: (code: LanguageCode) => void;
  /** Filled with a getter for the camera's distance along the route, for things added mid-flyover. */
  cameraAtRef?: RefObject<() => number>;
}) {
  const { profile } = track;
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  /** The map's one "load" has fired: markers added later can go straight on. */
  const mapLoaded = useRef(false);
  const profileRef = useRef<ProfileHandle>(null);
  const hudDist = useRef<HTMLSpanElement>(null);
  const hudEle = useRef<HTMLSpanElement>(null);
  const hudTime = useRef<HTMLSpanElement>(null);
  const hudClimb = useRef<HTMLSpanElement>(null);
  const hudSub = useRef<HTMLSpanElement>(null);
  const sparkDot = useRef<SVGCircleElement>(null);
  const startMarker = useRef<Marker | null>(null);
  const tint = useRef<HTMLDivElement>(null);
  const placeMarkers = useRef<Marker[]>([]);
  const stageEl = useRef<HTMLDivElement>(null);
  const captionBox = useRef<HTMLDivElement>(null);
  const leader = useRef<SVGGElement>(null);
  const headRef = useRef<{ marker: Marker; el: HTMLElement; arrow: HTMLElement } | null>(null);
  const cuesRef = useRef(cues);
  const recorderRef = useRef<Recorder | null>(null);
  const [captionId, setCaptionId] = useState<string | null>(null);
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [phase, setPhaseState] = useState<Phase>("loading");
  const [playing, setPlaying] = useState(true);
  const [recording, setRecording] = useState<"idle" | "recording" | "saving">("idle");
  // On a phone the video is most likely headed for Reels or TikTok.
  const [format, setFormat] = useState<VideoFormat>(() => (isPhone() ? "9:16" : "16:9"));
  /** While recording 9:16 or 1:1, the map itself takes that shape so the video isn't a blurry crop. */
  const [framing, setFraming] = useState<VideoFormat | null>(null);
  const [camera, setCamera] = useState<CameraStyle>(DEFAULT_CAMERA);
  const [lookId, setLookId] = useState<LookId>(savedLook);
  const routeLook = LOOKS[lookId];
  const climbed = useMemo(() => cumulativeGain(profile.ele), [profile]);
  const [light, setLight] = useState<LightMode>("auto");
  const [lightNote, setLightNote] = useState("");
  const [pace, setPace] = useState<Pace>("steady");
  const [editing, setEditing] = useState(false);
  const [shared, setShared] = useState<{ url: string; copied: boolean } | null>(null);
  const [musicOn, setMusicOn] = useState(false);
  const music = useRef<MusicBed | null>(null);
  const moving = useMemo(() => movingHours(profile), [profile]);
  const realTotal = elapsedHoursAt(profile, profile.total);

  const cruise = profile.total / flightSeconds(profile.total);

  /** Drone pose for a point on the route: behind and above, looking just ahead of the hiker. */
  const droneView = useCallback(
    (map: MapLibreMap, d: number, bearing: number, style: CameraStyle): CameraOptions => {
      const { rig, alt: cameraAlt } = track.cameras[style];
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
    /** Next caption and next photo still ahead, as indices into the cue list. */
    nextCue: 0,
    nextPhoto: 0,
    queue: [] as Cue[],
    shownId: null as string | null,
    minUntil: 0,
    until: 0,
    /** Photos have their own slot and queue: they show beside a caption, never instead of one. */
    photoQueue: [] as Cue[],
    photoId: null as string | null,
    photoMinUntil: 0,
    photoUntil: 0,
    lastFrac: -1,
    leaderAt: null as { x: number; y: number } | null,
    narrate: false,
    /** A caption stays up (and the next one waits) while it's being read aloud. */
    speaking: false,
    speechId: 0,
    prefetchAt: 0,
    style: DEFAULT_CAMERA as CameraStyle,
    prevStyle: DEFAULT_CAMERA as CameraStyle,
    routeLook: savedLook(),
    /** 0→1 while gliding from prevStyle to style. */
    blend: 1,
    pace: "steady" as Pace,
    /** Real elapsed hours at the camera, in real-pace mode. */
    tReal: 0,
    light: "auto" as LightMode,
    lightAt: 0,
    look: null as Look | null,
  });

  useEffect(() => {
    cuesRef.current = cues;
    // The list can change mid-flight (water from OpenStreetMap): re-find the next cue by distance.
    const s = st.current;
    if (s.phase === "fly" || s.phase === "outro" || s.phase === "done") {
      s.nextCue = firstAhead(cues, s.d, false, cruise * CAPTION_LEAD_SECONDS);
      s.nextPhoto = firstAhead(cues, s.d, true, cruise * PHOTO_LEAD_SECONDS);
    }
  }, [cues, cruise]);

  const setPhase = useCallback((p: Phase) => {
    st.current.phase = p;
    setPhaseState(p);
  }, []);

  const [narrate, setNarrate] = useState(false);
  /** Which caption is being spoken, and with which voice: shown on the caption card. */
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [voice, setVoice] = useState<Voice | null>(null);

  /** Shared audio (music + narration), created on the first click that needs it. */
  const bus = useRef<AudioBus | null>(null);
  const narrator = useRef<Narrator | null>(null);
  const getBus = () => (bus.current ??= new AudioBus());

  const stopSpeech = useCallback(() => {
    st.current.speaking = false;
    st.current.speechId++;
    narrator.current?.stop();
  }, []);

  /**
   * The words to say for a caption, and the language they're in; null to stay quiet. A caption that
   * isn't in the chosen language yet (Claude is still rewriting it, or skipped it) isn't read: the voice
   * would speak the wrong language. Only without Claude at all are the English templates read.
   */
  const langRef = useRef({ language, aiStatus });
  useEffect(() => {
    langRef.current = { language, aiStatus };
  }, [language, aiStatus]);
  const lineFor = useCallback((cue: Cue): [string, LanguageCode] | null => {
    const { language: chosen, aiStatus: ai } = langRef.current;
    const lang = cue.lang ?? "en";
    if (lang !== chosen && ai !== "template") return null;
    if (cue.kind === "photo") return null;
    if (cue.narration) return [cue.narration, lang];
    // Spelling out units ("km" → "kilometres") is English-only; other languages are read as written.
    return [lang === "en" ? narrationFor(cue) : [cue.text, cue.detail].filter(Boolean).join(". "), lang];
  }, []);

  /** Reads a caption's narration; the caption stays up and the next waits until it's done. */
  const speak = useCallback((cue: Cue) => {
    const n = narrator.current;
    const line = lineFor(cue);
    if (!n || !line) return;
    const [text, lang] = line;
    const s = st.current;
    const id = ++s.speechId;
    const done = () => {
      if (s.speechId === id) s.speaking = false;
    };
    s.speaking = true;
    setSpeaking(cue.id);
    n.speak(text, lang, () => {
      done();
      setSpeaking((cur) => (cur === cue.id ? null : cur));
    }).then((voice) => setVoice(voice));
    // Never let a caption hang on screen if an engine forgets to say it's finished.
    setTimeout(done, 20_000);
  }, [lineFor]);

  const toggleMusic = useCallback(async () => {
    if (music.current) {
      const m = music.current;
      music.current = null;
      setMusicOn(false);
      await m.stop();
      return;
    }
    const m = new MusicBed(getBus());
    music.current = m;
    setMusicOn(true);
    await m.start();
  }, []);

  const toggleNarration = useCallback(() => {
    const on = !st.current.narrate;
    st.current.narrate = on;
    setNarrate(on);
    if (on) {
      const b = getBus();
      void b.resume();
      narrator.current ??= new Narrator(b);
    } else stopSpeech();
  }, [stopSpeech]);

  const showCaption = useCallback((id: string | null) => {
    if (st.current.shownId === id) return;
    st.current.shownId = id;
    setCaptionId(id);
  }, []);

  const showPhoto = useCallback((id: string | null) => {
    if (st.current.photoId === id) return;
    st.current.photoId = id;
    setPhotoId(id);
  }, []);

  const resetCaptions = useCallback((fromD: number) => {
    const s = st.current;
    s.nextCue = firstAhead(cuesRef.current, fromD, false, cruise * CAPTION_LEAD_SECONDS);
    s.nextPhoto = firstAhead(cuesRef.current, fromD, true, cruise * PHOTO_LEAD_SECONDS);
    s.queue = [];
    s.until = 0;
    s.minUntil = 0;
    s.photoQueue = [];
    s.photoUntil = 0;
    s.photoMinUntil = 0;
    stopSpeech();
    showCaption(null);
    showPhoto(null);
  }, [cruise, showCaption, showPhoto, stopSpeech]);

  /** The one pending "start the dive" timer: a replay (or a recording) started during the opening
   *  overview must replace the first flyover's dive, not run a second one on top of it. */
  const diveTimer = useRef(0);
  const scheduleDive = useCallback((ms: number) => {
    window.clearTimeout(diveTimer.current);
    diveTimer.current = window.setTimeout(() => startDiveRef.current(), ms);
  }, []);
  const startDiveRef = useRef(() => {});

  const startDive = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const s = st.current;
    s.d = 0;
    s.lastFrac = -1;
    s.bearing = headingAt(profile, 0);
    s.tReal = 0;
    resetCaptions(-Infinity);
    // The route briefing plays over the dive.
    if (cuesRef.current[0]?.kind === "start") {
      s.queue.push(cuesRef.current[0]);
      s.nextCue = 1;
    }
    setPhase("dive");
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    map.flyTo({ ...droneView(map, 0, s.bearing, s.style), duration: DIVE_MS, curve: 1.5, essential: true });
    map.once("moveend", () => {
      if (st.current.phase === "dive") setPhase("fly");
    });
  }, [profile, droneView, resetCaptions, setPhase]);
  useEffect(() => {
    startDiveRef.current = startDive;
  }, [startDive]);

  /** The numbers in the stats block, worded for the active look. */
  const hudText = useCallback(
    (d: number) => {
      const look = LOOKS[st.current.routeLook];
      const recorded = elapsedHoursAt(profile, d);
      const ele = `${Math.round(eleAt(profile, d)).toLocaleString("en-US")} m`;
      if (look.hud === "classic") {
        const real = st.current.pace === "real" ? recorded : null;
        return {
          dist: `${formatDistance(d)} / ${formatDistance(profile.total)}`,
          ele,
          time: real != null ? `${formatHours(real)} in` : `≈ ${formatHours(seriesAt(profile, moving, d))} in`,
          climb: "",
          sub: "",
        };
      }
      return {
        dist: formatDistance(d),
        ele,
        // Recorded time when the file has timestamps, otherwise an estimate of walking time.
        time: recorded != null ? formatHours(recorded) : `≈ ${formatHours(seriesAt(profile, moving, d))}`,
        climb: `${Math.round(seriesAt(profile, climbed, d)).toLocaleString("en-US")} m`,
        sub: `of ${formatDistance(profile.total)}`,
      };
    },
    [climbed, moving, profile],
  );

  const writeHud = useCallback(
    (d: number) => {
      const t = hudText(d);
      if (hudDist.current) hudDist.current.textContent = t.dist;
      if (hudEle.current) hudEle.current.textContent = t.ele;
      if (hudTime.current) hudTime.current.textContent = t.time;
      if (hudClimb.current) hudClimb.current.textContent = t.climb;
      if (hudSub.current) hudSub.current.textContent = t.sub;
      if (sparkDot.current) {
        sparkDot.current.setAttribute("cx", String((d / profile.total) * 300));
        const range = Math.max(profile.maxEle - profile.minEle, 30);
        sparkDot.current.setAttribute("cy", String(64 - ((eleAt(profile, d) - profile.minEle) / range) * 52));
      }
    },
    [hudText, profile],
  );

  const chooseLook = useCallback(
    (id: LookId) => {
      const s = st.current;
      s.routeLook = id;
      s.lastFrac = -1;
      setLookId(id);
      saveLook(id);
      const map = mapRef.current;
      if (map?.getLayer("route-done-0")) paintRoute(map, LOOKS[id]);
      const head = headRef.current;
      if (head) head.el.className = `head-marker head-marker--${LOOKS[id].marker}`;
      const start = startMarker.current?.getElement();
      if (start) start.style.display = LOOKS[id].startDot ? "" : "none";
    },
    [],
  );

  /** Sky, imagery tint and hillshade for the chosen light; "auto" follows the GPX time at distance d. */
  const applyLight = useCallback(
    (map: MapLibreMap, d: number) => {
      const s = st.current;
      let sun: { elevation: number; azimuth: number } = PRESET_SUN.midday;
      let note = "Midday light. This GPX has no timestamps.";
      if (s.light !== "auto") {
        sun = PRESET_SUN[s.light];
        note = "Fixed light for the whole flyover.";
      } else if (profile.time) {
        const [lng, lat] = pointAt(profile, d);
        sun = sunPosition(seriesAt(profile, profile.time, d), lat, lng);
        note = `${lightName(sun.elevation)} · the sun where and when you were, from the GPX time.`;
      }
      const look = lookFor(sun);
      s.look = look;
      setLightNote((n) => (n === note ? n : note));
      if (!map.getLayer("imagery")) return;
      map.setSky({ ...SKY, "sky-color": look.sky, "horizon-color": look.horizon, "fog-color": look.fog });
      map.setPaintProperty("imagery", "raster-brightness-max", look.brightness);
      map.setPaintProperty("imagery", "raster-saturation", look.saturation);
      map.setPaintProperty("hillshade", "hillshade-illumination-direction", look.shadeFrom);
      map.setPaintProperty("hillshade", "hillshade-illumination-anchor", "map");
      if (tint.current) {
        tint.current.style.background = look.tint;
        tint.current.style.opacity = String(look.tintOpacity);
      }
    },
    [profile],
  );

  const chooseLight = useCallback(
    (mode: LightMode) => {
      st.current.light = mode;
      setLight(mode);
      if (mapRef.current) applyLight(mapRef.current, st.current.d);
    },
    [applyLight],
  );

  const chooseCamera = useCallback((style: CameraStyle) => {
    const s = st.current;
    if (style === s.style) return;
    s.prevStyle = s.style;
    s.style = style;
    s.blend = 0;
    setCamera(style);
  }, []);

  const choosePace = useCallback(
    (p: Pace) => {
      const s = st.current;
      s.pace = p;
      s.tReal = elapsedHoursAt(profile, s.d) ?? 0;
      setPace(p);
    },
    [profile],
  );

  const replay = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    st.current.playing = true;
    setPlaying(true);
    setPhase("overview");
    map.fitBounds(track.bounds, { padding: 80, pitch: 20, bearing: 0, duration: 1500 });
    window.clearTimeout(diveTimer.current);
    map.once("moveend", () => scheduleDive(OVERVIEW_HOLD_MS / 2));
  }, [track.bounds, scheduleDive, setPhase]);

  const seek = useCallback(
    (d: number) => {
      const map = mapRef.current;
      const s = st.current;
      if (!map || s.phase === "loading") return;
      map.stop();
      s.d = Math.min(profile.total - 1, Math.max(0, d));
      s.bearing = headingAt(profile, s.d);
      s.tReal = elapsedHoursAt(profile, s.d) ?? 0;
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
    // Pausing the flyover pauses everything it plays.
    if (s.playing) {
      void bus.current?.resume();
      narrator.current?.resume();
    } else {
      void bus.current?.suspend();
      narrator.current?.pause();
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
      mapLoaded.current = true;
      // MapLibre opens the compact credit at first; on a phone it covers the bottom of the map. It stays one tap away.
      if (isPhone()) map.getContainer().querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
      map.addSource("route", {
        type: "geojson",
        lineMetrics: true,
        data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: profile.coords } },
      });
      map.addSource("head", {
        type: "geojson",
        data: { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: profile.coords[0] } },
      });
      // Five line layers; the active look decides which show and how (see looks.ts).
      for (const id of ROUTE_LAYERS) {
        const done = id.startsWith("route-done");
        map.addLayer({
          id,
          type: "line",
          source: "route",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: done ? { "line-gradient": doneGradient(0, "#ffffff") } : {},
        });
      }
      paintRoute(map, LOOKS[s.routeLook]);

      const startEl = document.createElement("div");
      startEl.className = "start-dot";
      startMarker.current = new Marker({ element: startEl }).setLngLat(profile.coords[0]).addTo(map);
      startEl.style.display = LOOKS[s.routeLook].startDot ? "" : "none";

      const el = document.createElement("div");
      el.className = `head-marker head-marker--${LOOKS[s.routeLook].marker}`;
      el.innerHTML = '<svg viewBox="-8 -8 16 16" width="16" height="16" aria-hidden="true"><path d="M0-7L6 6 0 3-6 6Z" fill="#fff"/></svg>';
      const marker = new Marker({ element: el, rotationAlignment: "viewport", pitchAlignment: "viewport" })
        .setLngLat(profile.coords[0])
        .addTo(map);
      headRef.current = { marker, el, arrow: el.firstElementChild as HTMLElement };

      applyLight(map, 0);
      setPhase("overview");
      let started = false;
      const go = () => {
        if (started) return;
        started = true;
        scheduleDive(OVERVIEW_HOLD_MS);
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
    /** Set while a recording runs in a hidden tab: a worker drives the frames instead of the browser. */
    let stopTicker: (() => void) | null = null;
    const frame = (t: number) => {
      if (!stopTicker) raf = requestAnimationFrame(frame);
      const dt = s.lastT ? Math.min(0.05, (t - s.lastT) / 1000) : 0;
      s.lastT = t;
      const now = performance.now();
      const list = cuesRef.current;

      if (s.phase === "fly" && s.playing) {
        const captionOn = now < s.until;
        // The camera waits just short of the next moment until the current one has been read (or seen),
        // so every caption and photo appears, and its narration starts, where it belongs.
        const holdForCaption = s.queue.length > 0 && (s.speaking || now < s.minUntil);
        const holdForPhoto = s.photoQueue.length > 0 && now < s.photoMinUntil;
        const target = holdForCaption || holdForPhoto ? 0 : s.speaking ? NARRATION_SLOWDOWN : captionOn ? CAPTION_SLOWDOWN : 1;
        s.speed += (target - s.speed) * smoothing(dt, 0.5);
        if (s.pace === "real" && realTotal) {
          // Replay the recorded timeline squeezed into the flight time, within limits so a lunch
          // stop doesn't freeze the camera and a fast stretch doesn't blur past.
          s.tReal += (realTotal / flightSeconds(profile.total)) * s.speed * dt;
          const want = distanceAtElapsed(profile, s.tReal) - s.d;
          const lo = REAL_PACE_MIN * cruise * s.speed * dt, hi = REAL_PACE_MAX * cruise * s.speed * dt;
          const step = Math.min(hi, Math.max(lo, want));
          s.d = Math.min(profile.total, s.d + step);
          if (step !== want) s.tReal = elapsedHoursAt(profile, s.d) ?? s.tReal;
        } else {
          s.d = Math.min(profile.total, s.d + cruise * s.speed * dt);
        }
        s.clock += dt;

        const sway = Math.sin(s.clock * 0.22) * SWAY_DEG;
        s.bearing = lerpAngle(s.bearing, headingAt(profile, s.d) + sway, smoothing(dt, 0.9));
        const pose = droneView(map, s.d, s.bearing, s.style);
        if (s.blend < 1) {
          s.blend = Math.min(1, s.blend + dt / STYLE_BLEND_S);
          map.jumpTo(blendPose(droneView(map, s.d, s.bearing, s.prevStyle), pose, s.blend));
        } else map.jumpTo(pose);

        if (s.d >= profile.total) {
          setPhase("outro");
          map.fitBounds(track.bounds, { padding: 90, pitch: 52, bearing: s.bearing + 35, duration: 5500 });
          map.once("moveend", () => setPhase("done"));
        }
      }

      if (s.phase === "fly" || s.phase === "dive" || s.phase === "outro") {
        // Captions: queue as the camera approaches, hold each long enough to read.
        if (s.phase === "fly") {
          // Captions and photos each have their own lead, so each walks the list with its own index.
          const pull = (photo: boolean, lead: number, into: Cue[]) => {
            let i = photo ? s.nextPhoto : s.nextCue;
            for (; i < list.length; i++) {
              const c = list[i];
              if ((c.kind === "photo") !== photo) continue;
              if (c.at - lead > s.d) break;
              into.push(c);
            }
            if (photo) s.nextPhoto = i;
            else s.nextCue = i;
          };
          pull(false, cruise * CAPTION_LEAD_SECONDS, s.queue);
          pull(true, cruise * PHOTO_LEAD_SECONDS, s.photoQueue);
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
        if (s.photoQueue.length && now >= s.photoMinUntil && s.playing) {
          showPhoto(s.photoQueue.shift()!.id);
          s.photoMinUntil = now + PHOTO_MIN_SECONDS * 1000;
          s.photoUntil = now + PHOTO_SECONDS * 1000;
        } else if (s.photoId && now >= s.photoUntil && s.playing) {
          showPhoto(null);
        }
      }

      if (map.getLayer("route-done-0")) {
        const frac = s.d / profile.total;
        if (Math.abs(frac - s.lastFrac) > 0.0004) {
          s.lastFrac = frac;
          LOOKS[s.routeLook].done.forEach((l, i) => map.setPaintProperty(`route-done-${i}`, "line-gradient", doneGradient(frac, l.color)));
        }
      }
      const head = headRef.current;
      if (head) {
        head.marker.setLngLat(pointAt(profile, s.d));
        head.arrow.style.transform = `rotate(${headingAt(profile, s.d) - map.getBearing()}deg)`;
      }
      updateLeader(map);

      profileRef.current?.setProgress(s.d);
      writeHud(s.d);
      music.current?.update(intensityAt(profile, s.d), Boolean(s.shownId) || s.speaking);
      // Fetch narration audio for the next ~25 s of flight so it's ready when the camera arrives.
      if (s.narrate && narrator.current && now - s.prefetchAt > 1000) {
        s.prefetchAt = now;
        const horizon = s.d + cruise * 25;
        for (const c of cuesRef.current) {
          const line = c.at >= s.d - 200 && c.at <= horizon ? lineFor(c) : null;
          if (line) void narrator.current.prefetch(...line);
        }
      }
      if (s.light === "auto" && profile.time && now - s.lightAt > LIGHT_UPDATE_MS) {
        s.lightAt = now;
        applyLight(map, s.d);
      }
      // In a hidden tab MapLibre doesn't paint on its own: render now, so the recorder copies this frame.
      if (stopTicker) map.redraw();
      recorderRef.current?.drawFrame();
    };
    raf = requestAnimationFrame(frame);

    // A recording keeps going when the user switches tabs: hand the frames to a worker's timer while
    // hidden, and back to the browser when they return. Without a recording, a hidden tab just pauses.
    const onVisibility = () => {
      if (document.hidden && recorderRef.current && !stopTicker) {
        cancelAnimationFrame(raf);
        stopTicker = startTicker(BACKGROUND_FPS, () => frame(performance.now()));
      } else if (!document.hidden && stopTicker) {
        stopTicker();
        stopTicker = null;
        s.lastT = 0;
        raf = requestAnimationFrame(frame);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearTimeout(diveTimer.current);
      stopTicker?.();
      cancelAnimationFrame(raf);
      narrator.current?.dispose();
      narrator.current = null;
      void music.current?.stop();
      music.current = null;
      void bus.current?.close();
      bus.current = null;
      recorderRef.current?.cancel();
      map.remove();
      mapRef.current = null;
      mapLoaded.current = false;
    };
    // The map is created once per track; Stage is keyed by track in the parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "r" || e.key === "R") replay();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay, replay]);

  useEffect(() => {
    if (cameraAtRef) cameraAtRef.current = () => st.current.d;
  }, [cameraAtRef]);

  // The user's photos as round thumbnails on the route, so the ones ahead are visible as the camera nears.
  const photoCues = useMemo(() => cues.filter((c) => c.kind === "photo" && c.photo), [cues]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !photoCues.length) return;
    let markers: Marker[] = [];
    const add = () => {
      markers = photoCues.map((c) => {
        const el = document.createElement("div");
        el.className = "photo-pin";
        const img = document.createElement("img");
        img.src = c.photo!.url;
        img.alt = "";
        el.append(img);
        return new Marker({ element: el, anchor: "bottom" }).setLngLat(pointAt(profile, c.at)).addTo(map);
      });
    };
    if (mapLoaded.current) add();
    else map.once("load", add);
    return () => {
      map.off("load", add);
      markers.forEach((m) => m.remove());
    };
  }, [photoCues, profile]);

  // Named landmarks from OpenStreetMap: they arrive after the flyover starts, so (re)place them when they do.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const add = () => {
      placeMarkers.current.forEach((m) => m.remove());
      placeMarkers.current = track.places.map((pl) => {
        const el = document.createElement("div");
        el.className = "place-marker";
        el.dataset.kind = pl.kind;
        const label = document.createElement("span");
        label.textContent = pl.ele && pl.kind === "peak" ? `${pl.name} · ${Math.round(pl.ele).toLocaleString()} m` : pl.name;
        el.append(document.createElement("i"), label);
        return new Marker({ element: el, anchor: "left", offset: [-10, 0] }).setLngLat([pl.lng, pl.lat]).addTo(map);
      });
    };
    // Not `isStyleLoaded()`: it's false whenever tiles are streaming in, long after "load" has fired.
    if (mapLoaded.current) add();
    else map.once("load", add);
    return () => {
      placeMarkers.current.forEach((m) => m.remove());
      placeMarkers.current = [];
    };
  }, [track.places]);

  const share = useCallback(async () => {
    if (!onShare) return;
    const url = await onShare();
    let copied = false;
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
    } catch {}
    setShared({ url, copied });
  }, [onShare]);

  const caption = captionId ? cues.find((c) => c.id === captionId) ?? null : null;
  const photo = photoId ? cues.find((c) => c.id === photoId) ?? null : null;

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
      audio: bus.current?.stream,
      getState: () => {
        const s = st.current;
        const p = map.project(pointAt(profile, s.d));
        return {
          d: s.d,
          caption: s.shownId ? cuesRef.current.find((c) => c.id === s.shownId) ?? null : null,
          photo: s.photoId ? cuesRef.current.find((c) => c.id === s.photoId) ?? null : null,
          head: { x: p.x, y: p.y, rotation: headingAt(profile, s.d) - map.getBearing() },
          leaderTo: s.leaderAt,
          titleCard: s.phase === "overview" || s.phase === "dive",
          look: LOOKS[s.routeLook],
          language: langRef.current.language,
          // Only the photos still ahead: a spot behind the camera projects to a meaningless place on screen.
          photos: cuesRef.current.flatMap((c) => {
            if (c.kind !== "photo" || !c.photo || c.at < s.d - PHOTO_PIN_BEHIND_M) return [];
            const at = map.project(pointAt(profile, c.at));
            return [{ x: at.x, y: at.y, url: c.photo.url }];
          }),
          stats: hudText(s.d),
          start: LOOKS[s.routeLook].startDot ? map.project(profile.coords[0]) : null,
          tint: s.look && s.look.tintOpacity > 0 ? { color: s.look.tint, opacity: s.look.tintOpacity } : null,
        };
      },
    });
    recorderRef.current = rec;
    rec.start();
    replay();
    // Polled from a worker so the video ends on time even if the tab is in the background.
    const waitForDone = () =>
      new Promise<void>((resolve) => {
        const stop = startTicker(5, () => {
          if (st.current.phase !== "done") return;
          stop();
          resolve();
        });
      });
    await waitForDone();
    setRecording("saving");
    const suffix = format === "16:9" ? "" : `-${format.replace(":", "x")}`;
    await rec.stopAndDownload(`${track.name.replace(/[^\w-]+/g, "-").toLowerCase()}-contourcast${suffix}`);
    recorderRef.current = null;
    setFraming(null);
    setRecording("idle");
  }, [format, hudText, profile, recording, replay, track.name]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const raf = requestAnimationFrame(() => map.resize());
    return () => cancelAnimationFrame(raf);
  }, [framing]);

  return (
    <div className="fixed inset-0 flex flex-col bg-ink max-sm:pb-[var(--bar-h)]">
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
        <div ref={tint} className="pointer-events-none absolute inset-0 opacity-0 mix-blend-soft-light transition-[background-color,opacity] duration-700" />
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

        {/* Top bar: what you're watching (left), the track itself (right). The flyover controls live
            in the rail on the right edge. */}
        <div className="absolute inset-x-0 top-0 z-20 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 px-4 pt-4 sm:px-6 sm:pt-5">
          {/* On the map imagery: white in both themes. */}
          <div className="pointer-events-none min-w-0 text-white [text-shadow:0_2px_14px_rgb(0_0_0/0.75)]">
            {routeLook.hud === "classic" && (
              <>
                <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-lime">Contourcast</div>
                <div className="mt-1 truncate font-display text-lg font-bold leading-tight sm:text-2xl">{track.name}</div>
                <div className="mt-1 flex flex-wrap gap-x-3 font-mono text-xs text-white/80 sm:text-sm">
                  <span ref={hudDist} />
                  <span ref={hudEle} className="text-lime" />
                  <span ref={hudTime} className="text-white/70" />
                </div>
              </>
            )}
            {routeLook.hud === "stats" && (
              <>
                <BootIcon />
                <div className="mt-1.5 truncate text-xl font-bold leading-tight tracking-tight sm:text-[26px]">{track.name}</div>
                <dl className="mt-2.5 grid w-max grid-cols-3 gap-x-5 gap-y-0.5 sm:gap-x-7">
                  <dt className="text-[11px] text-white/75 sm:text-[13px]">Distance</dt>
                  <dt className="text-[11px] text-white/75 sm:text-[13px]">Time</dt>
                  <dt className="text-[11px] text-white/75 sm:text-[13px]">Elevation</dt>
                  <dd ref={hudDist} className="text-lg font-bold tabular-nums leading-tight sm:text-[28px]" />
                  <dd ref={hudTime} className="text-lg font-bold tabular-nums leading-tight sm:text-[28px]" />
                  <dd ref={hudEle} className="text-lg font-bold tabular-nums leading-tight sm:text-[28px]" />
                </dl>
              </>
            )}
            {routeLook.hud === "story" && (
              <>
                <div className="font-display text-[15px] font-black uppercase tracking-[0.02em] [font-stretch:118%]">Contourcast</div>
                <div className="mt-1 truncate text-lg font-bold leading-tight sm:text-2xl">{track.name}</div>
                <ul className="mt-3 grid gap-2.5">
                  <StoryRow icon={<ClockIcon />} label="Time" value={hudTime} />
                  <StoryRow icon={<PinIcon />} label="Distance" value={hudDist} sub={hudSub} />
                  <StoryRow icon={<PeakIcon />} label="Climbed" value={hudClimb} sub={hudEle} />
                </ul>
                <Sparkline profile={profile} accent={routeLook.accent} dot={sparkDot} />
              </>
            )}
            {aiStatus !== "template" && (
              <div className="mt-1.5 text-[11px] text-white/55">{aiStatus === "pending" ? "Claude is writing captions…" : "Captions by Claude"}</div>
            )}
          </div>

          <div className="flex items-center gap-2 justify-self-end">
            <ThemeToggle />
            {onShare && (
              <button onClick={share} className="glass inline-flex h-10 items-center gap-2 rounded-full px-3.5 text-sm hover:bg-panel" title="Copy a link that replays this flyover">
                <ShareIcon />
                <span className="hidden sm:inline">Share</span>
              </button>
            )}
            {onNewTrack && (
              <button onClick={onNewTrack} className="glass inline-flex h-10 items-center gap-2 rounded-full px-3.5 text-sm hover:bg-panel" title="Fly a different track">
                <UploadIcon />
                <span className="hidden sm:inline">New track</span>
              </button>
            )}
          </div>
        </div>

        <div className="absolute right-3 top-1/2 z-20 -translate-y-1/2 sm:right-5 max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:right-0 max-sm:top-auto max-sm:translate-y-0">
          <Rail
            playing={playing}
            done={phase === "done"}
            onTogglePlay={togglePlay}
            musicOn={musicOn}
            onMusic={toggleMusic}
            narrate={narrate}
            onNarrate={toggleNarration}
            language={language}
            onLanguage={onLanguage}
            voice={voice}
            view={{
              look: lookId,
              onLook: chooseLook,
              camera,
              onCamera: chooseCamera,
              light,
              onLight: chooseLight,
              lightNote,
              pace,
              onPace: choosePace,
              hasTimes: Boolean(profile.time),
            }}
            editing={editing}
            onEdit={edits ? () => setEditing((e) => !e) : undefined}
            format={format}
            onFormat={setFormat}
            recording={phase === "loading" ? "saving" : recording}
            onRecord={record}
          />
        </div>

        {(phase === "overview" || phase === "dive") && (
          <div className="pointer-events-none absolute inset-x-0 top-[18%] flex justify-center px-4">
            <TitleCard name={track.name} profile={profile} />
          </div>
        )}

        <div className={`pointer-events-none absolute bottom-6 left-4 sm:bottom-8 sm:left-8 right-4 sm:right-24`}>
          {caption && <CaptionCard ref={captionBox} key={caption.id + caption.text} cue={caption} speaking={speaking === caption.id} language={language} />}
        </div>

        {/* The user's photo, on its own beside the captions: bottom-right on wide screens (clear of the rail and
            its REC timer), under the top bar otherwise. */}
        <div className="pointer-events-none absolute right-4 top-32 sm:right-24 sm:top-20 lg:bottom-8 lg:right-44 lg:top-auto">
          {photo && <PhotoPrint key={photo.id} cue={photo} />}
        </div>

        {shared && (
          <div role="status" className="glass absolute left-1/2 top-24 z-30 w-[min(520px,calc(100%-2rem))] -translate-x-1/2 rounded-2xl p-4 text-sm shadow-[0_20px_50px_rgb(0_0_0/0.45)]">
            <div className="flex items-start gap-3">
              <p className="flex-1">
                <b>{shared.copied ? "Link copied." : "Copy this link to share the flyover."}</b>{" "}
                <span className="text-muted">Anyone with it can watch this route with your captions. The route lives in the link itself; nothing is stored on a server.</span>
              </p>
              <button onClick={() => setShared(null)} className="rounded-full px-2 text-muted hover:text-fg" aria-label="Close">
                ✕
              </button>
            </div>
            <input readOnly value={shared.url} onFocus={(e) => e.currentTarget.select()} aria-label="Share link" className="mt-3 w-full rounded-lg border border-line-2 bg-ink/60 px-2.5 py-1.5 font-mono text-xs text-white/80" />
          </div>
        )}

        {editing && edits && (
          <CaptionEditor cues={cues} getPosition={() => st.current.d} onClose={() => setEditing(false)} {...edits} />
        )}

        {track.waterSource === "osm" && (
          <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-black/40 px-1.5 py-0.5 text-[10px] text-white/70">
            Water sources © OpenStreetMap contributors
          </div>
        )}

        {phase === "loading" && (
          <div className="absolute inset-0 grid place-items-center bg-ink">
            <div className="animate-pulse text-sm tracking-wide text-muted">Loading terrain…</div>
          </div>
        )}
      </div>

      <div className="h-[92px] shrink-0 border-t border-line bg-ink sm:h-[150px]">
        <ElevationProfile ref={profileRef} profile={profile} segments={track.segments} cues={cues} onSeek={seek} accent={routeLook.accent} />
      </div>
    </div>
  );
}
