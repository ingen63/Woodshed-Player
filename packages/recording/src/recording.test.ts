// #202: the recordings without Woodshed Player's app: a host of its own takes the recordings and holds the settings.
// The behaviour in the app is tested there (apps/woodshed/src/lib/app/*recording*.test.ts) through its adapter.
import type { PeriodicTimer } from '@woodshed/storage';
import { describe, expect, it } from 'vitest';
import { fileStamp, type AddRecording, type PracticeHost, type RecordingHost, type RecordingTexts } from './host.ts';
import { PracticeRecording, practiceTailSeconds } from './practice-recording.ts';
import type { ArmedStart, RecGate, Recorder, RecorderError } from './recording-controller.ts';
import { RecordingController } from './recording-controller.ts';
import type { RecSource } from './recording-port.ts';
import { recordingFactory, recordingsOf } from './recordings.ts';

const texts: RecordingTexts = { locale: 'en', t: (_key, { stamp }) => `Take ${stamp}` };

class Timer implements PeriodicTimer {
  active = true;
  constructor(readonly onTick: (t: PeriodicTimer) => void) {}
  cancel(): void {
    this.active = false;
  }
}

class Rec implements Recorder {
  files = new Set<string>();
  sources = new Set<RecSource>(['microphone']);
  armed: ArmedStart | null = null;
  isRecording = false;
  seconds = 0;
  keptSeconds = 0;
  gate: RecGate = 'off';
  level = 0;
  onlySilence = false;
  interruption = null;
  sourceAvailable(s: RecSource): boolean {
    return this.sources.has(s);
  }
  start(path: string): Promise<RecorderError | null> {
    this.files.add(path);
    this.isRecording = true;
    return Promise.resolve(null);
  }
  startArmed(path: string, _s: RecSource, a: ArmedStart): Promise<RecorderError | null> {
    this.armed = a;
    this.gate = 'armed';
    return this.start(path);
  }
  stop(): Promise<void> {
    this.isRecording = false;
    return Promise.resolve();
  }
  exists(path: string): Promise<boolean> {
    return Promise.resolve(this.files.has(path));
  }
  delete(path: string): Promise<void> {
    this.files.delete(path);
    return Promise.resolve();
  }
}

interface Taken {
  readonly path: string;
  readonly o: AddRecording;
}

function host(): RecordingHost<{ duration: number; path: string }> & { taken: Taken[]; source: string | null } {
  const h = {
    taken: [] as Taken[],
    source: null as string | null,
    microphoneAccess: () => Promise.resolve(true),
    recordingsDir: () => Promise.resolve('dir'),
    get recordingSource() {
      return h.source;
    },
    setRecordingSource: (s: RecSource) => (h.source = s),
    addRecording: (path: string, o: AddRecording) => {
      h.taken.push({ path, o });
      return Promise.resolve({ duration: 7, path });
    },
  };
  return h;
}

function practice(title: string | null): PracticeHost {
  return {
    armThresholdDb: null,
    armSilenceSeconds: null,
    armKeepsOn: false,
    setArmKeepsOn: () => undefined,
    setArmSettings: () => undefined,
    takeTitle: () => title,
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('#202 the package without the app', () => {
  it('fileStamp without colons', () => {
    expect(fileStamp(new Date(2026, 0, 2, 3, 4, 5))).toBe('2026-01-02 03.04.05');
    expect(fileStamp(new Date(2026, 10, 16, 14, 5, 9))).toBe('2026-11-16 14.05.09');
  });

  it('a recording goes to the folder of the host and is handed to it once stopped', async () => {
    const h = host();
    const rec = new Rec();
    const timers: Timer[] = [];
    const c = new RecordingController({
      host: h,
      recorder: rec,
      now: () => new Date(2026, 11, 8, 9, 30, 0),
      timerFactory: (_ms, onTick) => {
        const t = new Timer(onTick);
        timers.push(t);
        return t;
      },
    });
    expect(c.source).toBe('microphone');
    c.choose('microphone');
    expect(h.source).toBe('microphone');
    expect(await c.start(texts, { title: 'Mine' })).toBeNull();
    expect([...rec.files]).toEqual(['dir/Take 2026-12-08 09.30.00.flac']);
    rec.seconds = 3;
    for (const t of timers) t.onTick(t);
    expect(c.seconds).toBe(3);
    await c.stop();
    const outcome = await c.done;
    expect(outcome).toEqual({
      kind: 'saved',
      track: { duration: 7, path: 'dir/Take 2026-12-08 09.30.00.flac' },
      seconds: 7,
    });
    expect(h.taken[0]?.o.title).toBe('Mine');
  });

  it('«Armed» arms the microphone with the tail of 1 s; the take is named after the title of the host', async () => {
    const h = host();
    const rec = new Rec();
    const make = recordingFactory(h, practice('Test Song A'), { now: () => new Date(2026, 11, 8, 9, 30, 0) });
    const r = recordingsOf(make, rec);
    const p = r.practiceRecording as PracticeRecording;
    expect(await p.turnOn(texts)).toBeNull();
    expect(rec.armed?.tailSeconds).toBe(practiceTailSeconds);
    rec.gate = 'recording';
    rec.keptSeconds = 1;
    await p.turnOff();
    await settle();
    expect(h.taken[0]?.o).toMatchObject({ title: 'Test Song A 09:29:59', select: false });
  });

  it('without a microphone no «Armed»; without any source nothing', () => {
    const rec = new Rec();
    rec.sources = new Set(['system']);
    expect(recordingsOf(recordingFactory(host(), practice(null)), rec).practiceRecording).toBeNull();
    rec.sources = new Set();
    expect(recordingsOf(recordingFactory(host(), practice(null)), rec)).toEqual({
      recording: null,
      practiceRecording: null,
    });
  });
});
