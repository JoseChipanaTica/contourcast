import exifr from "exifr";
import { exifClock, exifTime, type PhotoMeta } from "@/lib/photos";

/** Photos are scaled down to this longest edge: plenty for a caption or a 1080p recording, light on memory. */
const MAX_EDGE = 1600;

export interface ReadPhoto {
  url: string;
  width: number;
  height: number;
  meta: PhotoMeta;
  /** "09:42" as the camera's clock showed it. */
  clock?: string;
}

const isHeicFile = (f: File) => /^image\/hei[cf]/.test(f.type) || /\.hei[cf]$/i.test(f.name);

/**
 * Only Safari decodes HEIC (what iPhones shoot), so elsewhere libheif does it in a worker. It's a few MB,
 * so it's fetched the first time a HEIC photo needs it.
 */
async function decodeHeic(file: File): Promise<ImageBitmap | null> {
  const { heicTo } = await import("heic-to");
  return heicTo({ blob: file, type: "bitmap" }).catch(() => null);
}

export const isImageFile = (f: File) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(f.name);

/**
 * Reads a photo in the browser: where and when it was taken (EXIF), and a scaled-down copy as an object
 * URL. Nothing is uploaded. Null when it can't be decoded (a broken file).
 */
export async function readPhoto(file: File): Promise<ReadPhoto | null> {
  const [gps, tags, bitmap] = await Promise.all([
    exifr.gps(file).catch(() => undefined),
    exifr.parse(file, { pick: ["DateTimeOriginal", "OffsetTimeOriginal"], reviveValues: false }).catch(() => undefined),
    createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => (isHeicFile(file) ? decodeHeic(file) : null)),
  ]);
  if (!bitmap) return null;

  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.86));
  if (!blob) return null;

  const raw = tags?.DateTimeOriginal as string | undefined;
  const when = exifTime(raw, tags?.OffsetTimeOriginal as string | undefined);
  const position = gps && Number.isFinite(gps.longitude) && Number.isFinite(gps.latitude) ? ([gps.longitude, gps.latitude] as [number, number]) : undefined;
  return { url: URL.createObjectURL(blob), width, height, meta: { position, ...when }, clock: exifClock(raw) };
}
