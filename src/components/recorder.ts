import type { Map as MapLibreMap } from "maplibre-gl";
import { formatDistance } from "@/lib/captions";
import { eleAt } from "@/lib/profile";
import type { Cue, Profile } from "@/lib/types";
import type { Look } from "./looks";
import { cueLabel, type LanguageCode } from "@/lib/languages";
import { CUE_STYLE, INK, LIME } from "./theme";
import { RATING_COLOR, titleCardFacts } from "./TitleCard";

export interface Recorder {
  start(): void;
  /** Call once per animation frame while recording. */
  drawFrame(): void;
  stopAndDownload(basename: string): Promise<void>;
  cancel(): void;
}

const MAX_LONG_SIDE = 1920;
const MAX_SQUARE = 1080;

export type VideoFormat = "16:9" | "9:16" | "1:1";
export const VIDEO_FORMATS: VideoFormat[] = ["16:9", "9:16", "1:1"];
const FPS = 30;
/** Chrome treats this as a hint; with variable bitrate mode it stays near it. */
const BITRATE = 10_000_000;
const MIME_TYPES = ["video/mp4;codecs=avc1.640028", "video/mp4", "video/webm;codecs=vp9", "video/webm"];

/**
 * The map is WebGL; captions and the profile are DOM. MediaRecorder only sees one canvas, so we
 * repaint everything onto a 2D canvas each frame and record that.
 */
export function createRecorder(opts: {
  map: MapLibreMap;
  profile: Profile;
  title: string;
  format?: VideoFormat;
  /** Audio to mix into the video (the music bed), if any. */
  audio?: MediaStream | null;
  getState: () => {
    d: number;
    caption: Cue | null;
    /** The photo shown beside the captions, if any. */
    photo: Cue | null;
    /** Head marker in map-container CSS pixels; it's a DOM marker, so it isn't in the WebGL canvas. */
    head: { x: number; y: number; rotation: number } | null;
    /** Where the caption's leader line points, in map-container CSS pixels. */
    leaderTo: { x: number; y: number } | null;
    /** Show the opening title card (during the overview and the dive). */
    titleCard: boolean;
    /** Light tint over the imagery, as on screen. */
    tint: { color: string; opacity: number } | null;
    /** The route look: marker, stats block and accent colour follow it. */
    look: Look;
    /** The captions' language, for the label over each one. */
    language: LanguageCode;
    /** The user's photos on the route, in map-container CSS pixels (DOM markers on screen). */
    photos: { x: number; y: number; url: string }[];
    /** The stats block's values, worded as on screen. */
    stats: { dist: string; time: string; ele: string };
    /** Start of the route in map-container CSS pixels, when the look marks it. */
    start: { x: number; y: number } | null;
  };
}): Recorder {
  const { map, profile, title, getState, format = "16:9", audio } = opts;
  const src = map.getCanvas();
  // Fixed output shapes, whatever the window is: 16:9 for YouTube and the web, 9:16 for Reels and
  // TikTok, 1:1 for feeds. The caller reframes the map to the same shape so nothing is upscaled.
  const even = (n: number) => Math.floor(n / 2) * 2;
  const [fx, fy] = format.split(":").map(Number);
  const long = even(Math.min(MAX_LONG_SIDE, Math.max(1280, src.width, src.height)));
  const w = fx === fy ? Math.min(long, MAX_SQUARE) : fx > fy ? long : even((long * fx) / fy);
  const h = fx === fy ? w : fx > fy ? even((long * fy) / fx) : long;
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d")!;
  const css = getComputedStyle(document.documentElement);
  const font = getComputedStyle(document.body).fontFamily || "sans-serif";
  const display = css.getPropertyValue("--font-archivo").trim() || font;
  const mono = css.getPropertyValue("--font-jetbrains").trim() || "ui-monospace, monospace";
  const u = Math.min(w, h) / 1080; // design unit: 1 at 1080p

  const stripH = 150 * u;
  const stripY = h - stripH;
  const range = Math.max(profile.maxEle - profile.minEle, 30);
  const px = (d: number) => (d / profile.total) * w;
  const py = (e: number) => stripY + stripH - 14 * u - ((e - profile.minEle) / range) * (stripH - 34 * u);
  const line = new Path2D();
  const step = Math.max(1, Math.floor(profile.dist.length / 1500));
  for (let i = 0; i < profile.dist.length; i += step) {
    if (i === 0) line.moveTo(px(profile.dist[i]), py(profile.ele[i]));
    else line.lineTo(px(profile.dist[i]), py(profile.ele[i]));
  }
  const area = new Path2D(line);
  area.lineTo(w, stripY + stripH);
  area.lineTo(0, stripY + stripH);
  area.closePath();

  const withAudio = Boolean(audio?.getAudioTracks().length);
  const types = withAudio ? ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/webm;codecs=vp9,opus", ...MIME_TYPES] : MIME_TYPES;
  const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
  // Frames are pushed by hand after each one is drawn (requestFrame), not sampled by the browser: in a
  // background tab Chrome rarely paints, so a sampled stream would hold old frames while the audio runs on.
  const stream = out.captureStream(0);
  const videoTrack = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
  if (withAudio) audio!.getAudioTracks().forEach((t) => stream.addTrack(t));
  const rec = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: BITRATE,
    videoBitrateMode: "variable",
  } as MediaRecorderOptions);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);

  let lastPush = 0;
  let lastCaption: string | null = null;
  let captionSince = 0;
  let lastPhoto: string | null = null;
  let photoSince = 0;

  const rgba = (hex: string, a: number) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };

  /** Greedy word wrap with the current font. */
  const wrap = (text: string, maxW: number): string[] => {
    const out: string[] = [];
    let line = "";
    for (const word of text.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > maxW) {
        out.push(line);
        line = word;
      } else line = next;
    }
    if (line) out.push(line);
    return out;
  };

  const roundRect = (x: number, y: number, rw: number, rh: number, r: number) => {
    ctx.beginPath();
    ctx.roundRect(x, y, rw, rh, r);
  };

  /** Glass caption card in the bottom-left; returns its top-right corner for the leader line. */
  function drawCaption(cue: Cue, alpha: number, lang: LanguageCode): { x: number; y: number } {
    const { color } = CUE_STYLE[cue.kind];
    const label = cueLabel(cue.kind, lang) ?? CUE_STYLE[cue.kind].label;
    const x = 64 * u;
    const padX = 30 * u;
    ctx.save();
    const maxText = w - 2 * x - padX * 2;
    ctx.font = `700 ${54 * u}px ${display}`;
    const lines = wrap(cue.text, maxText);
    const textW = Math.max(...lines.map((l) => ctx.measureText(l).width));
    ctx.font = `500 ${24 * u}px ${mono}`;
    const details = cue.detail ? wrap(cue.detail, maxText) : [];
    const detailW = Math.max(0, ...details.map((l) => ctx.measureText(l).width));
    const cardW = Math.min(w - 2 * x, Math.max(textW, detailW, 220 * u) + padX * 2);
    const cardH = (92 + lines.length * 62 + details.length * 36) * u;
    const rise = (1 - alpha) * 16 * u;
    const top = stripY - 36 * u - cardH + rise;
    ctx.globalAlpha = alpha;
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 40 * u;
    ctx.fillStyle = "rgba(14,19,15,0.78)";
    roundRect(x, top, cardW, cardH, 26 * u);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(223,242,122,0.25)";
    ctx.lineWidth = 1.5 * u;
    ctx.stroke();

    let y = top + 50 * u;
    ctx.save();
    ctx.translate(x + padX + 7 * u, y - 7 * u);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 14 * u;
    ctx.fillRect(-7 * u, -7 * u, 14 * u, 14 * u);
    ctx.restore();
    ctx.font = `500 ${19 * u}px ${mono}`;
    ctx.fillStyle = color;
    ctx.fillText(label.toUpperCase().split("").join(" "), x + padX + 26 * u, y);
    ctx.font = `700 ${54 * u}px ${display}`;
    ctx.fillStyle = "#fff";
    for (const l of lines) {
      y += 60 * u;
      ctx.fillText(l, x + padX, y);
    }
    ctx.font = `500 ${24 * u}px ${mono}`;
    ctx.fillStyle = "rgba(255,255,255,0.78)";
    y += 10 * u;
    for (const l of details) {
      y += 36 * u;
      ctx.fillText(l, x + padX, y);
    }
    ctx.restore();
    return { x: x + cardW - 40 * u, y: top + rise };
  }

  /** Photos decoded once for drawing; a frame never waits on one, it draws the print without it. */
  const images = new Map<string, HTMLImageElement>();
  const imageFor = (url: string) => {
    let img = images.get(url);
    if (!img) {
      img = new Image();
      img.src = url;
      images.set(url, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  };

  /**
   * A photo moment, as on screen: only the picture, as a print tilted a little. Bottom-right in 16:9;
   * in the taller formats the caption takes the bottom, so it goes top-right under the stats.
   */
  function drawPrint(cue: Cue, alpha: number) {
    const photo = cue.photo;
    if (!photo) return;
    const pad = 12 * u;
    const wide = w > h;
    const iw = (photo.height > photo.width ? 0.62 : 1) * (wide ? Math.min(520 * u, w * 0.34) : w * 0.5);
    const ih = Math.min((iw * photo.height) / photo.width, h * (wide ? 0.5 : 0.34));
    const pw = iw + 2 * pad;
    const ph = ih + 2 * pad;
    const x = w - 64 * u - pw;
    const rise = (1 - alpha) * 16 * u;
    const top = (wide ? stripY - 40 * u - ph : 230 * u) + rise;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x + pw / 2, top + ph / 2);
    ctx.rotate((2 * Math.PI) / 180);
    ctx.translate(-pw / 2, -ph / 2);
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = 44 * u;
    ctx.fillStyle = "#fbfaf5";
    roundRect(0, 0, pw, ph, 8 * u);
    ctx.fill();
    ctx.shadowBlur = 0;
    const img = imageFor(photo.url);
    if (img) {
      // Cover the frame, like object-fit: cover.
      const k = Math.max(iw / img.naturalWidth, ih / img.naturalHeight);
      const sw = iw / k;
      const sh = ih / k;
      ctx.save();
      roundRect(pad, pad, iw, ih, 4 * u);
      ctx.clip();
      ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, pad, pad, iw, ih);
      ctx.restore();
    }
    ctx.restore();
  }

  const card = titleCardFacts(title, profile);
  let cardSince = 0;

  /** The opening card, centred, as on screen. */
  function drawTitleCard(alpha: number) {
    ctx.save();
    ctx.globalAlpha = alpha;
    const pad = 40 * u;
    const maxW = Math.min(w - 96 * u, 1000 * u);
    ctx.font = `900 ${68 * u}px ${display}`;
    const name = card.name.toUpperCase();
    const nameLines = wrap(name, maxW - pad * 2);
    ctx.font = `500 ${22 * u}px ${mono}`;
    const chips = [card.rating, ...card.chips];
    const chipW = chips.map((c) => ctx.measureText(c).width + 24 * u);
    // Lay chips out in rows.
    const rows: number[][] = [[]];
    let rowW = 0;
    chipW.forEach((cw, i) => {
      if (rowW + cw > maxW - pad * 2 && rows.at(-1)!.length) {
        rows.push([]);
        rowW = 0;
      }
      rows.at(-1)!.push(i);
      rowW += cw + 10 * u;
    });
    const cardW = maxW;
    const cardH = pad * 2 + 30 * u + nameLines.length * 70 * u + 24 * u + rows.length * 46 * u;
    const x = (w - cardW) / 2, y = h * 0.16;
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 50 * u;
    ctx.fillStyle = "rgba(10,13,11,0.72)";
    roundRect(x, y, cardW, cardH, 36 * u);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(237,241,230,0.14)";
    ctx.lineWidth = 1.5 * u;
    ctx.stroke();
    let cy = y + pad + 18 * u;
    ctx.fillStyle = LIME;
    ctx.font = `500 ${18 * u}px ${mono}`;
    ctx.fillText("C O N T O U R C A S T", x + pad, cy);
    ctx.fillStyle = "#fff";
    ctx.font = `900 ${68 * u}px ${display}`;
    for (const l of nameLines) {
      cy += 70 * u;
      ctx.fillText(l, x + pad, cy);
    }
    cy += 30 * u;
    ctx.font = `500 ${22 * u}px ${mono}`;
    for (const row of rows) {
      let cx = x + pad;
      for (const i of row) {
        const first = i === 0;
        ctx.fillStyle = first ? RATING_COLOR[card.rating] : "rgba(255,255,255,0.08)";
        roundRect(cx, cy, chipW[i], 36 * u, 8 * u);
        ctx.fill();
        ctx.fillStyle = first ? "#1d0c03" : "rgba(255,255,255,0.85)";
        ctx.fillText(chips[i], cx + 12 * u, cy + 25 * u);
        cx += chipW[i] + 10 * u;
      }
      cy += 46 * u;
    }
    ctx.restore();
  }

  /** A photo's map pin, as on screen: a round thumbnail on a short white stem standing on the spot. */
  function drawPhotoPin(px: number, py: number, url: string) {
    const r = 26 * u;
    const stem = 16 * u;
    const cy = py - stem - r;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 14 * u;
    ctx.fillStyle = "#fff";
    ctx.fillRect(px - 1.75 * u, cy, 3.5 * u, stem + r);
    ctx.beginPath();
    ctx.arc(px, cy, r + 3.5 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    const img = imageFor(url);
    ctx.beginPath();
    ctx.arc(px, cy, r, 0, Math.PI * 2);
    if (img) {
      ctx.clip();
      const k = Math.max((2 * r) / img.naturalWidth, (2 * r) / img.naturalHeight);
      ctx.drawImage(img, px - (img.naturalWidth * k) / 2, cy - (img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
    } else {
      ctx.fillStyle = "#d9dccf";
      ctx.fill();
    }
    ctx.restore();
  }

  function drawRing(px: number, py: number) {
    ctx.fillStyle = "rgba(18,22,18,0.5)";
    ctx.beginPath();
    ctx.arc(px, py, 22 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f3f1e6";
    ctx.beginPath();
    ctx.arc(px, py, 14 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#26302a";
    ctx.beginPath();
    ctx.arc(px, py, 6.5 * u, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawDot(px: number, py: number, color: string, r: number) {
    ctx.save();
    ctx.fillStyle = rgba(color, 0.3);
    ctx.beginPath();
    ctx.arc(px, py, r * 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 10 * u;
    ctx.fillStyle = color;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 4 * u;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawSpark(px: number, py: number) {
    ctx.save();
    const g = ctx.createRadialGradient(px, py, 0, px, py, 40 * u);
    g.addColorStop(0, "rgba(255,251,232,1)");
    g.addColorStop(0.25, "rgba(255,179,71,0.85)");
    g.addColorStop(1, "rgba(255,138,44,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, 40 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fffbe8";
    ctx.beginPath();
    ctx.arc(px, py, 8 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Title with Distance / Time / Elevation in large type, for the ember and glow looks. */
  function drawStats(stats: { dist: string; time: string; ele: string }, eyebrow: boolean) {
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.75)";
    ctx.shadowBlur = 16 * u;
    let y = 64 * u;
    if (eyebrow) {
      ctx.fillStyle = "#fff";
      ctx.font = `900 ${22 * u}px ${display}`;
      ctx.fillText("CONTOURCAST", 64 * u, y);
      y += 14 * u;
    }
    ctx.fillStyle = "#fff";
    ctx.font = `700 ${44 * u}px ${font}`;
    ctx.fillText(title, 64 * u, y + 40 * u);
    const cols = [["Distance", stats.dist], ["Time", stats.time], ["Elevation", stats.ele]];
    let x = 64 * u;
    for (const [label, value] of cols) {
      ctx.font = `500 ${21 * u}px ${font}`;
      ctx.fillStyle = "rgba(255,255,255,0.78)";
      ctx.fillText(label, x, y + 86 * u);
      ctx.font = `700 ${46 * u}px ${font}`;
      ctx.fillStyle = "#fff";
      ctx.fillText(value, x, y + 136 * u);
      x += Math.max(ctx.measureText(value).width, 150 * u) + 48 * u;
    }
    ctx.restore();
  }

  function drawHead(px: number, py: number, rotationDeg: number) {
    ctx.save();
    ctx.setLineDash([6 * u, 6 * u]);
    ctx.strokeStyle = "rgba(255,255,255,0.6)";
    ctx.lineWidth = 2 * u;
    ctx.beginPath();
    ctx.arc(px, py, 44 * u, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = 20 * u;
    ctx.fillStyle = "rgba(228,234,222,0.38)";
    ctx.beginPath();
    ctx.arc(px, py, 26 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(255,255,255,0.6)";
    ctx.lineWidth = 1.5 * u;
    ctx.stroke();
    ctx.translate(px, py);
    ctx.rotate((rotationDeg * Math.PI) / 180);
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.moveTo(0, -12 * u);
    ctx.lineTo(10 * u, 10 * u);
    ctx.lineTo(0, 5 * u);
    ctx.lineTo(-10 * u, 10 * u);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  return {
    start() {
      rec.start(250);
    },
    drawFrame() {
      if (rec.state !== "recording") return;
      // The flyover may run at 60 fps; the video is 30.
      const now = performance.now();
      if (now - lastPush < 1000 / FPS - 4) return;
      lastPush = now;
      const { d, caption, photo, head, leaderTo, titleCard, tint, look, stats, start, language, photos } = getState();
      const accent = look.accent;
      // Cover-crop the map canvas into the 16:9 frame.
      const srcAspect = src.width / src.height;
      let sx = 0, sy = 0, sw = src.width, sh = src.height;
      if (srcAspect > w / h) {
        sw = src.height * (w / h);
        sx = (src.width - sw) / 2;
      } else {
        sh = src.width / (w / h);
        sy = (src.height - sh) / 2;
      }
      ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
      // Map-container CSS px → output px.
      const pr = src.width / (src.clientWidth || src.width);
      const toOut = (p: { x: number; y: number }) => ({ x: ((p.x * pr - sx) * w) / sw, y: ((p.y * pr - sy) * h) / sh });

      for (const ph of photos) {
        const p = toOut(ph);
        if (p.x > -40 * u && p.x < w + 40 * u && p.y > 0 && p.y < h) drawPhotoPin(p.x, p.y, ph.url);
      }

      if (tint) {
        ctx.save();
        ctx.globalCompositeOperation = "soft-light";
        ctx.globalAlpha = tint.opacity;
        ctx.fillStyle = tint.color;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }

      // Vignette, as on screen.
      const vg = ctx.createRadialGradient(w / 2, h * 0.55, Math.min(w, h) * 0.45, w / 2, h * 0.55, Math.max(w, h) * 0.75);
      vg.addColorStop(0, "rgba(4,6,5,0)");
      vg.addColorStop(1, "rgba(4,6,5,0.55)");
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, h);

      // Bottom fade so the profile strip and captions read over bright snow.
      const fade = ctx.createLinearGradient(0, h - 420 * u, 0, h);
      fade.addColorStop(0, "rgba(10,13,11,0)");
      fade.addColorStop(1, "rgba(10,13,11,0.92)");
      ctx.fillStyle = fade;
      ctx.fillRect(0, h - 420 * u, w, 420 * u);

      // Title block.
      if (look.hud === "classic") {
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.7)";
        ctx.shadowBlur = 12 * u;
        ctx.fillStyle = LIME;
        ctx.font = `500 ${18 * u}px ${mono}`;
        ctx.fillText("C O N T O U R C A S T", 64 * u, 70 * u);
        ctx.fillStyle = "#fff";
        ctx.font = `700 ${42 * u}px ${display}`;
        ctx.fillText(title, 64 * u, 118 * u);
        ctx.font = `500 ${24 * u}px ${mono}`;
        ctx.fillStyle = "rgba(255,255,255,0.8)";
        ctx.fillText(`${formatDistance(d)} · ${Math.round(eleAt(profile, d)).toLocaleString()} m`, 64 * u, 156 * u);
        ctx.restore();
      } else if (!titleCard) drawStats(stats, look.hud === "story");

      // Caption with a quick fade/rise in.
      const id = caption ? caption.id + caption.text : null;
      if (id !== lastCaption) {
        lastCaption = id;
        captionSince = performance.now();
      }
      if (titleCard) {
        if (!cardSince) cardSince = performance.now();
        drawTitleCard(Math.min(1, (performance.now() - cardSince) / 400));
      } else cardSince = 0;
      if (start && look.startDot) {
        const p = toOut(start);
        if (p.x > 0 && p.x < w && p.y > 0 && p.y < h) drawDot(p.x, p.y, "#5fbf4a", 9 * u);
      }
      if (head) {
        const p = toOut(head);
        if (look.marker === "dot") drawDot(p.x, p.y, accent, 12 * u);
        else if (look.marker === "spark") drawSpark(p.x, p.y);
        else drawHead(p.x, p.y, head.rotation);
      }
      if (photo) {
        if (photo.id !== lastPhoto) {
          lastPhoto = photo.id;
          photoSince = performance.now();
        }
        drawPrint(photo, Math.min(1, (performance.now() - photoSince) / 260));
      } else lastPhoto = null;
      if (caption) {
        const alpha = Math.min(1, (performance.now() - captionSince) / 260);
        const corner = drawCaption(caption, alpha, language);
        if (leaderTo) {
          const p = toOut(leaderTo);
          if (p.y < corner.y - 24 * u) {
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.strokeStyle = "rgba(255,255,255,0.75)";
            ctx.lineWidth = 2 * u;
            ctx.beginPath();
            ctx.moveTo(corner.x, corner.y);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
            drawRing(p.x, p.y);
            ctx.restore();
          }
        }
      }

      // Elevation strip.
      ctx.fillStyle = "rgba(255,255,255,0.07)";
      ctx.fill(area);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, stripY, px(d), stripH);
      ctx.clip();
      const g = ctx.createLinearGradient(0, stripY, 0, h);
      g.addColorStop(0, rgba(accent, 0.45));
      g.addColorStop(1, rgba(accent, 0.03));
      ctx.fillStyle = g;
      ctx.fill(area);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.5 * u;
      ctx.stroke(line);
      ctx.restore();
      ctx.save();
      ctx.shadowColor = accent;
      ctx.shadowBlur = 16 * u;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4 * u;
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(px(d), py(eleAt(profile, d)), 7 * u, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fill();
      ctx.restore();
      videoTrack?.requestFrame();
    },
    stopAndDownload(basename) {
      return new Promise((resolve) => {
        rec.onstop = () => {
          const type = rec.mimeType || mimeType || "video/webm";
          const blob = new Blob(chunks, { type });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = `${basename}.${type.includes("mp4") ? "mp4" : "webm"}`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
          resolve();
        };
        rec.stop();
      });
    },
    cancel() {
      if (rec.state !== "inactive") rec.stop();
    },
  };
}
