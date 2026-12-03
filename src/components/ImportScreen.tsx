"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ACCEPTED_EXTENSIONS } from "@/lib/formats";
import { parseTrackLink, type TrackLink } from "@/lib/links";
import { CameraIcon, UploadIcon } from "./icons";
import { ThemeToggle } from "./landing/ThemeToggle";
import { Logo } from "./Logo";
import { StravaPicker } from "./StravaPicker";
import { isImageFile } from "./photos";

const TRACK_ACCEPT = [...ACCEPTED_EXTENSIONS, "application/gpx+xml", "application/vnd.google-earth.kml+xml", "application/xml", "text/xml"].join(",");

/** A chosen photo with a preview URL for its thumbnail. */
type Picked = { file: File; preview: string };

/**
 * The way in: a track (file, or a pasted Strava/AllTrails link that leads to the file) and, optionally,
 * photos, then one button to fly. Built for a phone first.
 */
export function ImportScreen({
  analyzing,
  error,
  onFly,
  onSample,
  initialLink,
  initialPhotos,
  stravaReturn,
  onStrava,
}: {
  /** How the trip to Strava's sign-in went ("connected", "denied", "failed"), when coming back from it. */
  stravaReturn?: string;
  onStrava: (id: number, name: string) => void;
  /** Brought by a share to the installed app. */
  initialLink?: string;
  initialPhotos?: File[];
  analyzing: boolean;
  error?: string;
  onFly: (track: File, photos: File[]) => void;
  onSample: () => void;
}) {
  const [track, setTrack] = useState<File | null>(null);
  const [photos, setPhotos] = useState<Picked[]>(() => (initialPhotos ?? []).filter(isImageFile).map((file) => ({ file, preview: URL.createObjectURL(file) })));
  const [linkText, setLinkText] = useState(initialLink ?? "");
  const [link, setLink] = useState<Exclude<TrackLink, { service: "short" }> | null>(() => {
    const parsed = initialLink ? parseTrackLink(initialLink) : null;
    return parsed?.service === "short" ? null : parsed;
  });
  const [linkNote, setLinkNote] = useState<string | null>(null);
  const trackInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  // Thumbnails are object URLs: let them go when they're removed or the screen closes.
  const previews = useRef<string[]>([]);
  useEffect(() => {
    previews.current = photos.map((p) => p.preview);
  }, [photos]);
  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const addPhotos = (files: File[]) =>
    setPhotos((ps) => [...ps, ...files.filter(isImageFile).map((file) => ({ file, preview: URL.createObjectURL(file) }))]);
  const removePhoto = (i: number) =>
    setPhotos((ps) => {
      URL.revokeObjectURL(ps[i].preview);
      return ps.filter((_, j) => j !== i);
    });

  const readLink = async (text: string) => {
    setLinkText(text);
    setLinkNote(null);
    let parsed = parseTrackLink(text);
    if (parsed?.service === "short") {
      // A share link from the app: find the page it points at.
      setLink(null);
      setLinkNote("Opening the link…");
      const res = await fetch(`/api/resolve-link?url=${encodeURIComponent(parsed.url)}`).catch(() => null);
      const body = res?.ok ? ((await res.json()) as { url: string }) : null;
      parsed = body ? parseTrackLink(body.url) : null;
      if (!parsed || parsed.service === "short") {
        setLinkNote("Couldn't read that share link. Open it in your browser and paste the page's address instead.");
        return;
      }
      setLinkNote(null);
    }
    setLink(parsed);
    if (!parsed && text.trim()) setLinkNote("Paste a Strava activity link or an AllTrails recording or trail link.");
  };

  // A share link from the app has to be followed to its page first.
  const followed = useRef(false);
  useEffect(() => {
    if (followed.current || !initialLink || parseTrackLink(initialLink)?.service !== "short") return;
    followed.current = true;
    void readLink(initialLink);
  });

  const step = "flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3.5 text-sm font-semibold transition";
  const quiet = `${step} border border-line-2 bg-panel-2 hover:border-lime/70`;

  return (
    <main className="relative flex min-h-dvh flex-col bg-ink">
      <header className="flex items-center justify-between px-4 py-4 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5 font-display text-[17px] font-extrabold tracking-tight [font-stretch:115%]">
          <Logo />
          Contourcast
        </Link>
        <div className="flex items-center gap-4">
          <a href="https://github.com/JoseChipanaTica/contourcast" className="hidden text-sm text-muted hover:text-fg sm:inline">
            GitHub
          </a>
          <ThemeToggle />
        </div>
      </header>

      <div className="flex flex-1 justify-center px-4 pb-10 sm:items-center">
        <div className="flex w-full max-w-md flex-col gap-4">
          <div className="text-center">
            <h1 className="text-balance font-display text-4xl font-black uppercase leading-[0.9] tracking-tight [font-stretch:122%] [word-spacing:0.14em] sm:text-5xl">
              Fly your <span className="text-headline-accent">GPX</span>
            </h1>
            <p className="mx-auto mt-3 max-w-sm text-sm text-muted">Add a track and, if you like, your photos from the day. The camera flies it and calls out every climb.</p>
          </div>

          <StravaPicker returned={stravaReturn} disabled={analyzing} onPick={onStrava} />

          {/* The track: a file, or a link that leads to the file. */}
          <section className="grid gap-3 rounded-3xl border border-line bg-panel p-4" aria-label="Track">
            <div className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-muted">Track</div>
            {track ? (
              <div className="flex items-center gap-3 rounded-2xl border border-lime/40 bg-lime/[0.06] px-3.5 py-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-lime font-mono text-[10px] font-bold uppercase text-lime-ink">
                  {track.name.split(".").pop()}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{track.name}</span>
                <button type="button" onClick={() => setTrack(null)} className="rounded-full px-2 text-xs text-muted hover:text-rose" aria-label="Remove the track">
                  Remove
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => trackInput.current?.click()} className={quiet}>
                <UploadIcon />
                Choose a track file
                <span className="font-normal text-muted">GPX · TCX · FIT · KML</span>
              </button>
            )}

            <label htmlFor="track-link" className="sr-only">
              Strava or AllTrails link
            </label>
            <input
              id="track-link"
              type="url"
              inputMode="url"
              value={linkText}
              onChange={(e) => void readLink(e.target.value)}
              placeholder="…or paste a Strava or AllTrails link"
              className="w-full rounded-2xl border border-line-2 bg-ink/60 px-3.5 py-3 text-sm outline-none placeholder:text-faint focus:border-lime/70"
            />
            {linkNote && <p className="text-xs text-muted">{linkNote}</p>}
            {link && !track && (
              <div className="grid gap-2" aria-live="polite">
                <a href={link.service === "strava" ? link.exportUrl : link.pageUrl} target="_blank" rel="noreferrer" className={`${step} bg-lime text-lime-ink hover:brightness-110`}>
                  1 · {link.service === "strava" ? "Download its GPX from Strava" : "Open it on AllTrails to export"}
                </a>
                <button type="button" onClick={() => trackInput.current?.click()} className={quiet}>
                  2 · Pick the downloaded file
                </button>
                <p className="text-xs leading-relaxed text-muted">
                  {link.service === "strava"
                    ? "Strava downloads the GPX of your own activities when you're signed in there."
                    : "On the AllTrails website, open the menu on the recording and choose Export, then GPX. AllTrails has no way for other sites to fetch it."}{" "}
                  It lands in your Downloads; pick it here.
                </p>
              </div>
            )}
          </section>

          {/* Photos: optional, placed on the route by GPS or time. */}
          <section className="grid gap-3 rounded-3xl border border-line bg-panel p-4" aria-label="Photos">
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-muted">Photos · optional</span>
              {photos.length > 0 && <span className="text-xs text-muted">{photos.length} added</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              {photos.map((p, i) => (
                <button key={p.preview} type="button" onClick={() => removePhoto(i)} className="group relative" aria-label={`Remove ${p.file.name}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a preview of the user's own file */}
                  <img src={p.preview} alt="" className="h-14 w-14 rounded-xl object-cover" />
                  <span className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-ink text-[11px] text-fg opacity-80 ring-1 ring-line-2 group-hover:opacity-100">×</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => photoInput.current?.click()}
                className="grid h-14 w-14 place-items-center rounded-xl border-[1.5px] border-dashed border-lime/50 text-accent hover:border-lime"
                aria-label="Add photos"
              >
                <CameraIcon size={20} />
              </button>
            </div>
            <p className="text-xs text-muted">Placed by their GPS, or by the time they were taken. They stay on your device.</p>
          </section>

          {error && <p className="text-center text-sm text-rose">{error}</p>}

          <button
            type="button"
            disabled={!track || analyzing}
            onClick={() => track && onFly(track, photos.map((p) => p.file))}
            className={`${step} bg-lime py-4 text-base text-lime-ink shadow-[0_0_36px_rgb(223_242_122/0.22)] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45`}
          >
            {analyzing ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-lime-ink border-t-transparent" />
                Reading the terrain…
              </>
            ) : (
              <>Fly it{photos.length ? ` with ${photos.length} photo${photos.length > 1 ? "s" : ""}` : ""} →</>
            )}
          </button>

          <button type="button" onClick={onSample} disabled={analyzing} className="text-sm text-muted underline-offset-4 hover:text-fg hover:underline">
            No track handy? Try it with Mount Whitney
          </button>
          <p className="hidden text-center text-xs text-faint sm:block">You can also drop a track and photos anywhere on this page.</p>
        </div>
      </div>

      <input
        ref={trackInput}
        type="file"
        accept={TRACK_ACCEPT}
        className="hidden"
        aria-label="Track file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) setTrack(file);
          e.target.value = "";
        }}
      />
      <input
        ref={photoInput}
        type="file"
        accept="image/*,.heic,.heif"
        multiple
        className="hidden"
        aria-label="Photo files"
        onChange={(e) => {
          addPhotos([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
    </main>
  );
}
