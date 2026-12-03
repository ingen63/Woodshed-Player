// #141 (#176): the MP3 encoder of the plugin against a stand-in for the IPC.
import { WpCode } from '@woodshed/audio-web';
import { describe, expect, it } from 'vitest';
import type { InvokeArgs, TauriIpc } from './ipc.ts';
import { MP3_KBPS, mp3Available, tauriMp3Encode } from './tauri-mp3.ts';

class FakeIpc implements TauriIpc {
  readonly calls: [string, InvokeArgs | undefined][] = [];
  progress: ((m: unknown) => void) | null = null;
  /** The answer of mp3_export: a value resolves, `reject` rejects with it, `hold` waits for `finish`. */
  reject: unknown = undefined;
  hold = false;
  finish: (() => void) | null = null;
  available: unknown = true;

  invoke(cmd: string, args?: InvokeArgs): Promise<unknown> {
    this.calls.push([cmd, args]);
    if (cmd === 'mp3_available') {
      return this.available instanceof Error ? Promise.reject(this.available) : Promise.resolve(this.available);
    }
    if (cmd === 'mp3_cancel') return Promise.reject(new Error('ignored'));
    if (this.hold) {
      return new Promise((resolve, reject) => {
        this.finish = () => (this.reject === undefined ? resolve(null) : reject(this.reject));
      });
    }
    return this.reject === undefined ? Promise.resolve(null) : Promise.reject(this.reject);
  }

  channel(onMessage: (m: unknown) => void): unknown {
    this.progress = onMessage;
    return { channel: true };
  }
}

const never = new Promise<void>(() => undefined);
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('#141 the MP3 encoder of the desktop app', () => {
  it('encodes with 192 kbit/s; progress comes over the channel; done is ok', async () => {
    const ipc = new FakeIpc();
    ipc.hold = true;
    const steps: number[] = [];
    const running = tauriMp3Encode(ipc)('/lib/a.wav', '/out/a.mp3.part', {
      cancel: never,
      onProgress: (f) => steps.push(f),
    });
    expect(ipc.calls).toEqual([
      ['mp3_export', { input: '/lib/a.wav', output: '/out/a.mp3.part', kbps: 192, onProgress: { channel: true } }],
    ]);
    expect(MP3_KBPS).toBe(192);
    ipc.progress?.(0.25);
    ipc.progress?.('x');
    ipc.progress?.(1);
    ipc.finish?.();
    expect(await running).toBe(WpCode.ok);
    expect(steps).toEqual([0.25, 1]);
  });

  it('a code of the core comes back; any other failure is an invalid argument', async () => {
    const ipc = new FakeIpc();
    ipc.reject = WpCode.encoderUnavailable;
    expect(await tauriMp3Encode(ipc)('a', 'b', { cancel: never, onProgress: () => undefined })).toBe(
      WpCode.encoderUnavailable,
    );
    ipc.reject = 'refused';
    expect(await tauriMp3Encode(ipc)('a', 'b', { cancel: never, onProgress: () => undefined })).toBe(
      WpCode.invalidArgument,
    );
    ipc.reject = '-3';
    expect(await tauriMp3Encode(ipc)('a', 'b', { cancel: never, onProgress: () => undefined })).toBe(
      WpCode.invalidArgument,
    );
    ipc.reject = 0;
    expect(await tauriMp3Encode(ipc)('a', 'b', { cancel: never, onProgress: () => undefined })).toBe(
      WpCode.invalidArgument,
    );
    ipc.reject = 3;
    expect(await tauriMp3Encode(ipc)('a', 'b', { cancel: never, onProgress: () => undefined })).toBe(
      WpCode.invalidArgument,
    );
  });

  it('#141/AK12 cancel asks the plugin to stop; the core answers «cancelled»', async () => {
    const ipc = new FakeIpc();
    ipc.hold = true;
    ipc.reject = WpCode.cancelled;
    let cancelNow: () => void = () => undefined;
    const cancel = new Promise<void>((r) => (cancelNow = r));
    const running = tauriMp3Encode(ipc)('a', 'b', { cancel, onProgress: () => undefined });
    cancelNow();
    await tick();
    expect(ipc.calls.map((c) => c[0])).toEqual(['mp3_export', 'mp3_cancel']);
    ipc.finish?.();
    expect(await running).toBe(WpCode.cancelled);
  });

  it('a cancel after the end asks nothing', async () => {
    const ipc = new FakeIpc();
    let cancelNow: () => void = () => undefined;
    const cancel = new Promise<void>((r) => (cancelNow = r));
    expect(await tauriMp3Encode(ipc)('a', 'b', { cancel, onProgress: () => undefined })).toBe(WpCode.ok);
    cancelNow();
    await tick();
    expect(ipc.calls.map((c) => c[0])).toEqual(['mp3_export']);
  });

  it('#141/AK16 the encoder is there only with LAME', async () => {
    const ipc = new FakeIpc();
    expect(await mp3Available(ipc)).toBe(true);
    ipc.available = false;
    expect(await mp3Available(ipc)).toBe(false);
    ipc.available = 'yes';
    expect(await mp3Available(ipc)).toBe(false);
    ipc.available = new Error('no plugin');
    expect(await mp3Available(ipc)).toBe(false);
    expect(ipc.calls.map((c) => c[0])).toEqual(['mp3_available', 'mp3_available', 'mp3_available', 'mp3_available']);
  });
});
