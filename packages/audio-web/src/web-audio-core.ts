// #170 (docs/UMBAUPLAN-TAURI.md, M3): AudioCore in the browser, as app/lib/player/audio_core_web.dart (#34).
// The WASM core (wasm/wp_worklet.js) runs in the AudioWorklet «wp-core». Commands go to the worklet as
// messages; the state (position, level, loop passes, metronome) comes back about every 10 ms. The getters are
// synchronous and read the last reported state.
// Loading (#42): a Worker with a second instance of the core (wasm/wp_loader.js) decodes MP3, WAV and FLAC and
// computes the waveform; AAC/M4A the browser decodes (decodeAudioData) and the Worker converts it. Only the
// finished PCM goes to the worklet, so playback and metronome go on while a file loads.
// The sample sequencer (#193) renders in the same worklet; its samples are decoded like a title and only their PCM
// and the packed events go to the worklet. The worklet also counts underruns of the output (AK3).
// Everything the browser provides comes through WebAudioEnv, so the tests run without a browser.
import type { AudioCore, MetronomeBackend, SequencerBackend } from './audio-core.ts';
import { setAudioSessionType, type AudioSessionType } from './audio-session.ts';
import { Rpc, type Endpoint } from './rpc.ts';
import { packSeqEvents, WpCode, WpSampleRate, WpSeq, type Trimmed, type WpSeqCurve, type Waveform } from './types.ts';
import { WaveformSummary } from './waveform-summary.ts';

/** The decoded audio of decodeAudioData. */
export interface DecodedAudio {
  readonly numberOfChannels: number;
  readonly sampleRate: number;
  getChannelData(channel: number): Float32Array;
}

/** What the core needs of an AudioContext. */
export interface CoreContext {
  readonly sampleRate: number;
  readonly state: string;
  readonly destination: unknown;
  readonly audioWorklet: { addModule(url: string): Promise<void> };
  resume(): Promise<void>;
  close(): Promise<void>;
  decodeAudioData(data: ArrayBuffer): Promise<DecodedAudio>;
}

/** The AudioWorkletNode «wp-core». */
export interface CoreNode {
  readonly port: Endpoint;
  connect(destination: never): unknown;
}

/** The browser, as far as the core needs it. */
export interface WebAudioEnv {
  /** Bytes at `url` of the own origin, null if missing. */
  fetchBytes(url: string): Promise<ArrayBuffer | null>;
  compile(bytes: ArrayBuffer): Promise<WebAssembly.Module>;
  /** A new AudioContext, at `sampleRate` if given. */
  newContext(sampleRate?: number): CoreContext;
  newCoreNode(ctx: CoreContext, options: AudioWorkletNodeOptions): CoreNode;
  /** A module worker. */
  newWorker(url: string): Endpoint;
  setAudioSession(type: AudioSessionType): boolean;
}

/** WebAudioEnv of a real browser. */
export function browserEnv(): WebAudioEnv {
  return {
    async fetchBytes(url) {
      // network-free: own origin, the core's WASM file next to the app (#58)
      const response = await fetch(url);
      return response.ok ? response.arrayBuffer() : null;
    },
    compile: (bytes) => WebAssembly.compile(bytes),
    newContext: (sampleRate) => (sampleRate === undefined ? new AudioContext() : new AudioContext({ sampleRate })),
    newCoreNode: (ctx, options) => new AudioWorkletNode(ctx as unknown as AudioContext, 'wp-core', options),
    newWorker: (url) => new Worker(url, { type: 'module' }),
    setAudioSession: (type) => setAudioSessionType(type),
  };
}

/** A state the worklet reports. */
export interface WebCoreState {
  /** Audio time at the end of the reported block (seconds). */
  readonly time: number;
  /** Wall clock when the worklet sent it (seconds); shows gaps the audio time hides (#42/AK1). */
  readonly wall: number;
  /** Longest single command or render block in the worklet since the previous state (seconds). */
  readonly busy: number;
  /** Peak level since the previous state (0–1). */
  readonly peak: number;
  readonly position: number;
  readonly playing: boolean;
  readonly loopPasses: number;
  readonly metroRunning: boolean;
}

/** Bytes of a library file (name in the OPFS, #35); null if it is missing. */
export type FileBytes = (path: string) => Promise<Uint8Array | null>;

interface DecodedTrack {
  code: number;
  pcm?: Float32Array;
  mins?: Float32Array;
  maxs?: Float32Array;
}

/**
 * #97/AK6: `ctx` if it runs at a rate the core accepts, otherwise (an output faster than WpSampleRate.max,
 * e.g. 384 kHz) `ctx` is closed and a new context at WpSampleRate.max is returned; the browser converts.
 */
export async function supportedContext(ctx: CoreContext, env: Pick<WebAudioEnv, 'newContext'>): Promise<CoreContext> {
  const own = Math.round(ctx.sampleRate);
  const rate = WpSampleRate.output(own);
  if (rate === own) return ctx;
  await ctx.close();
  return env.newContext(rate);
}

/** Sections of the waveform per second and at most, as WaveformSummary.binsFor. */
const BINS = { perSecond: WaveformSummary.binsPerSecond, max: WaveformSummary.maxBins };

export class WebAudioCore implements AudioCore {
  /** Folder with wp_core_web.wasm, wp_worklet.js, wp_loader.js and wp_recorder.js, relative to the page. */
  static readonly assetDir = 'wp_core/';
  /** State about every 10 ms (smooth position, measurable metronome clicks). */
  static readonly stateEvery = 0.01;

  /**
   * Loads the core and connects the worklet to the speakers. The AudioContext only starts with the first
   * user action (play, load, metronome), as browsers require.
   */
  static async create(options: { bytesOf: FileBytes; base?: string; env?: WebAudioEnv }): Promise<WebAudioCore> {
    const env = options.env ?? browserEnv();
    const base = options.base ?? WebAudioCore.assetDir;
    const wasm = await env.fetchBytes(`${base}wp_core_web.wasm`);
    if (!wasm) {
      throw new Error(`Audio core missing (${base}wp_core_web.wasm). Run app/tool/build_web_core.sh first.`);
    }
    const module = await env.compile(wasm);
    // #158: before the first sound, so the iPhone plays in silent mode too
    env.setAudioSession('playback');
    const ctx = await supportedContext(env.newContext(), env);
    await ctx.audioWorklet.addModule(`${base}wp_worklet.js`);
    const node = env.newCoreNode(ctx, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: { module, stateEvery: WebAudioCore.stateEvery },
    });
    node.connect(ctx.destination as never);
    const loader = env.newWorker(`${base}wp_loader.js`);
    const core = new WebAudioCore(ctx, node, loader, options.bytesOf, module, base);
    await core.#loader.call('init', [module]);
    return core;
  }

  readonly #worklet: Rpc;
  readonly #loader: Rpc;
  readonly #listeners = new Set<(state: WebCoreState) => void>();

  #playing = false;
  #metroRunning = false;
  #position = 0;
  #duration = 0;
  #peak = 0;
  #loadProgress = 0;
  #loopPasses = 0;
  #metroBpm = 120;
  #seqRunning = false;
  #seqBpm = 120;
  #seqLoopPasses = 0;
  #seqPositionBeats = 1;
  #seqTime: number | null = null;
  #underruns = 0;
  #underrunSeconds = 0;
  #loadState: number = WpCode.loadIdle;
  /** Token of the latest load; an older load drops its result. */
  #loadToken: object = {};
  #summary: WaveformSummary | null = null;

  private constructor(
    /** #157: the AudioContext of the core; its worklet module also holds the microphone processor «wp-mic». */
    readonly context: CoreContext,
    node: CoreNode,
    loader: Endpoint,
    private readonly bytesOf: FileBytes,
    /** #157: the compiled core (for the recording worker). */
    readonly wasmModule: WebAssembly.Module,
    /** Folder of the core's files. */
    readonly base: string,
  ) {
    this.#worklet = new Rpc(node.port, (m) => {
      const state = m['state'];
      if (typeof state === 'object' && state !== null) this.#applyState(state as Record<string, unknown>);
    });
    this.#loader = new Rpc(loader);
  }

  /** Calls `listener` with every state the worklet reports (measurements: level, metronome clicks). */
  onState(listener: (state: WebCoreState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Peak level of the output (0–1) in the last reported section of about 10 ms. */
  get outputLevel(): number {
    return this.#peak;
  }

  /** #193/AK3: underruns of the output the worklet counted since it started (last reported state). */
  get underruns(): number {
    return this.#underruns;
  }

  /** #193/AK3: the gaps of these underruns in all (seconds). */
  get underrunSeconds(): number {
    return this.#underrunSeconds;
  }

  /** Is the AudioContext running (after the first user action)? */
  get audioRunning(): boolean {
    return this.context.state === 'running';
  }

  /** Starts the AudioContext; must be within a user action. Play, load and metronome call it. */
  wake(): void {
    if (this.context.state !== 'running') this.context.resume().catch(() => undefined);
  }

  #applyState(s: Record<string, unknown>, force = false): void {
    if (typeof s['peak'] === 'number') this.#peak = s['peak'];
    if (typeof s['underruns'] === 'number') this.#underruns = s['underruns'];
    if (typeof s['underrunSeconds'] === 'number') this.#underrunSeconds = s['underrunSeconds'];
    const ack = typeof s['ack'] === 'number' ? s['ack'] : 0;
    // Older than the last command (e.g. a position before a seek): only the level counts.
    if (force || ack >= this.#worklet.lastId) {
      this.#playing = s['playing'] === true;
      this.#position = Number(s['position']);
      this.#duration = Number(s['duration']);
      this.#loopPasses = Number(s['loopPasses']);
      this.#metroRunning = s['metroRunning'] === true;
      this.#metroBpm = Number(s['metroBpm']);
      this.#seqRunning = s['seqRunning'] === true;
      this.#seqBpm = Number(s['seqBpm']);
      this.#seqLoopPasses = Number(s['seqLoopPasses']);
      this.#seqPositionBeats = Number(s['seqPositionBeats']);
      this.#seqTime = typeof s['seqTime'] === 'number' ? s['seqTime'] : null;
    }
    const state: WebCoreState = {
      time: Number(s['time'] ?? 0),
      wall: Number(s['wall'] ?? 0) / 1000,
      busy: Number(s['busy'] ?? 0) / 1000,
      peak: this.#peak,
      position: this.#position,
      playing: this.#playing,
      loopPasses: this.#loopPasses,
      metroRunning: this.#metroRunning,
    };
    for (const listener of this.#listeners) listener(state);
  }

  // ---- Loading ----

  loadAsync(path: string): number {
    this.wake();
    this.#loadState = WpCode.loadRunning;
    this.#loadProgress = 0;
    const token = {};
    this.#loadToken = token;
    void this.#load(path, token);
    return WpCode.ok;
  }

  get loadState(): number {
    return this.#loadState;
  }

  get loadProgress(): number {
    return this.#loadProgress;
  }

  async #load(path: string, token: object): Promise<void> {
    const current = () => token === this.#loadToken;
    try {
      const bytes = await this.bytesOf(path);
      if (!current()) return;
      if (!bytes) {
        this.#loadState = WpCode.fileNotFound;
        return;
      }
      const track = await this.#decode(bytes);
      if (!current()) return;
      if (track.code !== WpCode.ok) {
        this.#loadState = track.code; // the previous title stays loaded and keeps playing
        return;
      }
      this.#loadProgress = 0.5;
      const pcm = track.pcm!;
      const code = (await this.#worklet.call('beginPcm', [pcm], [pcm.buffer as ArrayBuffer])) as number;
      if (!current()) return;
      if (code !== WpCode.ok) {
        this.#loadState = code;
        return;
      }
      this.#applyState((await this.#worklet.call('state')) as Record<string, unknown>, true);
      this.#summary = new WaveformSummary(this.#duration, track.mins!, track.maxs!);
      this.#loadProgress = 1;
      this.#loadState = WpCode.loadReady;
    } catch {
      if (current()) this.#loadState = WpCode.unsupportedFormat;
    }
  }

  /**
   * `bytes` of an audio file as interleaved stereo PCM at the context's rate: MP3, WAV and FLAC the core decodes in
   * the loader worker, the rest the browser. Rejects if the worker fails or neither can decode it.
   */
  async #decode(bytes: Uint8Array): Promise<DecodedTrack> {
    // Own copy whose buffer is transferred to the worker; the bytes stay for the browser decoder.
    const copy = bytes.slice().buffer;
    const track = (await this.#loader.call('decode', [copy, this.context.sampleRate, BINS], [copy])) as DecodedTrack;
    return track.code === WpCode.unsupportedFormat ? this.#decodeInBrowser(bytes) : track;
  }

  /**
   * AAC/M4A and others: the browser decodes, the worker converts to stereo at the context's rate. Rejects if
   * the browser cannot decode it either (the load ends with `unsupportedFormat`).
   */
  async #decodeInBrowser(bytes: Uint8Array): Promise<DecodedTrack> {
    // Own copy: decodeAudioData detaches its buffer.
    const buffer = await this.context.decodeAudioData(bytes.slice().buffer);
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
    return (await this.#loader.call('convert', [
      channels,
      buffer.sampleRate,
      this.context.sampleRate,
      BINS,
    ])) as DecodedTrack;
  }

  /**
   * #116: cuts the file `bytes` to `start` … `end` seconds in the loader worker, with the same core code as
   * natively (MP3, WAV, FLAC, AAC in ADTS and, #120, M4A/MP4; the browser only decodes AAC, it does not cut
   * it).
   */
  async trim(bytes: Uint8Array, start: number, end: number): Promise<Trimmed> {
    const copy = bytes.slice().buffer;
    const r = (await this.#loader.call('trim', [copy, start, end], [copy])) as {
      code: number;
      bytes?: Uint8Array;
      start?: number;
      end?: number;
    };
    if (r.code !== WpCode.ok || !r.bytes) return { code: r.code, bytes: null, start: 0, end: 0 };
    return { code: WpCode.ok, bytes: r.bytes, start: r.start ?? 0, end: r.end ?? 0 };
  }

  // ---- Playback ----

  play(): void {
    this.wake();
    this.#playing = true;
    this.#worklet.send('play');
  }

  pause(): void {
    this.#playing = false;
    this.#worklet.send('pause');
  }

  get isPlaying(): boolean {
    return this.#playing;
  }

  seek(seconds: number): void {
    this.#position = seconds;
    this.#worklet.send('seek', [seconds]);
  }

  setRate(rate: number): void {
    this.#worklet.send('setRate', [rate]);
  }

  setLoop(a: number, b: number): void {
    this.#worklet.send('setLoop', [a, b]);
  }

  clearLoop(): void {
    this.setLoop(0, 0);
  }

  setVolume(volume: number): void {
    this.#worklet.send('setVolume', [volume]);
  }

  get position(): number {
    return this.#position;
  }

  get duration(): number {
    return this.#duration;
  }

  get loopPasses(): number {
    return this.#loopPasses;
  }

  waveform(start: number, end: number, count: number): Waveform | null {
    return this.#summary?.query(start, end, count) ?? null;
  }

  /** The metronome of the same core; it renders in the same worklet. */
  readonly metronome: MetronomeBackend = ((core) => ({
    start() {
      core.wake();
      core.#metroRunning = true;
      core.#worklet.send('metroStart');
    },
    stop() {
      core.#metroRunning = false;
      core.#worklet.send('metroStop');
    },
    get running() {
      return core.#metroRunning;
    },
    get bpm() {
      return core.#metroBpm;
    },
    set bpm(value: number) {
      core.#metroBpm = value;
      core.#worklet.send('metroSetBpm', [value]);
    },
    setMeter: (beats) => core.#worklet.send('metroSetMeter', [beats]),
    setSubdivision: (subdivision) => core.#worklet.send('metroSetSubdivision', [subdivision]),
    setVolume: (volume) => core.#worklet.send('metroSetVolume', [volume]),
    ramp: (r) => core.#worklet.send('metroSetRamp', [r.enabled, r.start, r.target, r.step, r.everyBars]),
    timedRamp: (r) => core.#worklet.send('metroSetTimedRamp', [r.enabled, r.start, r.target, r.seconds]),
  }))(this);

  /** #193: a sample from `bytes` of an audio file: decoded off the audio thread, only the PCM goes to the worklet. */
  async #sampleFrom(bytes: Uint8Array): Promise<number> {
    let track: DecodedTrack;
    try {
      track = await this.#decode(bytes);
    } catch {
      return WpCode.unsupportedFormat;
    }
    if (track.code !== WpCode.ok) return track.code;
    return this.#sampleFromPcm(track.pcm!, 2, this.context.sampleRate);
  }

  /** #193: interleaved `pcm` to the worklet; its buffer is transferred, not copied. */
  async #sampleFromPcm(pcm: Float32Array, channels: number, sampleRate: number): Promise<number> {
    return (await this.#worklet.call(
      'seqLoadInterleaved',
      [pcm, channels, sampleRate],
      [pcm.buffer as ArrayBuffer],
    )) as number;
  }

  /** #193: the sample sequencer of the same core (#188); it renders in the same worklet. */
  readonly sequencer: SequencerBackend = ((core) => ({
    async loadSample(path: string) {
      const bytes = await core.bytesOf(path);
      return bytes ? core.#sampleFrom(bytes) : WpCode.fileNotFound;
    },
    loadSampleBytes: (bytes: Uint8Array) => core.#sampleFrom(bytes),
    async loadSamplePcm(channels: readonly Float32Array[], sampleRate: number) {
      const n = channels.length;
      const frames = channels[0]?.length ?? 0;
      if (!frames || channels.some((c) => c.length !== frames)) return WpCode.invalidArgument;
      const pcm = new Float32Array(frames * n);
      channels.forEach((channel, c) => {
        channel.forEach((v, i) => {
          pcm[i * n + c] = v;
        });
      });
      return core.#sampleFromPcm(pcm, n, sampleRate);
    },
    freeSample: async (sample: number) => (await core.#worklet.call('seqFree', [sample])) as number,
    async schedule(fromBeat: number, events) {
      const bytes = packSeqEvents(events);
      return (await core.#worklet.call('seqSchedulePacked', [fromBeat, bytes], [bytes])) as number;
    },
    clearFrom: async (fromBeat: number) => (await core.#worklet.call('seqClearFrom', [fromBeat])) as number,
    async start(beat = 1) {
      core.wake();
      const code = (await core.#worklet.call('seqStart', [beat])) as number;
      if (code === WpCode.ok) core.#seqRunning = true;
      return code;
    },
    stop() {
      core.#seqRunning = false;
      core.#worklet.send('seqStop');
    },
    get running() {
      return core.#seqRunning;
    },
    get bpm() {
      return core.#seqBpm;
    },
    set bpm(value: number) {
      core.#seqBpm = Math.min(WpSeq.maxBpm, Math.max(WpSeq.minBpm, value));
      core.#worklet.send('seqSetBpm', [value]);
    },
    setLoop: (a: number, b: number) => core.#worklet.send('seqSetLoop', [a, b]),
    get loopPasses() {
      return core.#seqLoopPasses;
    },
    setRamp: (r) => core.#worklet.send('seqSetRamp', [r.enabled, r.start, r.target, r.step, r.everyPasses]),
    setTrackVolume: (track: number, volume: number) => core.#worklet.send('seqTrackVolume', [track, volume]),
    setTrackEnvelope: async (track: number, attack: number, release: number, curve: WpSeqCurve) =>
      (await core.#worklet.call('seqTrackEnvelope', [track, attack, release, curve])) as number,
    setTrackMute: (track: number, muted: boolean) => core.#worklet.send('seqTrackMute', [track, muted]),
    get positionBeats() {
      return core.#seqPositionBeats;
    },
    get timing() {
      return { beat: core.#seqPositionBeats, time: core.#seqTime };
    },
  }))(this);
}
