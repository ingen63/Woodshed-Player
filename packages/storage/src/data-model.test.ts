// Ported from app/test/data_model_test.dart (#36): data model with stamps, tombstones, format version, migration and
// the split between shared and device-local settings. In-memory stores only, never the real library.
// Not here: the wording of LibraryTooNew in every language (UI, M8) and the metronome presets taken over from
// metronome.json (LibrarySettingsStore of the app, ported with the app layer).
import { MemoryFileStore } from '@woodshed/platform';
import { readFixtures } from '@woodshed/test-kit';
import { beforeEach, describe, expect, it } from 'vitest';
import { dateFromSwift } from './dart.ts';
import { DeviceSettings } from './device-settings.ts';
import { Library } from './library.ts';
import { legacyBackupName, legacyIdsName, migrateLegacyLibrary } from './migration.ts';
import { PlaybackSettings } from './playback-settings.ts';
import { Hlc, HlcClock, SharedState, StampedRecord, type Json } from './stamps.ts';
import { bytes, hash, text } from './testing/library-harness.ts';
import { Random } from './testing/random.ts';
import type { Track } from './track.ts';

const goldens = readFixtures('library');
let clock = new Date(Date.UTC(2026, 2, 1));
const MINUTE = 60_000;
const DAY = 86_400_000;

/** A store with device-local paths below `/base`, as the file system has them. */
class PathStore extends MemoryFileStore {
  // MemoryFileStore declares localPath without a name (it has no paths); the name is the first argument.
  override localPath(...args: string[]): string | null {
    return `/base/${args[0] ?? ''}`;
  }
}

let sourceFiles = new Map<string, Uint8Array>();
function source(name: string, content?: string): string {
  sourceFiles.set(`/src/${name}`, bytes(content ?? `audio ${name}`));
  return `/src/${name}`;
}

function lib(store: MemoryFileStore, seed = 1): Library {
  return new Library(store, {
    probe: () => 2.5,
    readSource: async (s) => sourceFiles.get(s) ?? null,
    now: () => clock,
    saveDelay: 0,
    random: new Random(seed),
  });
}

async function loaded(store: MemoryFileStore, seed = 1): Promise<Library> {
  const l = lib(store, seed);
  await l.load();
  return l;
}

async function imported(l: Library, path: string, folderId?: string): Promise<Track> {
  const r = await l.importFiles([path], folderId === undefined ? {} : { folderId });
  expect(r.imported).toHaveLength(1);
  return r.imported[0] as Track;
}

const sha = (s: string) => hash(bytes(s));
const fileJson = (store: MemoryFileStore, name = 'library.json') =>
  JSON.parse(text(store.files.get(name))) as { [key: string]: Json };
const h = (millis: number, counter = 0, device = 'a') => new Hlc(millis, counter, device);
const rec = (fields: { [key: string]: [Json, Hlc] }, deleted: Hlc | null = null) =>
  new StampedRecord(
    new Map(Object.entries(fields).map(([k, [v]]) => [k, v])),
    new Map(Object.entries(fields).map(([k, [, s]]) => [k, s])),
    deleted,
  );

/** Sorted keys, so two equal states encode the same. */
function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted);
  if (typeof v === 'object' && v !== null) {
    const o = v as { [key: string]: unknown };
    return Object.fromEntries(
      Object.keys(o)
        .sort()
        .map((k) => [k, sorted(o[k])]),
    );
  }
  return v;
}

function shuffle<T>(list: T[], r: Random): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = r.nextInt(i + 1);
    [list[i], list[j]] = [list[j] as T, list[i] as T];
  }
  return list;
}

beforeEach(() => {
  clock = new Date(Date.UTC(2026, 2, 1));
  sourceFiles = new Map();
});

describe('#36/AK1 stamps of time, counter and device ID; per field the higher wins', () => {
  it('order: time, then counter, then device ID; text form round trip', () => {
    expect(h(2).gt(h(1, 9, 'z'))).toBe(true);
    expect(h(1, 2).gt(h(1, 1, 'z'))).toBe(true);
    expect(h(1, 1, 'b').gt(h(1, 1, 'a'))).toBe(true);
    const s = new Hlc(1763560000000, 3, '3f2a9c1e5b7d4a60');
    expect(Hlc.parse(`${s}`).equals(s)).toBe(true);
    expect(() => Hlc.parse('kaputt')).toThrow();
  });

  it('the clock rises even when the wall clock goes back or a newer stamp was seen', () => {
    let wall = new Date(Date.UTC(2026, 0, 1, 12));
    const c = new HlcClock('d1', () => wall);
    const a = c.tick();
    const b = c.tick();
    expect(b.gt(a)).toBe(true);
    expect(b.counter).toBe(1);
    wall = new Date(wall.getTime() - 3600_000); // clock set back
    const d = c.tick();
    expect(d.gt(b)).toBe(true);
    c.observe(new Hlc(wall.getTime() + DAY, 5, 'zz'));
    const e = c.tick();
    expect(e.millis).toBe(wall.getTime() + DAY);
    expect(e.counter).toBe(6);
    expect(e.device).toBe('d1');
  });

  it('every shared field of track, folder and settings carries a stamp with the device ID', async () => {
    const base = new MemoryFileStore();
    const l = await loaded(base);
    const f = l.createFolder('Etüden');
    const t = await imported(l, source('a.mp3'), f.id);
    l.metronomePreset = { meter: 3, volume: 0.5 };
    l.flush();
    const s = l.state;
    for (const r of [s.tracks.get(t.id)!, s.folders.get(f.id)!, s.settings]) {
      expect(new Set(r.stamps.keys())).toEqual(new Set(r.values.keys()));
      expect(new Set([...r.stamps.values()].map((x) => x.device))).toEqual(new Set([l.device.deviceId]));
    }
    expect([...s.tracks.get(t.id)!.values.keys()]).toEqual(
      expect.arrayContaining([
        'title',
        'artist',
        'folderId',
        'speed',
        'loopEnabled',
        'activeLoop',
        'noUpload',
        'rampStart',
      ]),
    );
    // stored as text «millis-counter-device» in library.json
    const stored = (
      (fileJson(base)['tracks'] as { [k: string]: { [k: string]: Json } })[t.id] as {
        [k: string]: Json;
      }
    )['stamps'] as { [k: string]: string };
    expect(Hlc.parse(stored['title'] as string).equals(s.tracks.get(t.id)!.stamps.get('title'))).toBe(true);
  });

  it('a change stamps only the changed field, with a higher stamp', async () => {
    const l = await loaded(new MemoryFileStore());
    const t = await imported(l, source('a.mp3'));
    const before = l.state.tracks.get(t.id)!;
    clock = new Date(clock.getTime() + 5000);
    l.editMetadata(t.id, { title: 'Neu' });
    l.updateSettings(t.id, t.settings.copyWith({ loopEnabled: true, loopStart: 1, loopEnd: 2 }));
    l.flush();
    const after = l.state.tracks.get(t.id)!;
    const changed = [...after.stamps.keys()].filter((k) => !after.stamps.get(k)!.equals(before.stamps.get(k)));
    // #37: the new loop is a field `loops.<id>` of its own, the active one is referenced
    expect(changed.filter((k) => k.startsWith('loops.'))).toHaveLength(1);
    expect(changed.filter((k) => !k.startsWith('loops.')).sort()).toEqual(['activeLoop', 'loopEnabled', 'title']);
    expect(after.stamps.get('title')!.gt(before.stamps.get('title')!)).toBe(true);
  });

  it('merge: per field the higher stamp wins, regardless of order', () => {
    const a = rec({ title: ['A', h(10)], artist: ['X', h(30)] });
    const b = rec({ title: ['B', h(20, 0, 'b')], artist: ['Y', h(5, 0, 'b')] });
    for (const m of [a.merge(b), b.merge(a)]) {
      expect(Object.fromEntries(m.values)).toEqual({ title: 'B', artist: 'X' });
      expect(m.stamps.get('title')!.equals(h(20, 0, 'b'))).toBe(true);
    }
  });

  it('merge is commutative, associative and idempotent (random inputs, shuffled order)', () => {
    const r = new Random(36);
    const one = () => {
      const fields: { [key: string]: [Json, Hlc] } = {};
      for (const k of ['title', 'artist', 'loop']) {
        if (r.nextBool()) fields[k] = [r.nextInt(3), h(r.nextInt(5), r.nextInt(2), 'abc'[r.nextInt(3)] as string)];
      }
      return rec(fields, r.nextInt(4) === 0 ? h(r.nextInt(5), 0, 'abc'[r.nextInt(3)] as string) : null);
    };
    const some = (ids: string[]) => {
      const m = new Map<string, StampedRecord>();
      for (const id of ids) if (r.nextBool()) m.set(id, one());
      return m;
    };
    const randomState = () =>
      new SharedState({ tracks: some(['t1', 't2', 't3']), folders: some(['f1', 'f2']), settings: one() });
    const key = (s: SharedState) => JSON.stringify(sorted(s.toJson()));
    for (let i = 0; i < 300; i++) {
      const states = [randomState(), randomState(), randomState()] as const;
      const ref = key(states[0].merge(states[1]).merge(states[2]));
      const sh = shuffle([...states], r) as [SharedState, SharedState, SharedState];
      expect(key(sh[0].merge(sh[1].merge(sh[2])))).toBe(ref);
      expect(key(states[0].merge(states[0]))).toBe(key(states[0]));
      const m = states[0].merge(states[1]);
      expect(key(m.merge(states[1]))).toBe(key(m));
    }
  });
});

describe('#36/AK2 tombstones for 90 days; a newer change revives', () => {
  it('a deleted track and folder stay as tombstones with their values', async () => {
    const base = new MemoryFileStore();
    const l = await loaded(base);
    const f = l.createFolder('Weg');
    const t = await imported(l, source('a.mp3'));
    clock = new Date(clock.getTime() + MINUTE);
    l.delete(new Set([t.id]));
    l.deleteFolder(f.id);
    await Promise.resolve();
    const again = await loaded(base);
    expect(again.tracks).toEqual([]);
    expect(again.folders).toEqual([]);
    const tr = again.state.tracks.get(t.id)!;
    const fr = again.state.folders.get(f.id)!;
    expect(tr.alive).toBe(false);
    expect(fr.alive).toBe(false);
    expect(tr.values.get('title')).toBe(t.title);
    expect(tr.deleted?.device).toBe(l.device.deviceId);
  });

  it('a newer change on another device revives, an older one does not', () => {
    const dead = rec({ title: ['A', h(10)] }, h(20));
    expect(dead.alive).toBe(false);
    const older = rec({ title: ['B', h(15, 0, 'b')] });
    const newer = rec({ title: ['C', h(25, 0, 'b')] });
    expect(dead.merge(older).alive).toBe(false);
    expect(older.merge(dead).alive).toBe(false);
    const revived = dead.merge(newer);
    expect(revived.alive).toBe(true);
    expect(revived.values.get('title')).toBe('C');
    expect(newer.merge(dead).alive).toBe(true);
    const s = new SharedState({ folders: new Map([['f', dead]]) }).merge(
      new SharedState({ folders: new Map([['f', newer]]) }),
    );
    expect(s.folders.get('f')?.alive).toBe(true);
  });

  it('importing a deleted track again revives it', async () => {
    const l = await loaded(new MemoryFileStore());
    const t = await imported(l, source('a.mp3'));
    clock = new Date(clock.getTime() + MINUTE);
    l.delete(new Set([t.id]));
    expect(l.state.tracks.get(t.id)?.alive).toBe(false);
    clock = new Date(clock.getTime() + MINUTE);
    const again = await imported(l, source('b.mp3', 'audio a.mp3'));
    expect(again.id).toBe(t.id);
    expect(l.state.tracks.get(t.id)?.alive).toBe(true);
  });

  it('tombstones are removed after 90 days, not before', async () => {
    const store = new MemoryFileStore();
    const l = await loaded(store);
    const t = await imported(l, source('a.mp3'));
    const f = l.createFolder('Weg');
    l.delete(new Set([t.id]));
    l.deleteFolder(f.id);
    await Promise.resolve();
    clock = new Date(clock.getTime() + 89 * DAY);
    const day89 = await loaded(store);
    expect([...day89.state.tracks.keys()]).toEqual([t.id]);
    expect([...day89.state.folders.keys()]).toEqual([f.id]);
    clock = new Date(clock.getTime() + 2 * DAY);
    const day91 = await loaded(store);
    expect(day91.state.tracks.size).toBe(0);
    expect(day91.state.folders.size).toBe(0);
    expect(
      new SharedState({ tracks: new Map([['x', rec({ title: ['A', h(1)] }, h(2))]]) }).purge(
        new Date(Date.UTC(2030, 0)),
      ).tracks.size,
    ).toBe(0);
  });

  it('a track in a folder deleted on another device shows without folder', async () => {
    const base = new MemoryFileStore();
    const l = await loaded(base);
    const f = l.createFolder('Weg');
    const t = await imported(l, source('a.mp3'), f.id);
    // the folder's tombstone arrives from elsewhere (as the sync engine will merge it, #37)
    const json = fileJson(base) as { folders: { [id: string]: { [k: string]: Json } } };
    (json.folders[f.id] as { [k: string]: Json })['deleted'] = `${new Hlc(clock.getTime() + 3600_000, 0, 'b')}`;
    base.files.set('library.json', bytes(JSON.stringify(json)));
    const again = await loaded(base);
    expect(again.folders).toEqual([]);
    expect(again.track(t.id)?.folderId).toBeNull();
  });
});

describe('#36/AK3 an existing library.json is migrated without loss, with backup', () => {
  const uuid1 = '0F0E0D0C-0B0A-0908-0706-050403020100';
  const uuid2 = '99999999-8888-7777-6666-555555555555';
  const folder = '11111111-2222-3333-4444-555555555555';

  /** Library folder with the former format, audio, artwork and preferences.json. */
  function legacyFolder(): PathStore {
    const d = new PathStore();
    d.files.set('library.json', goldens.get('library_swift.json') as Uint8Array);
    d.files.set(`Tracks/${uuid1}.mp3`, bytes('eins'));
    d.files.set(`Tracks/${uuid1}.artwork`, bytes('cover'));
    d.files.set(`Tracks/${uuid2}.flac`, bytes('zwei'));
    d.files.set('preferences.json', bytes('{"sortOrder":"custom","appearance":"dark"}'));
    return d;
  }

  async function expectMigrated(l: Library, d: PathStore): Promise<void> {
    const eins = await sha('eins');
    const zwei = await sha('zwei');
    const t1 = l.track(eins) as Track;
    const t2 = l.track(zwei) as Track;
    expect(t1.fileName).toBe(`${eins}.mp3`);
    expect(t2.fileName).toBe(`${zwei}.flac`);
    expect(t1.title).toBe('Übung in C');
    expect(t1.artist).toBe('Testband');
    expect(t1.album).toBe('Testalbum');
    expect(t1.duration).toBe(183.456);
    expect(t1.customOrder).toBe(2);
    expect(t1.folderId).toBe(folder);
    expect(t1.originalFileName).toBe('Übung in C.mp3');
    expect(t1.dateAdded).toBe(dateFromSwift(784123456.789));
    expect(
      t1.settings.equals(
        new PlaybackSettings({ speedEnabled: true, speed: 0.75, loopEnabled: true, loopStart: 12.5, loopEnd: 47 }),
      ),
    ).toBe(true);
    expect(t2.settings.equals(new PlaybackSettings())).toBe(true);
    expect(l.folders.map((f) => [f.id, f.name])).toEqual([
      [folder, 'Etüden'],
      ['AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE', 'Swing 2'],
    ]);
    expect(l.sortOrder).toBe('custom');
    expect(l.appearance).toBe('dark');
    // files renamed to <hash>.<ext>, artwork too
    expect(text(d.files.get(`Tracks/${t1.fileName}`))).toBe('eins');
    expect(text(d.files.get(`Tracks/${eins}.artwork`))).toBe('cover');
    expect(l.artworkPath(t1)).toBe(`/base/Tracks/${eins}.artwork`);
    expect(d.files.has(`Tracks/${uuid1}.mp3`)).toBe(false);
    expect(fileJson(d)['formatVersion']).toBe(2);
    expect(l.droppedMissing).toBe(0);
  }

  it('migration: everything carried over, backup and ID mapping kept', async () => {
    const d = legacyFolder();
    const original = text(d.files.get('library.json'));
    const l = await loaded(d);
    await expectMigrated(l, d);
    expect(text(d.files.get(legacyBackupName))).toBe(original);
    expect(fileJson(d, legacyIdsName)).toEqual({ [uuid1]: await sha('eins'), [uuid2]: await sha('zwei') });
    // opening again changes nothing
    const again = await loaded(d);
    await expectMigrated(again, d);
    expect(again.state.toJson()).toEqual(l.state.toJson());
  });

  it('repeatable after an interruption (files partly renamed, library.json still old)', async () => {
    const d = legacyFolder();
    // first run stopped after renaming the first track, before writing library.json
    await migrateLegacyLibrary(d, d.files.get('library.json') as Uint8Array);
    await d.rename(`Tracks/${await sha('zwei')}.flac`, `Tracks/${uuid2}.flac`);
    expect(Object.hasOwn(fileJson(d), 'formatVersion')).toBe(false);
    const l = await loaded(d);
    await expectMigrated(l, d);
  });

  it('repeatable when the stored contentHash was missing and the file is already renamed', async () => {
    const d = legacyFolder();
    await migrateLegacyLibrary(d, d.files.get('library.json') as Uint8Array);
    // no old file names any more, only the ID mapping tells which file belongs to which entry
    expect(d.files.has(`Tracks/${uuid1}.mp3`)).toBe(false);
    await expectMigrated(await loaded(d), d);
  });

  it('the oldest format [Track] and the browser store use the same migration', async () => {
    const store = new MemoryFileStore();
    const legacy = goldens.get('library_swift_legacy.json') as Uint8Array;
    store.files.set('library.json', legacy);
    const old = JSON.parse(text(legacy)) as { [key: string]: Json }[];
    for (const t of old) await store.write(`Tracks/${t['fileName'] as string}`, bytes(`x${t['id'] as string}`));
    const l = await loaded(store);
    expect(l.tracks).toHaveLength(old.length);
    expect([...store.files.keys()]).toEqual(expect.arrayContaining([legacyBackupName, legacyIdsName]));
    for (const t of l.tracks) {
      expect([...store.files.keys()]).toContain(`Tracks/${t.id}.${t.fileName.split('.').at(-1) as string}`);
    }
  });
});

describe('#36/AK4 format version; a newer file is not overwritten', () => {
  it('library.json carries the format version', async () => {
    const base = new MemoryFileStore();
    const l = await loaded(base);
    await l.importFiles([source('a.mp3')]);
    expect(fileJson(base)['formatVersion']).toBe(SharedState.formatVersion);
  });

  it('a newer version is left untouched and reported («update the app»)', async () => {
    const base = new MemoryFileStore();
    const newer = '{"formatVersion": 3, "tracks": {}, "neu": true}';
    base.files.set('library.json', bytes(newer));
    base.files.set('Tracks/x.mp3', bytes('x'));
    const l = await loaded(base);
    expect(l.readOnly).toBe(true);
    expect(l.lastError).toEqual({ kind: 'tooNew', version: 3 });
    l.sortOrder = 'alphabetical';
    l.appearance = 'dark';
    l.createFolder('X');
    const r = await l.importFiles([source('a.mp3')]);
    expect(r.imported).toEqual([]);
    l.delete(new Set(['x']));
    await l.save();
    expect(text(base.files.get('library.json'))).toBe(newer);
    expect([...base.files.keys()].filter((k) => k.startsWith('Tracks/'))).toHaveLength(1);
  });
});

describe('#36/AK5 shared and device-local settings are separate', () => {
  it('shared: sort order, appearance, metronome presets; device-local: device ID in device.json', async () => {
    const base = new PathStore();
    const l = await loaded(base);
    l.sortOrder = 'alphabetical';
    // not the default dark (#149), so it is saved
    l.appearance = 'light';
    l.metronomePreset = { meter: 3, rampEnabled: true };
    l.flush();
    const settings = fileJson(base)['settings'] as { [k: string]: { [k: string]: Json } };
    expect(new Set(Object.keys(settings['values'] as object))).toEqual(
      new Set(['sortOrder', 'appearance', 'metronome.meter', 'metronome.rampEnabled']),
    );
    expect(Object.keys(fileJson(base, DeviceSettings.fileName))).toEqual(['deviceId']);
    expect(text(base.files.get('library.json'))).not.toContain('/base');
    // the device ID stays on this device and is used for its stamps
    const again = await loaded(base, 99);
    expect(again.device.deviceId).toBe(l.device.deviceId);
    const other = await loaded(new MemoryFileStore(), 99);
    expect(other.device.deviceId).not.toBe(l.device.deviceId);
  });

  it('track fields are shared, the file path is not stored', async () => {
    const base = new PathStore();
    const l = await loaded(base);
    const t = await imported(l, source('a.mp3'));
    const values = l.state.tracks.get(t.id)!.values;
    expect(values.get('fileName')).toBe(`${t.id}.mp3`);
    expect([...values.values()].filter((v) => typeof v === 'string' && v.includes('/'))).toEqual([]);
    expect(l.localPath(t)).toBe(`/base/Tracks/${t.id}.mp3`);
  });
});
