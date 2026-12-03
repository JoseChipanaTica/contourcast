import type { Cue } from "@/lib/types";

/**
 * A photo moment: just the picture, as a print tilted a little, while the camera passes the spot it
 * was taken. No caption or narration: the photo speaks for itself.
 */
export function PhotoPrint({ cue }: { cue: Cue }) {
  const photo = cue.photo;
  if (!photo) return null;
  const portrait = photo.height > photo.width;
  return (
    <div className={`caption-in rotate-2 rounded-md bg-[#fbfaf5] p-2 shadow-[0_24px_60px_rgb(0_0_0/0.5)] sm:p-2.5 ${portrait ? "w-[min(200px,40vw)] sm:w-[240px]" : "w-[min(300px,62vw)] sm:w-[360px]"}`}>
      {/* An object URL from the user's own file: next/image can't optimise it and doesn't need to. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo.url} alt={cue.text} width={photo.width} height={photo.height} className="block max-h-[42vh] w-full rounded-sm object-cover" />
    </div>
  );
}
