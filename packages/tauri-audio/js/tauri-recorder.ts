// #113, #140, #147, #162 (#176, docs/UMBAUPLAN-TAURI.md, M9): the recorder of the native core in the desktop app, over
// the commands rec_* of the plugin (src/commands.rs), as WpRecorder of app/packages/wp_core. One take at a time. The
// state of a running take comes with the state of the core over the Channel (CoreState.recording, src/ticker.rs); the
// getters read the last one. A start sets the state of a new take at once; a state without a take (read before the
// start) leaves it, and states after the stop are not taken.
import { WpRecCode, WpRecGate, WpRecSource } from '@woodshed/audio-web';
import type { TauriIpc } from './ipc.ts';
import type { RecState, TauriAudioCore } from './tauri-audio-core.ts';

/** Recording could not start (WpRecordingException): a WpRecCode, the OSStatus (Mac) or 0, the English text for logs. */
export interface TauriRecordingError {
  readonly code: number;
  readonly osStatus: number;
  readonly message: string;
}

/** #140, #147: an armed take (Armed in src/core.rs); `tailSeconds` null: the core's default. */
export interface TauriArmed {
  readonly source: number;
  readonly thresholdDb: number;
  readonly silenceSeconds: number;
  readonly tailSeconds: number | null;
}

/** #216: an input device of the system; `channels` 0: unknown. */
export interface TauriInputDevice {
  readonly id: string;
  readonly name: string;
  readonly channels: number;
  readonly isDefault: boolean;
}

/** #216: one channel (on both sides) or two (left, right) of a device, from `firstChannel` (counted from 0). */
export interface TauriInputChoice {
  readonly id: string;
  readonly firstChannel: number;
  readonly channelCount: 1 | 2;
}

const fresh = (gate: number): RecState => ({ seconds: 0, keptSeconds: 0, level: 0, gate, onlySilence: false });

export class TauriRecorder {
  readonly #ipc: TauriIpc;
  readonly #sources: ReadonlySet<number>;
  #active = false;
  #state: RecState = fresh(WpRecGate.off);

  private constructor(ipc: TauriIpc, core: TauriAudioCore, sources: ReadonlySet<number>) {
    this.#ipc = ipc;
    this.#sources = sources;
    core.onState((s) => {
      if (this.#active && s.recording !== null) this.#state = s.recording;
    });
  }

  /** The recorder of `core`; asks once which sources this platform records (#113). */
  static async create(ipc: TauriIpc, core: TauriAudioCore): Promise<TauriRecorder> {
    const sources = new Set<number>();
    for (const source of [WpRecSource.system, WpRecSource.microphone]) {
      if ((await ipc.invoke('rec_source_available', { source })) === true) sources.add(source);
    }
    return new TauriRecorder(ipc, core, sources);
  }

  /** #113: `source` (WpRecSource) records on this platform. */
  sourceAvailable(source: number): boolean {
    return this.#sources.has(source);
  }

  /** #216: the input devices of the system, listed anew. */
  async inputs(): Promise<readonly TauriInputDevice[]> {
    return (await this.#ipc.invoke('rec_inputs')) as TauriInputDevice[];
  }

  /** #216: what the microphone source records from the next start on; null: the default input device of the system.
   *  A device that is gone or has fewer channels fails at the start with WpRecCode.noInput. */
  async chooseInput(choice: TauriInputChoice | null): Promise<void> {
    await this.#ipc.invoke('rec_choose_input', { choice });
  }

  /** Records `source` into `path`; the error if it cannot start. */
  start(path: string, source: number): Promise<TauriRecordingError | null> {
    return this.#start(WpRecGate.off, 'rec_start_source', { path, source });
  }

  /** #140, #147: records armed: the file holds 1 s before the first sound up to the tail after the last. */
  startArmed(path: string, a: TauriArmed): Promise<TauriRecordingError | null> {
    const armed: Record<string, number> = {
      source: a.source,
      thresholdDb: a.thresholdDb,
      silenceSeconds: a.silenceSeconds,
    };
    if (a.tailSeconds === null) return this.#start(WpRecGate.armed, 'rec_start_armed', { path, armed });
    armed['tailSeconds'] = a.tailSeconds;
    return this.#start(WpRecGate.armed, 'rec_start_armed_tail', { path, armed });
  }

  /** #203: time of the first frame in the file of the current or last take, in the clock of the core (the time of
   *  `seq_timing`); null until it is known (armed: until the sound came). */
  async startTime(): Promise<number | null> {
    const t = await this.#ipc.invoke('rec_start_time');
    return typeof t === 'number' ? t : null;
  }

  async #start(gate: number, cmd: string, args: Record<string, unknown>): Promise<TauriRecordingError | null> {
    try {
      await this.#ipc.invoke(cmd, args);
    } catch (error) {
      return this.#error(error);
    }
    this.#state = fresh(gate);
    this.#active = true;
    return null;
  }

  /** The code the command was refused with (a failed IPC call counts as an invalid path), with the OSStatus and the
   *  text of the core. */
  async #error(error: unknown): Promise<TauriRecordingError> {
    const code = typeof error === 'number' && error < 0 ? error : WpRecCode.invalidPath;
    try {
      const osStatus = (await this.#ipc.invoke('rec_os_status')) as number;
      const message = (await this.#ipc.invoke('rec_error')) as string;
      return { code, osStatus, message };
    } catch {
      return { code, osStatus: 0, message: String(error) };
    }
  }

  async stop(): Promise<void> {
    this.#active = false;
    try {
      await this.#ipc.invoke('rec_stop');
    } catch {
      // nothing runs any more either way
    }
  }

  get isRecording(): boolean {
    return this.#active;
  }

  get seconds(): number {
    return this.#state.seconds;
  }

  /** #140: WpRecGate of the take; `off` without one. */
  get gate(): number {
    return this.#active ? this.#state.gate : WpRecGate.off;
  }

  get keptSeconds(): number {
    return this.#state.keptSeconds;
  }

  /** Peak level of the last tick of the core, 0–1. */
  get level(): number {
    return this.#state.level;
  }

  get onlySilence(): boolean {
    return this.#state.onlySilence;
  }
}
