import { language, type LanguageCode } from "@/lib/languages";
import { speakable } from "@/lib/narration";
import type { AudioBus } from "./audio";

/** How long to wait for a line's audio before falling back to the browser's own voice. */
const WAIT_FOR_AUDIO_MS = 2500;
/** Narration level relative to the bus. */
const VOICE_GAIN = 1;

export type Voice = "gateway" | "browser";

/**
 * Speaks narration lines. Audio comes from /api/narration (AI Gateway text-to-speech, cached at the
 * CDN) and plays through the shared AudioBus, so it ends up in recordings. When that isn't available
 * (no key, offline, rate-limited) it falls back to the Web Speech API, which recordings can't capture.
 */
export class Narrator {
  private cache = new Map<string, Promise<AudioBuffer | null>>();
  private gain: GainNode;
  private current: AudioBufferSourceNode | null = null;
  /** Once the server says no, stop asking for the rest of the flyover. */
  private unavailable = false;
  /** Bumped by stop(): a line still loading when it was cancelled must not start playing later. */
  private generation = 0;

  constructor(private bus: AudioBus) {
    this.gain = bus.ctx.createGain();
    this.gain.gain.value = VOICE_GAIN;
    this.gain.connect(bus.input);
  }

  /** Start fetching a line's audio so it's ready when the camera gets there. */
  prefetch(text: string, lang: LanguageCode): Promise<AudioBuffer | null> {
    const key = `${lang}:${text}`;
    let hit = this.cache.get(key);
    if (!hit) {
      hit = this.unavailable
        ? Promise.resolve(null)
        : fetch(`/api/narration?text=${encodeURIComponent(text)}&lang=${lang}`)
            .then((res) => {
              if (res.status === 503) this.unavailable = true;
              return res.ok ? res.arrayBuffer() : null;
            })
            .then((buf) => (buf ? this.bus.ctx.decodeAudioData(buf) : null))
            .catch(() => null);
      this.cache.set(key, hit);
    }
    return hit;
  }

  /** Speak a line; `onEnd` fires when it's done (or fails). Resolves to which voice was used. */
  async speak(text: string, lang: LanguageCode, onEnd: () => void): Promise<Voice> {
    this.stop();
    const gen = this.generation;
    const buffer = await Promise.race([
      this.prefetch(text, lang),
      new Promise<null>((r) => setTimeout(() => r(null), WAIT_FOR_AUDIO_MS)),
    ]);
    // Stopped (or replaced by another line) while the audio was loading: say nothing.
    if (gen !== this.generation) {
      onEnd();
      return "gateway";
    }
    if (buffer) {
      const src = this.bus.ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.gain);
      src.onended = () => {
        if (this.current === src) this.current = null;
        onEnd();
      };
      this.current = src;
      src.start();
      return "gateway";
    }
    this.browserSpeak(text, lang, onEnd);
    return "browser";
  }

  private browserSpeak(text: string, lang: LanguageCode, onEnd: () => void) {
    if (typeof speechSynthesis === "undefined") return onEnd();
    // The unit spelling-out rules are English; other languages arrive already written to be spoken.
    const u = new SpeechSynthesisUtterance(lang === "en" ? speakable(text) : text);
    u.lang = language(lang).speech;
    u.rate = 1.03;
    u.onend = onEnd;
    u.onerror = onEnd;
    speechSynthesis.speak(u);
  }

  stop() {
    this.generation++;
    const src = this.current;
    this.current = null;
    if (src) {
      src.onended = null;
      try {
        src.stop();
      } catch {}
    }
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  }

  pause() {
    if (typeof speechSynthesis !== "undefined") speechSynthesis.pause();
  }

  resume() {
    if (typeof speechSynthesis !== "undefined") speechSynthesis.resume();
  }

  dispose() {
    this.stop();
    this.gain.disconnect();
  }
}
