/**
 * One audio graph for everything the flyover plays (music, narration). It goes to the speakers and to
 * a MediaStream the recorder mixes into the video. Created on first use, which is always a click, so
 * browsers allow it to start.
 */
export class AudioBus {
  readonly ctx = new AudioContext();
  /** Connect sources here. */
  readonly input = this.ctx.createGain();
  private tap = this.ctx.createMediaStreamDestination();

  constructor() {
    this.input.connect(this.ctx.destination);
    this.input.connect(this.tap);
    // Chrome stops sending audio frames to the recorder while nothing plays, and MediaRecorder then
    // writes the sounds back to back: the narration ran ahead of the picture and the audio ended early.
    // A source that plays silence keeps the track running in real time.
    const silence = this.ctx.createConstantSource();
    silence.offset.value = 0;
    silence.connect(this.tap);
    silence.start();
  }

  /** Everything audible, as a track for MediaRecorder. */
  get stream(): MediaStream {
    return this.tap.stream;
  }

  resume() {
    return this.ctx.resume();
  }

  suspend() {
    return this.ctx.suspend();
  }

  close() {
    return this.ctx.close();
  }
}
