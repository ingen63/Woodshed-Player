// #4, #113, #140, #147, #157 (#176): the fake recorder of the tests, as FakeRecorder of app/test/fakes.dart. Its files
// are import sources of the test app (`sources`), so the library takes them like recorded files.
import type { Translator } from '@woodshed/i18n';
import { translator } from '@woodshed/i18n';
import type { PeriodicTimer } from '../../domain/index.ts';
import { FakeTimer } from '../../domain/testing/fakes.ts';
import type { RecordingInterruption, RecSource } from '../recording-port.ts';
import {
  type ArmedStart,
  type RecGate,
  type Recorder,
  type RecorderError,
  RecordingController,
  type RecordingControllerOptions,
} from '../recording-controller.ts';
import { loadedApp, sources, type TestApp } from './test-app.ts';

export const de: Translator = translator('de');
export const en: Translator = translator('en');

export class FakeRecorder implements Recorder {
  path: string | null = null;
  source: RecSource | null = null;
  /** Sources this fake platform records (#113); both, as on macOS 14.2+. */
  sources = new Set<RecSource>(['system', 'microphone']);
  recording = false;
  failWith: RecorderError | null = null;
  /** Number of starts. */
  starts = 0;
  /** #140: settings of the last armed start, null after a start without arming. */
  arming: { thresholdDb: number; silenceSeconds: number } | null = null;
  /** #147: tail of the last armed start; null: the core's default. */
  tailSeconds: number | null = null;
  seconds = 0;
  level = 0;
  onlySilence = false;
  gate: RecGate = 'off';
  keptSeconds = 0;
  /** #157: set by the test to end the recording as the browser would. */
  interruption: RecordingInterruption | null = null;
  /** Paths deleted, in order. */
  readonly deleted: string[] = [];

  sourceAvailable(source: RecSource): boolean {
    return this.sources.has(source);
  }

  start(path: string, source: RecSource): Promise<RecorderError | null> {
    const e = this.failWith;
    if (e !== null) return Promise.resolve(e);
    this.path = path;
    this.source = source;
    // #140: each take its own content, so a second take is a new title and not a duplicate
    const n = this.starts++;
    sources.set(path, new TextEncoder().encode(n === 0 ? 'recorded audio' : `recorded audio ${String(n)}`));
    this.recording = true;
    this.interruption = null;
    this.arming = null;
    this.gate = 'off';
    return Promise.resolve(null);
  }

  async startArmed(path: string, source: RecSource, a: ArmedStart): Promise<RecorderError | null> {
    const e = await this.start(path, source);
    if (e !== null) return e;
    this.arming = { thresholdDb: a.thresholdDb, silenceSeconds: a.silenceSeconds };
    this.tailSeconds = a.tailSeconds;
    this.gate = 'armed';
    return null;
  }

  stop(): Promise<void> {
    this.recording = false;
    return Promise.resolve();
  }

  get isRecording(): boolean {
    return this.recording;
  }

  exists(path: string): Promise<boolean> {
    return Promise.resolve(sources.has(path));
  }

  delete(path: string): Promise<void> {
    this.deleted.push(path);
    sources.delete(path);
    return Promise.resolve();
  }
}

/** Paths of recordings among the import sources. */
export function recordedFiles(dir = 'rec'): string[] {
  return [...sources.keys()].filter((p) => p.startsWith(`${dir}/`));
}

/** The test app with a recorder, its controller and the timers of the controller. */
export interface RecordingTest {
  readonly app: TestApp;
  readonly rec: FakeRecorder;
  readonly recording: RecordingController;
  readonly timers: FakeTimer[];
  /** Fires the timers of the recording once. */
  tick(): void;
  /** Lets the timers of the recording and of the player run, finishing loads, until `done` holds. */
  until(done: () => boolean, what: string): Promise<void>;
}

/** A loaded test app whose recordings go to «rec»; the clock stands at `now`. */
export async function recordingTest(
  o: {
    rec?: FakeRecorder;
    now?: () => Date;
    options?: Partial<RecordingControllerOptions>;
    /** The length the library finds in a recording (default as loadedApp). */
    duration?: number;
  } = {},
): Promise<RecordingTest> {
  sources.clear();
  const app = await loadedApp(o.duration === undefined ? {} : { duration: o.duration });
  app.files.recordings = 'rec';
  const rec = o.rec ?? new FakeRecorder();
  const timers: FakeTimer[] = [];
  const recording = new RecordingController({
    app: app.controller,
    recorder: rec,
    now: o.now ?? (() => new Date(2026, 10, 19, 14, 5, 9)),
    timerFactory: (interval, onTick) => {
      const t = new FakeTimer(interval, onTick as (timer: PeriodicTimer) => void);
      timers.push(t);
      return t;
    },
    log: () => undefined,
    ...o.options,
  });
  const tick = () => {
    for (const t of timers.filter((x) => x.active)) t.onTick(t);
  };
  const until = async (done: () => boolean, what: string) => {
    const start = Date.now();
    while (!done()) {
      if (Date.now() - start > 5000) throw new Error(`hang: «${what}» not reached`);
      tick();
      app.finishLoads();
      await new Promise((r) => setTimeout(r, 1));
    }
  };
  return { app, rec, recording, timers, tick, until };
}
