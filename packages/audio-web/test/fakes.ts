// #170: stand-ins for the browser, the worklet and the workers of the core, so the TypeScript layer is
// tested without a browser. The real worklet and workers are tested by wasm/wp_core_web_test.mjs (Node.js)
// and the web tests of the Flutter app (make test-web).
import type { Endpoint } from '../src/rpc.ts';
import type { CoreContext, CoreNode, DecodedAudio, WebAudioEnv } from '../src/web-audio-core.ts';
import type { MicNode, MicStream, RecorderEnv, SourceNode } from '../src/web-recorder.ts';
import type { AudioSessionType } from '../src/audio-session.ts';

export interface Sent {
  message: Record<string, unknown>;
  transfer: Transferable[];
}

/** A port or worker that records what is posted and answers commands with `answer` (if it returns a value). */
export class FakeEndpoint implements Endpoint {
  onmessage: ((event: MessageEvent) => unknown) | null = null;
  readonly sent: Sent[] = [];
  terminated = false;

  constructor(public answer: (cmd: string, args: unknown[]) => unknown = () => undefined) {}

  postMessage(message: unknown, transfer: Transferable[] = []): void {
    const m = message as Record<string, unknown>;
    this.sent.push({ message: m, transfer });
    const cmd = m['cmd'];
    if (typeof cmd !== 'string') return;
    const result = this.answer(cmd, m['args'] as unknown[]);
    if (result === undefined) return;
    const id = m['id'];
    queueMicrotask(() => {
      if (result instanceof Error) this.deliver({ id, error: result.message });
      else this.deliver({ id, result });
    });
  }

  /** A message from the other side. */
  deliver(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }

  /** Commands posted so far. */
  get commands(): string[] {
    return this.sent.map((s) => s.message['cmd']).filter((c): c is string => typeof c === 'string');
  }

  /** The last message with command `cmd`. */
  last(cmd: string): Sent | undefined {
    return this.sent.filter((s) => s.message['cmd'] === cmd).at(-1);
  }

  terminate(): void {
    this.terminated = true;
  }
}

export class FakeContext implements CoreContext {
  state = 'suspended';
  readonly destination = { name: 'speakers' };
  readonly modules: string[] = [];
  closed = false;
  resumes = 0;
  decode: (data: ArrayBuffer) => Promise<DecodedAudio> = () => Promise.reject(new Error('EncodingError'));
  readonly audioWorklet = {
    addModule: async (url: string) => {
      this.modules.push(url);
    },
  };

  constructor(readonly sampleRate = 48000) {}

  async resume(): Promise<void> {
    this.resumes++;
    this.state = 'running';
  }

  async close(): Promise<void> {
    this.closed = true;
    this.state = 'closed';
  }

  decodeAudioData(data: ArrayBuffer): Promise<DecodedAudio> {
    return this.decode(data);
  }
}

export class FakeNode implements CoreNode {
  readonly port: FakeEndpoint;
  readonly connected: unknown[] = [];

  constructor(answer?: (cmd: string, args: unknown[]) => unknown) {
    this.port = new FakeEndpoint(answer);
  }

  connect(destination: never): unknown {
    this.connected.push(destination);
    return destination;
  }
}

/** The browser for WebAudioCore; the parts are visible for the tests. */
export class FakeEnv implements WebAudioEnv {
  wasm: ArrayBuffer | null = new Uint8Array([0, 97, 115, 109]).buffer;
  readonly module = { compiled: true } as unknown as WebAssembly.Module;
  readonly fetched: string[] = [];
  readonly contexts: FakeContext[] = [];
  readonly workers: { url: string; endpoint: FakeEndpoint }[] = [];
  readonly sessions: AudioSessionType[] = [];
  node: FakeNode | null = null;
  nodeOptions: AudioWorkletNodeOptions | null = null;
  /** Rate of the first context (the device). */
  deviceRate = 48000;
  /** Answers of the worklet and the loader worker. */
  worklet: (cmd: string, args: unknown[]) => unknown = () => undefined;
  loader: (cmd: string, args: unknown[]) => unknown = (cmd) => (cmd === 'init' ? true : undefined);
  /** Order of the calls, to check what comes first. */
  readonly calls: string[] = [];

  async fetchBytes(url: string): Promise<ArrayBuffer | null> {
    this.fetched.push(url);
    return this.wasm;
  }

  async compile(bytes: ArrayBuffer): Promise<WebAssembly.Module> {
    this.calls.push(`compile ${bytes.byteLength}`);
    return this.module;
  }

  newContext(sampleRate?: number): FakeContext {
    this.calls.push(`context ${sampleRate ?? 'default'}`);
    const ctx = new FakeContext(sampleRate ?? this.deviceRate);
    this.contexts.push(ctx);
    return ctx;
  }

  newCoreNode(_ctx: CoreContext, options: AudioWorkletNodeOptions): FakeNode {
    this.calls.push('node');
    this.nodeOptions = options;
    this.node = new FakeNode((cmd, args) => this.worklet(cmd, args));
    return this.node;
  }

  newWorker(url: string): FakeEndpoint {
    const endpoint = new FakeEndpoint((cmd, args) => this.loader(cmd, args));
    this.workers.push({ url, endpoint });
    return endpoint;
  }

  setAudioSession(type: AudioSessionType): boolean {
    this.calls.push(`session ${type}`);
    this.sessions.push(type);
    return true;
  }
}

export class FakeAudioNode implements SourceNode, MicNode {
  readonly connected: unknown[] = [];
  disconnected = 0;
  readonly port = {
    sent: [] as Sent[],
    postMessage: (m: unknown, t: Transferable[] = []) =>
      this.port.sent.push({ message: m as Record<string, unknown>, transfer: t }),
  };

  connect(destination: never): unknown {
    this.connected.push(destination);
    return destination;
  }

  disconnect(): void {
    this.disconnected++;
  }
}

export class FakeStream implements MicStream {
  stopped = 0;
  readonly tracks = [{ stop: () => this.stopped++ }, { stop: () => this.stopped++ }];
  getTracks() {
    return this.tracks;
  }
}

/** The browser for WebRecorder. */
export class FakeRecorderEnv implements RecorderEnv {
  canRecord = true;
  worker: FakeEndpoint;
  workerUrl = '';
  stream = new FakeStream();
  /** Error getUserMedia rejects with, or null to open the stream. */
  refuse: { name?: string } | null = null;
  constraints: MediaStreamConstraints | null = null;
  readonly sources: FakeAudioNode[] = [];
  readonly mics: { node: FakeAudioNode; options: AudioWorkletNodeOptions }[] = [];
  readonly channels: { port1: MessagePort; port2: MessagePort }[] = [];
  readonly sessions: AudioSessionType[] = [];

  constructor(answer: (cmd: string, args: unknown[]) => unknown = (cmd) => (cmd === 'init' ? true : undefined)) {
    this.worker = new FakeEndpoint(answer);
  }

  supported(): boolean {
    return this.canRecord;
  }

  newWorker(url: string): FakeEndpoint {
    this.workerUrl = url;
    return this.worker;
  }

  async getUserMedia(constraints: MediaStreamConstraints): Promise<MicStream> {
    this.constraints = constraints;
    if (this.refuse) throw this.refuse;
    return this.stream;
  }

  newSource(_ctx: CoreContext, stream: MicStream): FakeAudioNode {
    if (stream !== this.stream) throw new Error('foreign stream');
    const node = new FakeAudioNode();
    this.sources.push(node);
    return node;
  }

  newMicNode(_ctx: CoreContext, options: AudioWorkletNodeOptions): FakeAudioNode {
    const node = new FakeAudioNode();
    this.mics.push({ node, options });
    return node;
  }

  newChannel() {
    const channel = { port1: { id: 1 } as unknown as MessagePort, port2: { id: 2 } as unknown as MessagePort };
    this.channels.push(channel);
    return channel;
  }

  setAudioSession(type: AudioSessionType): boolean {
    this.sessions.push(type);
    return true;
  }
}

/** Lets pending promises and microtasks run. */
export async function settle(rounds = 20): Promise<void> {
  for (let i = 0; i < rounds; i++) await Promise.resolve();
}
