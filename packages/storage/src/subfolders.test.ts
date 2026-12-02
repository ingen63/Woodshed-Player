// Ported from the library parts of app/test/subfolders_test.dart (#146): subfolders in the library: moving, cycle
// guard, deleting, old files, open and closed per device. Libraries in memory only, never the real library. The pure
// tree rules are in folder-tree.test.ts; the cases between devices follow with the sync engine (M10).
import { MemoryFileStore } from '@woodshed/platform';
import { describe, expect, it } from 'vitest';
import { Library } from './library.ts';
import { SharedState, type Json } from './stamps.ts';
import { bytes, text } from './testing/library-harness.ts';
import { Random } from './testing/random.ts';
import { TrackFolder, type Track } from './track.ts';

const lib = (store: MemoryFileStore, seed = 1) =>
  new Library(store, {
    probe: () => 2.5,
    readSource: async (p) => bytes(`audio ${p}`),
    saveDelay: 0,
    random: new Random(seed),
  });

async function loaded(store = new MemoryFileStore(), seed = 1): Promise<Library> {
  const l = lib(store, seed);
  await l.load();
  return l;
}

const parents = (folders: readonly TrackFolder[]) => Object.fromEntries(folders.map((f) => [f.id, f.parentId]));
const names = (l: Library) => l.folderTree.map((e) => `${'  '.repeat(e.depth)}${e.folder.name}`);
const saved = (store: MemoryFileStore) => JSON.parse(text(store.files.get(Library.indexName))) as { [k: string]: Json };

describe('#146/AK1 new subfolder', () => {
  it('a subfolder lies in the chosen folder; top level without parent', async () => {
    const l = await loaded();
    const rec = l.createFolder('Recordings');
    const day = l.createFolder('2026-11-25', { parentId: rec.id });
    const top = l.createFolder('Other');
    expect(day.parentId).toBe(rec.id);
    expect(top.parentId).toBeNull();
    expect(names(l)).toEqual(['Other', 'Recordings', '  2026-11-25']);
  });

  it('a parent that does not exist gives a folder on the top level', async () => {
    const l = await loaded();
    expect(l.createFolder('x', { parentId: 'nope' }).parentId).toBeNull();
  });

  it('the subfolder survives a restart', async () => {
    const store = new MemoryFileStore();
    const l = await loaded(store);
    const a = l.createFolder('A');
    const b = l.createFolder('B', { parentId: a.id });
    await l.save();
    const again = await loaded(store);
    expect(again.folder(b.id)?.parentId).toBe(a.id);
  });

  it('a track goes into a subfolder like into any folder', async () => {
    const l = await loaded();
    const a = l.createFolder('A');
    const b = l.createFolder('B', { parentId: a.id });
    await l.importFiles(['x.mp3']);
    const t = l.tracks[0] as Track;
    l.moveTracks(new Set([t.id]), b.id);
    expect(l.track(t.id)?.folderId).toBe(b.id);
    expect(l.sortedTracksIn(b.id).map((x) => x.id)).toEqual([t.id]);
    expect(l.sortedTracksIn(a.id)).toEqual([]);
  });

  it('listed tracks follow the tree: a subfolder right after its folder', async () => {
    const l = await loaded();
    const a = l.createFolder('A');
    const z = l.createFolder('Z', { parentId: a.id });
    const b = l.createFolder('B');
    await l.importFiles(['1.mp3']);
    await l.importFiles(['2.mp3']);
    await l.importFiles(['3.mp3']);
    const [t1, t2, t3] = l.tracks as [Track, Track, Track];
    l.moveTracks(new Set([t1.id]), b.id);
    l.moveTracks(new Set([t2.id]), z.id);
    l.moveTracks(new Set([t3.id]), a.id);
    expect(l.listedTracks.map((t) => t.id)).toEqual([t3.id, t2.id, t1.id]);
    expect(l.sortedFolders.map((f) => f.name)).toEqual(['A', 'Z', 'B']);
  });

  it('#147/AK7 folderPath finds or creates the folders along the names', async () => {
    const l = await loaded();
    expect(l.folderPath([])).toBeNull();
    const day = l.folderPath(['Recordings', '2026-11-25']) as string;
    expect(names(l)).toEqual(['Recordings', '  2026-11-25']);
    expect(l.folderPath(['Recordings', '2026-11-25'])).toBe(day);
    const other = l.folderPath(['Recordings', '2026-11-26']) as string;
    expect(other).not.toBe(day);
    expect(names(l)).toEqual(['Recordings', '  2026-11-25', '  2026-11-26']);
    // a folder of the same name elsewhere is not the one on the path
    l.createFolder('2026-11-27');
    expect(l.folder(l.folderPath(['Recordings', '2026-11-27']) as string)?.parentId).toBe(l.folderPath(['Recordings']));
  });
});

describe('#146/AK3 moving folders', () => {
  it('into another folder and back to the top level', async () => {
    const store = new MemoryFileStore();
    const l = await loaded(store);
    const a = l.createFolder('A');
    const b = l.createFolder('B');
    expect(l.moveFolder(b.id, a.id)).toBe(true);
    expect(l.folder(b.id)?.parentId).toBe(a.id);
    expect(l.moveFolder(b.id, null)).toBe(true);
    expect(l.folder(b.id)?.parentId).toBeNull();
    await l.save();
    expect((await loaded(store)).folder(b.id)?.parentId).toBeNull();
  });

  it('the folder takes its subfolders and tracks with it', async () => {
    const l = await loaded();
    const a = l.createFolder('A');
    const b = l.createFolder('B');
    const c = l.createFolder('C', { parentId: b.id });
    await l.importFiles(['x.mp3']);
    l.moveTracks(new Set([l.tracks[0]!.id]), c.id);
    l.moveFolder(b.id, a.id);
    expect(names(l)).toEqual(['A', '  B', '    C']);
    expect(l.tracks[0]?.folderId).toBe(c.id);
  });

  it('a move tells the listeners once', async () => {
    const l = await loaded();
    const a = l.createFolder('A');
    const b = l.createFolder('B');
    let calls = 0;
    l.addListener(() => calls++);
    l.moveFolder(b.id, a.id);
    expect(calls).toBe(1);
  });

  it('moving where it already is changes nothing', async () => {
    const l = await loaded();
    const a = l.createFolder('A');
    const b = l.createFolder('B', { parentId: a.id });
    let calls = 0;
    l.addListener(() => calls++);
    expect(l.moveFolder(b.id, a.id)).toBe(true);
    expect(calls).toBe(0);
  });

  it('a folder that does not exist does not move', async () => {
    const l = await loaded();
    const a = l.createFolder('A');
    expect(l.moveFolder('nope', a.id)).toBe(false);
    expect(l.canMoveFolder('nope', null)).toBe(false);
    expect(l.moveFolder(a.id, 'nope')).toBe(false);
    expect(l.folder(a.id)?.parentId).toBeNull();
  });
});

describe('#146/AK4 no cycles', () => {
  it('not into itself and not into one of its subfolders', async () => {
    const l = await loaded();
    const a = l.createFolder('A');
    const b = l.createFolder('B', { parentId: a.id });
    const c = l.createFolder('C', { parentId: b.id });
    let calls = 0;
    l.addListener(() => calls++);
    for (const target of [a.id, b.id, c.id]) {
      expect(l.canMoveFolder(a.id, target)).toBe(false);
      expect(l.moveFolder(a.id, target)).toBe(false);
    }
    expect(calls).toBe(0);
    expect(parents(l.folders)).toEqual({ [a.id]: null, [b.id]: a.id, [c.id]: b.id });
    // the other way round is fine
    expect(l.canMoveFolder(c.id, a.id)).toBe(true);
    expect(l.canMoveFolder(b.id, null)).toBe(true);
  });
});

describe('#146/AK5 deleting a folder with subfolders', () => {
  it('counts tracks and subfolders at every depth', async () => {
    const l = await loaded();
    const a = l.createFolder('A');
    const b = l.createFolder('B', { parentId: a.id });
    const c = l.createFolder('C', { parentId: b.id });
    const other = l.createFolder('Other');
    for (const n of ['1', '2', '3', '4']) await l.importFiles([`${n}.mp3`]);
    const [t1, t2, t3, t4] = l.tracks as [Track, Track, Track, Track];
    l.moveTracks(new Set([t1.id]), a.id);
    l.moveTracks(new Set([t2.id]), b.id);
    l.moveTracks(new Set([t3.id]), c.id);
    l.moveTracks(new Set([t4.id]), other.id);
    expect(l.folderContents(a.id)).toEqual({ tracks: 3, folders: 2 });
    expect(l.folderContents(b.id)).toEqual({ tracks: 2, folders: 1 });
    expect(l.folderContents(c.id)).toEqual({ tracks: 1, folders: 0 });
  });

  it('removes the folder and everything below it, nothing else', async () => {
    const store = new MemoryFileStore();
    const l = await loaded(store);
    const a = l.createFolder('A');
    const b = l.createFolder('B', { parentId: a.id });
    l.createFolder('C', { parentId: b.id });
    const other = l.createFolder('Other');
    const inOther = l.createFolder('In other', { parentId: other.id });
    await l.importFiles(['1.mp3']);
    await l.importFiles(['2.mp3']);
    const [t1, t2] = l.tracks as [Track, Track];
    l.moveTracks(new Set([t1.id]), b.id);
    l.moveTracks(new Set([t2.id]), inOther.id);
    l.deleteFolder(a.id);
    expect(names(l)).toEqual(['Other', '  In other']);
    expect(l.track(t1.id)?.folderId).toBeNull();
    expect(l.track(t2.id)?.folderId).toBe(inOther.id);
    await l.save();
    const again = await loaded(store);
    expect(names(again)).toEqual(['Other', '  In other']);
    expect([...again.state.folders.values()].filter((r) => !r.alive)).toHaveLength(3);
  });
});

describe('#146/AK6 folders with the same name', () => {
  it('in different parents and on the same level', async () => {
    const l = await loaded();
    const a = l.createFolder('Same');
    const b = l.createFolder('Same');
    const c = l.createFolder('Same', { parentId: a.id });
    l.createFolder('Same', { parentId: b.id });
    l.createFolder('Same', { parentId: c.id });
    expect(l.folderTree).toHaveLength(5);
    expect(l.moveFolder(b.id, c.id)).toBe(true);
    expect(Math.max(...l.folderTree.map((e) => e.depth))).toBe(3);
  });
});

describe('#146/AK7 a library.json without subfolders', () => {
  it('folders without a parent are written as before', async () => {
    const store = new MemoryFileStore();
    const l = await loaded(store);
    l.createFolder('A');
    await l.save();
    const rec = Object.values(saved(store)['folders'] as object)[0] as { values: object };
    expect(Object.keys(rec.values).sort()).toEqual(['name', 'sync']);
  });

  it('a file of the former version is read unchanged, all folders on the top level', async () => {
    const store = new MemoryFileStore();
    const stamp = '2026-03-01T00:00:00.000Z-0000-aaaaaaaaaaaaaaaa';
    const old = {
      formatVersion: SharedState.formatVersion,
      tracks: {},
      folders: Object.fromEntries(
        ['A', 'B', 'C'].map((n) => [
          `F-${n}`,
          { values: { name: n, sync: true }, stamps: { name: stamp, sync: stamp } },
        ]),
      ),
      settings: { values: {}, stamps: {} },
    };
    store.files.set(Library.indexName, bytes(JSON.stringify(SharedState.fromJson(old).toJson())));
    const l = await loaded(store);
    expect(l.lastError).toBeNull();
    expect(names(l)).toEqual(['A', 'B', 'C']);
    expect(l.folders.every((f) => f.parentId === null)).toBe(true);
    await l.save();
    const again = SharedState.fromJson(saved(store));
    expect([...again.folders.values()].every((r) => !r.values.has('parent'))).toBe(true);
  });

  it('a folder moved back to the top level clears its stamped parent', async () => {
    const l = await loaded();
    const a = l.createFolder('A');
    const b = l.createFolder('B', { parentId: a.id });
    await l.save();
    l.moveFolder(b.id, null);
    await l.save();
    const r = l.state.folders.get(b.id)!;
    expect(r.values.has(TrackFolder.parentField)).toBe(true);
    expect(r.values.get(TrackFolder.parentField)).toBeNull();
  });
});

describe('#146/AK2 open and closed per device', () => {
  it('a closed folder stays closed after a restart, only on this device', async () => {
    const store = new MemoryFileStore();
    const l = await loaded(store);
    const a = l.createFolder('A');
    const b = l.createFolder('B', { parentId: a.id });
    expect(l.folderClosed(b.id)).toBe(false);
    let calls = 0;
    l.addListener(() => calls++);
    await l.setFolderClosed(b.id, true);
    await l.setFolderClosed(b.id, true);
    expect(calls).toBe(1);
    await l.save();
    const again = await loaded(store);
    expect(again.folderClosed(b.id)).toBe(true);
    expect(again.folderClosed(a.id)).toBe(false);
    // device-local: not in the shared state
    expect(JSON.stringify(again.state.toJson())).not.toContain('closed');
    await again.setFolderClosed(b.id, false);
    expect((await loaded(store)).folderClosed(b.id)).toBe(false);
  });
});
