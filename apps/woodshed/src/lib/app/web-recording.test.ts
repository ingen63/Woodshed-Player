// #157, #158 (#176): recording in the browser (BrowserRecorder around WebRecorder) with a stand-in for the microphone,
// the worker and the OPFS folder: the logic of app/lib/app/recorder_web.dart that app/test/web/web_recorder_test.dart
// checks in Chrome (the audio itself: packages/audio-web, make test-web).
import { type RecordingStatus, type TakeOptions, type TakeResult, WpCode, WpRecCode } from '@woodshed/audio-web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PracticeRecording } from './practice-recording.ts';
import { RecordingController } from './recording-controller.ts';
import { de } from './testing/recording-fakes.ts';
import { loadedApp, settle } from './testing/test-app.ts';
import { BrowserRecorder, createWebRecording, type MicRecorder, type RecordingHooks } from './web-recording.ts';

/** The microphone and the worker: takes as asked, answers as the test says. */
class FakeMic implements MicRecorder {
  readonly listeners = new Set<(s: RecordingStatus) => void>();
  problem: 'denied' | 'no-input' | null = null;
  microphoneOpen = false;
  deny = false;
  acquired = 0;
  released = 0;
  readonly starts: TakeOptions[] = [];
  stops = 0;
  startCode: number = WpCode.ok;
  result: TakeResult = { code: WpCode.ok, size: 10, seconds: 1, keptSeconds: 1 };
  /** The worker answers the start only when the test lets it. */
  holdStart = false;
  #pending: (() => void)[] = [];

  onStatus(listener: (s: RecordingStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  status(s: Partial<RecordingStatus> & { name: string }): void {
    const full: RecordingStatus = { gate: 0, seconds: 0, keptSeconds: 0, level: 0, silent: false, ...s };
    for (const l of this.listeners) l(full);
  }
  acquire(): Promise<boolean> {
    this.acquired++;
    if (this.deny) {
      this.problem = 'denied';
      return Promise.resolve(false);
    }
    this.microphoneOpen = true;
    return Promise.resolve(true);
  }
  release(): void {
    this.released++;
    this.microphoneOpen = false;
  }
  start(options: TakeOptions): Promise<number> {
    this.starts.push(options);
    const code = this.startCode;
    if (!this.holdStart) return Promise.resolve(code);
    return new Promise((resolve) => this.#pending.push(() => resolve(code)));
  }
  answerStarts(): void {
    for (const p of this.#pending.splice(0)) p();
  }
  /** The worker finishes the file only when the test lets it. */
  holdStop = false;
  #stopping: (() => void)[] = [];
  stop(): Promise<TakeResult> {
    this.stops++;
    if (!this.holdStop) return Promise.resolve(this.result);
    return new Promise((resolve) => this.#stopping.push(() => resolve(this.result)));
  }
  answerStops(): void {
    for (const p of this.#stopping.splice(0)) p();
  }
}

/** The OPFS folder of the takes. */
class FakeFolder {
  readonly files = new Map<string, Uint8Array>();
  readonly deleted: string[] = [];
  failRead = false;
  failDelete = false;
  read(name: string): Promise<Uint8Array | null> {
    if (this.failRead) return Promise.reject(new Error('unreadable'));
    return Promise.resolve(this.files.get(name) ?? null);
  }
  delete(name: string): Promise<void> {
    this.deleted.push(name);
    if (this.failDelete) return Promise.reject(new Error('gone'));
    this.files.delete(name);
    return Promise.resolve();
  }
}

let mic: FakeMic;
let folder: FakeFolder;
let rec: BrowserRecorder;
let clock: number;

beforeEach(() => {
  mic = new FakeMic();
  folder = new FakeFolder();
  clock = 1000;
  rec = new BrowserRecorder(mic, folder, { releaseAfterMs: 100, now: () => clock });
});

afterEach(() => {
  vi.useRealTimers();
});

const armed = { thresholdDb: -30, silenceSeconds: 5, tailSeconds: 1 };

describe('#157/AK1 the browser records the microphone', () => {
  it('only the microphone is a source', () => {
    expect(rec.sourceAvailable('microphone')).toBe(true);
    expect(rec.sourceAvailable('system')).toBe(false);
  });

  it('without an open microphone nothing starts', async () => {
    expect(await rec.start('recordings/a.flac')).toEqual({
      code: WpRecCode.noInput,
      osStatus: 0,
      message: 'No microphone or it could not be opened',
    });
    expect(rec.isRecording).toBe(false);
    expect(mic.starts).toEqual([]);
    expect(await rec.exists('recordings/a.flac')).toBe(false);
  });

  it('#157/AK6 a refused permission: false, the problem of the microphone', async () => {
    mic.deny = true;
    expect(await rec.acquire()).toBe(false);
    expect(rec.problem).toBe('denied');
    expect(rec.microphoneOpen).toBe(false);
  });
});

describe('#157/AK2 #157/AK3 a take', () => {
  it('a name of its own per take; the state of the worker counts only for it', async () => {
    expect(await rec.acquire()).toBe(true);
    expect(rec.microphoneOpen).toBe(true);
    expect(await rec.start('recordings/a.flac')).toBeNull();
    expect(mic.starts).toStrictEqual([{ name: 'take-1000-1.flac' }]);
    expect([rec.isRecording, rec.gate, rec.seconds, rec.keptSeconds, rec.level, rec.onlySilence]).toEqual([
      true,
      'off',
      0,
      0,
      0,
      true,
    ]);
    mic.status({ name: 'other.flac', seconds: 9 });
    expect(rec.seconds).toBe(0);
    mic.status({ name: 'take-1000-1.flac', seconds: 2, keptSeconds: 1.5, level: 0.5, gate: 2, silent: false });
    mic.status({ name: 'take-1000-1.flac', seconds: 2.1, keptSeconds: 1.6, level: 0.3, gate: 2, silent: false });
    expect([rec.seconds, rec.keptSeconds, rec.gate, rec.onlySilence]).toEqual([2.1, 1.6, 'recording', false]);
    // the peak since the last query
    expect(rec.level).toBe(0.5);
    expect(rec.level).toBe(0);
    expect(rec.interruption).toBeNull();
    await rec.stop();
    expect(rec.isRecording).toBe(false);
    expect(rec.gate).toBe('off');
    clock = 2000;
    expect(await rec.start('recordings/b.flac')).toBeNull();
    expect(mic.starts.at(-1)?.name).toBe('take-2000-2.flac');
  });

  it('#157/AK4 armed: the gate, threshold, pause and tail (the default tail of the core without one)', async () => {
    await rec.acquire();
    expect(await rec.startArmed('recordings/a.flac', 'microphone', armed)).toBeNull();
    expect(rec.gate).toBe('armed');
    expect(mic.starts.at(-1)).toStrictEqual({ name: 'take-1000-1.flac', armed });
    await rec.stop();
    expect(await rec.startArmed('recordings/b.flac', 'microphone', { ...armed, tailSeconds: null })).toBeNull();
    expect(mic.starts.at(-1)?.armed).toEqual({ ...armed, tailSeconds: 2 });
  });

  it('#157/AK8 the storage limit of the tests goes to the worker', async () => {
    const limited = new BrowserRecorder(mic, folder, { storageLimit: 6000 });
    await limited.acquire();
    await limited.start('recordings/a.flac');
    expect(mic.starts.at(-1)?.storageLimit).toBe(6000);
    expect(mic.starts.at(-1)?.name).toMatch(/^take-\d+-1\.flac$/);
  });

  it('a start the worker refuses ends the take as failed', async () => {
    await rec.acquire();
    mic.startCode = WpRecCode.file;
    await rec.start('recordings/a.flac');
    await settle();
    expect(rec.interruption).toBe('failed');
  });

  it('a refusal of an older take does not count for the next one', async () => {
    await rec.acquire();
    mic.holdStart = true;
    mic.startCode = WpRecCode.file;
    await rec.start('recordings/a.flac');
    await rec.stop();
    mic.startCode = WpCode.ok;
    await rec.start('recordings/b.flac');
    mic.answerStarts();
    await settle();
    expect(rec.interruption).toBeNull();
  });

  it('#157/AK7 #157/AK8 why the worker ended the take; nothing while none runs', async () => {
    await rec.acquire();
    await rec.start('recordings/a.flac');
    for (const [interrupted, reason] of [
      ['storage', 'storageFull'],
      ['error', 'failed'],
      ['background', 'background'],
      ['other', null],
    ] as const) {
      mic.status({ name: 'take-1000-1.flac', interrupted });
      expect(rec.interruption).toBe(reason);
    }
    // a status without a reason keeps the last one
    mic.status({ name: 'take-1000-1.flac', interrupted: 'storage' });
    mic.status({ name: 'take-1000-1.flac' });
    expect(rec.interruption).toBe('storageFull');
    await rec.stop();
    expect(rec.interruption).toBeNull();
  });

  it('stopping twice stops the worker once', async () => {
    await rec.acquire();
    await rec.start('recordings/a.flac');
    await rec.stop();
    await rec.stop();
    await rec.take('recordings/a.flac');
    expect(mic.stops).toBe(1);
  });
});

describe('#157/AK9 the microphone is open only while recording', () => {
  it('closes after the stop unless the next take starts', async () => {
    vi.useFakeTimers();
    await rec.acquire();
    await rec.start('recordings/a.flac');
    await rec.stop();
    vi.advanceTimersByTime(99);
    expect(mic.released).toBe(0);
    vi.advanceTimersByTime(1);
    expect(mic.released).toBe(1);
    expect(rec.microphoneOpen).toBe(false);
    // the next take of «Armed» in time keeps it open
    await rec.acquire();
    await rec.start('recordings/b.flac');
    await rec.stop();
    vi.advanceTimersByTime(50);
    await rec.start('recordings/c.flac');
    vi.advanceTimersByTime(200);
    expect(mic.released).toBe(1);
    // as does a new acquire
    await rec.stop();
    await rec.acquire();
    vi.advanceTimersByTime(200);
    expect(mic.released).toBe(1);
  });

  it('closes 1.5 s after the stop by default', async () => {
    vi.useFakeTimers();
    const r = new BrowserRecorder(mic, folder);
    await r.acquire();
    await r.start('recordings/a.flac');
    await r.stop();
    vi.advanceTimersByTime(1499);
    expect(mic.released).toBe(0);
    vi.advanceTimersByTime(1);
    expect(mic.released).toBe(1);
  });

  it('#157/AK7 hidden while recording: the take ends as «background»; idle: the microphone closes', async () => {
    await rec.acquire();
    rec.pageHidden();
    expect(mic.released).toBe(1);
    await rec.acquire();
    await rec.start('recordings/a.flac');
    rec.pageHidden();
    expect(rec.interruption).toBe('background');
    expect(mic.released).toBe(1);
    // a reason there is stays
    mic.status({ name: 'take-1000-2.flac', interrupted: 'storage' });
    await rec.start('recordings/b.flac');
    mic.status({ name: 'take-1000-2.flac', interrupted: 'storage' });
    rec.pageHidden();
    expect(rec.interruption).toBe('storageFull');
  });

  it('#157/AK7 hidden after the stop: closed at once, the timer closes nothing more', async () => {
    vi.useFakeTimers();
    await rec.acquire();
    await rec.start('recordings/a.flac');
    await rec.stop();
    rec.pageHidden();
    expect(mic.released).toBe(1);
    vi.advanceTimersByTime(500);
    expect(mic.released).toBe(1);
  });

  it('releasing without a timer only closes', () => {
    rec.releaseMicrophone();
    expect(mic.released).toBe(1);
  });
});

describe('#157/AK3 the files of the takes', () => {
  it('the library takes the finished file over; it is removed from the folder', async () => {
    await rec.acquire();
    mic.holdStart = true;
    await rec.start('recordings/a.flac');
    expect(await rec.exists('recordings/a.flac')).toBe(true);
    await rec.stop();
    folder.files.set('take-1000-1.flac', new Uint8Array([1, 2]));
    let taken: Uint8Array | null | undefined;
    void rec.take('recordings/a.flac').then((b) => (taken = b));
    await settle();
    expect(taken).toBeUndefined(); // waits for the worker
    mic.answerStarts();
    await settle();
    expect(taken).toEqual(new Uint8Array([1, 2]));
    expect(folder.files.has('take-1000-1.flac')).toBe(false);
    expect(await rec.exists('recordings/a.flac')).toBe(false);
    expect(await rec.take('recordings/a.flac')).toBeNull();
  });

  it('the file is taken over only once the worker has finished it', async () => {
    await rec.acquire();
    await rec.start('recordings/a.flac');
    mic.holdStop = true;
    await rec.stop();
    folder.files.set('take-1000-1.flac', new Uint8Array([5]));
    let taken: Uint8Array | null | undefined;
    void rec.take('recordings/a.flac').then((b) => (taken = b));
    await settle();
    expect(mic.stops).toBe(1);
    expect(taken).toBeUndefined();
    mic.answerStops();
    await settle();
    expect(taken).toEqual(new Uint8Array([5]));
  });

  it('an unreadable file gives nothing', async () => {
    await rec.acquire();
    await rec.start('recordings/a.flac');
    await rec.stop();
    folder.failRead = true;
    expect(await rec.take('recordings/a.flac')).toBeNull();
    expect(await rec.exists('recordings/a.flac')).toBe(false);
  });

  it('a file already gone from the folder is fine', async () => {
    await rec.acquire();
    await rec.start('recordings/a.flac');
    await rec.stop();
    folder.failDelete = true;
    folder.files.set('take-1000-1.flac', new Uint8Array([3]));
    expect(await rec.take('recordings/a.flac')).toEqual(new Uint8Array([3]));
  });

  it('#140/AK14 a cancelled take is deleted once the worker finished it', async () => {
    await rec.acquire();
    mic.holdStart = true;
    await rec.startArmed('recordings/a.flac', 'microphone', armed);
    await rec.stop();
    let deleted = false;
    void rec.delete('recordings/a.flac').then(() => (deleted = true));
    expect(await rec.exists('recordings/a.flac')).toBe(false);
    await settle();
    expect(deleted).toBe(false);
    expect(folder.deleted).toEqual([]);
    mic.answerStarts();
    await settle();
    expect(folder.deleted).toEqual(['take-1000-1.flac']);
    expect(await rec.take('recordings/a.flac')).toBeNull();
    // unknown or gone already: nothing
    await rec.delete('recordings/a.flac');
    folder.failDelete = true;
    await rec.acquire();
    mic.holdStart = false;
    await rec.start('recordings/b.flac');
    await rec.stop();
    await rec.delete('recordings/b.flac');
    expect(folder.deleted).toEqual(['take-1000-1.flac', 'take-1000-2.flac']);
  });
});

describe('#157 createWebRecording', () => {
  const hooks = (): RecordingHooks => ({ microphone: null, recording: null });

  it('#157/AK1 without a recorder of the browser no recording', async () => {
    const app = await loadedApp();
    const h = hooks();
    const hidden = vi.fn();
    expect(createWebRecording({ app: app.controller, mic: null, folder, hooks: h, onPageHidden: hidden })).toEqual({
      recording: null,
      practiceRecording: null,
    });
    expect(h.microphone).toBeNull();
    expect(hidden).not.toHaveBeenCalled();
  });

  it('#157 the record button, «Armed» and the hooks of the platform', async () => {
    const app = await loadedApp();
    const h = hooks();
    let hide: () => void = () => undefined;
    const r = createWebRecording({
      app: app.controller,
      mic,
      folder,
      hooks: h,
      onPageHidden: (handler) => (hide = handler),
      recorder: { now: () => 7 },
      options: { log: () => undefined, now: () => new Date(2026, 10, 19, 14, 5, 9) },
    });
    expect(r.recording).toBeInstanceOf(RecordingController);
    expect(r.practiceRecording).toBeInstanceOf(PracticeRecording);
    expect(r.recording?.sources).toEqual(['microphone']);
    expect(await h.microphone?.()).toBe(true);
    expect(mic.acquired).toBe(1);
    app.files.recordings = 'recordings';
    expect(await r.recording?.start(de, { select: false })).toBeNull();
    expect(mic.starts.at(-1)?.name).toBe('take-7-1.flac');
    const path = 'recordings/Aufnahme 2026-11-19 14.05.09.flac';
    expect(await r.recording?.recorder.exists(path)).toBe(true);
    // #157/AK7: the page goes to the background
    hide();
    expect(r.recording?.recorder.interruption).toBe('background');
    folder.files.set('take-7-1.flac', new Uint8Array([9]));
    await r.recording?.recorder.stop();
    expect(await h.recording?.(path)).toEqual(new Uint8Array([9]));
    expect(folder.files.size).toBe(0);
  });
});
