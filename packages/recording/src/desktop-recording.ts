// #4, #113, #140, #147, #162 (#176, docs/UMBAUPLAN-TAURI.md, M9): the recordings of the desktop app: the recorder of
// the native core (TauriRecorder of @woodshed/tauri-audio) as the `Recorder` of RecordingController, as WpRecorder with
// RecordingFiles of the Flutter app. Files in the library folder are asked and deleted through its FileStore, those
// outside it (macOS: Application Support/Recordings) through `outside` (src-tauri: recording_exists, recording_delete).
// Without `outside` such a recording counts as there while this recorder made it and did not delete it.
import { WpRecSource } from '@woodshed/audio-web';
import type { FileStore } from '@woodshed/platform';
import { TauriRecorder, type TauriAudioCore, type TauriIpc } from '@woodshed/tauri-audio';
import { type ArmedStart, recGateOf, type RecGate, type Recorder, type RecorderError } from './recording-controller.ts';
import type { PracticeRecording } from './practice-recording.ts';
import type { RecordingController } from './recording-controller.ts';
import type { RecordingInterruption, RecSource } from './recording-port.ts';
import { type RecordingFactory, type Recordings, recordingsOf } from './recordings.ts';

/** What DesktopRecorder needs of TauriRecorder. */
export type CoreRecorder = Pick<
  TauriRecorder,
  | 'sourceAvailable'
  | 'start'
  | 'startArmed'
  | 'stop'
  | 'isRecording'
  | 'seconds'
  | 'gate'
  | 'keptSeconds'
  | 'level'
  | 'onlySilence'
  | 'startTime'
>;

/** Recordings outside the library folder, by their full path. */
export interface OutsideRecordings {
  exists(path: string): Promise<boolean>;
  delete(path: string): Promise<void>;
}

/** The library folder as far as recordings need it. */
export type RecordingStore = Pick<FileStore, 'exists' | 'delete' | 'locate'>;

/** The name of `path` in `store`, or null if it lies outside the library folder. */
export function storeName(store: RecordingStore, path: string): string | null {
  const slashes = (p: string) => p.replaceAll('\\', '/');
  const base = slashes(store.locate(''));
  const p = slashes(path);
  return p.startsWith(base) ? p.slice(base.length) : null;
}

export class DesktopRecorder implements Recorder {
  readonly #core: CoreRecorder;
  readonly #store: RecordingStore;
  /** Recordings outside the library folder this recorder made and did not delete. */
  readonly #made = new Set<string>();

  readonly #outside: OutsideRecordings | null;

  constructor(core: CoreRecorder, store: RecordingStore, outside: OutsideRecordings | null = null) {
    this.#core = core;
    this.#store = store;
    this.#outside = outside;
  }

  sourceAvailable(source: RecSource): boolean {
    return this.#core.sourceAvailable(WpRecSource[source]);
  }

  start(path: string, source: RecSource): Promise<RecorderError | null> {
    this.#made.add(path);
    return this.#core.start(path, WpRecSource[source]);
  }

  startArmed(path: string, source: RecSource, a: ArmedStart): Promise<RecorderError | null> {
    this.#made.add(path);
    return this.#core.startArmed(path, { source: WpRecSource[source], ...a });
  }

  stop(): Promise<void> {
    return this.#core.stop();
  }

  get isRecording(): boolean {
    return this.#core.isRecording;
  }

  get seconds(): number {
    return this.#core.seconds;
  }

  get gate(): RecGate {
    return recGateOf(this.#core.gate);
  }

  get keptSeconds(): number {
    return this.#core.keptSeconds;
  }

  get level(): number {
    return this.#core.level;
  }

  get onlySilence(): boolean {
    return this.#core.onlySilence;
  }

  /** #203: time of the first frame in the file, in the clock of the core. */
  startTime(): Promise<number | null> {
    return this.#core.startTime();
  }

  /** The desktop never ends a recording by itself. */
  get interruption(): RecordingInterruption | null {
    return null;
  }

  exists(path: string): Promise<boolean> {
    const name = storeName(this.#store, path);
    if (name !== null) return this.#store.exists(name);
    return this.#outside === null ? Promise.resolve(this.#made.has(path)) : this.#outside.exists(path);
  }

  async delete(path: string): Promise<void> {
    this.#made.delete(path);
    const name = storeName(this.#store, path);
    if (name !== null) await this.#store.delete(name);
    else await this.#outside?.delete(path);
  }
}

/** The recordings of the desktop app over the plugin `audio`; none where the core records no source. */
export async function createDesktopRecording<C extends RecordingController, P extends PracticeRecording>(o: {
  /** #202: makes the controller and the switch. */
  make: RecordingFactory<C, P>;
  ipc: TauriIpc;
  core: TauriAudioCore;
  store: RecordingStore;
  outside?: OutsideRecordings;
}): Promise<Recordings<C, P>> {
  const recorder = new DesktopRecorder(await TauriRecorder.create(o.ipc, o.core), o.store, o.outside ?? null);
  return recordingsOf(o.make, recorder);
}
