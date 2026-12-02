// #114/AK5, AK6: playing a playlist from start to end; #124: sorting a playlist being played. Ported from
// app/test/playlist_playback_test.dart; the fake core (FakeCore) and a library in memory, never the real library.
import { PlaybackSettings, type Track } from '@woodshed/storage';
import { beforeEach, describe, expect, it } from 'vitest';
import { PlayQueue, PlayerService } from '../domain/index.ts';
import { AppController } from './app-controller.ts';
import { loadedApp, settle, src, TestApp } from './testing/test-app.ts';

let app: TestApp;
let ids: string[];
let playlist: string;

async function setUp(rows: (ids: string[]) => string[]): Promise<void> {
  app = await loadedApp();
  const r = await app.library.importFiles(['A', 'B', 'C'].map((n) => src(`${n}.mp3`)));
  ids = r.imported.map((t) => t.id);
  playlist = app.library.createPlaylist('Band').id;
  const add = rows(ids);
  if (add.length > 0) app.library.addToPlaylist(playlist, add);
}

/** Completes the load. */
async function load(): Promise<void> {
  app.finishLoads(30);
  await settle();
}

/** Lets the track play to its end, as the core does. */
async function playToEnd(): Promise<void> {
  app.core.pos = 30;
  app.core.playing = false;
  // the player waits a few ticks for the core to take a play command over
  for (let i = 0; i < 4; i++) app.tick();
  await settle();
}

const loads = () => app.core.calls.filter((c) => c.startsWith('load')).length;
const id = (i: number) => ids[i] as string;
const track = (i: number) => app.library.track(id(i)) as Track;

describe('#114 playing a playlist', () => {
  beforeEach(() => setUp((x) => [x[0] as string, x[1] as string, x[0] as string]));

  it('#114/AK5 at the end of a track the next one follows; after the last one playback ends', async () => {
    const started = app.controller.playPlaylist(playlist);
    await load();
    expect(await started).toBe(true);
    expect(app.player.trackId).toBe(id(0));
    expect(app.player.isPlaying).toBe(true);
    await playToEnd();
    await load();
    expect(app.player.trackId).toBe(id(1));
    expect(app.player.isPlaying).toBe(true);
    expect(app.controller.queue).toEqual(PlayQueue.playlist(playlist, 1));
    await playToEnd();
    await load();
    expect(app.player.trackId).toBe(id(0)); // the same track a second time
    expect(app.controller.queue).toEqual(PlayQueue.playlist(playlist, 2));
    const before = loads();
    await playToEnd();
    await load();
    expect(app.player.isPlaying).toBe(false);
    expect(loads()).toBe(before);
  });

  it('#114/AK5 a pause is no end: nothing follows', async () => {
    const started = app.controller.playPlaylist(playlist);
    await load();
    await started;
    const before = loads();
    app.core.pos = 29.9;
    app.player.pause();
    app.tick();
    await settle();
    expect(loads()).toBe(before);
    expect(app.player.trackId).toBe(id(0));
    expect(app.controller.queue).toEqual(PlayQueue.playlist(playlist, 0));
  });

  it('#114/AK6 with an active loop the track repeats the loop instead of going on', async () => {
    const started = app.controller.playPlaylist(playlist);
    await load();
    await started;
    app.player.updateSettings((s) => s.copyWith({ loopEnabled: true, loopStart: 0, loopEnd: 30 }));
    expect(app.player.activeLoop).not.toBeNull();
    // the core loops and keeps playing; even a stop at the end does not advance
    await playToEnd();
    await load();
    expect(app.player.trackId).toBe(id(0));
    expect(app.controller.queue).toEqual(PlayQueue.playlist(playlist, 0));
  });

  it('#114 a track chosen on its own ends the playlist', async () => {
    const started = app.controller.playPlaylist(playlist, { play: false });
    await load();
    await started;
    expect(app.player.isPlaying).toBe(false);
    const chosen = app.controller.select(track(2));
    await load();
    await chosen;
    expect(app.controller.queue).toBeNull();
    app.player.play();
    app.tick();
    await playToEnd();
    await load();
    expect(app.player.trackId).toBe(id(2));
  });

  it('#114 deleting the track playing ends the playlist', async () => {
    const started = app.controller.playPlaylist(playlist, { index: 1 });
    await load();
    await started;
    app.controller.deleteTracks(new Set([id(1)]));
    expect(app.controller.queue).toBeNull();
    expect(await app.controller.playPlaylist(playlist, { index: 5 })).toBe(false);
  });

  it('#114 a stored loop that is off does not stop the playlist', async () => {
    app.library.updateSettings(id(0), new PlaybackSettings({ loopEnabled: false, loopStart: 2, loopEnd: 5 }));
    const started = app.controller.playPlaylist(playlist);
    await load();
    await started;
    await playToEnd();
    await load();
    expect(app.player.trackId).toBe(id(1));
  });

  it('#114/AK5 «Play» is the default; an index outside the playlist loads nothing', async () => {
    let notified = 0;
    app.controller.addListener(() => notified++);
    expect(await app.controller.playPlaylist(playlist, { index: -1 })).toBe(false);
    expect(await app.controller.playPlaylist(playlist, { index: 3 })).toBe(false);
    expect(app.controller.queue).toBeNull();
    expect(notified).toBe(0);
    const started = app.controller.playPlaylist(playlist, { index: 2 });
    expect(notified).toBeGreaterThan(0); // the queue shows at once
    expect(app.controller.queue).toEqual(PlayQueue.playlist(playlist, 2));
    await load();
    expect(await started).toBe(true);
    expect(app.player.isPlaying).toBe(true);
  });

  it('#114/AK5 a load that fails or was overtaken does not start playing', async () => {
    const first = app.controller.playPlaylist(playlist);
    const second = app.controller.playPlaylist(playlist, { index: 1, play: false });
    await load();
    expect(await first).toBe(false); // overtaken
    expect(await second).toBe(true);
    expect(app.player.isPlaying).toBe(false);
    expect(app.controller.queue).toEqual(PlayQueue.playlist(playlist, 1));
    // the queue changed while loading: the old load does not play
    const third = app.controller.playPlaylist(playlist, { index: 2 });
    void app.controller.select(track(2));
    await load();
    await third;
    expect(app.player.isPlaying).toBe(false);
  });

  it('#114/AK5 choosing a track on its own tells the listeners the playlist ended', async () => {
    const started = app.controller.playPlaylist(playlist, { play: false });
    await load();
    await started;
    let notified = 0;
    app.controller.addListener(() => notified++);
    const chosen = app.controller.select(track(2));
    expect(notified).toBe(1);
    await load();
    await chosen;
    notified = 0;
    const again = app.controller.select(track(1));
    expect(notified).toBe(0); // no playlist, nothing to tell
    await load();
    await again;
  });

  it('#114/AK9 a playlist being played goes on under its new ID once kept on this device', async () => {
    const started = app.controller.playPlaylist(playlist);
    await load();
    await started;
    let notified = 0;
    app.controller.addListener(() => notified++);
    const local = app.controller.setPlaylistShared(playlist, false);
    expect(local).not.toBe(playlist);
    expect(app.controller.queue).toEqual(PlayQueue.playlist(local, 0));
    expect(notified).toBe(1);
    // another playlist does not touch the queue
    const other = app.library.createPlaylist('Solo').id;
    const otherLocal = app.controller.setPlaylistShared(other, false);
    expect(otherLocal).not.toBe(other);
    expect(app.controller.queue).toEqual(PlayQueue.playlist(local, 0));
    // shared again: the same ID, the queue stays
    expect(app.controller.setPlaylistShared(local, true)).toBe(local);
    expect(app.controller.queue).toEqual(PlayQueue.playlist(local, 0));
    expect(notified).toBe(1);
    await playToEnd();
    await load();
    expect(app.controller.queue).toEqual(PlayQueue.playlist(local, 1));
  });

  it('#114/AK5 the end of a track counts only when the core stops by itself at the end', async () => {
    let ended = 0;
    const player = app.player;
    const wired = player.onEnded;
    player.onEnded = () => ended++;
    player.tick(); // no track loaded: a tick ends nothing
    expect(ended).toBe(0);
    player.onEnded = wired;
    const started = app.controller.playPlaylist(playlist, { index: 2 });
    await load();
    await started;
    player.onEnded = () => ended++;
    const ticks = (n: number) => {
      for (let i = 0; i < n; i++) app.tick();
    };
    const resume = () => {
      player.play();
      ticks(4); // the core has taken the play command over
      expect(player.isPlaying).toBe(true);
    };
    // the core has not taken the play command over yet (grace ticks): no end
    app.core.pos = 30;
    app.core.playing = false;
    ticks(1);
    expect(ended).toBe(0);
    // a seek on its way to the core: no end either
    app.core.applySeekImmediately = false;
    player.seek(10);
    ticks(4);
    expect(ended).toBe(0);
    expect(player.isPlaying).toBe(false);
    app.core.applySeekImmediately = true;
    player.seek(10);
    ticks(1);
    // stopped clearly before the end (e.g. the device went away): no end
    resume();
    app.core.playing = false;
    app.core.pos = 20;
    ticks(1);
    expect(ended).toBe(0);
    // stopped right at the end (within the tolerance): the end
    resume();
    app.core.playing = false;
    app.core.pos = 30 - PlayerService.endTolerance;
    ticks(1);
    expect(ended).toBe(1);
  });
});

describe('#124 sorting a playlist being played', () => {
  it('#124/AK5 the track goes on playing; then the next one of the new order follows', async () => {
    await setUp((x) => x); // A, B, C
    const started = app.controller.playPlaylist(playlist, { index: 1 });
    await load();
    await started;
    expect(app.player.trackId).toBe(id(1));
    const before = loads();
    let told = 0;
    app.controller.addListener(() => told++);
    app.controller.sortPlaylist(playlist, 'title', { descending: true }); // C, B, A
    expect(told).toBeGreaterThan(0);
    expect(loads()).toBe(before);
    expect(app.player.trackId).toBe(id(1));
    expect(app.player.isPlaying).toBe(true);
    expect(app.controller.queue).toEqual(PlayQueue.playlist(playlist, 1));
    await playToEnd();
    await load();
    expect(app.player.trackId).toBe(id(0)); // A, not C as before
    expect(app.controller.queue).toEqual(PlayQueue.playlist(playlist, 2));
  });

  it('#124/AK5 a track twice in the playlist: the row being played moves with it', async () => {
    await setUp((x) => [x[0] as string, x[1] as string, x[0] as string]);
    const started = app.controller.playPlaylist(playlist, { index: 2 });
    await load();
    await started;
    app.controller.sortPlaylist(playlist, 'title'); // A, A, B
    expect(app.controller.queue).toEqual(PlayQueue.playlist(playlist, 1));
    await playToEnd();
    await load();
    expect(app.player.trackId).toBe(id(1));
    expect(app.controller.queue).toEqual(PlayQueue.playlist(playlist, 2));
  });

  it('#124/AK5 with shuffle the rows still to come keep their tracks', async () => {
    await setUp((x) => x);
    app.controller.toggleShuffle();
    const started = app.controller.playPlaylist(playlist);
    await load();
    await started;
    const q = app.controller.queue as PlayQueue;
    const tracks = q.order.map((i) => id(i));
    app.controller.sortPlaylist(playlist, 'title', { descending: true }); // C, B, A
    const sorted = app.controller.queue as PlayQueue;
    const rows = app.library.playlistTracks(playlist);
    expect(sorted.order.map((i) => rows[i]?.id)).toEqual(tracks);
    expect(rows[sorted.index]?.id).toBe(app.player.trackId);
  });

  it('#124/AK5 another playlist or a row gone meanwhile leave the queue alone', async () => {
    await setUp((x) => x);
    const other = app.library.createPlaylist('Solo').id;
    app.library.addToPlaylist(other, [id(2), id(0)]);
    const started = app.controller.playPlaylist(playlist, { index: 2 });
    await load();
    await started;
    app.controller.sortPlaylist(other, 'title');
    expect(app.controller.queue).toEqual(PlayQueue.playlist(playlist, 2));
    expect(app.library.playlistTracks(other)[0]?.id).toBe(id(0));
    app.library.removeFromPlaylist(playlist, 0); // B, C; row 2 is no more
    app.controller.sortPlaylist(playlist, 'title', { descending: true });
    expect(app.controller.queue).toEqual(PlayQueue.playlist(playlist, 2));
    expect(app.player.trackId).toBe(id(2));
  });

  it('#124/AK5 without a playlist being played, sorting changes no queue', async () => {
    await setUp((x) => x);
    app.controller.sortPlaylist(playlist, 'dateAdded');
    expect(app.controller.queue).toBeNull();
    app.controller.sortPlaylist('nope', 'title');
    expect(app.controller.queue).toBeNull();
  });
});

it('#114 the controller and the player are the ones the app wires', () => {
  const a = new TestApp();
  expect(a.controller).toBeInstanceOf(AppController);
  expect(a.player.onEnded).not.toBeNull();
  expect(a.player.onSettingsChanged).not.toBeNull();
});
