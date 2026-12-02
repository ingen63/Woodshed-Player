// #121: files dragged in from outside onto a playlist or folder, ported from app/test/file_drop_test.dart (the
// controller part; messages of the native part are tested with the platform, M5). Library in memory, the core a
// fake; never the real library.
import { type FileDropTarget, MemoryFileStore, type Point } from '@woodshed/platform';
import type { ImportResult } from '@woodshed/storage';
import { describe, expect, it } from 'vitest';
import { AppController } from './app-controller.ts';
import { eventually, loadedApp, src, TestApp } from './testing/test-app.ts';

/** Runs `work`, finishing the load of the first track it may start. */
async function settleWork<T>(a: TestApp, work: Promise<T>): Promise<T> {
  let result: T | undefined;
  let done = false;
  void work.then((r) => {
    result = r;
    done = true;
  });
  await eventually(() => {
    a.finishLoads();
    return done;
  }, 'drop finished');
  return result as T;
}

const drop = (a: TestApp, paths: string[], target: FileDropTarget | null): Promise<ImportResult> =>
  settleWork(a, a.controller.dropFiles(paths, target));

const titles = (a: TestApp, playlistId: string) => a.library.playlistTracks(playlistId).map((t) => t.title);

async function add(a: TestApp, name: string, folderId: string | null = null): Promise<string> {
  const r = await settleWork(a, a.controller.importFiles([src(name)], { folderId }));
  return r.tracks[0]?.id as string;
}

const playlist = (playlistId: string, at: number | null = null): FileDropTarget => ({
  kind: 'playlist',
  playlistId,
  at,
});
const folder = (folderId: string | null): FileDropTarget => ({ kind: 'folder', folderId });

function storedFiles(store: MemoryFileStore): number {
  return [...store.files.keys()].filter((k) => k.startsWith('Tracks/') && !k.endsWith('.jpg')).length;
}

describe('#121 files dropped on a playlist', () => {
  it('#121/AK1 dropped files are in the library and in the playlist where they were dropped, in their order', async () => {
    const a = await loadedApp();
    const x = await add(a, 'x.mp3');
    const y = await add(a, 'y.mp3');
    const p = a.library.createPlaylist('Band');
    a.library.addToPlaylist(p.id, [x, y]);

    const r = await drop(a, [src('c.mp3'), src('a.mp3'), src('b.mp3')], playlist(p.id, 1));
    expect(r.tracks.map((t) => t.title)).toEqual(['c', 'a', 'b']);
    expect(a.library.tracks).toHaveLength(5);
    expect(titles(a, p.id)).toEqual(['x', 'c', 'a', 'b', 'y']);

    await drop(a, [src('d.mp3')], playlist(p.id));
    expect(titles(a, p.id)).toEqual(['x', 'c', 'a', 'b', 'y', 'd']);
    await drop(a, [src('e.mp3')], playlist(p.id, 0));
    expect(titles(a, p.id)[0]).toBe('e');
  });

  it('#121/AK2 a track already in the library is not stored again; the present one goes into the playlist', async () => {
    const store = new MemoryFileStore();
    const a = await loadedApp({ store });
    const x = await add(a, 'x.mp3');
    const p = a.library.createPlaylist('Band');
    expect(storedFiles(store)).toBe(1);

    const r = await drop(a, [src('copy of x.mp3', 'audio x.mp3'), src('n.mp3')], playlist(p.id));
    expect(r.duplicates.map((t) => t.id)).toEqual([x]);
    expect(r.tracks[0]?.id).toBe(x);
    expect(a.library.tracks).toHaveLength(2);
    expect(storedFiles(store)).toBe(2);
    expect(titles(a, p.id)).toEqual(['x', 'n']);
    expect(a.library.playlist(p.id)?.entries[0]).toBe(x);
  });

  it('#121/AK5 broken files are reported as in a normal import; the others still go into the playlist', async () => {
    const a = await loadedApp();
    const p = a.library.createPlaylist('Band');
    const r = await drop(a, [src('a.mp3'), 'missing.mp3', src('b.mp3')], playlist(p.id));
    expect(r.failed).toEqual(['missing.mp3']);
    expect(a.controller.message).toEqual({ kind: 'importFailed', files: ['missing.mp3'] });
    expect(titles(a, p.id)).toEqual(['a', 'b']);
  });
});

describe('#121 files dropped on a folder', () => {
  it('#121/AK3 dropped files land in the folder, tracks already present move there', async () => {
    const a = await loadedApp();
    const f = a.library.createFolder('Etudes');
    const g = a.library.createFolder('Songs');
    const x = await add(a, 'x.mp3', g.id);
    const r = await drop(a, [src('a.mp3'), src('copy of x.mp3', 'audio x.mp3')], folder(f.id));
    expect(r.imported.map((t) => t.folderId)).toEqual([f.id]);
    expect(a.library.track(x)?.folderId).toBe(f.id);
    expect(a.library.sortedTracksIn(f.id).map((t) => t.title)).toEqual(['a', 'x']);
    expect(a.library.sortedTracksIn(g.id)).toEqual([]);

    await drop(a, [src('b.mp3')], folder(null));
    expect(a.library.sortedTracksIn(null).map((t) => t.title)).toEqual(['b']);
    expect(a.library.playlists).toEqual([]);
  });

  it('#121 without a target the files only come into the library; tracks present stay where they are (#22)', async () => {
    const a = await loadedApp();
    const g = a.library.createFolder('Songs');
    const x = await add(a, 'x.mp3', g.id);
    const r = await drop(a, [src('a.mp3'), src('copy of x.mp3', 'audio x.mp3')], null);
    expect(r.imported.map((t) => t.folderId)).toEqual([null]);
    expect(a.library.track(x)?.folderId).toBe(g.id);
  });
});

describe('#121 dragging over the window', () => {
  it('#121/AK4 the target under the files is highlighted while they hover, and gets them when dropped', async () => {
    const a = await loadedApp();
    const p = a.library.createPlaylist('Band');
    const asked: Point[] = [];
    a.controller.dropTargetAt = (o) => {
      asked.push(o);
      return o.y < 100 ? playlist(p.id) : null;
    };
    const drag = a.files.fileDrag as NonNullable<typeof a.files.fileDrag>;
    expect(a.controller.fileDropHover.value).toBeNull();

    drag({ kind: 'over', position: { x: 5, y: 50 } });
    expect(a.controller.fileDropHover.value).toEqual(playlist(p.id));
    drag({ kind: 'over', position: { x: 5, y: 150 } });
    expect(a.controller.fileDropHover.value).toBeNull();
    drag({ kind: 'over', position: { x: 5, y: 60 } });
    drag({ kind: 'leave' });
    expect(a.controller.fileDropHover.value).toBeNull();

    drag({ kind: 'over', position: { x: 5, y: 70 } });
    drag({ kind: 'drop', paths: [src('a.mp3')], position: { x: 5, y: 80 } });
    expect(a.controller.fileDropHover.value).toBeNull();
    expect(asked.at(-1)).toEqual({ x: 5, y: 80 });
    await eventually(() => {
      a.finishLoads();
      return titles(a, p.id).length > 0;
    }, 'in the playlist');
    expect(titles(a, p.id)).toEqual(['a']);

    drag({ kind: 'drop', paths: [src('b.mp3')], position: null });
    await eventually(() => {
      a.finishLoads();
      return a.library.tracks.length === 2;
    }, 'in the library');
    expect(asked.at(-1)).toEqual({ x: 5, y: 80 });
    expect(titles(a, p.id)).toEqual(['a']);
  });

  it('#121 the window starts without a target and frees the hover when closed', () => {
    const a = new TestApp();
    expect(a.controller.dropTargetAt({ x: 0, y: 0 })).toBeNull();
    const c = new AppController({
      library: a.library,
      player: a.player,
      metronome: a.controller.metronome,
      files: a.files,
    });
    expect(a.files.fileDrag).not.toBeNull();
    c.dispose();
    expect(a.files.fileDrag).toBeNull();
    expect(() => c.fileDropHover.addListener(() => undefined)).toThrow();
    expect(() => c.windowTitle.addListener(() => undefined)).toThrow();
  });
});
