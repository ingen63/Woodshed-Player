// Fakes for tests without an audio device, ported from app/test/fakes.dart (FakeCore, FakeTimer, FakeMetronome).
import { type AudioCore, type MetronomeBackend, type Waveform, WpCode } from '@woodshed/audio-web';
import type { PeriodicTimer, Range } from '../player-service.ts';

/** Fake of the core: a load stays «running» until the test ends it with `finishLoad` or `failLoad`. */
export class FakeCore implements AudioCore {
  readonly immediateErrors = new Map<string, number>();
  #state: number = WpCode.loadIdle;
  #progress = 0;
  #duration = 0;
  playing = false;
  /** false: the audio thread takes «play» over only later. */
  applyPlayImmediately = true;
  pos = 0;

  /** false: the audio thread applies a seek only on `applySeek` (slow device, #73). */
  applySeekImmediately = true;
  pendingSeek: number | null = null;
  applySeek(): void {
    if (this.pendingSeek !== null) this.pos = this.pendingSeek;
    this.pendingSeek = null;
  }

  rateValue = 1;
  volumeValue = 1;
  loop: Range | null = null;

  /** Loop passes of the core (#29); tests count them up themselves. */
  passes = 0;
  readonly calls: string[] = [];

  finishLoad(duration: number): void {
    this.#state = WpCode.loadReady;
    this.#progress = 1;
    this.#duration = duration;
    this.playing = false;
    this.pos = 0;
  }

  failLoad(code: number): void {
    this.#state = code;
  }

  set progress(p: number) {
    this.#progress = p;
  }

  loadAsync(path: string): number {
    this.calls.push(`load ${path}`);
    const err = this.immediateErrors.get(path);
    if (err !== undefined) {
      this.#state = err;
      return err;
    }
    this.#state = WpCode.loadRunning;
    this.#progress = 0;
    return WpCode.ok;
  }

  get loadState(): number {
    return this.#state;
  }
  get loadProgress(): number {
    return this.#progress;
  }
  play(): void {
    this.calls.push('play');
    if (this.applyPlayImmediately) this.playing = true;
  }
  pause(): void {
    this.calls.push('pause');
    this.playing = false;
  }
  get isPlaying(): boolean {
    return this.playing;
  }
  /** Writes the time as Dart writes a double (`seek 100.0`), so the expected calls stay those of the Dart tests. */
  seek(seconds: number): void {
    this.calls.push(`seek ${Number.isInteger(seconds) ? seconds.toFixed(1) : String(seconds)}`);
    if (this.applySeekImmediately) this.pos = seconds;
    else this.pendingSeek = seconds;
  }
  setRate(rate: number): void {
    this.rateValue = rate;
  }
  setLoop(a: number, b: number): void {
    this.loop = [a, b];
  }
  clearLoop(): void {
    this.loop = null;
  }
  setVolume(volume: number): void {
    this.volumeValue = volume;
  }
  get position(): number {
    return this.pos;
  }
  get duration(): number {
    return this.#duration;
  }
  get loopPasses(): number {
    return this.passes;
  }

  /** Waveform (#28): off until a test switches it on; then a sine envelope over the time. */
  hasWaveform = false;
  waveform(start: number, end: number, count: number): Waveform | null {
    if (!this.hasWaveform || this.#duration <= 0 || count <= 0 || end <= start) return null;
    const min = new Float32Array(count);
    const max = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const t = start + ((end - start) * (i + 0.5)) / count;
      const a = 0.2 + 0.7 * Math.abs(Math.sin(t / 3));
      min[i] = -a;
      max[i] = a;
    }
    return { min, max };
  }
}

export class FakeTimer implements PeriodicTimer {
  active = true;
  constructor(
    readonly interval: number,
    readonly onTick: (timer: PeriodicTimer) => void,
  ) {}
  cancel(): void {
    this.active = false;
  }
}

export class FakeMetronome implements MetronomeBackend {
  isRunning = false;
  bpm = 120;
  meter = 0;
  subdivision = 0;
  volume = -1;
  start(): void {
    this.isRunning = true;
  }
  stop(): void {
    this.isRunning = false;
  }
  get running(): boolean {
    return this.isRunning;
  }
  setMeter(beats: number): void {
    this.meter = beats;
  }
  setSubdivision(subdivision: number): void {
    this.subdivision = subdivision;
  }
  setVolume(volume: number): void {
    this.volume = volume;
  }
  ramp(): void {}
  timedRamp(): void {}
}
