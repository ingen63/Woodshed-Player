// #4, #113, #118, #140, #147, #157, #162 (#176, docs/UMBAUPLAN-TAURI.md, M9): the state of the recording, ported from
// app/lib/app/recording_controller.dart: which source, whether a recording runs or is armed, its length and level, and
// what became of it. An armed recording (#140) records the source all the time but keeps only 1 s before the first
// sound up to the tail after the last; the core detects sound and silence (sound_gate.cpp), this class stops the
// recording once the core reports the end and adds it to the library.
// #147: the armed practice recording (practice-recording.ts) reserves the recording while it is on; then the record
// button is refused. Its takes are named and placed when the sound comes (`RecordingNaming`), and the next take can be
// armed while the last one is still being added to the library.
// #157: in the browser the recorder of the web core records the microphone (web-recording.ts); files are then names in
// the page's storage, so existence and deletion go through the `Recorder`. The recorders are reached over IPC or a
// worker, so starting, stopping and the files are asynchronous; the state getters read the last status the recorder
// received.
import { WpRecArming, WpRecCode, WpRecGate } from '@woodshed/audio-web';
import { ChangeNotifier, periodicTimer, type PeriodicTimer, type PeriodicTimerFactory } from '@woodshed/storage';
import { fileStamp, type RecordedTrack, type RecordingHost, type RecordingTexts } from './host.ts';
import type {
  RecordingError,
  RecordingInterruption,
  RecordingPhase,
  RecordingPort,
  RecSource,
} from './recording-port.ts';

/** #140: state of an armed recording (WpRecGate). */
export type RecGate = 'off' | 'armed' | 'recording' | 'done';

/** The state of the gate `code` of the core; `off` for an unknown one. */
export function recGateOf(code: number): RecGate {
  switch (code) {
    case WpRecGate.armed:
      return 'armed';
    case WpRecGate.recording:
      return 'recording';
    case WpRecGate.done:
      return 'done';
    default:
      return 'off';
  }
}

/** #113/AK1: the sources in menu order. */
export const recSources: readonly RecSource[] = ['system', 'microphone'];

/** #118/AK1: every recording is FLAC. */
export const recExtension = 'flac';

/** The recorder could not start (WpRecordingException): `message` is the English text of the core for logs. */
export interface RecorderError extends RecordingError {
  readonly message: string;
}

/** #140, #147: the settings an armed start hands to the recorder; `tailSeconds` null: the core's default. */
export interface ArmedStart {
  readonly thresholdDb: number;
  readonly silenceSeconds: number;
  readonly tailSeconds: number | null;
}

/** The recorder of the core; tests replace it with a fake (#4). */
export interface Recorder {
  /** `source` records on this platform (#113). */
  sourceAvailable(source: RecSource): boolean;
  /** Records `source` into `path`; the error if recording cannot start. */
  start(path: string, source: RecSource): Promise<RecorderError | null>;
  /** #140: records `source` into `path`, armed: the file holds only 1 s before the first sound up to the tail. */
  startArmed(path: string, source: RecSource, arming: ArmedStart): Promise<RecorderError | null>;
  stop(): Promise<void>;
  readonly isRecording: boolean;
  readonly seconds: number;
  /** #140: state of the armed recording; `off` without arming. */
  readonly gate: RecGate;
  /** #140: seconds in the file (armed: from 1 s before the first sound). */
  readonly keptSeconds: number;
  /** Peak level since the last query, 0–1. */
  readonly level: number;
  /** Only silence so far: no permission, or nothing is playing. */
  readonly onlySilence: boolean;
  /** #157: why the recorder ended the running recording by itself; null while it runs as asked. */
  readonly interruption: RecordingInterruption | null;
  /** #157: a recording file at `path` exists (natively a file, in the browser one of the recorder). */
  exists(path: string): Promise<boolean>;
  /** #157: removes the recording file at `path` (a cancelled armed recording); gone already is fine. */
  delete(path: string): Promise<void>;
  /** #203: time of the first frame in the file of the current or last recording (natively the clock of the core,
   *  in the browser the AudioContext), the time base of the sequencer's timing; null until it is known. */
  startTime?(): Promise<number | null>;
}

/** #140: settings of an armed recording; missing values are the core's defaults. */
export interface Arming {
  /** A sample louder than this (dBFS) is sound. */
  readonly thresholdDb?: number;
  /** This much silence ends the recording. */
  readonly silenceSeconds?: number;
  /** #147: kept after the last sound; missing: the core's default (2 s, the command line). */
  readonly tailSeconds?: number;
}

/** #147: title and folder path (from the top level) of a recording that started at `started` (its first frame). */
export type RecordingNaming = (started: Date) => { readonly title: string; readonly folders: readonly string[] };

/** How a recording ended, or why it did not start. */
export type RecordingOutcome<T extends RecordedTrack = RecordedTrack> =
  /** Stopped and added to the library as `track` (`seconds` long); null if the library could not take the file. */
  | { readonly kind: 'saved'; readonly track: T | null; readonly seconds: number }
  /** #140: stopped while armed; no file, no title. */
  | { readonly kind: 'cancelled' }
  /** The core could not start the recording (#44). */
  | { readonly kind: 'failed'; readonly error: RecorderError }
  /** #113/AK4: the microphone permission was refused; nothing was recorded. */
  | { readonly kind: 'microphoneDenied' }
  /** Another recording runs or is armed (#140/AK17). */
  | { readonly kind: 'busy' }
  /** No folder for recordings. */
  | { readonly kind: 'noFolder' };

/** What a start may set besides the translator. */
export interface RecordingStart {
  /** Default: the source chosen on this device. */
  readonly source?: RecSource;
  /** Default: «Recording <date> <time>» in the language of the translator. */
  readonly title?: string;
  readonly artist?: string;
  readonly year?: number;
  /** #140: armed. */
  readonly arming?: Arming;
  /** #147: must hold the reservation if there is one. */
  readonly owner?: object;
  /** #147: title and folders once the recording begins. */
  readonly naming?: RecordingNaming;
  /** #147: false: the new title is neither loaded nor played. */
  readonly select?: boolean;
}

export interface RecordingControllerOptions<T extends RecordedTrack = RecordedTrack> {
  /** #202: the app the recordings belong to. */
  readonly host: RecordingHost<T>;
  readonly recorder: Recorder;
  /** Clock for the name of the recording. */
  readonly now?: () => Date;
  /** How often (ms) the length, the level and the state of the core are read. */
  readonly tickMs?: number;
  readonly timerFactory?: PeriodicTimerFactory;
  /** Where a refused start is logged. */
  readonly log?: (message: string) => void;
}

/** #4/AK4: title of a new recording from date and time in the language of `l`, e.g. «Aufnahme 19.11.2026 14:05:09» or
 *  «Recording 11/19/2026 2:05:09 PM» (DateFormat.yMd().add_jms() of the Flutter app). */
export function recordingTitle(l: RecordingTexts, t: Date): string {
  // Stryker disable next-line ConditionalExpression,StringLiteral: Intl takes «pseudo» as an unknown language and falls
  // back to the default locale, which is English on the machines of the tests
  const locale = l.locale === 'pseudo' ? 'en' : l.locale;
  // Stryker disable next-line ObjectLiteral: the default of Intl is the same numeric date; the options say so
  const date = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'numeric', day: 'numeric' }).format(t);
  // 24-hour languages show the hour with two digits (HH:mm:ss), 12-hour ones without (h:mm:ss a)
  const hour12 = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hour12;
  const hour = hour12 === true ? 'numeric' : '2-digit';
  const time = new Intl.DateTimeFormat(locale, { hour, minute: '2-digit', second: '2-digit' }).format(t);
  // Intl puts a narrow no-break space before AM/PM; the title has a plain one
  return l.t('recordingFileName', { stamp: `${date} ${time}`.replace(/\s/gu, ' ') });
}

/** #147: `<base>.<extension>`, or with « 2», « 3» … if that file `exists` already (two takes in the same second). */
export async function freePath(
  base: string,
  extension: string,
  exists: (path: string) => Promise<boolean>,
): Promise<string> {
  let path = `${base}.${extension}`;
  for (let n = 2; await exists(path); n++) path = `${base} ${String(n)}.${extension}`;
  return path;
}

/** The outcome of the current recording and how to settle it. */
interface Done {
  readonly promise: Promise<RecordingOutcome<RecordedTrack>>;
  readonly resolve: (outcome: RecordingOutcome<RecordedTrack>) => void;
}

export class RecordingController<T extends RecordedTrack = RecordedTrack>
  extends ChangeNotifier
  implements RecordingPort
{
  /** Seconds of only silence before the hint (no permission, or nothing plays). */
  static readonly silentAfter = 3;

  readonly host: RecordingHost<T>;
  readonly recorder: Recorder;
  readonly #now: () => Date;
  readonly #tickMs: number;
  readonly #timerFactory: PeriodicTimerFactory;
  readonly #log: (message: string) => void;

  #ticker: PeriodicTimer | null = null;
  #phase: RecordingPhase = 'idle';
  #starting = false;
  // Stryker disable next-line BooleanLiteral: every start sets it before it is read
  #armed = false;
  #seconds = 0;
  #level = 0;
  #silent = false;
  #path: string | null = null;
  #title: string | null = null;
  #artist: string | undefined;
  #year: number | undefined;
  #recordingSource: RecSource | null = null;
  #naming: RecordingNaming | null = null;
  // Stryker disable next-line ArrayDeclaration: every start sets it before it is read
  #folders: readonly string[] = [];
  // Stryker disable next-line BooleanLiteral: every start sets it before it is read
  #select = true;
  #startedAt: Date | null = null;
  #owner: object | null = null;
  #reservedBy: object | null = null;
  #saving: Promise<void> | null = null;
  #error: RecorderError | null = null;
  #interruption: RecordingInterruption | null = null;
  #micDenied = false;
  #done: Done | null = null;

  constructor(o: RecordingControllerOptions<T>) {
    super();
    this.host = o.host;
    this.recorder = o.recorder;
    this.#now = o.now ?? (() => new Date());
    this.#tickMs = o.tickMs ?? 33;
    this.#timerFactory = o.timerFactory ?? periodicTimer;
    this.#log = o.log ?? ((m) => console.warn(m));
  }

  get phase(): RecordingPhase {
    return this.#phase;
  }

  /** A recording runs, is armed or is starting. */
  get busy(): boolean {
    return this.#starting || this.#phase !== 'idle';
  }

  /** Seconds in the file so far. */
  get seconds(): number {
    return this.#seconds;
  }

  /** Peak level since the last tick, 0–1. */
  get level(): number {
    return this.#level;
  }

  /** Only silence for `silentAfter` seconds: no permission, or nothing is playing. */
  get silent(): boolean {
    return this.#silent;
  }

  /** Error of the core when the last recording could not start (#44). */
  get error(): RecorderError | null {
    return this.#error;
  }

  /** #157/AK7, AK8: why the last recording ended by itself; cleared by the next start or `choose`. */
  get interruption(): RecordingInterruption | null {
    return this.#interruption;
  }

  /** #113/AK4: the microphone permission was refused at the last start. */
  get microphoneDenied(): boolean {
    return this.#micDenied;
  }

  /** Source of the running recording. */
  get recordingSource(): RecSource | null {
    return this.#recordingSource;
  }

  /** #147: the owner given to `start` for the current recording (null: the record button or the command line). */
  get owner(): object | null {
    return this.#owner;
  }

  /** #147/AK11: the recording is reserved (by the armed practice recording); others are refused. */
  get reserved(): boolean {
    return this.#reservedBy !== null;
  }

  /** #147/AK11: reserves the recording for `owner`; starts of others are busy. False if another recording runs or
   *  another owner holds it. */
  reserve(owner: object): boolean {
    if (this.#reservedBy === owner) return true;
    if (this.#reservedBy !== null || this.busy) return false;
    this.#reservedBy = owner;
    this.notifyListeners();
    return true;
  }

  /** #147: gives the recording free again. */
  release(owner: object): void {
    if (this.#reservedBy !== owner) return;
    this.#reservedBy = null;
    this.notifyListeners();
  }

  /** #147: when the current recording began (its first frame); null before the sound came. */
  get startedAt(): Date | null {
    return this.#startedAt;
  }

  /** What became of the current recording; settles once it is stopped. Null before the first. */
  get done(): Promise<RecordingOutcome<T>> | null {
    return (this.#done?.promise as Promise<RecordingOutcome<T>> | undefined) ?? null;
  }

  /** #113/AK1: the sources this platform records, in menu order. */
  get sources(): RecSource[] {
    return recSources.filter((s) => this.recorder.sourceAvailable(s));
  }

  /** The source last chosen on this device; the system audio until one is chosen (as before #113). */
  get source(): RecSource {
    const all = this.sources;
    return all.find((s) => s === this.host.recordingSource) ?? all[0] ?? 'system';
  }

  /** #113/AK1: remembers `s` on this device; clears the hints of the last start. */
  choose(s: RecSource): void {
    // The library takes the new source at once and saves it in the background.
    void this.host.setRecordingSource(s);
    this.#micDenied = false;
    this.#interruption = null;
    this.#error = null;
    this.#silent = false;
    this.notifyListeners();
  }

  /** Starts recording (default: `source`); armed with `arming` (#140). The title is `title` or the date and time in
   *  the language of `l`. Returns null once it runs (`done` then tells how it ended), otherwise why it did not start.
   *  #147: `owner` must hold the reservation if there is one. */
  async start(l: RecordingTexts, o: RecordingStart = {}): Promise<RecordingOutcome<T> | null> {
    const owner = o.owner ?? null;
    if (this.busy || this.#reservedBy !== owner) return { kind: 'busy' };
    this.#starting = true;
    this.#interruption = null;
    try {
      const from = o.source ?? this.source;
      const at = this.#now();
      const files = this.host;
      // #113/AK4: macOS asks the first time; refused, there is a hint and no file, so no empty title.
      if (from === 'microphone' && !(await files.microphoneAccess())) {
        // #147/AK12: «Armed» gives its own hint; the record button stays without one.
        return this.#denied(owner);
      }
      const dir = await files.recordingsDir();
      if (dir === null) return { kind: 'noFolder' };
      const path = await freePath(`${dir}/${l.t('recordingFileName', { stamp: fileStamp(at) })}`, recExtension, (p) =>
        this.recorder.exists(p),
      );
      const arming = o.arming;
      const error =
        arming === undefined
          ? await this.recorder.start(path, from)
          : await this.recorder.startArmed(path, from, {
              thresholdDb: arming.thresholdDb ?? WpRecArming.defaultThresholdDb,
              silenceSeconds: arming.silenceSeconds ?? WpRecArming.defaultSilenceSeconds,
              tailSeconds: arming.tailSeconds ?? null,
            });
      if (error !== null) {
        this.#log(`WpRecordingException(${String(error.code)}): ${error.message}`);
        // #162/AK3: nothing of the failed start stays behind
        if (await this.recorder.exists(path)) await this.recorder.delete(path);
        // #162/AK3: the system refused the microphone (Windows privacy setting): the same hint as a refused permission
        if (error.code === WpRecCode.accessDenied) return this.#denied(owner);
        this.#error = error;
        this.notifyListeners();
        return { kind: 'failed', error };
      }
      this.#armed = arming !== undefined;
      this.#phase = this.#armed ? 'armed' : 'recording';
      this.#recordingSource = from;
      this.#path = path;
      this.#title = o.title ?? recordingTitle(l, at);
      this.#artist = o.artist;
      this.#year = o.year;
      this.#owner = owner;
      this.#naming = o.naming ?? null;
      this.#folders = [];
      this.#select = o.select !== false;
      this.#startedAt = null;
      if (!this.#armed) this.#began(at, 0);
      this.#seconds = 0;
      this.#level = 0;
      this.#silent = false;
      this.#error = null;
      this.#micDenied = false;
      let resolve!: (outcome: RecordingOutcome<RecordedTrack>) => void;
      const promise = new Promise<RecordingOutcome<RecordedTrack>>((r) => (resolve = r));
      this.#done = { promise, resolve };
      this.#ticker = this.#timerFactory(this.#tickMs, () => this.#update());
      this.notifyListeners();
      return null;
    } finally {
      this.#starting = false;
    }
  }

  #denied(owner: object | null): RecordingOutcome<T> {
    this.#micDenied = owner === null;
    this.notifyListeners();
    return { kind: 'microphoneDenied' };
  }

  #update(): void {
    // #157/AK7, AK8: ended by the recorder: saved like a stop, with the reason for the hint
    const interruption = this.recorder.interruption;
    if (interruption !== null) {
      this.#interruption = interruption;
      void this.stop();
      return;
    }
    const r = this.recorder;
    const total = r.seconds;
    this.#level = r.level;
    this.#silent = total > RecordingController.silentAfter && r.onlySilence;
    if (this.#armed) {
      this.#seconds = r.keptSeconds;
      const gate = r.gate;
      if (gate === 'armed') {
        this.#phase = 'armed';
      } else if (gate === 'recording') {
        this.#phase = 'recording';
        if (this.#startedAt === null) this.#began(this.#now(), this.#seconds);
      } else if (gate === 'done') {
        // #140/AK9: silence long enough, the core has written the end of the file.
        void this.stop();
      }
    } else {
      this.#seconds = total;
    }
    this.notifyListeners();
  }

  /** #147: the recording began at `at` minus `kept` seconds (the first frame of the file); the naming now gives its
   *  title and folders. */
  #began(at: Date, kept: number): void {
    const started = new Date(at.getTime() - Math.round(kept * 1000));
    this.#startedAt = started;
    const naming = this.#naming;
    if (naming === null) return;
    const n = naming(started);
    this.#title = n.title;
    this.#folders = n.folders;
  }

  /** Stops the recording. Still armed (#140/AK14): nothing is kept, the empty file is removed and no title appears.
   *  Otherwise the file becomes a new title of the library and plays (#4). #147: the recording is idle at once, so the
   *  next one can start while this one is added to the library; the promise settles once it is added. */
  stop(): Promise<void> {
    if (this.#phase === 'idle') return this.#saving ?? Promise.resolve();
    this.#saving = this.#stop();
    return this.#saving;
  }

  async #stop(): Promise<void> {
    const r = this.recorder;
    // Armed and nothing kept yet: cancelled. Read before stopping, the core resets on the next start.
    const cancelled = this.#armed && r.gate === 'armed';
    const seconds = this.#armed ? r.keptSeconds : r.seconds;
    const stopped = r.stop();
    if (!cancelled && this.#startedAt === null) this.#began(this.#now(), seconds);
    (this.#ticker as PeriodicTimer).cancel();
    this.#ticker = null;
    // Everything of this recording is read before the listeners hear of the end: one of them may start the next
    // recording (#147).
    const done = this.#done as Done;
    const path = this.#path as string;
    const title = this.#title as string;
    const artist = this.#artist;
    const year = this.#year;
    const folders = this.#folders;
    const select = this.#select;
    this.#phase = 'idle';
    this.#seconds = seconds;
    this.#silent = false;
    this.notifyListeners();
    await stopped;
    if (cancelled) {
      await r.delete(path);
      done.resolve({ kind: 'cancelled' });
      return;
    }
    let track: T | null = null;
    if (await r.exists(path)) {
      track = await this.host.addRecording(path, {
        title,
        // Stryker disable next-line ConditionalExpression: addRecording takes an undefined artist like a missing one
        ...(artist === undefined ? {} : { artist }),
        // Stryker disable next-line ConditionalExpression: addRecording takes an undefined year like a missing one
        ...(year === undefined ? {} : { year }),
        folders,
        select,
      });
    }
    done.resolve({ kind: 'saved', track, seconds: track?.duration ?? seconds });
  }

  override dispose(): void {
    this.#ticker?.cancel();
    if (this.recorder.isRecording) void this.recorder.stop();
    super.dispose();
  }
}
