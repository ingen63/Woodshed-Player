// What the library keeps for this device only (device.json, never library.json or the shared state) and the files of
// this device: the library groups of app/test/pwa_test.dart (#39/AK3 cache, #110 install hint), the setters of the
// UI tests that remember a choice per device (#113, #115/AK7, #123, #129, #146, #147/AK9, #156, #54/AK7, #53), the
// upload rules of app/test/library_rules_test.dart and sync_test.dart (#37/AK5), `addAudio` (#39/AK4), the bytes of a
// folder (#54/AK10) and the restore of a backup (#54/AK9). The cloud is replaced by a function `inCloud`; the cases
// through the sync engine follow with it (M10). Stores in memory, never the real library.
import { MemoryFileStore } from '@woodshed/platform';
import { beforeEach, describe, expect, it } from 'vitest';
import { DeviceSettings } from './device-settings.ts';
import { Library } from './library.ts';
import { readMetadata } from './metadata.ts';
import { SharedState } from './stamps.ts';
import { hash, Lib, loaded, sources, text, withCover } from './testing/library-harness.ts';
import type { Track } from './track.ts';

/** A store that counts the writes of device.json and can let them fail. */
class DeviceStore extends MemoryFileStore {
  deviceWrites = 0;
  failDevice = false;
  failSize = false;
  override async write(name: string, b: Uint8Array): Promise<void> {
    if (name === DeviceSettings.fileName) {
      this.deviceWrites++;
      if (this.failDevice) throw new Error('disk full');
    }
    return super.write(name, b);
  }
  override async size(name: string): Promise<number | null> {
    if (this.failSize) throw new Error('unreadable');
    return super.size(name);
  }
}

const deviceJson = (s: MemoryFileStore): Record<string, unknown> =>
  JSON.parse(text(s.files.get(DeviceSettings.fileName))) as Record<string, unknown>;

/** A loaded library on a fresh DeviceStore. */
async function opened(): Promise<[Lib, DeviceStore]> {
  const store = new DeviceStore();
  return [await loaded({ store }), store];
}

/** Imports `name` with `size` bytes, one second after the previous import. */
async function add(l: Lib, name: string, size: number): Promise<Track> {
  l.now = new Date(l.now.getTime() + 1000);
  return l.add(name, { contents: name.padEnd(size, '.').slice(0, size) });
}

beforeEach(() => sources.clear());

interface Choice {
  what: string;
  get: (l: Library) => unknown;
  set: (l: Library) => Promise<void>;
  before: unknown;
  after: unknown;
  key: string;
  saved: unknown;
  /** The UI hears of it at once. */
  notifies: boolean;
}

const choices: Choice[] = [
  {
    what: '#39/AK3 cache limit',
    get: (l) => l.cacheLimit,
    set: (l) => l.setCacheLimit(5000000000),
    before: DeviceSettings.defaultCacheLimit,
    after: 5000000000,
    key: 'cacheLimit',
    saved: 5000000000,
    notifies: true,
  },
  {
    what: '#110/AK1 closed install hint',
    get: (l) => l.installHintClosed,
    set: (l) => l.closeInstallHint(),
    before: false,
    after: true,
    key: 'installHintClosed',
    saved: true,
    notifies: true,
  },
  {
    what: '#115/AK7 area',
    get: (l) => l.area,
    set: (l) => l.setArea('studio'),
    before: null,
    after: 'studio',
    key: 'area',
    saved: 'studio',
    notifies: false,
  },
  {
    what: '#113/AK1 recording source',
    get: (l) => l.recordingSource,
    set: (l) => l.setRecordingSource('Mic 2'),
    before: null,
    after: 'Mic 2',
    key: 'recordingSource',
    saved: 'Mic 2',
    notifies: false,
  },
  {
    what: '#147/AK9 threshold of the armed recording',
    get: (l) => l.armThresholdDb,
    set: (l) => l.setArmSettings({ thresholdDb: -42 }),
    before: null,
    after: -42,
    key: 'armThresholdDb',
    saved: -42,
    notifies: false,
  },
  {
    what: '#147/AK9 pause of the armed recording',
    get: (l) => l.armSilenceSeconds,
    set: (l) => l.setArmSettings({ silenceSeconds: 7 }),
    before: null,
    after: 7,
    key: 'armSilenceSeconds',
    saved: 7,
    notifies: false,
  },
  {
    what: '#156/AK1 «Armed» stays on',
    get: (l) => l.armKeepsOn,
    set: (l) => l.setArmKeepsOn(true),
    before: false,
    after: true,
    key: 'armKeepsOn',
    saved: true,
    notifies: false,
  },
  {
    what: '#123/AK2 section «Library» open',
    get: (l) => l.libraryOpen,
    set: (l) => l.setLibraryOpen(true),
    before: false,
    after: true,
    key: 'libraryOpen',
    saved: true,
    notifies: true,
  },
  {
    what: '#146/AK2 closed folder',
    get: (l) => l.folderClosed('F'),
    set: (l) => l.setFolderClosed('F', true),
    before: false,
    after: true,
    key: 'closedFolders',
    saved: ['F'],
    notifies: true,
  },
  {
    what: '#129/AK3 sidebar width',
    get: (l) => l.sidebarWidth,
    set: (l) => l.setSidebarWidth(320),
    before: null,
    after: 320,
    key: 'sidebarWidth',
    saved: 320,
    notifies: true,
  },
  {
    what: '#54/AK7 storage of the sync',
    get: (l) => l.device.syncProvider,
    set: (l) => l.setSyncProvider('google'),
    before: null,
    after: 'google',
    key: 'syncProvider',
    saved: 'google',
    notifies: false,
  },
  {
    what: '#39/AK3 «Keep offline»',
    get: (l) => l.keptOffline('T'),
    set: (l) => l.setKeepOffline(new Set(['T']), true),
    before: false,
    after: true,
    key: 'keepOffline',
    saved: ['T'],
    notifies: true,
  },
];

describe('choices of this device', () => {
  for (const c of choices) {
    it(`${c.what}: kept in device.json only, survives a restart`, async () => {
      const [l, store] = await opened();
      const lib = l.library;
      expect(c.get(lib)).toEqual(c.before);
      const heard = l.notified;
      await c.set(lib);
      expect(c.get(lib)).toEqual(c.after);
      expect(l.notified - heard).toBe(c.notifies ? 1 : 0);
      expect(deviceJson(store)[c.key]).toEqual(c.saved);
      await lib.save();
      expect(Object.keys(l.saved['settings'] as object)).not.toContain(c.key);
      expect(text(store.files.get(Library.indexName))).not.toContain(c.key);
      const again = await loaded({ store });
      expect(c.get(again.library)).toEqual(c.after);
    });

    it(`${c.what}: the same choice again writes and notifies nothing`, async () => {
      const [l, store] = await opened();
      await c.set(l.library);
      const [writes, heard] = [store.deviceWrites, l.notified];
      await c.set(l.library);
      expect([store.deviceWrites, l.notified]).toEqual([writes, heard]);
    });

    it(`${c.what}: a failed write keeps it for this run`, async () => {
      const [l, store] = await opened();
      store.failDevice = true;
      await c.set(l.library);
      expect(c.get(l.library)).toEqual(c.after);
      expect(l.library.lastError).toBeNull();
    });
  }

  it('#147/AK9 a missing or null value keeps the one there is', async () => {
    const [l, store] = await opened();
    const lib = l.library;
    await lib.setArmSettings({ thresholdDb: -30, silenceSeconds: 4 });
    const writes = store.deviceWrites;
    await lib.setArmSettings({});
    await lib.setArmSettings({ thresholdDb: null, silenceSeconds: null });
    expect(store.deviceWrites).toBe(writes);
    await lib.setArmSettings({ silenceSeconds: 9 });
    expect([lib.armThresholdDb, lib.armSilenceSeconds]).toEqual([-30, 9]);
    await lib.setArmSettings({ thresholdDb: -50 });
    expect([lib.armThresholdDb, lib.armSilenceSeconds]).toEqual([-50, 9]);
  });

  it('#146/AK2, #129/AK4, #156/AK1 the choices go back', async () => {
    const [l, store] = await opened();
    const lib = l.library;
    await lib.setFolderClosed('F', true);
    await lib.setFolderClosed('G', true);
    await lib.setFolderClosed('F', false);
    expect([lib.folderClosed('F'), lib.folderClosed('G')]).toEqual([false, true]);
    expect(deviceJson(store)['closedFolders']).toEqual(['G']);
    await lib.setSidebarWidth(300);
    await lib.setSidebarWidth(null);
    expect(lib.sidebarWidth).toBeNull();
    await lib.setArmKeepsOn(true);
    await lib.setArmKeepsOn(false);
    expect(lib.armKeepsOn).toBe(false);
    await lib.setLibraryOpen(true);
    await lib.setLibraryOpen(false);
    expect(lib.libraryOpen).toBe(false);
    await lib.setSyncProvider('google');
    await lib.setSyncProvider(null);
    expect(lib.device.syncProvider).toBeNull();
    await lib.setKeepOffline(new Set(['T', 'U']), true);
    await lib.setKeepOffline(new Set(['T']), false);
    expect([lib.keptOffline('T'), lib.keptOffline('U')]).toEqual([false, true]);
  });

  it('#53 the library ID of the storage is kept in device.json', async () => {
    const [l, store] = await opened();
    await l.library.setLibraryId('L1');
    expect(l.library.device.libraryId).toBe('L1');
    expect(deviceJson(store)['libraryId']).toBe('L1');
    expect((await loaded({ store })).library.device.libraryId).toBe('L1');
  });

  it('#10/AK7 a message of the sync is shown', async () => {
    const [l] = await opened();
    const heard = l.notified;
    l.library.report({ kind: 'saveFailed', detail: 'x' });
    expect(l.library.lastError).toEqual({ kind: 'saveFailed', detail: 'x' });
    expect(l.notified).toBe(heard + 1);
  });
});

describe('#39/AK3 cache limit, oldest first, «Keep offline»', () => {
  const all = () => true;

  it('a limit below 1 byte is ignored', async () => {
    const [l] = await opened();
    const lib = l.library;
    await lib.setCacheLimit(100);
    await lib.setCacheLimit(0);
    expect(lib.cacheLimit).toBe(100);
    await lib.setCacheLimit(-5);
    expect(lib.cacheLimit).toBe(100);
    await lib.setCacheLimit(1);
    expect(lib.cacheLimit).toBe(1);
  });

  it('above the limit the oldest tracks in the cloud lose their file first', async () => {
    const [l, store] = await opened();
    const lib = l.library;
    await lib.setCacheLimit(100);
    const a = await add(l, 'a', 40);
    const b = await add(l, 'b', 40);
    const c = await add(l, 'c', 40);
    expect(await lib.cacheSize()).toBe(120);
    const heard = l.notified;
    expect(await lib.trimCache({ inCloud: all })).toEqual([a.id]);
    expect([lib.hasFile(a.id), lib.hasFile(b.id), lib.hasFile(c.id)]).toEqual([false, true, true]);
    expect(await lib.cacheSize()).toBe(80);
    expect(store.files.has(Library.trackName(a.fileName))).toBe(false);
    // the track stays in the library and is noted as removed
    expect(lib.track(a.id)).not.toBeNull();
    expect(deviceJson(store)['evicted']).toEqual([a.id]);
    expect(l.notified).toBeGreaterThan(heard);
    expect(lib.storage?.used).toBe((await store.storageInfo()).used);
    // a removed track survives a restart without its file
    const again = await loaded({ store });
    expect(again.library.track(a.id)).not.toBeNull();
    expect(again.library.hasFile(a.id)).toBe(false);
    expect(again.library.droppedMissing).toBe(0);
  });

  it('played tracks count as new; «Keep offline», the loaded track and `keep` stay', async () => {
    const [l] = await opened();
    const lib = l.library;
    await lib.setCacheLimit(100);
    const a = await add(l, 'a', 30);
    const b = await add(l, 'b', 30);
    const c = await add(l, 'c', 30);
    const d = await add(l, 'd', 30);
    l.now = new Date(l.now.getTime() + 60_000);
    // a is now the newest
    await lib.markUsed(a.id);
    await lib.setKeepOffline(new Set([b.id]), true);
    lib.inUse = c.id;
    expect(await lib.trimCache({ inCloud: all, keep: new Set([d.id]) })).toEqual([a.id]);
    expect([lib.hasFile(b.id), lib.hasFile(c.id), lib.hasFile(d.id)]).toEqual([true, true, true]);
  });

  it('the track used longest ago goes first, also against one added later', async () => {
    const [l] = await opened();
    const lib = l.library;
    await lib.setCacheLimit(70);
    const a = await add(l, 'a', 30);
    const b = await add(l, 'b', 30);
    const c = await add(l, 'c', 30);
    // b played before c was added: older than c, newer than a
    await lib.markUsed(b.id);
    expect(await lib.trimCache({ inCloud: all })).toEqual([a.id]);
    await lib.setCacheLimit(40);
    expect(await lib.trimCache({ inCloud: all })).toEqual([b.id]);
    expect(lib.hasFile(c.id)).toBe(true);
  });

  it('a file not yet in the cloud is never removed', async () => {
    const [l, store] = await opened();
    const lib = l.library;
    await lib.setCacheLimit(10);
    const a = await add(l, 'a', 40);
    const writes = store.deviceWrites;
    expect(await lib.trimCache({ inCloud: (id) => id !== a.id })).toEqual([]);
    expect(lib.hasFile(a.id)).toBe(true);
    expect(store.deviceWrites).toBe(writes);
  });

  it('exactly at the limit nothing more is removed', async () => {
    const [l, store] = await opened();
    const lib = l.library;
    await lib.setCacheLimit(100);
    const a = await add(l, 'a', 50);
    const b = await add(l, 'b', 50);
    const writes = store.deviceWrites;
    expect(await lib.trimCache({ inCloud: all })).toEqual([]);
    expect(store.deviceWrites).toBe(writes);
    const c = await add(l, 'c', 50);
    expect(await lib.trimCache({ inCloud: all })).toEqual([a.id]);
    expect([lib.hasFile(b.id), lib.hasFile(c.id)]).toEqual([true, true]);
  });

  it('files already removed count as 0 bytes', async () => {
    const [l] = await opened();
    const lib = l.library;
    await lib.setCacheLimit(60);
    const a = await add(l, 'a', 40);
    await add(l, 'b', 40);
    await lib.trimCache({ inCloud: all });
    expect(lib.hasFile(a.id)).toBe(false);
    expect(await lib.cacheSize()).toBe(40);
    expect(await lib.trimCache({ inCloud: all })).toEqual([]);
  });

  it('deleting a track forgets it in device.json', async () => {
    const [l, store] = await opened();
    const lib = l.library;
    const a = await add(l, 'a', 10);
    const b = await add(l, 'b', 10);
    await lib.setKeepOffline(new Set([a.id, b.id]), true);
    await lib.markUsed(a.id);
    lib.delete(new Set([a.id]));
    await expect.poll(() => text(store.files.get(DeviceSettings.fileName)).includes(a.id)).toBe(false);
    expect([lib.keptOffline(a.id), lib.keptOffline(b.id)]).toEqual([false, true]);
    expect(lib.device.lastUsed.has(a.id)).toBe(false);
  });

  it('deleting a track the device knows nothing of leaves device.json alone', async () => {
    const [l, store] = await opened();
    const a = await add(l, 'a', 10);
    const writes = store.deviceWrites;
    l.library.delete(new Set([a.id]));
    await l.library.save();
    expect(store.deviceWrites).toBe(writes);
  });

  it('the evicted list forgets a deleted track', async () => {
    const [l, store] = await opened();
    const lib = l.library;
    await lib.setCacheLimit(10);
    const a = await add(l, 'a', 40);
    await lib.trimCache({ inCloud: all });
    expect(deviceJson(store)['evicted']).toEqual([a.id]);
    lib.delete(new Set([a.id]));
    await expect.poll(() => deviceJson(store)['evicted'] ?? []).toEqual([]);
  });
});

describe('#39/AK4 audio from the cloud', () => {
  it('a file that matches the hash is stored and the track is here again', async () => {
    const [l, store] = await opened();
    const lib = l.library;
    await lib.setCacheLimit(10);
    const a = await add(l, 'a', 40);
    const audio = store.files.get(Library.trackName(a.fileName)) as Uint8Array;
    await lib.trimCache({ inCloud: () => true });
    expect(lib.hasFile(a.id)).toBe(false);
    expect(await lib.readAudio(a)).toBeNull();
    const heard = l.notified;
    expect(await lib.addAudio(a.id, audio)).toBe(true);
    expect(lib.hasFile(a.id)).toBe(true);
    expect(await lib.readAudio(a)).toEqual(audio);
    expect(deviceJson(store)['evicted'] ?? []).toEqual([]);
    expect(l.notified).toBeGreaterThan(heard);
    expect(lib.storage?.used).toBe((await store.storageInfo()).used);
  });

  it('a damaged download or an unknown track is refused', async () => {
    const [l, store] = await opened();
    const a = await add(l, 'a', 40);
    store.files.delete(Library.trackName(a.fileName));
    const writes = store.deviceWrites;
    expect(await l.library.addAudio(a.id, new TextEncoder().encode('other'))).toBe(false);
    expect(store.files.has(Library.trackName(a.fileName))).toBe(false);
    const other = new TextEncoder().encode('unknown');
    expect(await l.library.addAudio(await hash(other), other)).toBe(false);
    expect(store.deviceWrites).toBe(writes);
  });

  it('a track not removed by the cache keeps device.json as it is', async () => {
    const [l, store] = await opened();
    const a = await add(l, 'a', 40);
    const audio = store.files.get(Library.trackName(a.fileName)) as Uint8Array;
    const writes = store.deviceWrites;
    expect(await l.library.addAudio(a.id, audio)).toBe(true);
    expect(store.deviceWrites).toBe(writes);
  });

  it('the cover of a track with artwork is written again', async () => {
    const [l, store] = await opened();
    const cover = [0xff, 0xd8, 0xff, 1, 2, 3];
    const a = await l.add('a', { bytes: withCover('audio a', cover) });
    expect(a.hasArtwork).toBe(true);
    const audio = store.files.get(Library.trackName(a.fileName)) as Uint8Array;
    store.files.delete(Library.artworkNameFor(a.id));
    expect(await l.library.addAudio(a.id, audio)).toBe(true);
    expect(store.files.get(Library.artworkNameFor(a.id))).toEqual(new Uint8Array(cover));
    expect(readMetadata(audio).artwork).toEqual(new Uint8Array(cover));
  });

  it('a track without artwork gets no cover file', async () => {
    const [l, store] = await opened();
    const a = await l.add('a', { bytes: withCover('audio a', [1, 2]) });
    const plain = await l.add('p', { contents: 'plain' });
    expect(plain.hasArtwork).toBe(false);
    // the file of `a` holds a cover, but the track says it has none
    l.library.editMetadata(a.id, { title: 'a' });
    const audio = store.files.get(Library.trackName(plain.fileName)) as Uint8Array;
    expect(await l.library.addAudio(plain.id, audio)).toBe(true);
    expect(store.files.has(Library.artworkNameFor(plain.id))).toBe(false);
  });
});

describe('#37/AK5 what goes to the cloud', () => {
  it('the cloud name keeps the extension of the file', async () => {
    const [l] = await opened();
    const a = await l.add('a.mp3');
    expect(Library.cloudAudioName(a)).toBe(`audio/${a.id}.mp3`);
    expect(Library.cloudAudioName(a.copyWith({ fileName: 'noext' }))).toBe(`audio/${a.id}`);
    expect(Library.cloudAudioName(a.copyWith({ fileName: '.hidden' }))).toBe(`audio/${a.id}`);
    expect(Library.cloudAudioName(a.copyWith({ fileName: 'x.tar.gz' }))).toBe(`audio/${a.id}.gz`);
  });

  it('«Don’t upload» and a folder without sync keep the file here', async () => {
    const [l] = await opened();
    const lib = l.library;
    const a = await l.add('a');
    const b = await l.add('b');
    expect(lib.uploadable(a)).toBe(true);
    const heard = l.notified;
    lib.setNoUpload(new Set([a.id]), true);
    expect(l.notified).toBe(heard + 1);
    expect(lib.track(a.id)?.noUpload).toBe(true);
    expect(lib.track(b.id)?.noUpload).toBe(false);
    expect(lib.uploadable(lib.track(a.id) as Track)).toBe(false);
    lib.setNoUpload(new Set([a.id]), false);
    expect(lib.uploadable(lib.track(a.id) as Track)).toBe(true);

    const f = lib.createFolder('F');
    lib.moveTracks(new Set([b.id]), f.id);
    expect(lib.uploadable(lib.track(b.id) as Track)).toBe(true);
    const before = l.notified;
    lib.setFolderSync(f.id, false);
    expect(l.notified).toBe(before + 1);
    expect(lib.folder(f.id)?.sync).toBe(false);
    expect(lib.uploadable(lib.track(b.id) as Track)).toBe(false);
    await lib.save();
    expect((await loaded({ store: l.store })).library.folder(f.id)?.sync).toBe(false);
    // a track in a folder that is gone counts as synced
    expect(lib.uploadable((lib.track(b.id) as Track).copyWith({ folderId: 'gone' }))).toBe(true);
  });

  it('switching a folder to what it is, or an unknown folder, changes nothing', async () => {
    const [l] = await opened();
    const lib = l.library;
    const f = lib.createFolder('F');
    await lib.save();
    const heard = l.notified;
    const saved = text(l.store.files.get(Library.indexName));
    lib.setFolderSync(f.id, true);
    lib.setFolderSync('gone', false);
    await lib.save();
    expect(l.notified).toBe(heard);
    expect(text(l.store.files.get(Library.indexName))).toBe(saved);
    expect(lib.folders.map((x) => x.sync)).toEqual([true]);
  });

  it('«Don’t upload» is saved', async () => {
    const [l] = await opened();
    const a = await l.add('a');
    l.library.setNoUpload(new Set([a.id]), true);
    await l.library.save();
    expect((await loaded({ store: l.store })).library.track(a.id)?.noUpload).toBe(true);
  });
});

describe('#54/AK10 bytes of a folder on this device', () => {
  it('counts the files of the folder that are here', async () => {
    const [l, store] = await opened();
    const lib = l.library;
    const f = lib.createFolder('F');
    const a = await add(l, 'a', 30);
    const b = await add(l, 'b', 20);
    const c = await add(l, 'c', 7);
    lib.moveTracks(new Set([a.id, b.id]), f.id);
    expect(await lib.folderBytes(f.id)).toBe(50);
    expect(await lib.folderBytes('other')).toBe(0);
    await lib.setCacheLimit(30);
    // b and c are older than nothing: a goes first
    await lib.trimCache({ inCloud: (id) => id === a.id });
    expect(lib.hasFile(a.id)).toBe(false);
    expect(await lib.folderBytes(f.id)).toBe(20);
    expect(lib.hasFile(c.id)).toBe(true);
    store.failSize = true;
    expect(await lib.folderBytes(f.id)).toBe(0);
  });

  it('a file that is gone counts as 0', async () => {
    const [l, store] = await opened();
    const lib = l.library;
    const f = lib.createFolder('F');
    const a = await add(l, 'a', 30);
    const b = await add(l, 'b', 5);
    lib.moveTracks(new Set([a.id, b.id]), f.id);
    store.files.delete(Library.trackName(a.fileName));
    expect(await lib.folderBytes(f.id)).toBe(5);
  });
});

describe('#54/AK9 restore a backup', () => {
  it('takes the backup back with new stamps; what came later goes with its files', async () => {
    const [l, store] = await opened();
    const lib = l.library;
    const f = lib.createFolder('Etudes');
    const a = await l.add('a');
    const b = await l.add('b');
    lib.moveTracks(new Set([a.id]), f.id);
    lib.flush();
    await lib.save();
    const backup = lib.state;
    // later: b deleted (its file with it), c added, the folder renamed
    lib.delete(new Set([b.id]));
    const c = await l.add('c');
    lib.renameFolder(f.id, 'Scales');
    await lib.save();
    const before = lib.state.latest;
    let changes = 0;
    lib.onLocalChange = () => changes++;
    const heard = l.notified;
    expect(await lib.restore(backup)).toBe(true);
    expect(l.notified).toBeGreaterThan(heard);
    expect(changes).toBe(1);
    expect(lib.tracks.map((t) => t.id).sort()).toEqual([a.id, b.id].sort());
    expect(lib.folder(f.id)?.name).toBe('Etudes');
    expect(lib.track(a.id)?.folderId).toBe(f.id);
    // c went with its file, b came back without one (loaded from the cloud)
    expect(store.files.has(Library.trackName(c.fileName))).toBe(false);
    expect(lib.hasFile(b.id)).toBe(false);
    expect(lib.hasFile(a.id)).toBe(true);
    expect(lib.hasFile(c.id)).toBe(true);
    // new stamps, so the next sync carries it to the other devices
    expect(lib.state.latest?.gt(before as NonNullable<typeof before>)).toBe(true);
    const again = await loaded({ store });
    expect(again.library.folder(f.id)?.name).toBe('Etudes');
    expect(again.library.track(c.id)).toBeNull();
  });

  it('a playlist only on this device stays', async () => {
    const [l] = await opened();
    const lib = l.library;
    const a = await l.add('a');
    const shared = lib.createPlaylist('Shared');
    const mine = lib.createPlaylist('Mine');
    lib.addToPlaylist(mine.id, [a.id]);
    const mineId = lib.setPlaylistShared(mine.id, false);
    lib.flush();
    const backup = new SharedState({ tracks: lib.state.tracks });
    expect(await lib.restore(backup)).toBe(true);
    expect(lib.playlists.map((p) => p.name)).toEqual(['Mine']);
    expect(lib.playlist(mineId)?.entries).toEqual([a.id]);
    expect(lib.playlist(shared.id)).toBeNull();
  });

  it('a track that comes back with its file here is here', async () => {
    const [l, store] = await opened();
    const lib = l.library;
    const a = await l.add('a');
    lib.flush();
    const backup = lib.state;
    const audio = store.files.get(Library.trackName(a.fileName)) as Uint8Array;
    lib.delete(new Set([a.id]));
    await lib.save();
    store.files.set(Library.trackName(a.fileName), audio);
    expect(await lib.restore(backup)).toBe(true);
    expect(lib.hasFile(a.id)).toBe(true);
  });

  it('a library from a newer app is not restored', async () => {
    const store = new MemoryFileStore();
    store.files.set(Library.indexName, new TextEncoder().encode('{"formatVersion": 99}'));
    const l = await loaded({ store });
    expect(l.library.readOnly).toBe(true);
    expect(await l.library.restore(new SharedState({}))).toBe(false);
    expect(text(store.files.get(Library.indexName))).toBe('{"formatVersion": 99}');
  });
});
