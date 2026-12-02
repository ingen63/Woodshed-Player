// Ported from app/test/library_rules_test.dart (#61): rules of the library, one per test; found by mutation testing.
// Every test works on a library in memory (MemoryFileStore), never on the real library.
import { MemoryFileStore } from '@woodshed/platform';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Library } from './library.ts';
import { Hlc, SharedState, type Json } from './stamps.ts';
import {
  bytes,
  CountingStore,
  delay,
  FailingStore,
  hash,
  Lib,
  loaded,
  NoStorageStore,
  savedValues,
  sources,
  t0,
  withCover,
} from './testing/library-harness.ts';

/** How long a test watches that a save stays out (#95/AK2): twice the save delay of 30 ms used here. */
const QUIET = 60;
const HOUR = 3600_000;

beforeEach(() => sources.clear());
afterEach(() => {
  vi.useRealTimers();
});

const tracksOf = (l: Lib) => [...l.store.files.keys()].filter((k) => k.startsWith('Tracks/'));

describe('#16/AK1 loading tells the UI', () => {
  it('every kind of load notifies, also when storage cannot be measured', async () => {
    const first = await loaded({ store: new NoStorageStore() });
    expect(first.notified).toBe(1);
    await first.add('a.mp3');

    const normal = await loaded({ store: first.store });
    expect(normal.notified).toBe(1);

    const newer = new NoStorageStore();
    newer.files.set(Library.indexName, bytes('{"formatVersion": 99}'));
    expect((await loaded({ store: newer })).notified).toBe(1);

    const damaged = new NoStorageStore();
    damaged.files.set(Library.indexName, bytes('{kaputt'));
    expect((await loaded({ store: damaged })).notified).toBe(1);
  });

  it('a normal load notifies and measures the storage', async () => {
    const a = await loaded();
    await a.add('a.mp3');
    const b = await loaded({ store: a.store });
    expect(b.notified).toBeGreaterThan(0);
    expect(b.library.storage).not.toBeNull();
    const before = b.notified;
    await b.library.refreshStorage();
    expect(b.notified).toBe(before + 1);
  });
});

describe('#16/AK6 missing files', () => {
  it('a missing file is counted once and its record goes', async () => {
    const a = await loaded();
    const gone = await a.add('gone.mp3');
    const kept = await a.add('kept.mp3');
    a.store.files.delete(Library.trackName(gone.fileName));
    const b = await loaded({ store: a.store });
    expect(b.library.droppedMissing).toBe(1);
    expect(b.library.tracks.map((t) => t.id)).toEqual([kept.id]);
    expect([...b.library.state.tracks.keys()]).toEqual([kept.id]);
  });

  it('a new load forgets what was missing before', async () => {
    const a = await loaded();
    const t = await a.add('a.mp3');
    // the record says another device imported it; the file is not here
    const file = a.store.files.get(Library.trackName(t.fileName)) as Uint8Array;
    a.store.files.delete(Library.trackName(t.fileName));
    const json = a.saved as { tracks: { [id: string]: { stamps: { [k: string]: string } } } };
    const stamps = (json.tracks[t.id] as { stamps: { [k: string]: string } }).stamps;
    stamps['fileName'] = `${Hlc.parse(stamps['fileName'] as string).millis}-0-ffffffffffffffff`;
    a.store.files.set(Library.indexName, bytes(JSON.stringify(json)));
    const b = new Lib({ store: a.store });
    await b.library.load();
    expect(b.library.hasFile(t.id)).toBe(false);
    // the file arrives, and the next load (here of a damaged index) starts afresh
    a.store.files.set(Library.trackName(t.fileName), file);
    a.store.files.set(Library.indexName, bytes('{kaputt'));
    await b.library.load();
    expect(b.library.hasFile(t.id)).toBe(true);
  });
});

describe('#36/AK1 stamps after loading and merging', () => {
  it('a change after loading gets a stamp above every stamp in the file', async () => {
    const a = await loaded();
    await a.add('a.mp3');
    // the file comes from a device whose clock runs an hour ahead
    const later = new Lib({ store: a.store, now: new Date(t0.getTime() + HOUR) });
    await later.library.load();
    later.library.sortOrder = 'alphabetical';
    const latest = later.library.state.latest as Hlc;
    const b = new Lib({ store: a.store }); // clock at t0 again
    await b.library.load();
    b.library.sortOrder = 'custom';
    expect((b.library.state.settings.stamps.get('sortOrder') as Hlc).gt(latest)).toBe(true);
  });

  it('a change after merging gets a stamp above the remote stamps', async () => {
    const remoteLib = new Lib({ now: new Date(t0.getTime() + HOUR) });
    await remoteLib.library.load();
    remoteLib.library.sortOrder = 'alphabetical';
    const remote = remoteLib.library.state;
    const b = await loaded();
    await b.library.mergeRemote(remote);
    b.library.sortOrder = 'custom';
    expect((b.library.state.settings.stamps.get('sortOrder') as Hlc).gt(remote.latest as Hlc)).toBe(true);
  });

  it('unsaved local changes survive a merge', async () => {
    const a = await loaded({ saveDelay: HOUR });
    const t = await a.add('a.mp3');
    a.library.updateSettings(t.id, t.settings.copyWith({ speed: 0.75, speedEnabled: true }));
    await a.library.mergeRemote(SharedState.empty);
    expect(a.library.track(t.id)?.settings.speed).toBe(0.75);
    a.library.dispose();
  });

  it('a merge notifies and cancels a pending save', async () => {
    const store = new CountingStore();
    const a = await loaded({ store, saveDelay: 30 });
    const t = await a.add('a.mp3');
    a.library.updateSettings(t.id, t.settings.copyWith({ speed: 0.5 }));
    const before = a.notified;
    const writes = store.indexWrites;
    await a.library.mergeRemote(SharedState.empty);
    expect(a.notified).toBeGreaterThan(before);
    expect(store.indexWrites).toBe(writes + 1);
    await delay(QUIET); // absence: cancelled save
    expect(store.indexWrites).toBe(writes + 1);
  });
});

describe('#37 files of tracks deleted or added elsewhere', () => {
  it('a track deleted elsewhere loses its audio file and artwork here', async () => {
    const a = await loaded();
    const t = await a.add('cover.mp3', { bytes: withCover('a', [1, 2, 3]) });
    expect(t.hasArtwork).toBe(true);
    const remote = a.library.state.copyWith({
      tracks: new Map([[t.id, a.library.state.tracks.get(t.id)!.delete(new Hlc(t0.getTime() + HOUR, 0, 'f'))]]),
    });
    await a.library.mergeRemote(remote);
    expect(a.library.tracks).toEqual([]);
    expect(tracksOf(a)).toEqual([]);
    expect(a.library.hasFile(t.id)).toBe(true); // nothing absent any more
  });

  it('a track from elsewhere whose file is already here is not absent', async () => {
    const other = await loaded();
    const t = await other.add('a.mp3');
    const b = await loaded();
    b.store.files.set(Library.trackName(t.fileName), other.store.files.get(Library.trackName(t.fileName))!);
    await b.library.mergeRemote(other.library.state);
    expect(b.library.hasFile(t.id)).toBe(true);
  });

  it('a track from elsewhere without its file is absent until it arrives', async () => {
    const other = await loaded();
    const t = await other.add('a.mp3');
    const b = await loaded();
    await b.library.mergeRemote(other.library.state);
    expect(b.library.hasFile(t.id)).toBe(false);
    // the next merge sees the file that arrived in the meantime
    b.store.files.set(Library.trackName(t.fileName), other.store.files.get(Library.trackName(t.fileName))!);
    await b.library.mergeRemote(other.library.state);
    expect(b.library.hasFile(t.id)).toBe(true);
  });

  it('a track deleted elsewhere is no longer absent; imported again it is here', async () => {
    const other = await loaded();
    const keep = await other.add('keep.mp3');
    const drop = await other.add('drop.mp3');
    const b = await loaded();
    await b.library.mergeRemote(other.library.state);
    expect([b.library.hasFile(keep.id), b.library.hasFile(drop.id)]).toEqual([false, false]);
    other.now = new Date(t0.getTime() + HOUR);
    other.library.delete(new Set([drop.id]));
    await b.library.mergeRemote(other.library.state);
    expect(b.library.hasFile(keep.id)).toBe(false); // still elsewhere only
    await b.add('drop.mp3'); // the same contents again, here
    expect(b.library.hasFile(drop.id)).toBe(true);
  });
});

describe('#37/AK5 audio from the cloud', () => {
  it('only bytes matching the hash of a known track are stored', async () => {
    const a = await loaded();
    const t = await a.add('a.mp3');
    expect(await a.library.addAudio('0'.repeat(64), bytes('x'))).toBe(false);
    expect(await a.library.addAudio(t.id, bytes('other bytes'))).toBe(false);
  });

  it('a stored file brings its artwork, notifies and measures storage', async () => {
    const b0 = withCover('b', [7, 7, 7]);
    const other = await loaded();
    const t = await other.add('b.mp3', { bytes: b0 });
    const b = await loaded();
    await b.library.mergeRemote(other.library.state);
    const before = b.notified;
    b.store.files.clear();
    expect(await b.library.addAudio(t.id, b0)).toBe(true);
    expect(b.store.files.get(Library.trackName(t.fileName))).toEqual(b0);
    expect([...b.store.files.keys()].filter((k) => k !== Library.trackName(t.fileName))).not.toEqual([]); // the artwork
    expect(b.library.hasFile(t.id)).toBe(true);
    expect(b.notified).toBeGreaterThanOrEqual(before + 2);
    expect(b.library.storage?.used).toBeGreaterThan(0);
  });

  it('a track in a folder this device does not know may be uploaded', async () => {
    const a = await loaded();
    const t = await a.add('a.mp3');
    expect(a.library.uploadable(t.copyWith({ folderId: 'unknown' }))).toBe(true);
  });

  it("«don't upload» and «sync» of a folder notify", async () => {
    const a = await loaded();
    const t = await a.add('a.mp3');
    const f = a.library.createFolder('F');
    let before = a.notified;
    a.library.setNoUpload(new Set([t.id]), true);
    expect(a.notified).toBe(before + 1);
    before = a.notified;
    a.library.setFolderSync(f.id, false);
    expect(a.notified).toBe(before + 1);
    expect(a.library.folders[0]?.sync).toBe(false);
    before = a.notified;
    a.library.setFolderSync(f.id, false); // unchanged: nothing
    a.library.setFolderSync('unknown', true);
    expect(a.notified).toBe(before);
  });
});

describe('#16/AK1 saving', () => {
  it('a failed save is reported and notified', async () => {
    const a = await loaded({ store: new FailingStore() });
    const before = a.notified;
    await a.library.save();
    expect(a.library.lastError?.kind).toBe('saveFailed');
    expect(a.notified).toBeGreaterThan(before);
  });

  it('several changes within the delay are saved once', async () => {
    const store = new CountingStore();
    const a = await loaded({ store, saveDelay: 30 });
    const t = await a.add('a.mp3');
    const writes = store.indexWrites;
    // #95/AK1: both changes without a pause in between, so they fall within the delay even under load
    a.library.updateSettings(t.id, t.settings.copyWith({ speed: 0.5 }));
    a.library.updateSettings(t.id, t.settings.copyWith({ speed: 0.6 }));
    expect(store.indexWrites).toBe(writes);
    // wait for the save (a state, not a time), then for as long again
    await vi.waitFor(() => expect(store.indexWrites).not.toBe(writes), { timeout: 60_000, interval: 5 });
    await delay(QUIET); // absence: no second save
    expect(store.indexWrites).toBe(writes + 1);
    expect(savedValues(a.saved, 'tracks', t.id)['speed']).toBe(0.6);
    a.library.dispose();
  });

  // On fake timers: the timers run exactly when the test moves the clock.
  it('changes keep postponing the save until they stop', async () => {
    const store = new CountingStore();
    const a = new Lib({ store, saveDelay: 30 });
    await a.library.load();
    const t = await a.add('a.mp3');
    vi.useFakeTimers();
    const writes = store.indexWrites;
    for (const speed of [0.5, 0.6, 0.7, 0.8]) {
      a.library.updateSettings(t.id, t.settings.copyWith({ speed }));
      await vi.advanceTimersByTimeAsync(20);
    }
    expect(store.indexWrites).toBe(writes); // still changing: not saved yet
    await vi.advanceTimersByTimeAsync(20);
    expect(store.indexWrites).toBe(writes + 1);
    await vi.advanceTimersByTimeAsync(100);
    expect(store.indexWrites).toBe(writes + 1);
  });

  it('a direct save cancels the pending one', async () => {
    const store = new CountingStore();
    const a = await loaded({ store, saveDelay: 30 });
    const t = await a.add('a.mp3');
    const writes = store.indexWrites;
    a.library.updateSettings(t.id, t.settings.copyWith({ speed: 0.5 }));
    await a.library.save();
    await delay(QUIET); // absence: pending save
    expect(store.indexWrites).toBe(writes + 1);
  });

  it('flush saves a pending change at once, and only then', async () => {
    const a = await loaded({ saveDelay: HOUR });
    const t = await a.add('a.mp3');
    const before = a.store.files.get(Library.indexName);
    a.library.flush(); // nothing pending: no write
    expect(a.store.files.get(Library.indexName)).toBe(before);
    a.library.updateSettings(t.id, t.settings.copyWith({ speed: 0.5 }));
    a.library.flush();
    expect(savedValues(a.saved, 'tracks', t.id)['speed']).toBe(0.5);
    a.library.dispose();
  });

  it('dispose saves a pending change and ends the notifier', async () => {
    const a = await loaded({ saveDelay: HOUR });
    const t = await a.add('a.mp3');
    a.library.updateSettings(t.id, t.settings.copyWith({ speed: 0.25 }));
    a.library.dispose();
    expect(savedValues(a.saved, 'tracks', t.id)['speed']).toBe(0.25);
    expect(() => a.library.addListener(() => undefined)).toThrow(Error);
  });

  it('unchanged settings neither save nor notify; changed ones notify', async () => {
    const a = await loaded({ saveDelay: HOUR });
    const t = await a.add('a.mp3');
    const before = a.notified;
    a.library.updateSettings(t.id, t.settings);
    a.library.flush();
    expect(a.notified).toBe(before);
    a.library.updateSettings(t.id, t.settings.copyWith({ speed: 0.5 }));
    expect(a.notified).toBe(before + 1);
    a.library.dispose();
  });
});

describe('#16/AK4 import', () => {
  it('custom order counts on from the highest', async () => {
    const a = await loaded();
    const t1 = await a.add('a.mp3');
    const t2 = await a.add('b.mp3');
    expect([t1.customOrder, t2.customOrder]).toEqual([0, 1]);
  });

  it('the library is marked as importing while it imports', async () => {
    const a = await loaded({ store: new NoStorageStore() });
    sources.set('a.mp3', bytes('a'));
    const seen: boolean[] = [];
    a.library.addListener(() => seen.push(a.library.isImporting));
    await a.library.importFiles(['a.mp3']);
    expect(seen).toEqual([true, false]);
  });

  it('a read-only library refuses the import and notifies', async () => {
    const store = new MemoryFileStore();
    store.files.set(Library.indexName, bytes('{"formatVersion": 99}'));
    const a = await loaded({ store });
    const before = a.notified;
    sources.set('a.mp3', bytes('a'));
    const r = await a.library.importFiles(['a.mp3']);
    expect(r.failed).toEqual(['a.mp3']);
    expect(a.notified).toBe(before + 1);
  });

  it('a name that is only an extension keeps its name, the file gets .mp3', async () => {
    const a = await loaded();
    const t = await a.add('.flac');
    expect(t.title).toBe('.flac');
    expect(t.fileName).toMatch(/\.mp3$/);
  });

  it('a source that cannot be read fails without leaving a file', async () => {
    const a = await loaded();
    const r = await a.library.importFiles(['throw.mp3']);
    expect(r.failed).toEqual(['throw.mp3']);
    expect(tracksOf(a)).toEqual([]);
  });

  it('a duration of 0 is no audio; an unknown duration is accepted', async () => {
    const zero = await loaded({ probe: () => 0 });
    sources.set('z.mp3', bytes('z'));
    expect((await zero.library.importFiles(['z.mp3'])).failed).toEqual(['z.mp3']);
    const unknown = await loaded({ probe: () => null });
    sources.set('u.mp3', bytes('u'));
    const r = await unknown.library.importFiles(['u.mp3']);
    expect(r.imported[0]?.duration).toBe(0);
  });

  it('artwork is stored only when the file has one', async () => {
    const a = await loaded();
    const plain = await a.add('plain.mp3');
    expect(plain.hasArtwork).toBe(false);
    const art = await a.add('art.mp3', { bytes: withCover('x', [5, 6]) });
    expect(art.hasArtwork).toBe(true);
    expect([...a.store.files.values()].filter((v) => v.length === 2 && v[0] === 5)).toHaveLength(1);
  });
});

describe('#16/AK5 deleting, moving and folders', () => {
  it('deleting forgets a missing file and notifies', async () => {
    const other = await loaded();
    const t = await other.add('a.mp3');
    const b = await loaded();
    await b.library.mergeRemote(other.library.state);
    expect(b.library.hasFile(t.id)).toBe(false);
    const before = b.notified;
    b.library.delete(new Set([t.id]));
    expect(b.library.hasFile(t.id)).toBe(true);
    expect(b.notified).toBeGreaterThan(before);
  });

  it('moving down counts the target before removing the row', async () => {
    const a = await loaded();
    const t1 = await a.add('1.mp3');
    const t2 = await a.add('2.mp3');
    const t3 = await a.add('3.mp3');
    a.library.sortOrder = 'custom';
    const before = a.notified;
    a.library.move(null, 0, 2); // first row before the third
    expect(a.library.sortedTracks.map((t) => t.id)).toEqual([t2.id, t1.id, t3.id]);
    expect(a.notified).toBe(before + 1);
    expect(savedValues(a.saved, 'tracks', t2.id)['customOrder']).toBe(0);
    a.library.move(null, 2, 0); // up: the target is the row itself
    expect(a.library.sortedTracks.map((t) => t.id)).toEqual([t3.id, t2.id, t1.id]);
    a.library.move(null, 1, 1); // onto itself: nothing moves
    expect(a.library.sortedTracks.map((t) => t.id)).toEqual([t3.id, t2.id, t1.id]);
  });

  it('creating, renaming and deleting a folder save and notify', async () => {
    const a = await loaded();
    let before = a.notified;
    const f = a.library.createFolder('  ');
    expect(a.notified).toBe(before + 1);
    expect(savedValues(a.saved, 'folders', f.id)['name']).toBe('');
    before = a.notified;
    a.library.renameFolder(f.id, 'Neu');
    expect(a.notified).toBe(before + 1);
    expect(savedValues(a.saved, 'folders', f.id)['name']).toBe('Neu');
    before = a.notified;
    a.library.deleteFolder(f.id);
    expect(a.notified).toBe(before + 1);
    const folders = a.saved['folders'] as { [id: string]: { [k: string]: Json } };
    expect(folders[f.id]?.['deleted']).not.toBeUndefined();
    expect(folders[f.id]?.['deleted']).not.toBeNull();
  });

  it('moving tracks into a folder saves and notifies', async () => {
    const a = await loaded();
    const t = await a.add('a.mp3');
    const f = a.library.createFolder('F');
    const before = a.notified;
    a.library.moveTracks(new Set([t.id]), f.id);
    expect(a.notified).toBe(before + 1);
    expect(savedValues(a.saved, 'tracks', t.id)['folderId']).toBe(f.id);
  });

  it('dropping a track before another switches to custom order', async () => {
    const a = await loaded();
    const t1 = await a.add('1.mp3');
    const t2 = await a.add('2.mp3');
    a.library.placeTrack(t1.id, null, { beforeId: t2.id });
    expect(a.library.sortOrder).toBe('custom');
    expect(a.saved['settings']).not.toBeUndefined();
    expect(a.saved['settings']).not.toBeNull();
  });
});

describe('#24 title and artist', () => {
  it('unchanged title and artist are accepted', async () => {
    const a = await loaded();
    const t = await a.add('a.mp3');
    expect(a.library.editMetadata(t.id, { title: t.title, artist: t.artist })).toBe(true);
  });

  it('changing only the artist is saved', async () => {
    const a = await loaded();
    const t = await a.add('a.mp3');
    expect(a.library.editMetadata(t.id, { title: t.title, artist: 'Neu' })).toBe(true);
    expect(a.library.track(t.id)?.artist).toBe('Neu');
    expect(savedValues(a.saved, 'tracks', t.id)['artist']).toBe('Neu');
  });
});

describe('#42/AK5 duration from the core', () => {
  it('a missing duration is filled once and notified; 0 or less is ignored', async () => {
    const a = await loaded({ probe: () => null });
    const t = await a.add('a.mp3');
    expect(t.duration).toBe(0);
    let before = a.notified;
    a.library.fillDuration(t.id, 0);
    expect(a.library.track(t.id)?.duration).toBe(0);
    expect(a.notified).toBe(before);
    a.library.fillDuration(t.id, 3.5);
    expect(a.library.track(t.id)?.duration).toBe(3.5);
    expect(a.notified).toBe(before + 1);
    before = a.notified;
    a.library.fillDuration(t.id, 9);
    expect(a.library.track(t.id)?.duration).toBe(3.5);
    expect(a.notified).toBe(before);
  });
});

it('#36/AK1 track IDs are the SHA-256 of the contents', async () => {
  const a = await loaded();
  const t = await a.add('a.mp3', { contents: 'abc' });
  expect(t.id).toBe(await hash(bytes('abc')));
});
