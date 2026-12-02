// Ported from app/test/player_service_test.dart (#15): the PlayerService without an audio device, with fakes for the
// core and the timer. The texts of the messages (loadErrorMessage, rampStatus; #15/AK3, #29/AK8, #97/AK7) are UI and
// follow with i18n and the UI (M7, M8); the state they show is checked here.
import { WpCode } from '@woodshed/audio-web';
import { PlaybackSettings } from '@woodshed/storage';
import { describe, expect, it } from 'vitest';
import { LoadError, PlayerService } from './player-service.ts';
import { FakeCore, FakeTimer } from './testing/fakes.ts';

class Harness {
  readonly core = new FakeCore();
  readonly timers: FakeTimer[] = [];
  readonly service: PlayerService;
  notifications = 0;

  constructor() {
    this.service = new PlayerService(this.core, {
      timerFactory: (d, f) => {
        const t = new FakeTimer(d, f);
        this.timers.push(t);
        return t;
      },
    });
    this.service.addListener(() => this.notifications++);
  }

  get activeTimer(): FakeTimer | null {
    return this.timers.find((t) => t.active) ?? null;
  }

  /** Fires all active timers once (`times` times). */
  fire(times = 1): void {
    for (let i = 0; i < times; i++) for (const t of this.timers.filter((x) => x.active)) t.onTick(t);
  }

  loadReady(path: string, duration: number, o: { settings?: PlaybackSettings; id?: string } = {}): Promise<boolean> {
    const f = this.service.load(path, {
      trackId: o.id ?? null,
      settings: o.settings ?? new PlaybackSettings(),
    });
    this.core.finishLoad(duration);
    this.fire();
    return f;
  }
}

const PS = (o: ConstructorParameters<typeof PlaybackSettings>[0]) => new PlaybackSettings(o);

describe('#15/AK1 state and notification', () => {
  it('loading sets title, duration, position and settings', async () => {
    const h = new Harness();
    const f = h.service.load('/musik/stück.mp3', {
      trackId: 't1',
      settings: PS({ speedEnabled: true, speed: 0.75, loopEnabled: true, loopStart: 10, loopEnd: 20 }),
    });
    expect(h.service.isLoading).toBe(true);
    expect(h.notifications).toBeGreaterThan(0);
    h.core.progress = 0.5;
    h.fire();
    expect(h.service.loadProgress).toBe(0.5);
    expect(h.service.isLoading).toBe(true);

    h.core.finishLoad(120);
    h.fire();
    expect(await f).toBe(true);
    expect(h.service.isLoading).toBe(false);
    expect(h.service.title).toBe('stück.mp3');
    expect(h.service.trackId).toBe('t1');
    expect(h.service.duration).toBe(120);
    expect(h.service.position).toBe(0);
    expect(h.service.isPlaying).toBe(false);
    expect(h.core.rateValue).toBe(0.75);
    expect(h.core.loop).toEqual([10, 20]);
    expect(h.service.error).toBeNull();
  });

  it('a loop end not set becomes the end of the track', async () => {
    const h = new Harness();
    await h.loadReady('/a.mp3', 90, { settings: PS({ loopEnabled: true }) });
    expect(h.service.settings.loopEnd).toBe(90);
    expect(h.core.loop).toEqual([0, 90]);
  });

  it('play, pause, seek, skip and volume', async () => {
    const h = new Harness();
    await h.loadReady('/a.mp3', 100);
    h.service.setVolume(0.4);
    expect(h.core.volumeValue).toBe(0.4);
    h.service.play();
    expect(h.service.isPlaying).toBe(true);
    h.core.pos = 12.5;
    h.fire();
    expect(h.service.position).toBe(12.5);
    h.service.seek(200);
    expect(h.service.position).toBe(100);
    expect(h.core.calls.at(-1)).toBe('seek 100.0');
    h.service.seek(50);
    h.service.skip(-15);
    expect(h.service.position).toBe(35);
    h.service.skip(-100);
    expect(h.service.position).toBe(0);
    h.service.pause();
    expect(h.service.isPlaying).toBe(false);
    expect(h.core.isPlaying).toBe(false);
  });

  it('#115/AK12 pause in Practice goes back to the loop start', async () => {
    const h = new Harness();
    await h.loadReady('/a.mp3', 100, { settings: PS({ loopEnabled: true, loopStart: 20, loopEnd: 40 }) });
    h.service.play();
    h.core.pos = 33;
    h.fire();
    h.service.pauseToStart();
    expect(h.service.isPlaying).toBe(false);
    expect(h.service.position).toBe(20);
    expect(h.core.calls.at(-1)).toBe('seek 20.0');
  });

  it('#115/AK12 pause in Practice without an active loop goes to the track start', async () => {
    const h = new Harness();
    await h.loadReady('/a.mp3', 100, { settings: PS({ loopStart: 20, loopEnd: 40 }) });
    h.service.play();
    h.core.pos = 33;
    h.fire();
    h.service.pauseToStart();
    expect(h.service.isPlaying).toBe(false);
    expect(h.service.position).toBe(0);
    expect(h.core.calls.at(-1)).toBe('seek 0.0');
  });

  it('#115/AK11 M mutes and gives back the volume before', async () => {
    const h = new Harness();
    await h.loadReady('/a.mp3', 100);
    h.service.setVolume(0.6);
    h.service.toggleMute();
    expect(h.service.volume).toBe(0);
    expect(h.core.volumeValue).toBe(0);
    h.service.toggleMute();
    expect(h.service.volume).toBe(0.6);
    h.service.setVolume(0);
    h.service.toggleMute();
    expect(h.service.volume).toBe(0.6); // muted by the slider: back to the last volume heard
  });

  it('end of the file: the core stops, the state follows', async () => {
    const h = new Harness();
    await h.loadReady('/a.mp3', 10);
    h.service.play();
    h.core.playing = false;
    h.core.pos = 10;
    h.fire(4); // after the grace ticks the core counts
    expect(h.service.isPlaying).toBe(false);
    expect(h.service.position).toBe(10);
  });
});

describe('#15/AK1 settings as in the Swift app', () => {
  async function setUp(): Promise<[Harness, [string, PlaybackSettings][]]> {
    const h = new Harness();
    const saved: [string, PlaybackSettings][] = [];
    h.service.onSettingsChanged = (id, s) => saved.push([id, s]);
    await h.loadReady('/a.mp3', 100, { id: 'abc' });
    return [h, saved];
  }

  it('tempo in steps of 0.05, clamped to 0.1–2.0', async () => {
    const [h] = await setUp();
    h.service.setSpeed(0.7342);
    expect(h.service.settings.speed).toBeCloseTo(0.75, 9);
    h.service.setSpeed(5);
    expect(h.service.settings.speed).toBe(2.0);
    h.service.setSpeed(0);
    expect(h.service.settings.speed).toBeCloseTo(0.1, 9);
    expect(h.core.rateValue).toBe(1.0); // switch off
    h.service.setSpeedEnabled(true);
    expect(h.core.rateValue).toBeCloseTo(0.1, 9);
  });

  it('arrow keys switch the tempo on and change it in steps', async () => {
    const [h] = await setUp();
    h.service.adjustSpeed(-2);
    expect(h.service.settings.speedEnabled).toBe(true);
    expect(h.service.settings.speed).toBeCloseTo(0.9, 9);
    expect(h.core.rateValue).toBeCloseTo(0.9, 9);
  });

  it('switching on a loop without bounds: the whole track', async () => {
    const [h] = await setUp();
    h.service.setLoopEnabled(true);
    expect(h.core.loop).toEqual([0, 100]);
  });

  it('start behind the end: loop up to the end of the track', async () => {
    const [h] = await setUp();
    h.service.setLoopStart(10);
    h.service.setLoopEnd(30);
    h.service.setLoopStart(50);
    expect(h.service.settings.loopStart).toBe(50);
    expect(h.service.settings.loopEnd).toBe(100);
    expect(h.core.loop).toEqual([50, 100]);
  });

  it('end before the start: at least 1 s after the start', async () => {
    const [h] = await setUp();
    h.service.setLoopStart(40);
    h.service.setLoopEnd(30);
    expect(h.service.settings.loopEnd).toBe(41);
    expect(h.service.settings.loopStart).toBe(40);
  });

  it('changes go to the library, unchanged ones do not', async () => {
    const [h, saved] = await setUp();
    h.service.setLoopStart(5);
    expect(saved).toHaveLength(1);
    expect(saved.at(-1)![0]).toBe('abc');
    expect(saved.at(-1)![1].loopStart).toBe(5);
    h.service.setLoopStart(5);
    expect(saved).toHaveLength(1);
  });
});

describe('#15/AK2 polling the position', () => {
  it('about 30 times per second', () => {
    expect(PlayerService.defaultTick).toBeGreaterThanOrEqual(30);
    expect(PlayerService.defaultTick).toBeLessThanOrEqual(35);
  });

  it('only while something runs', async () => {
    const h = new Harness();
    expect(h.activeTimer).toBeNull();
    await h.loadReady('/a.mp3', 100);
    expect(h.activeTimer).toBeNull(); // loaded, but paused
    h.service.play();
    expect(h.activeTimer).not.toBeNull();
    expect(h.activeTimer!.interval).toBe(PlayerService.defaultTick);
    h.fire(10);
    expect(h.activeTimer).not.toBeNull();
    h.service.pause();
    expect(h.activeTimer).not.toBeNull(); // one more tick for the final position
    h.core.pos = 42;
    h.fire();
    expect(h.service.position).toBe(42);
    expect(h.activeTimer).toBeNull();
    expect(h.timers.filter((t) => t.active)).toEqual([]);
  });

  it('while the audio thread has not taken «play» over, «playing» holds', async () => {
    const h = new Harness();
    await h.loadReady('/a.mp3', 100);
    h.core.applyPlayImmediately = false;
    h.service.play();
    h.fire();
    expect(h.service.isPlaying).toBe(true);
    h.core.playing = true;
    h.fire(5);
    expect(h.service.isPlaying).toBe(true);
  });

  it('a change of device in the core (paused) ends the polling, the position stays', async () => {
    const h = new Harness();
    await h.loadReady('/a.mp3', 100);
    h.service.play();
    h.core.pos = 30;
    h.fire(4);
    h.core.playing = false; // headphones off
    h.fire();
    expect(h.service.isPlaying).toBe(false);
    expect(h.service.position).toBe(30);
    expect(h.activeTimer).toBeNull();
  });
});

describe('#15/AK3 errors', () => {
  it('an immediate error (no device): message, the old track stays', async () => {
    const h = new Harness();
    await h.loadReady('/alt.mp3', 60);
    h.service.play();
    h.core.immediateErrors.set('/neu.mp3', WpCode.deviceUnavailable);
    expect(await h.service.load('/neu.mp3')).toBe(false);
    expect(h.service.error?.equals(new LoadError(WpCode.deviceUnavailable, 'neu.mp3'))).toBe(true);
    expect(h.service.title).toBe('alt.mp3');
    expect(h.service.duration).toBe(60);
    expect(h.service.isPlaying).toBe(true);
  });

  it('a decoding error: message with the file name, the old track plays on', async () => {
    const h = new Harness();
    await h.loadReady('/alt.mp3', 60);
    h.service.play();
    const f = h.service.load('/kaputt.flac');
    h.core.failLoad(WpCode.unsupportedFormat);
    h.fire();
    expect(await f).toBe(false);
    expect(h.service.error?.equals(new LoadError(WpCode.unsupportedFormat, 'kaputt.flac'))).toBe(true);
    expect(h.service.title).toBe('alt.mp3');
    expect(h.service.isPlaying).toBe(true);
    expect(h.service.isLoading).toBe(false);
  });

  it('a new load overtakes a running one', async () => {
    const h = new Harness();
    const first = h.service.load('/eins.mp3');
    const second = h.service.load('/zwei.mp3');
    expect(await first).toBe(false);
    h.core.finishLoad(5);
    h.fire();
    expect(await second).toBe(true);
    expect(h.service.title).toBe('zwei.mp3');
  });

  it('a successful load clears the old message', async () => {
    const h = new Harness();
    h.core.immediateErrors.set('/x.mp3', WpCode.fileNotFound);
    await h.service.load('/x.mp3');
    expect(h.service.error?.code).toBe(WpCode.fileNotFound);
    await h.loadReady('/y.mp3', 3);
    expect(h.service.error).toBeNull();
  });
});

describe('#29 ramp after loop passes in the PlayerService', () => {
  async function rampHarness(): Promise<Harness> {
    const h = new Harness();
    await h.loadReady('/a.wav', 60, { id: 't1', settings: PS({ loopEnabled: true, loopStart: 10, loopEnd: 20 }) });
    h.service.setRamp({ enabled: true });
    h.service.play();
    return h;
  }

  function passes(h: Harness, n: number): void {
    h.core.passes += n;
    h.fire();
  }

  it('switching on begins at the start step', async () => {
    const h = await rampHarness();
    expect(h.service.settings.speedEnabled).toBe(true);
    expect(h.service.settings.speed).toBe(0.6);
    expect(h.core.rateValue).toBe(0.6);
    expect([h.service.settings.speedPercent, h.service.rampPasses, h.service.settings.rampPasses]).toEqual([60, 0, 10]);
  });

  it('AK2/AK3: passes of the core count, after 10 one step higher', async () => {
    const h = await rampHarness();
    passes(h, 7);
    expect(h.service.rampPasses).toBe(7);
    expect(h.service.settings.speedPercent).toBe(60);
    passes(h, 3);
    expect(h.service.settings.speed).toBe(0.65);
    expect(h.core.rateValue).toBe(0.65);
    expect(h.service.rampPasses).toBe(0);
  });

  it('AK2: a seek by hand does not count', async () => {
    const h = await rampHarness();
    h.service.seek(12);
    h.service.seek(10);
    h.fire(3);
    expect(h.service.rampPasses).toBe(0);
  });

  it('AK2: passes before loading or switching on do not count', async () => {
    const h = new Harness();
    h.core.passes = 42;
    await h.loadReady('/a.wav', 60, { settings: PS({ loopEnabled: true, loopStart: 10, loopEnd: 20 }) });
    h.service.play();
    passes(h, 5); // ramp still off
    h.service.setRamp({ enabled: true });
    passes(h, 1);
    expect(h.service.rampPasses).toBe(1);
  });

  it('AK4: at the target step the speed stays, the counter goes on', async () => {
    const h = await rampHarness();
    h.service.setRamp({ target: 65 });
    passes(h, 10);
    expect(h.service.settings.speed).toBe(0.65);
    passes(h, 23);
    expect(h.service.settings.speed).toBe(0.65);
    expect(h.service.rampPasses).toBe(23);
    expect(h.service.settings.speedPercent).toBe(h.service.settings.rampTarget);
  });

  it('AK5: changing the loop bounds resets the counter', async () => {
    const h = await rampHarness();
    passes(h, 6);
    h.service.setLoopEnd(25);
    expect(h.service.rampPasses).toBe(0);
    expect(h.service.settings.speed).toBe(0.6);
    passes(h, 6);
    h.service.setLoopStart(12);
    expect(h.service.rampPasses).toBe(0);
  });

  it('AK5: speed by hand: counter 0, on from the new step', async () => {
    const h = await rampHarness();
    passes(h, 8);
    h.service.setSpeed(0.8);
    expect(h.service.rampPasses).toBe(0);
    passes(h, 10);
    expect(h.service.settings.speed).toBeCloseTo(0.85, 9);
  });

  it('a change of step by the ramp does not reset the counter', async () => {
    const h = await rampHarness();
    passes(h, 12);
    expect(h.service.rampPasses).toBe(2);
  });

  it('AK6: switched off the speed stays', async () => {
    const h = new Harness();
    await h.loadReady('/a.wav', 60, {
      settings: PS({ speedEnabled: true, speed: 0.7, loopEnabled: true, loopStart: 10, loopEnd: 20 }),
    });
    h.service.play();
    passes(h, 50);
    expect(h.service.settings.speed).toBe(0.7);
    expect(h.core.rateValue).toBe(0.7);
    expect(h.service.rampActive).toBe(false);
  });

  it('without an active loop nothing is counted', async () => {
    const h = await rampHarness();
    h.service.setLoopEnabled(false);
    passes(h, 20);
    expect(h.service.rampPasses).toBe(0);
    expect(h.service.settings.speed).toBe(0.6);
  });

  it('AK7: steps are stored', async () => {
    const h = await rampHarness();
    const saved: PlaybackSettings[] = [];
    h.service.onSettingsChanged = (_, s) => saved.push(s);
    passes(h, 10);
    expect(saved.at(-1)!.speed).toBe(0.65);
    expect(saved.at(-1)!.rampEnabled).toBe(true);
  });

  it('the target never below the start', async () => {
    const h = await rampHarness();
    h.service.setRamp({ start: 120 });
    expect(h.service.settings.rampTarget).toBe(120);
    h.service.setRamp({ target: 50 });
    expect(h.service.settings.rampStart).toBe(50);
  });
});

// #11: cases found by mutation testing (make mutants).
describe('#11 PlayerService: every change notifies, state after load, unload and dispose', () => {
  it('a new service is idle; play, pause, seek, volume, settings and ticks notify', async () => {
    const h = new Harness();
    expect(h.service.isPlaying).toBe(false);
    expect(h.service.isLoading).toBe(false);
    expect(h.service.isPolling).toBe(false);
    await h.loadReady('/a.wav', 60);
    h.fire(); // stops polling: nothing plays
    expect(h.service.isPolling).toBe(false);
    let n = h.notifications;
    const notified = (what: string) => {
      expect(h.notifications, what).toBeGreaterThan(n);
      n = h.notifications;
    };

    h.service.play();
    notified('play');
    expect(h.service.isPolling).toBe(true);
    h.service.play(); // already playing: nothing to do
    expect(h.core.calls.filter((c) => c === 'play')).toHaveLength(1);
    expect(h.notifications).toBe(n);
    h.service.pause();
    notified('pause');
    h.fire(2); // the last tick ends the polling
    notified('tick');
    expect(h.service.isPolling).toBe(false);
    h.service.seek(5);
    notified('seek');
    expect(h.service.isPolling).toBe(true); // a seek fetches the final position
    h.service.setVolume(0.5);
    notified('volume');
    h.service.setSpeed(0.75);
    notified('settings');
  });

  it('play without a title does nothing', () => {
    const h = new Harness();
    h.service.play();
    expect(h.core.calls).not.toContain('play');
    expect(h.service.isPlaying).toBe(false);
    expect(h.notifications).toBe(0);
  });

  it('an immediate load error notifies and is not «loading»', () => {
    const h = new Harness();
    h.core.immediateErrors.set('/x.wav', WpCode.fileNotFound);
    void h.service.load('/x.wav');
    expect(h.service.isLoading).toBe(false);
    expect(h.service.error?.code).toBe(WpCode.fileNotFound);
    expect(h.notifications).toBeGreaterThan(0);
    const n = h.notifications;
    h.service.clearError();
    expect(h.service.error).toBeNull();
    expect(h.notifications).toBe(n + 1);
    h.service.clearError(); // no error: no notification
    expect(h.notifications).toBe(n + 1);
  });

  it('a load that ends neither ready nor with an error code is an invalid argument', async () => {
    const h = new Harness();
    const f = h.service.load('/a.wav');
    h.core.failLoad(WpCode.loadIdle);
    h.fire();
    expect(await f).toBe(false);
    expect(h.service.error?.code).toBe(WpCode.invalidArgument);
  });

  it('a new title starts paused, with the ramp counter at 0', async () => {
    const h = new Harness();
    await h.loadReady('/a.wav', 60, { settings: PS({ loopEnabled: true, loopStart: 10, loopEnd: 20 }) });
    h.service.setRamp({ enabled: true });
    h.service.play();
    h.core.passes += 3;
    h.fire();
    expect(h.service.rampPasses).toBe(3);
    expect(h.service.isPlaying).toBe(true);
    void h.service.load('/b.wav');
    h.core.finishLoad(30);
    h.fire();
    expect(h.service.isPlaying).toBe(false);
    expect(h.service.rampPasses).toBe(0);
  });

  it('changing the ramp step keeps the pass counter (#29/AK5 resets only on loop or speed)', async () => {
    const h = new Harness();
    await h.loadReady('/a.wav', 60, { settings: PS({ loopEnabled: true, loopStart: 10, loopEnd: 20 }) });
    h.service.setRamp({ enabled: true });
    h.service.play();
    h.core.passes += 4;
    h.fire();
    expect(h.service.rampPasses).toBe(4);
    h.service.setRamp({ step: 10 });
    expect(h.service.rampPasses).toBe(4);
    h.service.setRamp({ passes: 12 });
    expect(h.service.rampPasses).toBe(4);
    h.service.setLoopEnabled(false);
    expect(h.service.rampPasses).toBe(0);
  });

  it('a loop of exactly 1 s is kept; setting the end switches the loop on', async () => {
    const h = new Harness();
    await h.loadReady('/a.wav', 60);
    h.service.setLoopEnd(11);
    expect(h.service.settings.loopEnabled).toBe(true);
    h.service.setLoopStart(10);
    expect(h.service.settings.loopStart).toBe(10);
    expect(h.service.settings.loopEnd).toBe(11);
    expect(h.service.activeLoop).toEqual([10, 11]);
  });

  it('unload while playing stops and notifies', async () => {
    const h = new Harness();
    await h.loadReady('/a.wav', 60);
    h.service.play();
    const n = h.notifications;
    h.service.unload();
    expect(h.service.isPlaying).toBe(false);
    expect(h.service.hasTrack).toBe(false);
    expect(h.notifications).toBe(n + 1);
  });

  it('dispose stops polling and ends a running load with false', async () => {
    const h = new Harness();
    const f = h.service.load('/a.wav');
    expect(h.activeTimer).not.toBeNull();
    h.service.dispose();
    expect(h.activeTimer).toBeNull();
    expect(await f).toBe(false);
    expect(() => h.service.addListener(() => {})).toThrow(Error);
  });
});

describe('#73 position after a seek while paused', () => {
  it('#73/AK1+AK2: a slow device shows the new position', async () => {
    const h = new Harness();
    await h.loadReady('/a.mp3', 100);
    h.core.pos = 20;
    h.core.applySeekImmediately = false;
    h.service.seek(60);
    expect(h.service.position).toBe(60);
    // the device has not applied the seek yet: the old position must not come back
    h.fire(5);
    expect(h.service.position).toBe(60);
    expect(h.service.isPolling).toBe(true);
    h.core.applySeek();
    h.fire();
    expect(h.service.position).toBe(60);
    expect(h.service.isPolling).toBe(false);
  });

  it('#73/AK1: the position the device reports after the seek counts', async () => {
    const h = new Harness();
    await h.loadReady('/a.mp3', 100);
    h.core.applySeekImmediately = false;
    h.service.seek(60);
    h.fire(2);
    h.core.applySeek();
    h.core.pos = 59.99; // rounded to a frame by the core
    h.fire();
    expect(h.service.position).toBe(59.99);
    expect(h.service.isPolling).toBe(false);
  });

  it('#73/AK1: a device that never applies the seek does not poll forever', async () => {
    const h = new Harness();
    await h.loadReady('/a.mp3', 100);
    h.core.pos = 20;
    h.core.applySeekImmediately = false;
    h.service.seek(60);
    h.fire(PlayerService.seekSettleTicks);
    expect(h.service.isPolling).toBe(true);
    h.fire();
    expect(h.service.position).toBe(20);
    expect(h.service.isPolling).toBe(false);
  });

  it('#73/AK1: playing on after a slow seek follows the core', async () => {
    const h = new Harness();
    await h.loadReady('/a.mp3', 100);
    h.core.pos = 20;
    h.core.applySeekImmediately = false;
    h.service.seek(60);
    h.service.play();
    h.fire();
    expect(h.service.position).toBe(60);
    h.core.applySeek();
    h.core.pos = 60.3;
    h.fire();
    expect(h.service.position).toBe(60.3);
    h.core.pos = 61;
    h.fire();
    expect(h.service.position).toBe(61);
  });

  it('#106/AK2: the stale position before seek and play does not count as played on', async () => {
    // Nightly UI test (#106): paused at 0.5, seek(0), play. The audio thread has applied neither command yet and still
    // reports 0.5 and "paused". That stale position must not be taken as "seek applied and already played on".
    const h = new Harness();
    await h.loadReady('/a.mp3', 3);
    h.core.pos = 0.5;
    h.core.applySeekImmediately = false;
    h.core.applyPlayImmediately = false;
    h.service.seek(0);
    h.service.play();
    h.fire(2);
    expect(h.service.isPlaying).toBe(true);
    expect(h.service.position).toBe(0);
    // the audio thread applies seek and play together and plays on
    h.core.applySeek();
    h.core.playing = true;
    h.core.pos = 0.12;
    h.fire();
    expect(h.service.position).toBe(0.12);
    // pause keeps the position reached
    h.service.pause();
    h.fire();
    expect(h.service.isPlaying).toBe(false);
    expect(h.service.position).toBe(0.12);
  });
});
