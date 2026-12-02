// The player's part of app/test/playlist_playback_test.dart (#114/AK5, AK6: when a track counts as ended) and of
// app/test/trim_test.dart (#116/AK2: listening to a range before trimming). The parts with the library and the app
// controller (playing a playlist on) follow with the app layer (M8).
import { PlaybackSettings } from '@woodshed/storage';
import { describe, expect, it, vi } from 'vitest';
import { PlayerService, periodicTimer } from './player-service.ts';
import { FakeCore, FakeTimer } from './testing/fakes.ts';

function setUp(duration: number, settings = new PlaybackSettings()) {
  const core = new FakeCore();
  const timers: FakeTimer[] = [];
  const player = new PlayerService(core, {
    timerFactory: (d, f) => {
      const t = new FakeTimer(d, f);
      timers.push(t);
      return t;
    },
  });
  const tickAll = (n = 1) => {
    for (let i = 0; i < n; i++) for (const t of timers.filter((x) => x.active)) t.onTick(t);
  };
  const loaded = player.load('t.mp3', { settings });
  core.finishLoad(duration);
  tickAll();
  return { core, player, tickAll, loaded };
}

describe('#114 the end of a track', () => {
  it('#114/AK5 the end of a track counts only when the core stops by itself at the end', async () => {
    const empty = new PlayerService(new FakeCore(), { timerFactory: (d, f) => new FakeTimer(d, f) });
    let ended = 0;
    empty.onEnded = () => ended++;
    empty.tick(); // no track loaded: a tick ends nothing
    expect(ended).toBe(0);

    const { core, player, tickAll, loaded } = setUp(30);
    expect(await loaded).toBe(true);
    player.onEnded = () => ended++;
    const resume = () => {
      player.play();
      tickAll(4); // the core has taken the play command over
      expect(player.isPlaying).toBe(true);
    };
    player.play();
    // the core has not taken the play command over yet (grace ticks): no end
    core.applyPlayImmediately = false;
    core.playing = false;
    core.pos = 30;
    tickAll(1);
    expect(ended).toBe(0);
    core.applyPlayImmediately = true;
    // a seek on its way to the core: no end either
    core.applySeekImmediately = false;
    player.seek(10);
    tickAll(4);
    expect(ended).toBe(0);
    expect(player.isPlaying).toBe(false);
    core.applySeekImmediately = true;
    player.seek(10);
    tickAll(1);

    // stopped clearly before the end (e.g. the device went away): no end
    resume();
    core.playing = false;
    core.pos = 20;
    tickAll(1);
    expect(ended).toBe(0);

    // stopped right at the end (within the tolerance): the end
    resume();
    core.playing = false;
    core.pos = 30 - PlayerService.endTolerance;
    tickAll(1);
    expect(ended).toBe(1);

    // just before the tolerance: no end
    resume();
    core.playing = false;
    core.pos = 30 - PlayerService.endTolerance - 0.01;
    tickAll(1);
    expect(ended).toBe(1);
  });

  it('#114/AK5 a pause is no end', async () => {
    const { core, player, tickAll } = setUp(30);
    let ended = 0;
    player.onEnded = () => ended++;
    player.play();
    tickAll(4);
    core.pos = 30;
    player.pause();
    tickAll(2);
    expect(ended).toBe(0);
  });

  it('#114/AK6 with an active loop the track does not end', async () => {
    const { core, player, tickAll } = setUp(30, new PlaybackSettings({ loopEnabled: true, loopStart: 5, loopEnd: 30 }));
    let ended = 0;
    player.onEnded = () => ended++;
    player.play();
    tickAll(4);
    core.playing = false;
    core.pos = 30;
    tickAll();
    expect(ended).toBe(0);
    expect(player.isPlaying).toBe(false);
  });
});

describe('#116/AK2 listening to a range before trimming', () => {
  it('#116/AK2 plays the range once without the loop, stops at its end back at its start', () => {
    const { core, player, tickAll } = setUp(10, new PlaybackSettings({ loopEnabled: true, loopStart: 2, loopEnd: 4 }));
    expect(core.loop).toEqual([2, 4]);
    let ended = 0;
    player.onEnded = () => ended++;
    player.previewRange(1, 9);
    expect(player.preview).toEqual([1, 9]);
    expect(core.loop, 'the loop would jump back').toBeNull();
    expect(core.playing).toBe(true);
    tickAll(); // the core reports the seek to 1 s
    expect(player.preview).toEqual([1, 9]);
    core.pos = 9.05;
    tickAll();
    expect(player.preview).toBeNull();
    expect(core.playing).toBe(false);
    expect(player.position, 'back at the start of the range').toBe(1.0);
    expect(core.loop, 'the loop applies again').toEqual([2, 4]);
    expect(ended, 'a playlist does not go on').toBe(0);
    // the range ends exactly at its end
    core.calls.length = 0;
    player.previewRange(1.5, 9);
    expect(core.calls).toEqual(['seek 1.5', 'play']);
    tickAll();
    core.pos = 9.0;
    tickAll();
    expect(player.preview).toBeNull();
    // while it plays in the range it goes on, also after the grace ticks
    player.previewRange(1, 9);
    for (let i = 0; i < 5; i++) {
      core.pos = 2 + i * 0.1;
      tickAll();
    }
    expect(player.preview).toEqual([1, 9]);
    // playback stopped elsewhere (the core paused): listening ends
    core.playing = false;
    tickAll();
    expect(player.preview).toBeNull();
    // stopping by hand
    player.previewRange(3, 5);
    player.stopPreview();
    expect(player.preview).toBeNull();
    expect(core.playing).toBe(false);
    // nothing to stop: nothing happens
    core.calls.length = 0;
    player.stopPreview();
    expect(core.calls).toEqual([]);
  });

  it('#116/AK2 without a track there is nothing to listen to; a new track ends listening', async () => {
    const core = new FakeCore();
    const player = new PlayerService(core, { timerFactory: (d, f) => new FakeTimer(d, f) });
    player.previewRange(1, 2);
    expect(player.preview).toBeNull();
    expect(core.calls).toEqual([]);
    const { player: p2, core: c2, tickAll } = setUp(10);
    p2.previewRange(1, 5);
    void p2.load('u.mp3');
    c2.finishLoad(20);
    tickAll();
    expect(p2.preview).toBeNull();
    p2.previewRange(1, 5);
    p2.unload();
    expect(p2.preview).toBeNull();
  });
});

describe('#173 the port keeps the rules of the Dart service', () => {
  it('the timer of the app ticks about 30 times a second until cancelled', () => {
    vi.useFakeTimers();
    try {
      let ticks = 0;
      const t = periodicTimer(33, (timer) => {
        ticks++;
        expect(timer).toBe(t);
      });
      vi.advanceTimersByTime(100);
      expect(ticks).toBe(3);
      t.cancel();
      vi.advanceTimersByTime(100);
      expect(ticks).toBe(3);
      // the service uses it by default, every 33 ms
      const core = new FakeCore();
      const s = new PlayerService(core);
      expect(s.tickInterval).toBe(33);
      void s.load('a.mp3');
      core.finishLoad(5);
      vi.advanceTimersByTime(33);
      expect(s.hasTrack).toBe(true);
      expect(s.isPolling).toBe(false);
      const custom = new PlayerService(core, { tickInterval: 10 });
      expect(custom.tickInterval).toBe(10);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the file name is the last part of the path, also with backslashes; a title wins', async () => {
    const core = new FakeCore();
    const s = new PlayerService(core, { timerFactory: (d, f) => new FakeTimer(d, f) });
    core.immediateErrors.set('C:\\Musik\\a b.mp3', -2);
    await s.load('C:\\Musik\\a b.mp3');
    expect(s.error?.file).toBe('a b.mp3');
    core.immediateErrors.set('x/y.mp3', -2);
    await s.load('x/y.mp3', { title: 'Titel' });
    expect(s.error?.file).toBe('Titel');
    expect(s.error?.toString()).toBe('LoadError(-2, Titel)');
    expect(s.error?.equals({ code: -2, file: 'Titel' })).toBe(false);
  });

  it('the waveform comes from the core only with a loaded track', () => {
    const core = new FakeCore();
    core.hasWaveform = true;
    const s = new PlayerService(core, { timerFactory: (d, f) => new FakeTimer(d, f) });
    expect(s.waveform(0, 1, 4)).toBeNull();
    const { player, core: c2 } = setUp(10);
    c2.hasWaveform = true;
    expect(player.waveform(0, 10, 4)?.min).toHaveLength(4);
    const { player: zero, core: c3 } = setUp(0);
    c3.hasWaveform = true;
    expect(zero.waveform(0, 10, 4)).toBeNull();
  });

  it('load keeps path, title, id and settings; togglePlayPause switches', async () => {
    const { player, core, loaded } = setUp(10);
    expect(await loaded).toBe(true);
    expect(player.path).toBe('t.mp3');
    player.togglePlayPause();
    expect(player.isPlaying).toBe(true);
    player.togglePlayPause();
    expect(player.isPlaying).toBe(false);
    expect(core.calls.filter((c) => c === 'play' || c === 'pause')).toEqual(['play', 'pause']);
    player.unload();
    expect([player.path, player.title, player.trackId, player.duration, player.position]).toEqual([
      null,
      null,
      null,
      0,
      0,
    ]);
    // without a track, pause, seek and togglePlayPause do nothing
    core.calls.length = 0;
    player.pause();
    player.seek(3);
    player.togglePlayPause();
    expect(core.calls).toEqual([]);
  });
});
