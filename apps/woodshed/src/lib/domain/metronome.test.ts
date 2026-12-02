// Ported from app/test/metronome_test.dart (#3, #23): the metronome logic. The widget tests (panel, PracticeShortcuts,
// RepeatButton) follow with the UI (M8).
import type { MetronomeBackend } from '@woodshed/audio-web';
import { beforeEach, describe, expect, it } from 'vitest';
import { MetronomeController, type SettingsStore } from './metronome-controller.ts';
import { MetronomeSettings } from './metronome-settings.ts';
import { PracticeSession, type TitleTransport } from './practice-session.ts';
import { TapTempo } from './tap-tempo.ts';

/** Fake of the audio core: remembers the calls, ramps as the core does (switching on while stopped → start BPM). */
class FakeBackend implements MetronomeBackend {
  isRunning = false;
  #bpm = 120;
  meterValue = 4;
  subdivisionValue = 1;
  volumeValue = 0.7;
  rampOn = false;
  rampStart = 100;
  /** The last ramp: 'bars' or 'time' with values. */
  lastRamp: string | null = null;

  start(): void {
    this.isRunning = true;
    if (this.rampOn) this.#bpm = this.rampStart;
  }
  stop(): void {
    this.isRunning = false;
  }
  get running(): boolean {
    return this.isRunning;
  }
  get bpm(): number {
    return this.#bpm;
  }
  set bpm(v: number) {
    this.#bpm = MetronomeSettings.clampBpm(v);
  }
  setMeter(v: number): void {
    this.meterValue = v;
  }
  setSubdivision(v: number): void {
    this.subdivisionValue = v;
  }
  setVolume(v: number): void {
    this.volumeValue = v;
  }
  ramp(r: { enabled: boolean; start: number; target: number; step: number; everyBars: number }): void {
    if (r.enabled && !this.rampOn && !this.isRunning) this.#bpm = r.start;
    this.rampOn = r.enabled;
    this.rampStart = r.start;
    this.lastRamp = `bars ${r.start}-${r.target} +${r.step}/${r.everyBars}`;
  }
  timedRamp(r: { enabled: boolean; start: number; target: number; seconds: number }): void {
    if (r.enabled && !this.rampOn && !this.isRunning) this.#bpm = r.start;
    this.rampOn = r.enabled;
    this.rampStart = r.start;
    this.lastRamp = `time ${r.start}-${r.target} ${r.seconds}s`;
  }
}

class FakeTitle implements TitleTransport {
  isPlaying = false;
  play(): void {
    this.isPlaying = true;
  }
  pause(): void {
    this.isPlaying = false;
  }
}

class MemoryStore implements SettingsStore {
  saved: unknown = null;
  async load(): Promise<unknown> {
    return this.saved;
  }
  async save(json: object): Promise<void> {
    this.saved = json;
  }
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const S = (o: ConstructorParameters<typeof MetronomeSettings>[0] = {}) => new MetronomeSettings(o);

describe('MetronomeSettings', () => {
  it('#3/AK1 start values', () => {
    const s = S();
    expect([s.bpm, s.meter, s.subdivision, s.volume]).toEqual([120, 4, 1, 0.7]);
    expect([s.rampEnabled, s.rampStart, s.rampTarget, s.rampStep, s.rampEveryBars]).toEqual([false, 100, 150, 5, 4]);
  });

  it('#3/AK2 the tempo is clamped to 20–300', () => {
    expect(S().copyWith({ bpm: 5 }).bpm).toBe(20);
    expect(S().copyWith({ bpm: 999 }).bpm).toBe(300);
  });

  it('#3/AK13 ramp: start and target 20–300, steps, interval 1–20', () => {
    const base = S();
    // start and target are clamped like the tempo
    expect(base.copyWith({ rampStart: 5 }).rampStart).toBe(20);
    expect(base.copyWith({ rampTarget: 999 }).rampTarget).toBe(300);
    // only the steps +1/+2/+5/+10/+20 are allowed; other values keep the step before
    expect(MetronomeSettings.rampSteps).toEqual([1, 2, 5, 10, 20]);
    for (const st of MetronomeSettings.rampSteps) expect(base.copyWith({ rampStep: st }).rampStep).toBe(st);
    expect(base.copyWith({ rampStep: 3 }).rampStep).toBe(base.rampStep);
    // interval in bars: 1–20
    expect(base.copyWith({ rampEveryBars: 0 }).rampEveryBars).toBe(1);
    expect(base.copyWith({ rampEveryBars: 25 }).rampEveryBars).toBe(20);
    expect(base.copyWith({ rampEveryBars: 7 }).rampEveryBars).toBe(7);
  });

  it('#3/AK23 JSON there and back without the tempo, invalid values clamped', () => {
    const s = S({
      bpm: 87,
      meter: 6,
      subdivision: 3,
      volume: 0.4,
      rampEnabled: true,
      rampStart: 90,
      rampTarget: 60,
      rampStep: 10,
      rampEveryBars: 8,
    });
    expect('bpm' in s.toJson()).toBe(false); // the tempo is not stored
    expect(MetronomeSettings.fromJson(s.toJson()).equals(s.copyWith({ bpm: 120 }))).toBe(true);
    const odd = MetronomeSettings.fromJson({ bpm: 1000, meter: 5, subdivision: 9, volume: 3, rampStep: 7, x: 'y' });
    expect([odd.bpm, odd.meter, odd.subdivision, odd.volume, odd.rampStep]).toEqual([120, 4, 4, 1.0, 5]);
    expect(MetronomeSettings.fromJson('kaputt').equals(S())).toBe(true);
  });
});

describe('TapTempo', () => {
  let now: number;
  let tap: TapTempo;
  beforeEach(() => {
    now = new Date(2026, 0, 1).getTime();
    tap = new TapTempo({ clock: () => now });
  });

  it('#3/AK5 an interval of 500 ms gives 120 BPM, only from 2 taps', () => {
    expect(tap.tap()).toBeNull();
    now += 500;
    expect(tap.tap()).toBe(120);
  });

  it('the mean of the last up to 5 taps', () => {
    const gaps = [1000, 500, 500, 500, 500]; // the first interval drops out after 6 taps
    tap.tap();
    let bpm: number | null = null;
    for (const g of gaps) {
      now += g;
      bpm = tap.tap();
    }
    expect(bpm).toBe(120);
  });

  it('after a pause of more than 2 s the measurement starts anew', () => {
    tap.tap();
    now += 400;
    expect(tap.tap()).toBe(150);
    now += 2100;
    expect(tap.tap()).toBeNull();
    now += 600;
    expect(tap.tap()).toBe(100);
  });
});

describe('MetronomeController', () => {
  let backend: FakeBackend;
  let store: MemoryStore;
  let c: MetronomeController;
  beforeEach(() => {
    backend = new FakeBackend();
    store = new MemoryStore();
    c = new MetronomeController(backend, { store });
  });

  it('#3/AK23 settings but the tempo stay; after a restart 120 BPM and stopped', async () => {
    c.setBpm(90);
    c.setMeter(3);
    c.setSubdivision(2);
    c.setVolume(0.5);
    c.start();
    await tick();

    const backend2 = new FakeBackend();
    const c2 = new MetronomeController(backend2, { store });
    await c2.restore();
    expect([c2.settings.bpm, c2.settings.meter, c2.settings.subdivision, c2.settings.volume]).toEqual([120, 3, 2, 0.5]);
    expect([backend2.bpm, backend2.meterValue, backend2.subdivisionValue, backend2.volumeValue]).toEqual([
      120, 3, 2, 0.5,
    ]);
    expect(c2.running).toBe(false);
  });

  it('#3/AK3 tempo ±1 and clamped', () => {
    c.changeBpm(1);
    expect(c.settings.bpm).toBe(121);
    c.setBpm(299);
    c.changeBpm(10);
    expect(c.settings.bpm).toBe(300);
  });

  it('#3/AK14 switching the ramp on while stopped sets the start BPM, so does starting', () => {
    c.setRamp({ start: 110 });
    c.setRamp({ enabled: true });
    expect(c.settings.bpm).toBe(110);
    c.setBpm(130);
    c.start();
    expect(c.settings.bpm).toBe(110);
  });

  it('sync takes the tempo of the ramp from the core', () => {
    backend.bpm = 135;
    c.sync();
    expect(c.settings.bpm).toBe(135);
  });
});

describe('#23 automatic ramp by time', () => {
  let backend: FakeBackend;
  let store: MemoryStore;
  let c: MetronomeController;
  beforeEach(() => {
    backend = new FakeBackend();
    store = new MemoryStore();
    c = new MetronomeController(backend, { store });
  });

  it('#23/AK1, AK4 default «bars», duration 4 minutes, 1–60', () => {
    const s = S();
    expect(s.rampByTime).toBe(false);
    expect(s.rampMinutes).toBe(4);
    expect(s.copyWith({ rampMinutes: 0 }).rampMinutes).toBe(1);
    expect(s.copyWith({ rampMinutes: 61 }).rampMinutes).toBe(60);
    expect(s.copyWith({ rampMinutes: 17 }).rampMinutes).toBe(17);
  });

  it('#23/AK2 «bars» goes to the core as before', () => {
    c.setRamp({ enabled: true, start: 100, target: 150, step: 10, everyBars: 2 });
    expect(backend.lastRamp).toBe('bars 100-150 +10/2');
  });

  it('#23/AK4 «time» gives start, target and duration in seconds to the core', () => {
    c.setRamp({ byTime: true, start: 100, target: 110, minutes: 1 });
    expect(backend.lastRamp).toBe('time 100-110 60s');
    c.setRamp({ enabled: true });
    expect(c.settings.bpm).toBe(100); // switched on while stopped: start BPM
    c.setRamp({ minutes: 99 });
    expect(backend.lastRamp).toBe('time 100-110 3600s');
    c.setRamp({ byTime: false });
    expect(backend.lastRamp).toMatch(/^bars 100-110/);
  });

  it('#23/AK10 mode and duration stay after a restart', async () => {
    c.setRamp({ enabled: true, byTime: true, minutes: 12, start: 80, target: 95 });
    await tick();
    const backend2 = new FakeBackend();
    const c2 = new MetronomeController(backend2, { store });
    await c2.restore();
    expect(c2.settings.rampByTime).toBe(true);
    expect(c2.settings.rampMinutes).toBe(12);
    expect(backend2.lastRamp).toBe('time 80-95 720s');
    expect(c2.running).toBe(false);
    // older stored settings without the new fields: defaults
    const old = MetronomeSettings.fromJson({ rampEnabled: true });
    expect([old.rampByTime, old.rampMinutes]).toEqual([false, 4]);
  });
});

describe('#3/AK20 track and metronome never at the same time', () => {
  let backend: FakeBackend;
  let title: FakeTitle;
  let c: MetronomeController;
  let session: PracticeSession;
  beforeEach(() => {
    backend = new FakeBackend();
    title = new FakeTitle();
    c = new MetronomeController(backend);
    session = new PracticeSession(title, c);
  });

  it('starting the metronome pauses the track', () => {
    session.playTitle();
    c.start();
    expect(title.isPlaying).toBe(false);
    expect(c.running).toBe(true);
  });

  it('starting the track stops the metronome', () => {
    c.toggle();
    session.toggleTitle();
    expect(c.running).toBe(false);
    expect(title.isPlaying).toBe(true);
  });

  it('the metronome also runs without a track; pausing the track leaves it stopped', () => {
    c.start();
    expect(c.running).toBe(true);
    session.playTitle();
    session.toggleTitle(); // pause the track
    expect([title.isPlaying, c.running]).toEqual([false, false]);
  });
});
