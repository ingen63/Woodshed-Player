// #170 (docs/UMBAUPLAN-TAURI.md, M3): recording in the browser over wasm/wp_recorder.js (#157), the audio
// part of app/lib/app/recorder_web.dart. The microphone goes through the worklet processor «wp-mic» in the
// core's AudioContext, from there over a MessagePort to the recording worker; the worker runs its own
// instance of the core (the same sound gate as natively, FLAC with 24 bits) and stores the file in the OPFS.
// File names, the list of takes and when to release the microphone belong to the app (M8, M9).
import { setAudioSessionType, type AudioSessionType } from './audio-session.ts';
import { Rpc, type Endpoint } from './rpc.ts';
import { WpCode } from './types.ts';
import type { CoreContext, WebAudioCore } from './web-audio-core.ts';

/** Channels the microphone is recorded with. */
export const RECORDING_CHANNELS = 2;

/** Folder of the recordings in the OPFS (wp_recorder.js). */
export const RECORDINGS_FOLDER = 'WoodshedPlayerRecordings';

/** No echo cancellation, noise suppression or gain control: the instrument as it sounds. */
export const MICROPHONE_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  video: false,
};

/** An AudioNode as far as recording needs it. */
export interface SourceNode {
  connect(destination: never): unknown;
  disconnect(): void;
}

/** The worklet node «wp-mic». */
export interface MicNode extends SourceNode {
  readonly port: { postMessage(message: unknown, transfer?: Transferable[]): void };
}

export interface MicStream {
  getTracks(): { stop(): void }[];
}

/** The browser, as far as recording needs it. */
export interface RecorderEnv {
  /** Has getUserMedia and AudioWorkletNode. */
  supported(): boolean;
  newWorker(url: string): Endpoint & { terminate(): void };
  getUserMedia(constraints: MediaStreamConstraints): Promise<MicStream>;
  /** The source of `stream` in `ctx`. */
  newSource(ctx: CoreContext, stream: MicStream): SourceNode;
  /** The worklet processor «wp-mic» in `ctx`. */
  newMicNode(ctx: CoreContext, options: AudioWorkletNodeOptions): MicNode;
  newChannel(): { port1: MessagePort; port2: MessagePort };
  setAudioSession(type: AudioSessionType): boolean;
}

/** RecorderEnv of a real browser. */
export function browserRecorderEnv(): RecorderEnv {
  return {
    supported: () =>
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function' &&
      typeof AudioWorkletNode === 'function',
    newWorker: (url) => new Worker(url, { type: 'module' }),
    getUserMedia: (constraints) => navigator.mediaDevices.getUserMedia(constraints),
    newSource: (ctx, stream) => (ctx as unknown as AudioContext).createMediaStreamSource(stream as MediaStream),
    newMicNode: (ctx, options) => new AudioWorkletNode(ctx as unknown as AudioContext, 'wp-mic', options),
    newChannel: () => new MessageChannel(),
    setAudioSession: (type) => setAudioSessionType(type),
  };
}

/** Why the microphone did not open: access refused, or no input device. */
export type MicrophoneProblem = 'denied' | 'no-input';

/** Options of a take: plain, or armed (#147: starts at sound, ends after silence). */
export interface TakeOptions {
  /** File name in the recordings folder. */
  readonly name: string;
  readonly armed?: { thresholdDb: number; silenceSeconds: number; tailSeconds: number };
  /** Tests: bytes the file may take before the storage counts as full (#157/AK8). */
  readonly storageLimit?: number;
}

/** Status of the running take, about every 50 ms of audio. */
export interface RecordingStatus {
  readonly name: string;
  /** WpRecGate of the sound gate. */
  readonly gate: number;
  readonly seconds: number;
  readonly keptSeconds: number;
  /** Peak level since the last status (0–1). */
  readonly level: number;
  readonly silent: boolean;
  /** 'storage' when the storage was full, 'error' when the core or the file failed. */
  readonly interrupted?: string;
  /** #203: time of the AudioContext (seconds) of the first frame in the file; null until known. */
  readonly startTime?: number | null;
}

/** The finished take. */
export interface TakeResult {
  readonly code: number;
  readonly size: number;
  readonly seconds: number;
  readonly keptSeconds: number;
  readonly interrupted?: string;
  /** #203: as in RecordingStatus. */
  readonly startTime?: number | null;
}

export class WebRecorder {
  /**
   * The recorder of `core`; null where the browser cannot record (no getUserMedia, no AudioWorklet, or no
   * synchronous OPFS access in workers).
   */
  static async create(core: WebAudioCore, env: RecorderEnv = browserRecorderEnv()): Promise<WebRecorder | null> {
    if (!env.supported()) return null;
    const worker = env.newWorker(`${core.base}wp_recorder.js`);
    const recorder = new WebRecorder(core, worker, env);
    if ((await recorder.#worker.call('init', [core.wasmModule])) !== true) {
      worker.terminate();
      return null;
    }
    return recorder;
  }

  readonly #worker: Rpc;
  readonly #listeners = new Set<(status: RecordingStatus) => void>();
  #problem: MicrophoneProblem | null = null;
  #open: { stream: MicStream; source: SourceNode; mic: MicNode } | null = null;

  private constructor(
    private readonly core: WebAudioCore,
    worker: Endpoint,
    private readonly env: RecorderEnv,
  ) {
    this.#worker = new Rpc(worker, (m) => {
      const status = m['status'];
      if (typeof status !== 'object' || status === null) return;
      for (const listener of this.#listeners) listener(status as RecordingStatus);
    });
  }

  /** Calls `listener` with every status of a take. */
  onStatus(listener: (status: RecordingStatus) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Why the last `acquire` failed; null if it worked. */
  get problem(): MicrophoneProblem | null {
    return this.#problem;
  }

  get microphoneOpen(): boolean {
    return this.#open !== null;
  }

  /**
   * Opens the microphone (the browser asks the first time; call within a user action). False only if the
   * user refused access; without an input device `problem` says so and recording is not possible.
   */
  async acquire(): Promise<boolean> {
    if (this.#open) return true;
    this.#problem = null;
    this.env.setAudioSession('play-and-record');
    this.core.wake(); // within the click, so the AudioContext runs
    let stream: MicStream;
    try {
      stream = await this.env.getUserMedia(MICROPHONE_CONSTRAINTS);
    } catch (err) {
      const name = (err as { name?: unknown } | null)?.name;
      const denied = name === 'NotAllowedError' || name === 'SecurityError';
      this.#problem = denied ? 'denied' : 'no-input';
      this.env.setAudioSession('playback');
      return !denied;
    }
    const ctx = this.core.context;
    const source = this.env.newSource(ctx, stream);
    const mic = this.env.newMicNode(ctx, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: RECORDING_CHANNELS,
      channelCountMode: 'explicit',
      processorOptions: { channels: RECORDING_CHANNELS },
    });
    source.connect(mic as never);
    mic.connect(ctx.destination as never); // silent; keeps process() running in every browser
    this.#open = { stream, source, mic };
    return true;
  }

  /** Closes the microphone (the browser's indicator goes off). */
  release(): void {
    const open = this.#open;
    if (!open) return;
    for (const track of open.stream.getTracks()) track.stop();
    open.source.disconnect();
    open.mic.disconnect();
    this.#open = null;
    this.env.setAudioSession('playback');
  }

  /** Starts a take; `WpCode.ok` or a `WP_REC_ERR_*` code. The microphone must be open (`acquire`). */
  start(options: TakeOptions): Promise<number> {
    const open = this.#open;
    if (!open) return Promise.resolve(WpCode.invalidArgument);
    this.core.wake();
    const channel = this.env.newChannel();
    open.mic.port.postMessage({ port: channel.port1 }, [channel.port1]);
    const armed = options.armed;
    const workerOptions: Record<string, unknown> = {
      name: options.name,
      sampleRate: this.core.context.sampleRate,
      channels: RECORDING_CHANNELS,
      armed: armed !== undefined,
      thresholdDb: armed?.thresholdDb ?? 0,
      silenceSeconds: armed?.silenceSeconds ?? 0,
      tailSeconds: armed?.tailSeconds ?? 0,
    };
    if (options.storageLimit !== undefined) workerOptions['storageLimit'] = options.storageLimit;
    return this.#worker.call('start', [workerOptions, channel.port2], [channel.port2]) as Promise<number>;
  }

  /** Ends the take: the worklet sends the rest of its block, the worker finishes the file. */
  async stop(): Promise<TakeResult> {
    this.#open?.mic.port.postMessage({ stop: true });
    return (await this.#worker.call('stop')) as TakeResult;
  }
}
