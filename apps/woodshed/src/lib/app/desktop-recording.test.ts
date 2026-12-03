// #4, #113, #140, #147, #162 (#176): the recorder of the desktop app (DesktopRecorder over TauriRecorder) against a
// stand-in for the IPC of the plugin, and the recordings the boot code gets.
import { WpCode, WpRecCode, WpRecGate } from '@woodshed/audio-web';
import {
  TauriAudioCore,
  TauriRecorder,
  type CoreState,
  type InvokeArgs,
  type RecState,
  type TauriIpc,
} from '@woodshed/tauri-audio';
import { describe, expect, it } from 'vitest';
import { createDesktopRecording, DesktopRecorder, type RecordingStore, storeName } from './desktop-recording.ts';
import { PracticeRecording } from './practice-recording.ts';
import { RecordingController } from './recording-controller.ts';
import { recordingsOf } from './recordings.ts';
import { de, FakeRecorder } from './testing/recording-fakes.ts';
import { loadedApp, sources } from './testing/test-app.ts';

class FakeIpc implements TauriIpc {
  readonly calls: { cmd: string; args: InvokeArgs | undefined }[] = [];
  onState: ((m: unknown) => void) | null = null;
  available = new Set([0, 1]);
  refuse: number | null = null;

  invoke(cmd: string, args?: InvokeArgs): Promise<unknown> {
    this.calls.push({ cmd, args });
    if (cmd === 'rec_source_available') return Promise.resolve(this.available.has((args as { source: number }).source));
    if (cmd.startsWith('rec_start') && this.refuse !== null) return Promise.reject(this.refuse);
    if (cmd === 'rec_os_status') return Promise.resolve(0);
    if (cmd === 'rec_error') return Promise.resolve('log text');
    return Promise.resolve(undefined);
  }

  channel(onMessage: (m: unknown) => void): unknown {
    this.onState = onMessage;
    return {};
  }

  push(recording: Partial<RecState> | null): void {
    const idle: CoreState = {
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
    const take: RecState = { seconds: 0, keptSeconds: 0, level: 0, gate: 0, onlySilence: false };
    this.onState?.({ ...idle, recording: recording === null ? null : { ...take, ...recording } });
  }
}

/** The library folder `base` with the names in `files`. */
class FakeStore implements RecordingStore {
  readonly files = new Set<string>();
  readonly deleted: string[] = [];
  constructor(readonly base: string) {}
  locate(name: string): string {
    return `${this.base}${name}`;
  }
  exists(name: string): Promise<boolean> {
    return Promise.resolve(this.files.has(name));
  }
  delete(name: string): Promise<void> {
    this.deleted.push(name);
    this.files.delete(name);
    return Promise.resolve();
  }
}

async function desktop(o: { available?: number[]; base?: string } = {}) {
  const ipc = new FakeIpc();
  if (o.available !== undefined) ipc.available = new Set(o.available);
  const core = await TauriAudioCore.create(ipc);
  const store = new FakeStore(o.base ?? '/support/WoodshedPlayer/');
  const app = await loadedApp();
  app.files.recordings = '/support/Recordings';
  const r = await createDesktopRecording({ app: app.controller, ipc, core, store, options: { log: () => undefined } });
  return { ipc, store, app, ...r };
}

describe('#162 storeName', () => {
  it('a path in the library folder is its name there, also with the separators of Windows', () => {
    const mac = new FakeStore('/a/lib/');
    expect(storeName(mac, '/a/lib/Recordings/x.flac')).toBe('Recordings/x.flac');
    expect(storeName(mac, '/a/Recordings/x.flac')).toBeNull();
    const win = new FakeStore('C:\\Users\\u\\WoodshedPlayer\\');
    expect(storeName(win, 'C:\\Users\\u\\WoodshedPlayer\\Recordings/Take 2.flac')).toBe('Recordings/Take 2.flac');
    expect(storeName(win, 'C:\\Users\\u\\WoodshedPlayer\\Recordings\\Take.flac')).toBe('Recordings/Take.flac');
    expect(storeName(win, 'D:\\WoodshedPlayer\\x.flac')).toBeNull();
  });
});

describe('#4 #113 DesktopRecorder', () => {
  it('#113/AK1 the sources the core records', async () => {
    const { recording, practiceRecording, ipc } = await desktop({ available: [1] });
    expect(ipc.calls.filter((c) => c.cmd === 'rec_source_available')).toHaveLength(2);
    expect(recording?.sources).toEqual(['microphone']);
    expect(practiceRecording).toBeInstanceOf(PracticeRecording);
  });

  it('#4/AK6 without any source no recording; #147 without a microphone no «Armed»', async () => {
    expect(await desktop({ available: [] })).toMatchObject({ recording: null, practiceRecording: null });
    const system = await desktop({ available: [0] });
    expect(system.recording).toBeInstanceOf(RecordingController);
    expect(system.recording?.sources).toEqual(['system']);
    expect(system.practiceRecording).toBeNull();
  });

  it('#4/AK1 #140 a take of the core: start, state of the ticker, armed, stop and the file', async () => {
    const { recording, ipc, app } = await desktop();
    const r = recording as RecordingController;
    const rec = r.recorder;
    expect(
      await r.start(de, { arming: { thresholdDb: -30, silenceSeconds: 5, tailSeconds: 1 }, select: false }),
    ).toBeNull();
    const path = '/support/Recordings/Aufnahme ';
    const start = ipc.calls.at(-1);
    expect(start?.cmd).toBe('rec_start_armed_tail');
    expect((start?.args as { path: string }).path.startsWith(path)).toBe(true);
    expect((start?.args as { armed: unknown }).armed).toEqual({
      source: 0,
      thresholdDb: -30,
      silenceSeconds: 5,
      tailSeconds: 1,
    });
    expect([rec.isRecording, rec.gate, rec.interruption]).toEqual([true, 'armed', null]);
    ipc.push({ seconds: 4, keptSeconds: 2, level: 0.4, gate: WpRecGate.recording, onlySilence: true });
    expect([rec.seconds, rec.keptSeconds, rec.level, rec.gate, rec.onlySilence]).toEqual([
      4,
      2,
      0.4,
      'recording',
      true,
    ]);
    const file = (start?.args as { path: string }).path;
    expect(await rec.exists(file)).toBe(true); // made by this recorder, outside the library folder
    expect(await rec.exists('/support/Recordings/other.flac')).toBe(false);
    sources.set(file, new TextEncoder().encode('take'));
    await r.stop();
    expect(ipc.calls.map((c) => c.cmd)).toContain('rec_stop');
    expect(rec.isRecording).toBe(false);
    expect(app.library.tracks).toHaveLength(1);
  });

  it('#113 a plain take of the microphone', async () => {
    const { recording, ipc } = await desktop();
    const r = recording as RecordingController;
    expect(await r.start(de, { source: 'microphone', select: false })).toBeNull();
    expect(ipc.calls.at(-1)?.cmd).toBe('rec_start_source');
    expect((ipc.calls.at(-1)?.args as { source: number }).source).toBe(1);
    expect(await r.recorder.exists((ipc.calls.at(-1)?.args as { path: string }).path)).toBe(true);
    expect(r.recorder.gate).toBe('off');
    await r.stop();
  });

  it('#140/AK14 cancelled while armed: the file outside the library folder is forgotten', async () => {
    const { recording, ipc, store } = await desktop();
    const r = recording as RecordingController;
    expect(await r.start(de, { arming: {} })).toBeNull();
    const file = (ipc.calls.at(-1)?.args as { path: string }).path;
    expect(ipc.calls.at(-1)?.cmd).toBe('rec_start_armed');
    expect(await r.recorder.exists(file)).toBe(true);
    await r.stop();
    expect(await r.done).toEqual({ kind: 'cancelled' });
    expect(await r.recorder.exists(file)).toBe(false);
    expect(store.deleted).toEqual([]);
  });

  it('#162 files in the library folder (Windows, Linux) go through its store', async () => {
    const store = new FakeStore('/data/WoodshedPlayer/');
    const ipc = new FakeIpc();
    const core = await TauriAudioCore.create(ipc);
    const rec = new DesktopRecorder(await TauriRecorder.create(ipc, core), store);
    const file = '/data/WoodshedPlayer/Recordings/Take.flac';
    expect(await rec.start(file, 'microphone')).toBeNull();
    expect(await rec.exists(file)).toBe(false); // the store has it not yet
    store.files.add('Recordings/Take.flac');
    expect(await rec.exists(file)).toBe(true);
    await rec.delete(file);
    expect(store.deleted).toEqual(['Recordings/Take.flac']);
    expect(await rec.exists(file)).toBe(false);
  });

  it('#147 recordings outside the library folder (macOS) go through the commands of the app', async () => {
    const store = new FakeStore('/data/WoodshedPlayer/');
    const ipc = new FakeIpc();
    const core = await TauriAudioCore.create(ipc);
    const there = new Set<string>();
    const removed: string[] = [];
    const outside = {
      exists: (p: string) => Promise.resolve(there.has(p)),
      delete: (p: string) => {
        removed.push(p);
        there.delete(p);
        return Promise.resolve();
      },
    };
    const rec = new DesktopRecorder(await TauriRecorder.create(ipc, core), store, outside);
    const file = '/data/Recordings/Take.flac';
    expect(await rec.start(file, 'microphone')).toBeNull();
    expect(await rec.exists(file)).toBe(false); // the core made no file yet
    there.add(file);
    expect(await rec.exists(file)).toBe(true);
    await rec.delete(file);
    expect(removed).toEqual([file]);
    expect(await rec.exists(file)).toBe(false);
    expect(store.deleted).toEqual([]);
    const made = await createDesktopRecording({ app: (await loadedApp()).controller, ipc, core, store, outside });
    expect(await made.recording?.recorder.exists(file)).toBe(false);
    there.add(file);
    expect(await made.recording?.recorder.exists(file)).toBe(true);
  });

  it('#162/AK3 the system refuses the microphone: the hint, the file is gone', async () => {
    const { recording, ipc } = await desktop();
    ipc.refuse = WpRecCode.accessDenied;
    const r = recording as RecordingController;
    expect(await r.start(de, { source: 'microphone' })).toEqual({ kind: 'microphoneDenied' });
    expect(r.microphoneDenied).toBe(true);
    ipc.refuse = WpRecCode.noInput;
    expect(await r.start(de, { source: 'microphone' })).toEqual({
      kind: 'failed',
      error: { code: WpRecCode.noInput, osStatus: 0, message: 'log text' },
    });
  });
});

describe('#147 recordingsOf', () => {
  it('passes the options to the controller', async () => {
    const app = await loadedApp();
    const timers: number[] = [];
    const r = recordingsOf(app.controller, new FakeRecorder(), {
      tickMs: 50,
      timerFactory: (ms) => {
        timers.push(ms);
        return { cancel: () => undefined };
      },
    });
    app.files.recordings = 'rec';
    expect(await r.recording?.start(de)).toBeNull();
    expect(timers).toEqual([50]);
    expect(r.practiceRecording?.recording).toBe(r.recording);
    expect(r.practiceRecording?.app).toBe(app.controller);
  });

  it('without options the controller has its defaults', async () => {
    const app = await loadedApp();
    const r = recordingsOf(app.controller, new FakeRecorder());
    expect(r.recording?.app).toBe(app.controller);
    expect(r.recording?.sources).toEqual(['system', 'microphone']);
  });
});
