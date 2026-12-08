// #157, #158 (#176, docs/UMBAUPLAN-TAURI.md, M9): recording in the browser, the app part of
// app/lib/app/recorder_web.dart around WebRecorder of @woodshed/audio-web (microphone, worklet and recording worker).
// The worker stores each take in the OPFS (folder WoodshedPlayerRecordings) under a name of its own; the paths the
// controller hands out (`recordings/<name>.flac`) map to these names. After the stop the library takes the file over
// like a picked file (`take`, through BrowserPlatform.recording) and it is removed there.
// AK9: the microphone is open only while recording, or between two takes of «Armed»: `releaseAfterMs` after the stop it
// is closed unless the next take starts. The getters of `Recorder` are synchronous and read the state the worker last
// sent (about every 50 ms).
// AK7: when the page is hidden (another app, locked screen) a running recording ends (interruption `background`; the
// controller saves it) and the microphone closes; Safari would stop it there anyway.
// AK8: when the storage is full the worker ends the file with what was stored (interruption `storageFull`).
import {
  type MicrophoneProblem,
  type RecordingStatus,
  type TakeOptions,
  type TakeResult,
  WpCode,
  WpRecArming,
  WpRecCode,
} from '@woodshed/audio-web';
import type { FileStore } from '@woodshed/platform';
import { type ArmedStart, recGateOf, type RecGate, type Recorder, type RecorderError } from './recording-controller.ts';
import type { PracticeRecording } from './practice-recording.ts';
import type { RecordingController } from './recording-controller.ts';
import type { RecordingInterruption, RecSource } from './recording-port.ts';
import { type RecordingFactory, type Recordings, recordingsOf } from './recordings.ts';

/** What BrowserRecorder needs of WebRecorder. */
export interface MicRecorder {
  onStatus(listener: (status: RecordingStatus) => void): () => void;
  readonly problem: MicrophoneProblem | null;
  readonly microphoneOpen: boolean;
  acquire(): Promise<boolean>;
  release(): void;
  start(options: TakeOptions): Promise<number>;
  stop(): Promise<TakeResult>;
}

/** The folder of the takes in the OPFS. */
export type TakeFolder = Pick<FileStore, 'read' | 'delete'>;

export interface BrowserRecorderOptions {
  /** How long (ms) the microphone stays open after a stop (the next take of «Armed» starts at once). */
  readonly releaseAfterMs?: number;
  /** Clock for the names of the takes. */
  readonly now?: () => number;
  /** Tests: the worker reports a full storage once the file would grow beyond this many bytes. */
  readonly storageLimit?: number;
}

export class BrowserRecorder implements Recorder {
  readonly #mic: MicRecorder;
  readonly #folder: TakeFolder;
  readonly #releaseAfterMs: number;
  readonly #now: () => number;
  readonly #storageLimit: number | undefined;
  #release: ReturnType<typeof setTimeout> | undefined = undefined;

  #count = 0;
  #name: string | null = null;
  #path: string | null = null;
  /** The takes not yet taken over or deleted: path → name in the folder, and the work of the worker on it. */
  readonly #takes = new Map<string, { readonly name: string; finished: Promise<unknown> }>();
  #recording = false;
  // Stryker disable next-line StringLiteral: every start sets it before it is read
  #gate: RecGate = 'off';
  #seconds = 0;
  #kept = 0;
  #level = 0;
  // Stryker disable next-line BooleanLiteral: every start sets it before it is read
  #silent = true;
  #interrupted: string | null = null;
  #startTime: number | null = null;

  constructor(mic: MicRecorder, folder: TakeFolder, o: BrowserRecorderOptions = {}) {
    this.#mic = mic;
    this.#folder = folder;
    this.#releaseAfterMs = o.releaseAfterMs ?? 1500;
    this.#now = o.now ?? Date.now;
    this.#storageLimit = o.storageLimit;
    mic.onStatus((s) => this.#applyStatus(s));
  }

  #applyStatus(s: RecordingStatus): void {
    // A late status of the previous take does not count for the next one.
    if (s.name !== this.#name) return;
    this.#gate = recGateOf(s.gate);
    this.#seconds = s.seconds;
    this.#kept = s.keptSeconds;
    this.#level = Math.max(this.#level, s.level);
    this.#silent = s.silent;
    if (s.interrupted !== undefined) this.#interrupted = s.interrupted;
    if (typeof s.startTime === 'number') this.#startTime = s.startTime;
  }

  /** #203: time of the AudioContext of the first frame in the file of the current or last take. */
  startTime(): Promise<number | null> {
    return Promise.resolve(this.#startTime);
  }

  /** Why the microphone did not open at the last `acquire`. */
  get problem(): MicrophoneProblem | null {
    return this.#mic.problem;
  }

  /** The microphone is open (AK9: only while recording or armed). */
  get microphoneOpen(): boolean {
    return this.#mic.microphoneOpen;
  }

  #cancelRelease(): void {
    clearTimeout(this.#release);
    this.#release = undefined;
  }

  /** Opens the microphone (the browser asks the first time). False if the permission was refused; without a
   *  microphone true, and the start fails with WpRecCode.noInput. */
  acquire(): Promise<boolean> {
    this.#cancelRelease();
    return this.#mic.acquire();
  }

  /** Closes the microphone and gives the audio session back to playback. */
  releaseMicrophone(): void {
    this.#cancelRelease();
    this.#mic.release();
  }

  /** AK7: the page went to the background: a running recording ends (the controller saves it), the microphone
   *  closes. */
  pageHidden(): void {
    if (this.#recording) this.#interrupted ??= 'background';
    else this.releaseMicrophone();
  }

  get interruption(): RecordingInterruption | null {
    if (!this.#recording) return null;
    switch (this.#interrupted) {
      case 'background':
        return 'background';
      case 'storage':
        return 'storageFull';
      case 'error':
        return 'failed';
      default:
        return null;
    }
  }

  /** AK1: the browser records the microphone only. */
  sourceAvailable(source: RecSource): boolean {
    return source === 'microphone';
  }

  start(path: string): Promise<RecorderError | null> {
    return Promise.resolve(this.#start(path, undefined));
  }

  startArmed(path: string, _source: RecSource, a: ArmedStart): Promise<RecorderError | null> {
    return Promise.resolve(
      this.#start(path, {
        thresholdDb: a.thresholdDb,
        silenceSeconds: a.silenceSeconds,
        tailSeconds: a.tailSeconds ?? WpRecArming.defaultTailSeconds,
      }),
    );
  }

  #start(path: string, armed: TakeOptions['armed']): RecorderError | null {
    if (!this.#mic.microphoneOpen) {
      return { code: WpRecCode.noInput, osStatus: 0, message: 'No microphone or it could not be opened' };
    }
    this.#cancelRelease();
    const name = `take-${String(this.#now())}-${String(++this.#count)}.flac`;
    this.#name = name;
    this.#path = path;
    this.#recording = true;
    this.#gate = armed === undefined ? 'off' : 'armed';
    this.#seconds = 0;
    this.#kept = 0;
    this.#level = 0;
    this.#silent = true;
    this.#interrupted = null;
    this.#startTime = null;
    const options: { -readonly [K in keyof TakeOptions]: TakeOptions[K] } = { name };
    if (armed !== undefined) options.armed = armed;
    if (this.#storageLimit !== undefined) options.storageLimit = this.#storageLimit;
    const finished = this.#mic.start(options).then((code) => {
      if (code !== WpCode.ok && this.#name === name) this.#interrupted = 'error';
    });
    this.#takes.set(path, { name, finished });
    return null;
  }

  stop(): Promise<void> {
    if (!this.#recording) return Promise.resolve();
    this.#recording = false;
    // the worker ends the file once it has started it; why it ended shows in its last status (the result of the stop
    // comes after the recording, where `interruption` is null)
    const take = this.#takes.get(this.#path as string) as { finished: Promise<unknown> };
    take.finished = take.finished.then(() => this.#mic.stop());
    this.#release = setTimeout(() => this.releaseMicrophone(), this.#releaseAfterMs);
    return Promise.resolve();
  }

  get isRecording(): boolean {
    return this.#recording;
  }

  get seconds(): number {
    return this.#seconds;
  }

  get gate(): RecGate {
    return this.#recording ? this.#gate : 'off';
  }

  get keptSeconds(): number {
    return this.#kept;
  }

  /** Peak since the last query. */
  get level(): number {
    const l = this.#level;
    this.#level = 0;
    return l;
  }

  get onlySilence(): boolean {
    return this.#silent;
  }

  exists(path: string): Promise<boolean> {
    return Promise.resolve(this.#takes.has(path));
  }

  async delete(path: string): Promise<void> {
    const take = this.#takes.get(path);
    if (take === undefined) return;
    this.#takes.delete(path);
    await take.finished;
    await this.#remove(take.name);
  }

  /** The finished file at `path` as bytes, removed from the recorder's folder; null if there is none. Waits until the
   *  worker has finished it. */
  async take(path: string): Promise<Uint8Array | null> {
    const take = this.#takes.get(path);
    if (take === undefined) return null;
    await take.finished;
    this.#takes.delete(path);
    try {
      const bytes = await this.#folder.read(take.name);
      await this.#remove(take.name);
      return bytes;
    } catch {
      return null;
    }
  }

  async #remove(name: string): Promise<void> {
    try {
      await this.#folder.delete(name);
    } catch {
      // already gone
    }
  }
}

/** Where BrowserPlatform asks for the microphone and the bytes of a recording (`microphone`, `recording`). */
export interface RecordingHooks {
  microphone: (() => Promise<boolean>) | null;
  recording: ((path: string) => Promise<Uint8Array | null>) | null;
}

/** #157: the recordings of the web app; none where the browser cannot record (`mic` null). The platform asks the
 *  recorder for the microphone and the finished takes; `onPageHidden` reports when the page goes to the background. */
export function createWebRecording<C extends RecordingController, P extends PracticeRecording>(o: {
  /** #202: makes the controller and the switch. */
  make: RecordingFactory<C, P>;
  mic: MicRecorder | null;
  folder: TakeFolder;
  hooks: RecordingHooks;
  onPageHidden: (handler: () => void) => void;
  recorder?: BrowserRecorderOptions;
}): Recordings<C, P> {
  if (o.mic === null) return { recording: null, practiceRecording: null };
  const recorder = new BrowserRecorder(o.mic, o.folder, o.recorder);
  o.hooks.microphone = () => recorder.acquire();
  o.hooks.recording = (path) => recorder.take(path);
  o.onPageHidden(() => recorder.pageHidden());
  return recordingsOf(o.make, recorder);
}
