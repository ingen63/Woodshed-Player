// #61, #175: rules of the app controller one per test, found by mutation testing (make mutants-ts), as
// app/test/app_controller_rules_test.dart. Libraries in memory, never the real library.
import { WpCode } from '@woodshed/audio-web';
import { MemoryFileStore } from '@woodshed/platform';
import { Library, type Track } from '@woodshed/storage';
import { describe, expect, it } from 'vitest';
import { PlayQueue } from '../domain/index.ts';
import { AppController, noSync, type SyncPort } from './app-controller.ts';
import { eventually, loadedApp, settle, sources, src, TestApp, withCover } from './testing/test-app.ts';

async function finish<T>(a: TestApp, work: Promise<T>, duration = 30): Promise<T> {
  let done = false;
  let result: T | undefined;
  void work.then((r) => {
    result = r;
    done = true;
  });
  await eventually(() => {
    a.finishLoads(duration);
    return done;
  }, 'finished');
  return result as T;
}

async function withTracks(names: string[]): Promise<[TestApp, string[]]> {
  const a = await loadedApp();
  a.library.sortOrder = 'alphabetical';
  const r = await a.library.importFiles(names.map((n) => src(`${n}.mp3`)));
  return [a, r.imported.map((t) => t.id)];
}

describe('#175 sync without an account', () => {
  it('does nothing and loads no file', async () => {
    expect(noSync.status).toBe('off');
    const started = noSync.start();
    expect(started).toBeInstanceOf(Promise);
    expect(await started).toBeUndefined();
    const fetched = noSync.fetchAudio({} as Track);
    expect(fetched).toBeInstanceOf(Promise);
    expect(await fetched).toBe(false);
    expect(noSync.resumed()).toBeUndefined();
    expect(noSync.localChanged()).toBeUndefined();
    expect(noSync.dispose()).toBeUndefined();
  });

  it('a sync waiting offline from the start does not go on before something played (#54/AK5)', async () => {
    let resumed = 0;
    const a = await loadedApp({ sync: () => ({ ...noSync, status: 'offline', resumed: () => void resumed++ }) });
    a.player.notifyListeners();
    expect(resumed).toBe(0);
  });
});

describe('#175 the controller on its own', () => {
  it('without a random source shuffle still plays every track once', async () => {
    const t = new TestApp();
    await t.library.load();
    const c = new AppController({
      library: t.library,
      player: t.player,
      metronome: t.controller.metronome,
      files: t.files,
    });
    await t.library.importFiles(['p', 'q', 'r', 's', 'u', 'v'].map((n) => src(`${n}.mp3`)));
    const pl = t.library.createPlaylist('L').id;
    t.library.addToPlaylist(
      pl,
      t.library.tracks.map((x) => x.id),
    );
    c.toggleShuffle();
    for (let i = 0; i < 5; i++) {
      await finish(t, c.playPlaylist(pl, { play: false }));
      const order = [...(c.queue as PlayQueue).order];
      expect(order.sort()).toEqual([0, 1, 2, 3, 4, 5]);
    }
  });

  it('the window title is the app name until the build info is read; closed before, it is never shown', async () => {
    const a = new TestApp({ build: { tag: null, date: '2026-12-02', commit: 'abc1234' } });
    expect(a.controller.windowTitle.value).toBe('Woodshed Player');
    a.controller.dispose();
    await settle();
    expect(a.files.windowTitles).toEqual([]);
  });

  it('closed: the player is no longer heard', async () => {
    let resumed = 0;
    let status: SyncPort['status'] = 'idle';
    const a = await loadedApp({
      sync: () => ({
        ...noSync,
        get status() {
          return status;
        },
        resumed: () => void resumed++,
      }),
    });
    await finish(a, a.controller.importFiles([src('a.mp3')]));
    a.player.play();
    a.tick();
    a.controller.dispose();
    status = 'offline';
    a.player.pause();
    expect(resumed).toBe(0);
  });
});

describe('#24 #175 the loaded track', () => {
  it('nothing loaded: no track, no title, no cover', async () => {
    const a = await loadedApp();
    expect(a.controller.currentTrack).toBeNull();
    expect(a.controller.currentTitle).toBeNull();
    expect(a.controller.currentArtwork).toBeNull();
  });

  it('an edited title shows at once; a file outside the library shows the player title', async () => {
    const a = await loadedApp();
    await finish(a, a.controller.importFiles([src('a.mp3')]));
    const id = a.player.trackId as string;
    a.library.editMetadata(id, { title: 'New', artist: null });
    expect(a.player.title).toBe('a');
    expect(a.controller.currentTitle).toBe('New');
    await finish(a, a.player.load('elsewhere.mp3', { title: 'Loose' }));
    expect(a.controller.currentTrack).toBeNull();
    expect(a.controller.currentTitle).toBe('Loose');
  });

  it('the cover of the loaded track (a store with paths, as on the desktop)', async () => {
    const store = new MemoryFileStore();
    const localPath: (name: string) => string = (name) => `/lib/${name}`;
    store.localPath = localPath as MemoryFileStore['localPath'];
    const a = await loadedApp({ store });
    sources.set('c.mp3', withCover('audio c', [1, 2, 3]));
    await finish(a, a.controller.importFiles(['c.mp3']));
    const t = a.controller.currentTrack as Track;
    expect(t.hasArtwork).toBe(true);
    expect(a.controller.currentArtwork).toBe(`/lib/${Library.artworkNameFor(t.id)}`);
  });
});

describe('#115/AK9 #114 rules of the queue', () => {
  it('a track chosen at the top of its folder plays within it', async () => {
    const [a, ids] = await withTracks(['A', 'B']);
    await finish(a, a.controller.selectInFolder(a.library.track(ids[0] as string) as Track));
    expect(a.controller.queue).toEqual(PlayQueue.folder(null, 0));
  });

  it('a track that is no longer in its folder list is chosen on its own', async () => {
    const [a, ids] = await withTracks(['A', 'B']);
    const t = a.library.track(ids[1] as string) as Track;
    a.controller.deleteTracks(new Set([t.id]));
    await finish(a, a.controller.selectInFolder(t));
    expect(a.controller.queue).toBeNull();
    expect(a.core.calls.filter((c) => c.startsWith('load'))).toHaveLength(1);
  });

  it('the track playing removed from the playlist: «Next» goes on after its old row', async () => {
    const [a, ids] = await withTracks(['A', 'B', 'C']);
    const pl = a.library.createPlaylist('L').id;
    a.library.addToPlaylist(pl, ids);
    await finish(a, a.controller.playPlaylist(pl, { index: 1, play: false }));
    a.library.removeFromPlaylist(pl, 1); // A, C
    await finish(a, a.controller.next());
    expect(a.player.trackId).toBe(ids[1]); // nothing after row 1 of A, C: stays, at its end
    expect(a.core.calls.at(-1)).toBe('seek 30.0');
  });

  it('a shuffled list with a moved row goes on in its shuffled order', async () => {
    const [a, ids] = await withTracks(['A', 'B', 'C', 'D', 'E', 'F']);
    const pl = a.library.createPlaylist('L').id;
    a.library.addToPlaylist(pl, ids);
    a.controller.toggleShuffle();
    await finish(a, a.controller.playPlaylist(pl, { index: 2, play: false }));
    const order = (a.controller.queue as PlayQueue).order;
    const playing = a.player.trackId as string;
    // a row for the track playing where the shuffled next track differs from the plain next row
    const fits = (rows: string[]) => {
      const i = rows.indexOf(playing);
      const next = order[order.indexOf(i) + 1];
      return next !== undefined && next !== i + 1 && i !== 2;
    };
    const plain = [...ids];
    plain.splice(2, 1);
    const to = [0, 1, 3, 4, 5].find((d) => fits([...plain.slice(0, d), playing, ...plain.slice(d)])) as number;
    expect(to).toBeDefined();
    a.library.movePlaylistEntry(pl, 2, to > 2 ? to + 1 : to);
    const rows = a.library.playlistTracks(pl).map((t) => t.id);
    expect(fits(rows)).toBe(true);
    await finish(a, a.controller.next());
    expect(a.player.trackId).toBe(rows[order[order.indexOf(rows.indexOf(playing)) + 1] as number]);
  });

  it('a list whose first load failed: «Next» and «Previous» do nothing without a track', async () => {
    const [a, ids] = await withTracks(['A', 'B']);
    const pl = a.library.createPlaylist('L').id;
    a.library.addToPlaylist(pl, ids);
    const f = a.controller.playPlaylist(pl, { index: 0 });
    await eventually(() => a.core.loadState === WpCode.loadRunning, 'loading');
    a.core.failLoad(-3);
    a.tick();
    expect(await f).toBe(false);
    expect(a.controller.queue).not.toBeNull();
    const calls = a.core.calls.length;
    a.controller.cycleRepeat(); // the list would wrap around from its first row
    await a.controller.previous();
    await a.controller.next();
    expect(a.core.calls.slice(calls)).toEqual([]);
  });

  it('repeat «list»: «Next» after the last track and «Previous» before the first wrap around', async () => {
    const [a, ids] = await withTracks(['A', 'B', 'C']);
    a.controller.cycleRepeat();
    await finish(a, a.controller.selectInFolder(a.library.track(ids[2] as string) as Track));
    await finish(a, a.controller.next());
    expect(a.player.trackId).toBe(ids[0]);
    await finish(a, a.controller.previous());
    expect(a.player.trackId).toBe(ids[2]);
  });

  it('a track on its own: «Previous» at its start goes to its start', async () => {
    const [a, ids] = await withTracks(['A']);
    await finish(a, a.controller.select(a.library.track(ids[0] as string) as Track));
    await a.controller.previous();
    expect(a.core.calls.at(-1)).toBe('seek 0.0');
  });

  it('the queue changed while loading: the load does not start playing', async () => {
    const [a, ids] = await withTracks(['A', 'B']);
    const pl = a.library.createPlaylist('L').id;
    a.library.addToPlaylist(pl, ids);
    const f = a.controller.playPlaylist(pl);
    a.controller.toggleShuffle();
    expect(await finish(a, f)).toBe(true);
    expect(a.player.isPlaying).toBe(false);
  });

  it('a playlist kept on this device while nothing plays; a deleted playlist sorted', async () => {
    const [a, ids] = await withTracks(['A', 'B']);
    const pl = a.library.createPlaylist('L').id;
    a.library.addToPlaylist(pl, ids);
    expect(a.controller.setPlaylistShared(pl, false)).not.toBe(pl);
    expect(a.controller.queue).toBeNull();
    const other = a.library.createPlaylist('M').id;
    a.library.addToPlaylist(other, ids);
    await finish(a, a.controller.playPlaylist(other, { play: false }));
    a.library.deletePlaylist(other);
    expect(() => a.controller.sortPlaylist(other, 'title')).not.toThrow();
    expect(a.controller.queue?.playlistId).toBe(other);
  });

  it('sorting a playlist while nothing plays changes no queue', async () => {
    const [a, ids] = await withTracks(['A', 'B']);
    const pl = a.library.createPlaylist('L').id;
    a.library.addToPlaylist(pl, ids);
    a.controller.sortPlaylist(pl, 'title', { descending: true });
    expect(a.library.playlistTracks(pl).map((t) => t.title)).toEqual(['B', 'A']);
    expect(a.controller.queue).toBeNull();
  });
});

describe('#37 #39 #42 loading', () => {
  it('#39/AK4: once the download got through, the row stops showing it before the track is loaded', async () => {
    const other = await loadedApp({ store: new MemoryFileStore() });
    await other.library.importFiles([src('Etude.mp3')]);
    let a: TestApp | null = null;
    const sync: SyncPort = {
      ...noSync,
      status: 'idle',
      fetchAudio: async (t) => {
        const name = Library.trackName(t.fileName);
        await (a as TestApp).store.write(name, (await other.store.read(name)) as Uint8Array);
        await (a as TestApp).library.load();
        return true;
      },
    };
    a = await loadedApp({ sync: () => sync });
    await a.library.mergeRemote(other.library.state);
    const t = a.library.tracks[0] as Track;
    const seen: (string | null)[] = [];
    a.controller.addListener(() => seen.push((a as TestApp).controller.fetching));
    const f = a.controller.select(t);
    await eventually(() => (a as TestApp).player.isLoading, 'loading');
    expect(seen).toEqual([t.id, null]);
    a.finishLoads();
    expect(await f).toBe(true);
    expect(a.player.trackId).toBe(t.id);
  });

  it('#42/AK5: a load that fails leaves the duration unknown', async () => {
    const a = await loadedApp({ duration: null });
    await finish(a, a.controller.importFiles([src('a.wav')]), 6);
    const b = (await a.library.importFiles([src('b.wav')])).imported[0] as Track;
    const f = a.controller.select(b);
    await eventually(() => a.core.loadState === WpCode.loadRunning, 'loading');
    a.core.failLoad(-3);
    a.tick();
    expect(await f).toBe(false);
    expect(a.library.track(b.id)?.duration).toBe(0);
  });
});
