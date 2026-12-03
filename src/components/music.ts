import { CHORD_SECONDS, chordAt, midiToHz, musicLevel } from "@/lib/music";
import { startTicker } from "./ticker";
import type { AudioBus } from "./audio";

/** Overall volume; the music is a bed under the captions, not the show. */
const MASTER = 0.18;

/**
 * A soft generated pad and bass. Chords crossfade every few seconds; `update` sets intensity (filter
 * opens, level rises on climbs) and ducks under captions. Plays through the shared AudioBus, so
 * recordings carry it.
 */
export class MusicBed {
  private ctx: AudioContext;
  private out: GainNode;
  private level: GainNode;
  private filter: BiquadFilterNode;
  private voices: { oscs: OscillatorNode[]; gain: GainNode }[] = [];
  private stopChords: (() => void) | null = null;
  private startedAt = 0;
  private lastKey = "";

  constructor(private bus: AudioBus) {
    this.ctx = bus.ctx;
    this.out = this.ctx.createGain();
    this.level = this.ctx.createGain();
    this.filter = this.ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.frequency.value = 900;
    this.filter.Q.value = 0.7;
    this.level.gain.value = 0;
    this.out.gain.value = MASTER;
    this.filter.connect(this.level).connect(this.out);
    this.out.connect(bus.input);
  }

  async start() {
    await this.bus.resume();
    this.startedAt = this.ctx.currentTime;
    this.playChord(chordAt(0));
    // A worker's timer: page timers slow to a crawl in a background tab, and recordings keep going there.
    this.stopChords = startTicker(1 / CHORD_SECONDS, () => this.playChord(chordAt(this.ctx.currentTime - this.startedAt)));
  }

  private playChord(notes: number[]) {
    const now = this.ctx.currentTime;
    // Fade the old chord out while the new one swells in.
    for (const v of this.voices) {
      v.gain.gain.cancelScheduledValues(now);
      v.gain.gain.setTargetAtTime(0, now, 1.2);
      v.oscs.forEach((o) => o.stop(now + 6));
    }
    this.voices = [];
    notes.forEach((midi, i) => {
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(i === 0 ? 0.5 : 0.22, now, 1.5);
      const oscs = (i === 0 ? [0] : [-6, 6]).map((cents) => {
        const o = this.ctx.createOscillator();
        o.type = i === 0 ? "sine" : "sawtooth";
        o.frequency.value = midiToHz(i === 0 ? midi - 12 : midi);
        o.detune.value = cents;
        o.connect(gain);
        o.start(now);
        return o;
      });
      gain.connect(this.filter);
      this.voices.push({ oscs, gain });
    });
  }

  /** Call often; it only reschedules when something audible changes. */
  update(intensity: number, captionOn: boolean) {
    const key = `${intensity.toFixed(2)}|${captionOn}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    const now = this.ctx.currentTime;
    this.level.gain.setTargetAtTime(musicLevel(intensity, captionOn), now, captionOn ? 0.25 : 0.8);
    this.filter.frequency.setTargetAtTime(500 + intensity * 2200, now, 1.5);
  }

  async stop() {
    this.stopChords?.();
    this.stopChords = null;
    this.level.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
    await new Promise((r) => setTimeout(r, 600));
    for (const v of this.voices) v.oscs.forEach((o) => o.stop());
    this.out.disconnect();
  }
}
