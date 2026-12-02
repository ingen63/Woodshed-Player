// #115: the areas and the Spotify-like controls without views: «Next», «Previous», repeat and shuffle on a folder or
// a playlist, the area stored per device. Ported from app/test/areas_controller_test.dart; the fake core
// (FakeCore) and a library in memory, never the real library.
import { MemoryFileStore } from '@woodshed/platform';
import { DeviceSettings, type Track } from '@woodshed/storage';
import { beforeEach, describe, expect, it } from 'vitest';
import { PlayQueue } from '../domain/index.ts';
import { appAreas, namedArea } from './app-controller.ts';
import { eventually, loadedApp, settle, src, type TestApp } from './testing/test-app.ts';

let store: MemoryFileStore;
let app: TestApp;
let ids: string[]; // A, B, C, D in the section without a folder

const c = () => app.controller;
const p = () => app.player;
const track = (i: number) => app.library.track(ids[i] as string) as Track;

beforeEach(async () => {
  store = new MemoryFileStore();
  app = await loadedApp({ store });
  app.library.sortOrder = 'alphabetical';
  const r = await app.library.importFiles(['A', 'B', 'C', 'D'].map((n) => src(`${n}.mp3`)));
  ids = r.imported.map((t) => t.id);
});

async function load(): Promise<void> {
  app.finishLoads(30);
  await settle();
}

async function choose(i: number): Promise<void> {
  const f = c().selectInFolder(track(i));
  await load();
  expect(await f).toBe(true);
}

/** The core plays the track to its end and stops by itself. */
async function playToEnd(): Promise<void> {
  app.core.pos = 30;
  app.core.playing = false;
  for (let i = 0; i < 4; i++) app.tick();
  await settle();
}

async function next(): Promise<void> {
  const f = c().next();
  await load();
  await f;
}

async function previous(): Promise<void> {
  const f = c().previous();
  await load();
  await f;
}

const playing = () => ids.indexOf(p().trackId as string);

describe('#115/AK9 next and previous on a folder', () => {
  it('a track chosen in the library plays within its folder', async () => {
    await choose(1);
    expect(c().queue).toEqual(PlayQueue.folder(null, 1));
    expect(p().isPlaying).toBe(false); // a tap only loads
    await next();
    expect(playing()).toBe(2);
    expect(p().isPlaying).toBe(false);
    p().play();
    await next();
    expect(playing()).toBe(3);
    expect(p().isPlaying).toBe(true); // playing goes on playing
  });

  it('after the last track «Next» stops at its end', async () => {
    await choose(3);
    p().play();
    await next();
    expect(playing()).toBe(3);
    expect(p().isPlaying).toBe(false);
    expect(app.core.calls.at(-1)).toBe('seek 30.0');
  });

  it('«Previous» goes to the start of the track; within its first 3 s to the previous one', async () => {
    await choose(2);
    p().play();
    app.core.pos = 12;
    app.tick();
    await previous();
    expect(playing()).toBe(2);
    expect(app.core.calls.at(-1)).toBe('seek 0.0');
    app.core.pos = 2.9;
    app.tick();
    await previous();
    expect(playing()).toBe(1);
    expect(p().isPlaying).toBe(true);
    app.core.pos = 3;
    app.tick();
    await previous();
    expect(playing()).toBe(1); // 3 s and more: to the start
  });

  it('«Previous» at the first track goes to its start', async () => {
    await choose(0);
    await previous();
    expect(playing()).toBe(0);
    expect(app.core.calls.at(-1)).toBe('seek 0.0');
  });

  it('a folder sorted anew: «Next» follows the new order', async () => {
    const f = app.library.createFolder('F');
    app.library.moveTracks(new Set([ids[0] as string, ids[2] as string]), f.id);
    await choose(2);
    expect(c().queue).toEqual(PlayQueue.folder(f.id, 1));
    await previous();
    expect(playing()).toBe(0);
    app.library.editMetadata(ids[0] as string, { title: 'Z', artist: null }); // A → Z: now after C
    await next();
    expect(playing()).toBe(0); // nothing after Z: stays, at its end
    await previous(); // at the end: to its start
    expect(playing()).toBe(0);
    await previous();
    expect(playing()).toBe(2);
  });

  it('a track no longer in its folder: chosen on its own', async () => {
    const t = track(1);
    app.controller.deleteTracks(new Set([t.id]));
    const f = c().selectInFolder(t);
    await load();
    await f;
    expect(c().queue).toBeNull();
  });

  it('without a track «Next» and «Previous» do nothing', async () => {
    await c().next();
    await c().previous();
    expect(app.core.calls).toEqual([]);
  });

  it('a track on its own: «Next» stops at its end', async () => {
    const f = c().select(track(1));
    await load();
    await f;
    await next();
    expect(playing()).toBe(1);
    expect(app.core.calls.at(-1)).toBe('seek 30.0');
    await previous();
    expect(app.core.calls.at(-1)).toBe('seek 0.0');
  });

  it('a playlist: «Next» goes to its next row', async () => {
    const pl = app.library.createPlaylist('Band').id;
    app.library.addToPlaylist(pl, [ids[3] as string, ids[0] as string]);
    const f = c().playPlaylist(pl);
    await load();
    await f;
    await next();
    expect(playing()).toBe(0);
    expect(c().queue).toEqual(PlayQueue.playlist(pl, 1));
    await previous();
    expect(playing()).toBe(3);
  });
});

describe('#115/AK9 the list changed while a track plays', () => {
  let pl: string;
  async function start(row: number): Promise<void> {
    const f = c().playPlaylist(pl, { index: row, play: false });
    await load();
    await f;
  }

  beforeEach(() => {
    pl = app.library.createPlaylist('Band').id;
    app.library.addToPlaylist(pl, [ids[0] as string, ids[1] as string, ids[2] as string]);
  });

  it('a row moved: «Next» goes on after the track where it is now', async () => {
    await start(1); // B
    app.library.movePlaylistEntry(pl, 1, 0); // B, A, C
    await next();
    expect(playing()).toBe(0); // A, the row after B
    expect(c().queue).toEqual(PlayQueue.playlist(pl, 1));
  });

  it('a row above removed: «Next» and «Previous» still find the track', async () => {
    await start(2); // C
    // B, C: the old row 2 is just past the end
    app.library.removeFromPlaylist(pl, 0);
    await previous();
    expect(playing()).toBe(1); // B, the row before C now
    await next();
    expect(playing()).toBe(2);
    // C alone: its old row 1 is just past the end again
    app.library.removeFromPlaylist(pl, 0);
    await next();
    expect(playing()).toBe(2);
    expect(app.core.calls.at(-1)).toBe('seek 30.0'); // the end: nothing after C
    await previous(); // at the end: to the start
    await previous();
    expect(playing()).toBe(2);
    expect(app.core.calls.at(-1)).toBe('seek 0.0');
  });
});

describe('#115/AK8 repeat', () => {
  const loads = () => app.core.calls.filter((x) => x.startsWith('load')).length;

  it('off at the end of the list: playback ends', async () => {
    await choose(3);
    p().play();
    await playToEnd();
    await load();
    expect(p().isPlaying).toBe(false);
    expect(playing()).toBe(3);
  });

  it('list: after the last track the first follows', async () => {
    c().cycleRepeat();
    expect(c().repeat).toBe('list');
    await choose(3);
    p().play();
    await playToEnd();
    await load();
    expect(playing()).toBe(0);
    expect(p().isPlaying).toBe(true);
  });

  it('track: the track starts over at its end', async () => {
    c().cycleRepeat();
    c().cycleRepeat();
    expect(c().repeat).toBe('track');
    await choose(1);
    p().play();
    const before = loads();
    await playToEnd();
    expect(playing()).toBe(1);
    expect(p().isPlaying).toBe(true);
    expect(loads()).toBe(before);
    const calls = app.core.calls;
    const seek = calls.lastIndexOf('seek 0.0');
    expect(seek).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf('play', seek)).toBeGreaterThan(seek);
  });

  it('track: also a track chosen on its own', async () => {
    c().cycleRepeat();
    c().cycleRepeat();
    const f = c().select(track(2));
    await load();
    await f;
    p().play();
    await playToEnd();
    expect(p().isPlaying).toBe(true);
    expect(app.core.calls.at(-1)).toBe('play');
  });

  it('a track on its own without repeat ends', async () => {
    const f = c().select(track(2));
    await load();
    await f;
    p().play();
    const calls = app.core.calls.length;
    await playToEnd();
    expect(p().isPlaying).toBe(false);
    expect(app.core.calls.slice(calls)).toEqual([]);
  });

  it('track: «Next» by hand still goes to the next track', async () => {
    c().cycleRepeat();
    c().cycleRepeat();
    await choose(1);
    await next();
    expect(playing()).toBe(2);
  });

  it('a third tap switches repeat off; listeners hear of every tap', () => {
    let n = 0;
    c().addListener(() => n++);
    for (let i = 0; i < 3; i++) c().cycleRepeat();
    expect(c().repeat).toBe('off');
    expect(n).toBe(3);
  });
});

describe('#115/AK10 shuffle', () => {
  it('every track of the folder once per pass, then playback ends', async () => {
    await choose(1);
    c().toggleShuffle();
    expect(c().shuffle).toBe(true);
    expect(c().queue?.order[0]).toBe(1);
    p().play();
    const played = [playing()];
    for (let i = 0; i < 5; i++) {
      await playToEnd();
      await load();
      if (!p().isPlaying) break;
      played.push(playing());
    }
    expect(played).toHaveLength(4);
    expect(new Set(played)).toEqual(new Set([0, 1, 2, 3]));
  });

  it('shuffle on before choosing: the chosen track begins the pass', async () => {
    c().toggleShuffle();
    await choose(2);
    expect(c().queue?.shuffled).toBe(true);
    expect(c().queue?.order[0]).toBe(2);
    expect(new Set(c().queue?.order)).toEqual(new Set([0, 1, 2, 3]));
  });

  it('shuffle off: the folder goes on in its order after the track', async () => {
    await choose(1);
    c().toggleShuffle();
    let n = 0;
    c().addListener(() => n++);
    c().toggleShuffle();
    expect(n).toBe(1);
    expect(c().shuffle).toBe(false);
    expect(c().queue).toEqual(PlayQueue.folder(null, 1));
    await next();
    expect(playing()).toBe(2);
  });

  it('without a list shuffle only switches', () => {
    c().toggleShuffle();
    expect(c().shuffle).toBe(true);
    expect(c().queue).toBeNull();
  });

  it('a playlist kept on this device keeps its shuffled order', async () => {
    const pl = app.library.createPlaylist('Band').id;
    app.library.addToPlaylist(pl, [ids[0] as string, ids[1] as string, ids[2] as string]);
    c().toggleShuffle();
    const f = c().playPlaylist(pl, { play: false });
    await load();
    await f;
    const order = c().queue?.order;
    const id = c().setPlaylistShared(pl, false);
    expect(c().queue?.playlistId).toBe(id);
    expect(c().queue?.order).toEqual(order);
  });
});

describe('#115/AK7 the area chosen last', () => {
  it('Player until one is chosen; the choice is stored per device', async () => {
    expect(c().area).toBe('player');
    expect(c().trackArea).toBe('player');
    let n = 0;
    c().addListener(() => n++);
    c().setArea('metronome');
    c().setArea('metronome');
    expect(n).toBe(1);
    expect(c().area).toBe('metronome');
    expect(c().trackArea).toBe('player'); // the metronome is no area of a track
    c().setArea('practice');
    expect(c().trackArea).toBe('practice');
    c().setArea('metronome');
    const device = () => new TextDecoder().decode(store.files.get(DeviceSettings.fileName));
    await eventually(() => device().includes('metronome'), 'area written');
    const again = await loadedApp({ store });
    expect(again.controller.area).toBe('metronome');
    expect(again.library.device.toJson()['area']).toBe('metronome');
  });

  it('an unknown name opens the area Player', () => {
    expect(appAreas).toEqual(['player', 'practice', 'metronome']);
    expect(namedArea(null)).toBe('player');
    expect(namedArea(undefined)).toBe('player');
    expect(namedArea('nope')).toBe('player');
    expect(namedArea('practice')).toBe('practice');
    expect(namedArea('metronome')).toBe('metronome');
  });
});

it('#115/AK3 switching the area changes nothing in playback', async () => {
  await choose(1);
  p().setLoopStart(4);
  p().setLoopEnd(9);
  p().setSpeed(0.75);
  p().play();
  const calls = app.core.calls.length;
  for (const a of [...appAreas, 'player' as const]) c().setArea(a);
  expect(app.core.calls.slice(calls)).toEqual([]);
  expect(p().isPlaying).toBe(true);
  expect(app.core.loop).toEqual([4, 9]);
});
