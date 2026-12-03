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
