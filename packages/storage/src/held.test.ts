// Ported from the group «#107 held records in the library itself» of app/test/sync_test.dart: own records the purge
// horizon of another device would kill are held back until the user keeps or removes them. Libraries in memory, never
// the real library; the cases through the cloud follow with the sync engine (M10).
import { MemoryFileStore, type StorageInfo } from '@woodshed/platform';
import { beforeEach, describe, expect, it } from 'vitest';
import { DeviceSettings } from './device-settings.ts';
import { Library } from './library.ts';
import { PlaybackSettings } from './playback-settings.ts';
import { Hlc, SharedState, type Json } from './stamps.ts';
import { bytes, text } from './testing/library-harness.ts';
import type { Track } from './track.ts';

let clock = new Date(Date.UTC(2026, 10, 1));
const sources = new Map<string, Uint8Array>();
const DAY = 86_400_000;

/** A library on `store` with the test clock. */
const open = (store: MemoryFileStore, saveDelay = 0) =>
  new Library(store, {
    probe: () => 2.5,
    readSource: async (s) => sources.get(s) ?? null,
    now: () => clock,
    saveDelay,
  });

/** A store whose used storage cannot be measured. */
class NoStorageInfo extends MemoryFileStore {
  override storageInfo(): Promise<StorageInfo> {
    return Promise.reject(new Error('no info'));
  }
}

/** A store whose writes of library.json fail once `fail` is set. */
class FailingIndex extends MemoryFileStore {
  fail = false;
  override async write(name: string, b: Uint8Array): Promise<void> {
    if (this.fail && name === Library.indexName) throw new Error('disk full');
    return super.write(name, b);
  }
}

beforeEach(() => {
  clock = new Date(Date.UTC(2026, 10, 1));
  sources.clear();
});

describe('#107 held records in the library itself', () => {
  /** A library that has synced, with Y and folder G held back and T known to the other side, whose horizon lies a
   *  day ahead of the clock. */
  async function held(
    o: { saveDelay?: number; store?: MemoryFileStore } = {},
  ): Promise<[Library, MemoryFileStore, Track, Track, string, Hlc]> {
    const s = o.store ?? new MemoryFileStore();
    const lib = open(s, o.saveDelay ?? 0);
    await lib.load();
    sources.set('y.mp3', bytes('audio y'));
    sources.set('t.mp3', bytes('audio t'));
    const r = await lib.importFiles(['y.mp3', 't.mp3']);
    const y = r.imported.find((t) => t.title === 'y') as Track;
    const t = r.imported.find((x) => x.title === 't') as Track;
    const g = lib.createFolder('G').id;
    lib.flush();
    await lib.markSynced();
    const horizon = new Hlc(clock.getTime() + DAY, 0, 'ffffffffffffffff');
    await lib.mergeRemote(new SharedState({ tracks: new Map([[t.id, lib.state.tracks.get(t.id)!]]), purged: horizon }));
    expect(lib.device.heldTracks).toEqual(new Set([y.id]));
    expect(lib.device.heldFolders).toEqual(new Set([g]));
    return [lib, s, y, t, g, horizon];
  }

  it('#107 a failed write of «Keep» or «Remove» is reported', async () => {
    for (const which of ['keep', 'remove'] as const) {
      const store = new FailingIndex();
      const [lib] = await held({ store });
      store.fail = true;
      await (which === 'keep' ? lib.keepHeld() : lib.removeHeld());
      expect(lib.lastError, which).toEqual({ kind: 'saveFailed', detail: 'Error: disk full' });
      expect(lib.device.heldTracks.size, which).toBe(0);
    }
  });

  it('#107 nothing held: «Keep» and «Remove» do nothing', async () => {
    const lib = open(new MemoryFileStore());
    await lib.load();
    let changes = 0;
    let notes = 0;
    lib.onLocalChange = () => changes++;
    lib.addListener(() => notes++);
    await lib.keepHeld();
    await lib.removeHeld();
    expect([changes, notes]).toEqual([0, 0]);
  });

  it('#107 the held records are named, folders first, and left out of the shared state', async () => {
    const [lib, , y, t, g] = await held();
    expect(lib.heldNames).toEqual(['G', 'y']);
    expect(lib.state.tracks.has(y.id)).toBe(false);
    expect(lib.state.tracks.has(t.id)).toBe(true);
    expect(lib.state.folders.has(g)).toBe(false);
    // the same state is given again while nothing changes
    expect(lib.state).toBe(lib.state);
    expect(lib.uploadable(lib.track(y.id) as Track)).toBe(false);
  });

  it('#107 «Keep» after a restart: stamped after the horizon, saved, a sync is requested', async () => {
    const [, store, y, , g, horizon] = await held();
    const lib = open(store);
    await lib.load();
    expect(lib.device.heldTracks).toEqual(new Set([y.id]));
    let changes = 0;
    lib.onLocalChange = () => changes++;
    await lib.keepHeld();
    expect(changes).toBe(1);
    const other = open(store);
    await other.load();
    for (const l of [lib, other]) {
      expect(l.state.tracks.get(y.id)!.latest!.gt(horizon)).toBe(true);
      expect(l.state.folders.get(g)!.latest!.gt(horizon)).toBe(true);
      expect(l.device.heldTracks.size).toBe(0);
      expect(l.device.heldFolders.size).toBe(0);
    }
  });

  it('#107 «Remove»: files, cache lists and held lists cleaned up, saved at once, other changes kept', async () => {
    const [lib, store, y, t, g] = await held({ saveDelay: 3600_000 });
    store.files.set(`Tracks/${y.id}.artwork`, bytes('art'));
    await lib.setKeepOffline(new Set([y.id]), true);
    // a change of another track not yet saved
    lib.updateSettings(t.id, new PlaybackSettings({ speed: 0.5 }));
    await lib.removeHeld();
    expect([...store.files.keys()].filter((k) => k.includes(y.id))).toEqual([]);
    expect(lib.device.keepOffline.has(y.id)).toBe(false);
    expect(lib.device.heldTracks.size).toBe(0);
    expect(lib.device.heldFolders.size).toBe(0);
    expect(lib.track(t.id)?.settings.speed).toBe(0.5);
    expect(lib.storage?.used).toBe((await store.storageInfo()).used);
    const again = open(store);
    await again.load();
    expect(again.track(y.id)).toBeNull();
    expect(again.state.folders.get(g)).toBeUndefined();
    expect(again.device.heldTracks.size).toBe(0);
    lib.dispose();
  });

  it('#107 «Remove» tells the UI even when the storage cannot be measured', async () => {
    const [lib, , y] = await held({ store: new NoStorageInfo() });
    let notes = 0;
    lib.addListener(() => notes++);
    await lib.removeHeld();
    expect(lib.track(y.id)).toBeNull();
    expect(notes).toBeGreaterThan(0);
  });

  it('#107 after a restart only held records still there and alive stay held', async () => {
    const [lib, store, y, , g] = await held();
    lib.deleteFolder(g);
    const again = open(store);
    await again.load();
    expect(again.device.heldTracks).toEqual(new Set([y.id]));
    expect(again.device.heldFolders.size).toBe(0);
    // ids without a record (device.json from elsewhere) are dropped
    const d = JSON.parse(text(store.files.get(DeviceSettings.fileName))) as { [k: string]: Json };
    d['heldTracks'] = [y.id, 'nope'];
    d['heldFolders'] = ['nope'];
    store.files.set(DeviceSettings.fileName, bytes(JSON.stringify(d)));
    const third = open(store);
    await third.load();
    expect(third.device.heldTracks).toEqual(new Set([y.id]));
    expect(third.device.heldFolders.size).toBe(0);
  });

  it('#107 a missing or unreadable library.json leaves nothing held', async () => {
    for (const contents of [null, bytes('{damaged')]) {
      const [, store, y] = await held();
      if (contents === null) store.files.delete(Library.indexName);
      else store.files.set(Library.indexName, contents);
      const again = open(store);
      await again.load();
      expect(again.device.heldTracks.size).toBe(0);
      expect(again.device.heldFolders.size).toBe(0);
      expect(again.state.tracks.get(y.id)).toBeUndefined();
    }
  });
});
