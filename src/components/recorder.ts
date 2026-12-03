import type { Map as MapLibreMap } from "maplibre-gl";
import { formatDistance } from "@/lib/captions";
import { eleAt } from "@/lib/profile";
import type { Cue, Profile } from "@/lib/types";
import { CUE_STYLE, ROUTE_GLOW } from "./theme";

export interface Recorder {
  start(): void;
  /** Call once per animation frame while recording. */
  drawFrame(): void;
  stopAndDownload(basename: string): Promise<void>;
  cancel(): void;
}

const MAX_WIDTH = 1920;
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
  getState: () => { d: number; caption: Cue | null };
}): Recorder {
  const { map, profile, title, getState } = opts;
  const src = map.getCanvas();
  // Always export 16:9, whatever shape the browser window is: social players expect it.
  const w = Math.floor(Math.min(MAX_WIDTH, Math.max(1280, src.width)) / 2) * 2;
  const h = Math.floor((w * 9) / 16 / 2) * 2;
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d")!;
  const font = getComputedStyle(document.body).fontFamily || "sans-serif";
  const u = h / 1080; // design unit: 1 at 1080p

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

  const mimeType = MIME_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
  const stream = out.captureStream(FPS);
  const rec = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: BITRATE,
    videoBitrateMode: "variable",
  } as MediaRecorderOptions);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);

  let lastCaption: string | null = null;
  let captionSince = 0;

  function drawCaption(cue: Cue, alpha: number) {
    const { color, label } = CUE_STYLE[cue.kind];
    const x = 64 * u;
    const rise = (1 - alpha) * 16 * u;
    let y = stripY - 48 * u + rise;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = "rgba(0,0,0,0.85)";
    ctx.shadowBlur = 18 * u;
    if (cue.detail) {
      ctx.font = `500 ${26 * u}px ui-monospace, monospace`;
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.fillText(cue.detail, x, y);
      y -= 46 * u;
    }
    ctx.font = `700 ${58 * u}px ${font}`;
    ctx.fillStyle = "#fff";
    ctx.fillText(cue.text, x, y);
    y -= 72 * u;
    ctx.font = `600 ${20 * u}px ${font}`;
    ctx.fillStyle = color;
    ctx.fillText(label.toUpperCase().split("").join(" "), x + 26 * u, y);
    ctx.translate(x + 8 * u, y - 7 * u);
    ctx.rotate(Math.PI / 4);
    ctx.shadowColor = color;
    ctx.fillRect(-7 * u, -7 * u, 14 * u, 14 * u);
    ctx.restore();
  }

  return {
    start() {
      rec.start(250);
    },
    drawFrame() {
      if (rec.state !== "recording") return;
      const { d, caption } = getState();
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

      // Bottom fade so the profile strip and captions read over bright snow.
      const fade = ctx.createLinearGradient(0, h - 420 * u, 0, h);
      fade.addColorStop(0, "rgba(5,8,13,0)");
      fade.addColorStop(1, "rgba(5,8,13,0.92)");
      ctx.fillStyle = fade;
      ctx.fillRect(0, h - 420 * u, w, 420 * u);

      // Title block.
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.7)";
      ctx.shadowBlur = 12 * u;
      ctx.fillStyle = "rgba(252,211,77,0.95)";
      ctx.font = `600 ${18 * u}px ${font}`;
      ctx.fillText("C O N T O U R C A S T", 64 * u, 70 * u);
      ctx.fillStyle = "#fff";
      ctx.font = `700 ${40 * u}px ${font}`;
      ctx.fillText(title, 64 * u, 118 * u);
      ctx.font = `500 ${24 * u}px ui-monospace, monospace`;
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.fillText(`${formatDistance(d)} · ${Math.round(eleAt(profile, d)).toLocaleString()} m`, 64 * u, 156 * u);
      ctx.restore();

      // Caption with a quick fade/rise in.
      const id = caption ? caption.id + caption.text : null;
      if (id !== lastCaption) {
        lastCaption = id;
        captionSince = performance.now();
      }
      if (caption) drawCaption(caption, Math.min(1, (performance.now() - captionSince) / 260));

      // Elevation strip.
      ctx.fillStyle = "rgba(255,255,255,0.07)";
      ctx.fill(area);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, stripY, px(d), stripH);
      ctx.clip();
      const g = ctx.createLinearGradient(0, stripY, 0, h);
      g.addColorStop(0, "rgba(255,179,71,0.85)");
      g.addColorStop(1, "rgba(255,122,69,0.1)");
      ctx.fillStyle = g;
      ctx.fill(area);
      ctx.strokeStyle = "#fff4d6";
      ctx.lineWidth = 2.5 * u;
      ctx.stroke(line);
      ctx.restore();
      ctx.save();
      ctx.shadowColor = ROUTE_GLOW;
      ctx.shadowBlur = 16 * u;
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(px(d), py(eleAt(profile, d)), 7 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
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
