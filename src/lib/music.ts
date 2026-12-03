import { gradeBetween } from "./profile";
import type { Profile } from "./types";

// The score for the flyover, generated in the browser (no licensed tracks to ship). Pure parts here:
// which chords, how intense at each point of the route, how far to duck under captions.

/** Seconds per chord. */
export const CHORD_SECONDS = 8;
/** Music level while a caption is on screen, relative to normal. */
export const DUCK_LEVEL = 0.35;
/** Grade looked at to decide how hard the music pushes. */
const LOOK_M = 400;

/** An ambient progression in D minor, as MIDI notes: Dm9, B♭maj7, Fmaj7, C(add9). */
export const PROGRESSION: number[][] = [
  [50, 57, 60, 64, 65],
  [46, 53, 57, 62, 65],
  [41, 53, 57, 60, 64],
  [48, 55, 62, 64, 67],
];

export const midiToHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** 0.3 on the flat or downhill, up to 1 on a steep climb just ahead. */
export function intensityAt(p: Profile, d: number): number {
  const grade = gradeBetween(p, d, Math.min(p.total, d + LOOK_M));
  return Math.min(1, Math.max(0.3, 0.3 + grade * 5));
}

export function chordAt(seconds: number): number[] {
  return PROGRESSION[Math.floor(seconds / CHORD_SECONDS) % PROGRESSION.length];
}

export function musicLevel(intensity: number, captionOn: boolean): number {
  return (0.55 + 0.45 * intensity) * (captionOn ? DUCK_LEVEL : 1);
}
