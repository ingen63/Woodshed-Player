// #173: rules of the ported domain logic that the tests of the Flutter app leave implicit (found by mutation testing of
// the port, make mutants-ts). Each states the rule it checks; the behaviour is the one of the Dart code.
import { WpCode } from '@woodshed/audio-web';
import { PlaybackSettings } from '@woodshed/storage';
import { describe, expect, it } from 'vitest';
import { MetronomeController, type SettingsStore } from './metronome-controller.ts';
import { MetronomeSettings } from './metronome-settings.ts';
import { PlayQueue } from './play-queue.ts';
import { LoadError, PlayerService } from './player-service.ts';
import { PracticeSession } from './practice-session.ts';
import { TapTempo } from './tap-tempo.ts';
import { FakeCore, FakeMetronome, FakeTimer } from './testing/fakes.ts';
import { dartTryParseDouble, formatTimeField } from './time-format.ts';

/** A backend that records its settings. */
class Backend extends FakeMetronome {}

class Store implements SettingsStore {
  saves = 0;
  constructor(public saved: unknown = null) {}
  async load(): Promise<unknown> {
    return this.saved;
  }
  async save(json: object): Promise<void> {
    this.saves++;
    this.saved = json;
  }
}

describe('#173 metronome', () => {
  it('settings go to the core; an unchanged value neither notifies nor saves', () => {
    const b = new Backend();
    const store = new Store();
    const c = new MetronomeController(b, { store });
    let notes = 0;
    c.addListener(() => notes++);
    c.setMeter(3);
    c.setSubdivision(2);
    c.setVolume(0.5);
    expect([b.meter, b.subdivision, b.volume]).toEqual([3, 2, 0.5]);
    expect([notes, store.saves]).toEqual([3, 3]);
    c.setMeter(3);
    c.setBpm(120);
    c.sync();
    expect([notes, store.saves]).toEqual([3, 3]);
    b.bpm = 133;
    c.sync();
    expect([c.settings.bpm, notes, store.saves]).toEqual([133, 4, 4]);
  });

  it('without a store nothing is saved and nothing fails', async () => {
    const c = new MetronomeController(new FakeMetronome());
    c.setBpm(90);
    expect(c.settings.bpm).toBe(90);
    await c.restore();
    expect(c.settings.equals(new MetronomeSettings())).toBe(true);
  });

  it('restoring a stored ramp sets the start tempo', async () => {
    const b = new FakeMetronome();
    const c = new MetronomeController(b, { store: new Store({ rampEnabled: true, rampStart: 90 }) });
    await c.restore();
    expect([c.settings.bpm, b.bpm]).toEqual([90, 90]);
  });

  it('toggle starts and stops', () => {
    const c = new MetronomeController(new FakeMetronome());
    c.toggle();
    expect(c.running).toBe(true);
    c.toggle();
    expect(c.running).toBe(false);
  });

  it('start and stop keep the tempo without a ramp; with a ramp they go back to its start', () => {
    const b = new FakeMetronome();
    const c = new MetronomeController(b);
    c.setBpm(130);
    c.start();
    b.bpm = 140;
    c.stop();
    expect([b.bpm, c.settings.bpm]).toEqual([140, 130]);
    c.setRamp({ enabled: true, start: 110 });
    c.start();
    expect(c.settings.bpm).toBe(110);
    b.bpm = 150;
    c.sync();
    c.stop();
    expect([b.bpm, c.settings.bpm]).toEqual([110, 110]);
  });

  it('tap sets the tempo from the second tap on', () => {
    let now = 0;
    const c = new MetronomeController(new FakeMetronome(), { tapTempo: new TapTempo({ clock: () => now }) });
    c.tap();
    expect(c.settings.bpm).toBe(120);
    now += 750;
    c.tap();
    expect(c.settings.bpm).toBe(80);
    // the default tap tempo runs on the clock of the system
    const d = new MetronomeController(new FakeMetronome());
    d.tap();
    expect(d.settings.bpm).toBe(120);
  });

  it('the stored values are checked one by one', () => {
    const d = new MetronomeSettings();
    for (const bad of [null, [1, 2], 3, 'x']) expect(MetronomeSettings.fromJson(bad).equals(d)).toBe(true);
    const odd = MetronomeSettings.fromJson({ rampEnabled: 'ja', rampByTime: 1, volume: 'laut', meter: '3' });
    expect([odd.rampEnabled, odd.rampByTime, odd.volume, odd.meter]).toEqual([false, false, 0.7, 4]);
    const s = new MetronomeSettings({ meter: 6, rampStep: 10 });
    expect([s.copyWith({}).meter, s.copyWith({}).rampStep]).toEqual([6, 10]);
    expect(MetronomeSettings.fromJson({ meter: 2.6, rampStart: 99.5, volume: 0.25 }).toJson()).toMatchObject({
      meter: 3,
      rampStart: 100,
      volume: 0.25,
    });
    expect(s.equals(s.copyWith({ bpm: 121 }))).toBe(false);
    expect(s.equals(s.copyWith({ meter: 3 }))).toBe(false);
    expect(s.equals({ ...s })).toBe(false);
  });
});

describe('#173 practice session', () => {
  it('only a playing track is paused and only a running metronome stopped', () => {
    let pauses = 0;
    const title = {
      isPlaying: false,
      play() {
        this.isPlaying = true;
      },
      pause() {
        pauses++;
        this.isPlaying = false;
      },
    };
    const changes: boolean[] = [];
    const c = new MetronomeController(new FakeMetronome(), { onRunningChanged: (r) => changes.push(r) });
    const session = new PracticeSession(title, c);
    c.start();
    expect(pauses).toBe(0);
    c.stop();
    session.playTitle();
    expect(changes).toEqual([true, false]);
  });
});

describe('#173 play queue', () => {
  it('a random source like Dart’s, which throws for nextInt(0), is never asked for it', () => {
    const strict = {
      nextInt: (max: number) => {
        if (max <= 0) throw new RangeError(`max ${max}`);
        return 0;
      },
    };
    const q = PlayQueue.playlist('p', 0).shuffle(1, strict);
    expect(q.next(1, { repeat: 'list', random: strict })?.index).toBe(0);
    expect(PlayQueue.playlist('p', 0).shuffle(0, strict).order).toEqual([]);
  });

  it('without a random source a new pass is still random and complete', () => {
    const orders = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const moved = PlayQueue.playlist('p', 0, { order: [0, 1] }).next(6, { manual: true });
      expect(new Set(moved!.order)).toEqual(new Set([0, 1, 2, 3, 4, 5]));
      orders.add(moved!.order.join());
    }
    expect(orders.size).toBeGreaterThan(1);
  });

  it('a shorter order is another queue', () => {
    expect(PlayQueue.playlist('p', 1, { order: [1, 0] }).equals(PlayQueue.playlist('p', 1, { order: [1] }))).toBe(
      false,
    );
  });
});

describe('#173 time format', () => {
  it('exactly 0.05 s from a whole second shows tenths', () => {
    expect(formatTimeField(0.05)).toBe('00:00.1');
    expect(formatTimeField(-0.04)).toBe('00:00');
  });
  it('exponents of several digits', () => {
    expect(dartTryParseDouble('1e10')).toBe(1e10);
  });
});

/** A core whose waveform does not depend on its duration. */
class AlwaysWaveform extends FakeCore {
  override waveform(): { min: Float32Array; max: Float32Array } {
    return { min: new Float32Array(1), max: new Float32Array(1) };
  }
}

function player(core = new FakeCore()) {
  const timers: FakeTimer[] = [];
  const s = new PlayerService(core, {
    timerFactory: (d, f) => {
      const t = new FakeTimer(d, f);
      timers.push(t);
      return t;
    },
  });
  const fire = (n = 1) => {
    for (let i = 0; i < n; i++) for (const t of timers.filter((x) => x.active)) t.onTick(t);
  };
  const load = (duration: number, o: Parameters<PlayerService['load']>[1] = {}) => {
    const f = s.load('a.mp3', o);
    core.finishLoad(duration);
    fire();
    return f;
  };
  return { s, core, fire, load };
}

describe('#173 player', () => {
  it('a load error equals another only with the same code and file', () => {
    const e = new LoadError(-2, 'a');
    expect(e.equals(new LoadError(-2, 'a'))).toBe(true);
    expect(e.equals(new LoadError(-3, 'a'))).toBe(false);
    expect(e.equals(new LoadError(-2, 'b'))).toBe(false);
  });

  it('no waveform for a track without a duration', async () => {
    const { s, load } = player(new AlwaysWaveform());
    expect(s.waveform(0, 1, 1)).toBeNull();
    await load(0);
    expect(s.hasTrack).toBe(true);
    expect(s.waveform(0, 1, 1)).toBeNull();
    await load(1);
    expect(s.waveform(0, 1, 1)).not.toBeNull();
  });

  it('a tick without a track takes nothing from the core', () => {
    const { s, core } = player();
    core.playing = true;
    core.pos = 5;
    s.tick();
    expect([s.isPlaying, s.position]).toEqual([false, 0]);
  });

  it('loading gives the volume to the core again', async () => {
    const { s, core, load } = player();
    s.setVolume(0.3);
    core.volumeValue = 1;
    await load(10);
    expect(core.volumeValue).toBe(0.3);
  });

  it('unload pauses the core only while playing', async () => {
    const { s, core, load } = player();
    await load(10);
    s.unload();
    expect(core.calls).not.toContain('pause');
    await load(10);
    s.play();
    s.unload();
    expect(core.calls.at(-1)).toBe('pause');
    expect(core.playing).toBe(false);
  });

  it('pause polls once more even when nothing was polled', async () => {
    const { s, load } = player();
    await load(10);
    expect(s.isPolling).toBe(false);
    s.pause();
    expect(s.isPolling).toBe(true);
  });

  it('#73 a core exactly at the tolerance has applied the seek', async () => {
    const { s, core, fire, load } = player();
    await load(100);
    core.pos = 20;
    core.applySeekImmediately = false;
    s.seek(0);
    core.pos = 0.05;
    fire();
    expect(s.position).toBe(0.05);
    expect(s.isPolling).toBe(false);
  });

  it('#73 while playing, a core far ahead of the target has not applied the seek yet', async () => {
    const { s, core, fire, load } = player();
    await load(100);
    core.applySeekImmediately = false;
    s.play();
    fire(4);
    s.seek(60);
    core.pos = 61.5;
    fire();
    expect(s.position).toBe(60);
    core.pos = 60.9;
    fire();
    expect(s.position).toBe(60.9);
  });

  it('#116/AK2 listening waits for a seek on its way to the core', async () => {
    const { s, core, fire, load } = player();
    await load(10);
    core.pos = 9.5;
    core.applySeekImmediately = false;
    core.applyPlayImmediately = false;
    s.previewRange(1, 9);
    fire(4);
    expect(s.preview).toEqual([1, 9]);
  });

  it('#29 passes without a new step change nothing; switching speed or ramp off resets the counter', async () => {
    const { s, core, fire, load } = player();
    await load(60, { trackId: 't', settings: new PlaybackSettings({ loopEnabled: true, loopStart: 10, loopEnd: 20 }) });
    s.setRamp({ enabled: true });
    s.play();
    let saved = 0;
    s.onSettingsChanged = () => saved++;
    core.passes += 4;
    fire();
    expect([s.rampPasses, saved]).toEqual([4, 0]);
    s.setSpeedEnabled(false);
    expect(s.rampPasses).toBe(0);
    s.setSpeedEnabled(true);
    core.passes += 4;
    fire();
    expect(s.rampPasses).toBe(4);
    s.setRamp({ enabled: false });
    expect(s.rampPasses).toBe(0);
  });

  it('#29 setRamp changes step and passes; the target moves only when needed', async () => {
    const { s, load } = player();
    await load(60, { settings: new PlaybackSettings({ rampStart: 120, rampTarget: 80 }) });
    s.setRamp({ passes: 5 });
    expect([s.settings.rampStart, s.settings.rampTarget, s.settings.rampPasses]).toEqual([120, 80, 5]);
    s.setRamp({ step: 10 });
    expect(s.settings.rampStep).toBe(10);
    s.setRamp({ start: 60 });
    expect([s.settings.rampStart, s.settings.rampTarget]).toEqual([60, 80]);
    s.setRamp({ target: 150 });
    expect([s.settings.rampStart, s.settings.rampTarget]).toEqual([60, 150]);
  });

  it('without a track ID the library is not told', async () => {
    const { s, load } = player();
    await load(60);
    let told = 0;
    s.onSettingsChanged = () => told++;
    s.setLoopStart(5);
    expect(told).toBe(0);
    expect(s.error).toBeNull();
    expect(WpCode.ok).toBe(0);
  });
});
