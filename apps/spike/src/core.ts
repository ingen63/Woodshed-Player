// The five functions of M1 behind one interface: the native core through Tauri, the WASM core in an
// AudioWorklet in the browser (#168).
import { invoke } from '@tauri-apps/api/core';

export interface SpikeCore {
  readonly name: string;
  /** Loads the generated test file; WP_OK (0) or an error code. */
  loadTestFile(): Promise<number>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(seconds: number): Promise<void>;
  setRate(rate: number): Promise<void>;
  setLoop(a: number, b: number): Promise<void>;
  /** Position in seconds and loop passes. */
  position(): Promise<[number, number]>;
}

export const inTauri = () => '__TAURI_INTERNALS__' in window;

export class TauriCore implements SpikeCore {
  readonly name = 'Tauri, native core';
  async loadTestFile() {
    const path = await invoke<string>('test_file');
    return invoke<number>('load', { path });
  }
  play() { return invoke<void>('play'); }
  pause() { return invoke<void>('pause'); }
  seek(seconds: number) { return invoke<void>('seek', { seconds }); }
  setRate(rate: number) { return invoke<void>('set_rate', { rate }); }
  setLoop(a: number, b: number) { return invoke<void>('set_loop', { a, b }); }
  position() { return invoke<[number, number]>('position'); }
}

/** 30 s stereo sine at 440 Hz as WAV (the same file as the Tauri side generates). */
export function sineWav(seconds = 30, rate = 44100): Uint8Array {
  const frames = seconds * rate;
  const buf = new DataView(new ArrayBuffer(44 + frames * 4));
  const ascii = (at: number, s: string) => [...s].forEach((c, i) => buf.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, 'RIFF');
  buf.setUint32(4, 36 + frames * 4, true);
  ascii(8, 'WAVEfmt ');
  buf.setUint32(16, 16, true);
  buf.setUint16(20, 1, true);
  buf.setUint16(22, 2, true);
  buf.setUint32(24, rate, true);
  buf.setUint32(28, rate * 4, true);
  buf.setUint16(32, 4, true);
  buf.setUint16(34, 16, true);
  ascii(36, 'data');
  buf.setUint32(40, frames * 4, true);
  for (let i = 0; i < frames; i++) {
    const v = Math.trunc(0.3 * Math.sin((2 * Math.PI * 440 * i) / rate) * 32767);
    buf.setInt16(44 + i * 4, v, true);
    buf.setInt16(46 + i * 4, v, true);
  }
  return new Uint8Array(buf.buffer);
}

export class WebCore implements SpikeCore {
  readonly name = 'Browser, WASM core';
  private ctx!: AudioContext;
  private node!: AudioWorkletNode;
  private nextId = 1;
  private pending = new Map<number, (v: unknown) => void>();

  private call<T>(cmd: string, ...args: unknown[]): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve) => {
      this.pending.set(id, resolve as (v: unknown) => void);
      this.node.port.postMessage({ id, cmd, args });
    });
  }

  async start() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    await this.ctx.audioWorklet.addModule('/wp_core/wp_worklet.js');
    const module = await WebAssembly.compileStreaming(fetch('/wp_core/wp_core_web.wasm'));
    this.node = new AudioWorkletNode(this.ctx, 'wp-core', {
      outputChannelCount: [2],
      processorOptions: { module },
    });
    this.node.port.onmessage = ({ data }) => {
      if (typeof data.id !== 'number') return;
      this.pending.get(data.id)?.(data.error ? Promise.reject(new Error(data.error)) : data.result);
      this.pending.delete(data.id);
    };
    this.node.connect(this.ctx.destination);
  }

  async loadTestFile() { return this.call<number>('loadEncoded', sineWav()); }
  async play() {
    await this.ctx.resume();
    await this.call('play');
  }
  async pause() { await this.call('pause'); }
  async seek(seconds: number) { await this.call('seek', seconds); }
  async setRate(rate: number) { await this.call('setRate', rate); }
  async setLoop(a: number, b: number) { await this.call('setLoop', a, b); }
  async position(): Promise<[number, number]> {
    const s = await this.call<{ position: number; loopPasses: number }>('state');
    return [s.position, Number(s.loopPasses)];
  }
}
