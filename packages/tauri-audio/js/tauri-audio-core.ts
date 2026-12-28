// #171/AK2 (docs/UMBAUPLAN-TAURI.md, M4): the AudioCore of the desktop app, the native core over the commands of the
// plugin (src/commands.rs). Commands go out without waiting; the state comes back over a Channel every 33 ms while
// something runs (src/ticker.rs), as the timer of player_service.dart. Until then the getters show what the last
// command set, as WebAudioCore does: a state counts only once it holds all commands sent (`commands`, as `ack` of
// the web core), so an older state cannot undo a command. The waveform is fetched once per title (binary, BP3) and asked like in the
// browser (WaveformSummary).
import {
  WaveformSummary,
  WpCode,
  type AudioCore,
  type MetronomeBackend,
  type Trimmed,
  type Waveform,
} from '@woodshed/audio-web';
import type { TauriIpc } from './ipc.ts';

/** State of a running take (#113, #140), as src/ticker.rs sends it. */
export interface RecState {
  readonly seconds: number;
  readonly keptSeconds: number;
  readonly level: number;
  readonly gate: number;
  readonly onlySilence: boolean;
}

/** What the plugin reports of the core (CoreState in src/ticker.rs). */
export interface CoreState {
  /** Commands of the page the plugin had applied when it read this state. */
  readonly commands: number;
  readonly position: number;
  readonly duration: number;
  readonly playing: boolean;
  readonly loadState: number;
  readonly loadProgress: number;
  readonly loopPasses: number;
  readonly metroRunning: boolean;
  readonly metroBpm: number;
  readonly recording: RecState | null;
}

const IDLE: CoreState = {
  commands: 0,
  position: 0,
  duration: 0,
  playing: false,
  loadState: WpCode.loadIdle,
  loadProgress: 0,
  loopPasses: 0,
  metroRunning: false,
  metroBpm: 120,
  recording: null,
};

/** The code of a rejected command; a failed IPC call itself counts as an invalid argument. */
function codeOf(error: unknown): number {
  return typeof error === 'number' && error < 0 ? error : WpCode.invalidArgument;
}

/** Splits the binary waveform of the plugin: `count` minima, then `count` maxima (f32 little endian). */
export function parseWaveform(data: ArrayBuffer, count: number): { mins: Float32Array; maxs: Float32Array } {
  const view = new DataView(data);
  const mins = new Float32Array(count);
  const maxs = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    mins[i] = view.getFloat32(i * 4, true);
    maxs[i] = view.getFloat32((count + i) * 4, true);
  }
  return { mins, maxs };
}

/** Splits a trimmed file of the plugin: start and end (f64 little endian), then the bytes. */
export function parseTrimmed(data: ArrayBuffer): Trimmed {
  const view = new DataView(data);
  return {
    code: WpCode.ok,
    start: view.getFloat64(0, true),
    end: view.getFloat64(8, true),
    bytes: new Uint8Array(data, 16),
  };
}

export class TauriAudioCore implements AudioCore {
  readonly #ipc: TauriIpc;
  readonly #listeners = new Set<(state: CoreState) => void>();
  #state: CoreState = IDLE;
  /** Commands sent that change the state (each counted by the plugin, Audio::changed), on top of its count at `subscribe`. */
  #sent = 0;
  /** The load this page started is still running (until the core reports its end). */
  #loading = false;
  /** Code of a load the core refused at once. */
  #refused: number | null = null;
  #summary: WaveformSummary | null = null;
  /** Token of the latest load; an older waveform request drops its result. */
  #loadToken: object = {};

  private constructor(ipc: TauriIpc) {
    this.#ipc = ipc;
  }

  /** The core of the app; it gets the state of the core from now on. */
  static async create(ipc: TauriIpc): Promise<TauriAudioCore> {
    const core = new TauriAudioCore(ipc);
    // #214: the plugin outlives the page (reload), so its count need not start at 0
    core.#sent = (await ipc.invoke('subscribe', {
      onState: ipc.channel((m) => core.#apply(m as CoreState)),
    })) as number;
    return core;
  }

  /** Calls `listener` with every state the plugin reports (position, level of a take, metronome). */
  onState(listener: (state: CoreState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #apply(state: CoreState): void {
    if (state.commands < this.#sent) return; // read before the last command: it would undo it
    const finished = this.#loading && state.loadState !== WpCode.loadRunning;
    this.#state = state;
    if (finished) {
      this.#loading = false;
      if (state.loadState === WpCode.loadReady) void this.#fetchWaveform(this.#loadToken, state.duration);
    }
    for (const listener of this.#listeners) listener(state);
  }

  /** A command that changes the state: counted, sent without waiting, an error dropped. */
  #send(cmd: string, args?: Record<string, unknown>): void {
    this.#sent++;
    this.#ipc.invoke(cmd, args).catch(() => undefined);
  }

  #set(change: Partial<CoreState>): void {
    this.#state = { ...this.#state, ...change };
  }

  // ---- Loading ----

  loadAsync(path: string): number {
    const token = {};
    this.#loadToken = token;
    this.#loading = true;
    this.#refused = null;
    this.#summary = null;
    this.#set({ loadProgress: 0 });
    this.#sent++;
    this.#ipc.invoke('load_async', { path }).catch((error: unknown) => {
      if (token !== this.#loadToken) return;
      this.#loading = false;
      this.#refused = codeOf(error);
    });
    return WpCode.ok;
  }

  get loadState(): number {
    return this.#refused ?? (this.#loading ? WpCode.loadRunning : this.#state.loadState);
  }

  get loadProgress(): number {
    return this.#state.loadProgress;
  }

  async #fetchWaveform(token: object, duration: number): Promise<void> {
    const count = WaveformSummary.binsFor(duration);
    try {
      const data = (await this.#ipc.invoke('waveform', { start: 0, end: duration, count })) as ArrayBuffer;
      if (token !== this.#loadToken) return;
      const { mins, maxs } = parseWaveform(data, count);
      this.#summary = new WaveformSummary(duration, mins, maxs);
    } catch {
      // no waveform: the view shows none, playback is not affected
    }
  }

  waveform(start: number, end: number, count: number): Waveform | null {
    return this.#summary?.query(start, end, count) ?? null;
  }

  // ---- Playback ----

  play(): void {
    this.#set({ playing: true });
    this.#send('play');
  }

  pause(): void {
    this.#set({ playing: false });
    this.#send('pause');
  }

  get isPlaying(): boolean {
    return this.#state.playing;
  }

  seek(seconds: number): void {
    this.#set({ position: seconds });
    this.#send('seek', { seconds });
  }

  setRate(rate: number): void {
    this.#send('set_rate', { rate });
  }

  setLoop(a: number, b: number): void {
    this.#send('set_loop', { a, b });
  }

  clearLoop(): void {
    this.setLoop(0, 0);
  }

  setVolume(volume: number): void {
    this.#send('set_volume', { volume });
  }

  get position(): number {
    return this.#state.position;
  }

  get duration(): number {
    return this.#state.duration;
  }

  get loopPasses(): number {
    return this.#state.loopPasses;
  }

  /** Length of the audio file at `path` in seconds without loading it (wpFileDuration of the Flutter app, the probe of
   *  the library on import); an error code of the core (< 0) if it cannot be read. */
  async fileDuration(path: string): Promise<number> {
    return (await this.#ipc.invoke('file_duration', { path })) as number;
  }

  /** #116: cuts the file `bytes` to `start` … `end` seconds in the core (binary request and answer, BP3). */
  async trim(bytes: Uint8Array, start: number, end: number): Promise<Trimmed> {
    try {
      const data = await this.#ipc.invoke('trim', bytes, { 'x-start': String(start), 'x-end': String(end) });
      return parseTrimmed(data as ArrayBuffer);
    } catch (error) {
      return { code: codeOf(error), bytes: null, start: 0, end: 0 };
    }
  }

  /** The metronome of the same core (#3). */
  readonly metronome: MetronomeBackend = ((core) => ({
    start() {
      core.#set({ metroRunning: true });
      core.#send('metro_start');
    },
    stop() {
      core.#set({ metroRunning: false });
      core.#send('metro_stop');
    },
    get running() {
      return core.#state.metroRunning;
    },
    get bpm() {
      return core.#state.metroBpm;
    },
    set bpm(bpm: number) {
      core.#set({ metroBpm: bpm });
      core.#send('metro_set_bpm', { bpm });
    },
    setMeter: (beats) => core.#send('metro_set_meter', { beats }),
    setSubdivision: (clicks) => core.#send('metro_set_subdivision', { clicks }),
    setVolume: (volume) => core.#send('metro_set_volume', { volume }),
    ramp: (r) =>
      core.#send('metro_set_ramp', {
        ramp: { enabled: r.enabled, start: r.start, target: r.target, step: r.step, everyBars: r.everyBars },
      }),
    timedRamp: (r) =>
      core.#send('metro_set_ramp_timed', {
        ramp: { enabled: r.enabled, start: r.start, target: r.target, seconds: r.seconds },
      }),
  }))(this);
}
