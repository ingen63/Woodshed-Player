// Ported from app/test/library_test.dart (#16): library and data model, every test in memory, never the real library.
// Since #36 the golden files are the former format 1 and are migrated on load (see migration.test.ts).
import { MemoryFileStore } from '@woodshed/platform';
import { readFixtures } from '@woodshed/test-kit';
import { beforeEach, describe, expect, it } from 'vitest';
import { dateFromSwift, dateToSwift, utcMicros } from './dart.ts';
import { Library } from './library.ts';
import { naturalCompare, sortedNaturally } from './natural-compare.ts';
import { PlaybackSettings } from './playback-settings.ts';
import { SharedState, type Json } from './stamps.ts';
import { bytes, hash, text } from './testing/library-harness.ts';
import { info, utf8, wav, fmtChunk } from './testing/metadata-files.ts';
import { Random } from './testing/random.ts';
import { newUuid, type Track } from './track.ts';

const goldens = readFixtures('library');
const goldenNew = 'library_swift.json';
const goldenLegacy = 'library_swift_legacy.json';

/** Former UUIDs of the golden tracks. */
const id1 = '0F0E0D0C-0B0A-0908-0706-050403020100';
const id2 = '99999999-8888-7777-6666-555555555555';

/** Their IDs after the migration (#36): SHA-256 of the audio files written by `swiftFolder`. */
const hash1 = await hash(bytes('mp3'));
const hash2 = await hash(bytes('flac'));
const etueden = '11111111-2222-3333-4444-555555555555';

/** Library folder with library.json from `golden` and small audio files. */
function swiftFolder(golden: string, withFiles = true): MemoryFileStore {
  const store = new MemoryFileStore();
  store.files.set('library.json', goldens.get(golden) as Uint8Array);
  if (withFiles) {
    store.files.set(`Tracks/${id1}.mp3`, bytes('mp3'));
    store.files.set(`Tracks/${id1}.artwork`, bytes('jpg'));
    store.files.set(`Tracks/${id2}.flac`, bytes('flac'));
  }
  return store;
}

/** Import sources by path (the files picked). */
let sourceFiles = new Map<string, Uint8Array>();

/** Source file; without `content` it gets contents unique to its name (equal contents are a duplicate, #35). */
function source(name: string, content?: string): string {
  const path = `/quelle/${name}`;
  sourceFiles.set(path, bytes(content ?? `audio ${name}`));
  return path;
}

let clock = new Date(Date.UTC(2026, 0, 1));
function lib(store: MemoryFileStore): Library {
  return new Library(store, {
    // duration stand-in: files with «kaputt» in them are no audio
    probe: (path) => (text(store.files.get(path)).includes('kaputt') ? -3 : 2.5),
    readSource: async (s) => sourceFiles.get(s) ?? null,
    now: () => (clock = new Date(clock.getTime() + 60_000)),
    saveDelay: 0,
    random: new Random(1),
  });
}

async function loaded(store: MemoryFileStore): Promise<Library> {
  const l = lib(store);
  await l.load();
  return l;
}

const store = (l: Library) => l.store as MemoryFileStore;
const trackFiles = (l: Library) => [...store(l).files.keys()].filter((k) => k.startsWith('Tracks/'));
const index = (s: MemoryFileStore) => JSON.parse(text(s.files.get('library.json'))) as { [key: string]: Json };

beforeEach(() => {
  sourceFiles = new Map();
});

describe('#16/AK1 data model', () => {
  it('a track with all fields from the Swift JSON (migrated)', async () => {
    const l = await loaded(swiftFolder(goldenNew));
    const t = l.track(hash1) as Track;
    expect(t.fileName).toBe(`${hash1}.mp3`);
    expect(t.originalFileName).toBe('Übung in C.mp3');
    expect(t.title).toBe('Übung in C');
    expect(t.artist).toBe('Testband');
    expect(t.album).toBe('Testalbum');
    expect(t.duration).toBe(183.456);
    expect(t.hasArtwork).toBe(true);
    expect(t.customOrder).toBe(2);
    expect(t.folderId).toBe(etueden);
    expect(t.dateAdded).toBe(utcMicros(2001) + 784123456789000);
    expect(
      t.settings.equals(
        new PlaybackSettings({ speedEnabled: true, speed: 0.75, loopEnabled: true, loopStart: 12.5, loopEnd: 47 }),
      ),
    ).toBe(true);
    const t2 = l.track(hash2) as Track;
    expect(t2.artist).toBeNull();
    expect(t2.folderId).toBeNull();
    expect(t2.settings.equals(new PlaybackSettings())).toBe(true);
    expect(l.folders.map((f) => f.name)).toEqual(['Etüden', 'Swing 2']);
  });

  it('Swift date: seconds since 2001-01-01', () => {
    expect(dateToSwift(utcMicros(2001))).toBe(0);
    expect(dateFromSwift(0)).toBe(utcMicros(2001));
    expect(dateToSwift(dateFromSwift(784123456.789))).toBe(784123456.789);
  });

  it('new UUIDs as in Swift: version 4, capitals', () => {
    expect(newUuid(new Random(7))).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/);
  });
});

describe('#16/AK2 library.json', () => {
  it('the old format [Track] is read and saved in the new format', async () => {
    const base = swiftFolder(goldenLegacy);
    const l = await loaded(base);
    expect(l.tracks.length).toBe(2);
    expect(l.folders).toEqual([]);
    await l.save();
    const json = index(base);
    expect(json['formatVersion']).toBe(SharedState.formatVersion);
    expect(Object.keys(json['tracks'] as object).length).toBe(2);
  });

  it('#21/AK4 an existing library.json and preferences.json with an old key are read', async () => {
    const base = swiftFolder(goldenNew);
    base.files.set('preferences.json', bytes('{"sortOrder":"alphabetical","legacyImported":true}'));
    const l = await loaded(base);
    expect(l.tracks.map((t) => t.id)).toEqual(expect.arrayContaining([hash1, hash2]));
    expect(l.folders.length).toBe(2);
    expect(l.sortOrder).toBe('alphabetical');
    expect((await loaded(base)).sortOrder).toBe('alphabetical');
  });

  it('missing files: their entries drop out and are counted', async () => {
    const base = swiftFolder(goldenNew);
    base.files.delete(`Tracks/${id2}.flac`);
    const l = await loaded(base);
    expect(l.tracks.map((t) => t.id)).toEqual([hash1]);
    expect(l.droppedMissing).toBe(1);
  });

  it('no library.json: empty library, Tracks/ appears with the first import (#35)', async () => {
    const base = new MemoryFileStore();
    const l = await loaded(base);
    expect(l.tracks).toEqual([]);
    await l.importFiles([source('a.mp3')]);
    expect(trackFiles(l)).toHaveLength(1);
  });

  it('a damaged library.json is kept, not overwritten', async () => {
    const base = new MemoryFileStore();
    base.files.set('library.json', bytes('{ "tracks": [ kaputt'));
    const l = await loaded(base);
    expect(l.tracks).toEqual([]);
    expect(l.lastError?.kind).toBe('corrupt');
    expect(l.lastError?.kind === 'corrupt' && l.lastError.backupName).toMatch(/^library\.json\.defekt-/);
    const kept = [...base.files.keys()].filter((k) => k.includes('library.json.defekt-'));
    expect(kept.length).toBe(1);
    expect(text(base.files.get(kept[0] as string))).toBe('{ "tracks": [ kaputt');
  });

  it('settings per track are saved', async () => {
    const base = swiftFolder(goldenNew);
    const l = await loaded(base);
    l.updateSettings(hash2, new PlaybackSettings({ loopEnabled: true, loopStart: 0.25, loopEnd: 0.75 }));
    await Promise.resolve();
    l.flush();
    await new Promise((r) => setTimeout(r));
    const again = await loaded(base);
    expect(again.track(hash2)?.settings.loopStart).toBe(0.25);
    expect(again.track(hash2)?.settings.loopEnabled).toBe(true);
  });

  it('#29/AK7 the ramp per track is saved', async () => {
    const base = swiftFolder(goldenNew);
    const l = await loaded(base);
    const ramp = new PlaybackSettings().copyWith({
      rampEnabled: true,
      rampStart: 55,
      rampTarget: 95,
      rampStep: 2,
      rampPasses: 6,
    });
    l.updateSettings(hash2, ramp);
    await Promise.resolve();
    l.flush();
    await new Promise((r) => setTimeout(r));
    const again = await loaded(base);
    expect(again.track(hash2)?.settings.equals(ramp)).toBe(true);
  });
});

/** WAV with a LIST/INFO block (title, artist). */
function wavWithInfo(title: string, artist: string): Uint8Array {
  const z = (s: string) => [...utf8(s), 0];
  return wav([
    ['fmt ', fmtChunk()],
    [
      'LIST',
      info([
        ['INAM', z(title)],
        ['IART', z(artist)],
      ]),
    ],
    ['data', [0, 0, 0, 0]],
  ]);
}

describe('#16/AK4 import', () => {
  it('copies into the app folder and reads metadata and artwork', async () => {
    const l = await loaded(new MemoryFileStore());
    const path = '/quelle/Aufnahme.wav';
    sourceFiles.set(path, wavWithInfo('Etüde 3', 'Testband'));
    const r = await l.importFiles([path]);
    expect(r.failed).toEqual([]);
    expect(r.imported).toHaveLength(1);
    const t = r.imported[0] as Track;
    expect(t.title).toBe('Etüde 3');
    expect(t.artist).toBe('Testband');
    expect(t.originalFileName).toBe('Aufnahme.wav');
    expect(t.fileName).toBe(`${t.id}.wav`);
    expect(t.duration).toBe(2.5);
    expect(store(l).files.has(l.filePath(t))).toBe(true);
    expect(sourceFiles.has(path)).toBe(true); // the original stays
    expect(Object.keys(index(store(l))['tracks'] as object)).toHaveLength(1);
  });

  it('without a title in the tag: the file name without extension', async () => {
    const l = await loaded(new MemoryFileStore());
    const r = await l.importFiles([source('Mein Stück.MP3')]);
    expect(r.imported[0]?.title).toBe('Mein Stück');
    expect(r.imported[0]?.fileName).toMatch(/\.mp3$/);
  });

  it('unreadable and missing files are reported, nothing is left behind', async () => {
    const l = await loaded(new MemoryFileStore());
    const r = await l.importFiles([source('gut.mp3'), source('kaputt.mp3', 'kaputt'), '/tmp/gibts-nicht.mp3']);
    expect(r.imported.length).toBe(1);
    expect(r.failed).toEqual(['kaputt.mp3', 'gibts-nicht.mp3']);
    expect(l.lastError).toEqual({ kind: 'importFailed', files: ['kaputt.mp3', 'gibts-nicht.mp3'] });
    expect(trackFiles(l).length).toBe(1);
  });

  it('importing into a folder; deleting removes the file and the artwork', async () => {
    const l = await loaded(new MemoryFileStore());
    const f = l.createFolder('Übungen');
    const r = await l.importFiles([source('a.mp3')], { folderId: f.id });
    const t = r.imported[0] as Track;
    expect(t.folderId).toBe(f.id);
    store(l).files.set(`Tracks/${t.id}.artwork`, bytes('x'));
    l.delete(new Set([t.id]));
    await Promise.resolve();
    expect(l.tracks).toEqual([]);
    expect(trackFiles(l)).toEqual([]);
  });
});

describe('#16/AK5 sort order and folders', () => {
  let l: Library;
  let ids: Map<string, string>;
  beforeEach(async () => {
    l = await loaded(new MemoryFileStore());
    const r = await l.importFiles(['Track 10', 'track 2', 'Ärger', 'Bossa', 'Zebra'].map((n) => source(`${n}.mp3`)));
    ids = new Map(r.imported.map((t) => [t.title, t.id]));
  });
  const id = (title: string) => ids.get(title) as string;
  const titles = (folder: string | null = null) => l.sortedTracksIn(folder).map((t) => t.title);

  it('default: the last added first', () => {
    expect(l.sortOrder).toBe('dateAdded');
    expect(titles()).toEqual(['Zebra', 'Bossa', 'Ärger', 'track 2', 'Track 10']);
  });

  it('alphabetical, natural: umlauts with their base letter, numbers by value', () => {
    l.sortOrder = 'alphabetical';
    expect(titles()).toEqual(['Ärger', 'Bossa', 'track 2', 'Track 10', 'Zebra']);
  });

  it('a custom order by moving, starting from the one shown', () => {
    l.sortOrder = 'alphabetical';
    l.move(null, 4, 0); // Zebra to the top
    expect(l.sortOrder).toBe('custom');
    expect(titles()).toEqual(['Zebra', 'Ärger', 'Bossa', 'track 2', 'Track 10']);
    l.move(null, 0, 5); // to the end (index before removing)
    expect(titles()).toEqual(['Ärger', 'Bossa', 'track 2', 'Track 10', 'Zebra']);
  });

  it('the sort order stays after a restart', async () => {
    l.sortOrder = 'alphabetical';
    await Promise.resolve();
    expect((await loaded(store(l))).sortOrder).toBe('alphabetical');
  });

  it('creating, renaming and deleting folders: the tracks stay', async () => {
    const f = l.createFolder('  Swing ');
    expect(f.name).toBe('Swing');
    expect(l.createFolder('   ', { fallback: 'Neuer Ordner' }).name).toBe('Neuer Ordner');
    l.moveTracks(new Set([id('Bossa'), id('Zebra')]), f.id);
    expect(titles(f.id)).toEqual(['Zebra', 'Bossa']);
    expect(titles().length).toBe(3);
    l.renameFolder(f.id, '  ');
    expect(l.folders.find((x) => x.id === f.id)?.name).toBe('Swing');
    l.renameFolder(f.id, 'Jazz');
    expect(l.folders.find((x) => x.id === f.id)?.name).toBe('Jazz');
    l.deleteFolder(f.id);
    expect(l.folders.filter((x) => x.id === f.id)).toEqual([]);
    expect(l.tracks.length).toBe(5);
    expect(titles().length).toBe(5);
    await Promise.resolve();
    const again = await loaded(store(l));
    expect(again.tracks.filter((t) => t.folderId !== null)).toEqual([]);
  });

  it('moving into a folder at a place and out again', () => {
    const f = l.createFolder('A');
    l.sortOrder = 'custom';
    l.moveTracks(new Set([id('Bossa')]), f.id, { at: 0 });
    l.moveTracks(new Set([id('Zebra')]), f.id, { at: 0 });
    expect(titles(f.id)).toEqual(['Zebra', 'Bossa']);
    l.moveTracks(new Set([id('Zebra')]), null, { at: 0 });
    expect(titles(f.id)).toEqual(['Bossa']);
    expect(titles()[0]).toBe('Zebra');
  });

  it('#10 regression (found bug 10): moveTracks with a negative row moves to the first row', () => {
    // regressions.json, seed 1819084227: this call threw a RangeError (slots[-1]).
    l.sortOrder = 'custom';
    const rest = titles().filter((t) => t !== 'Zebra');
    l.moveTracks(new Set([id('Zebra')]), null, { at: -1 });
    expect(titles()).toEqual(['Zebra', ...rest]);
  });

  it('folders alphabetical', () => {
    l.createFolder('b');
    l.createFolder('Ä');
    l.createFolder('C 10');
    l.createFolder('C 9');
    expect(l.sortedFolders.map((f) => f.name)).toEqual(['Ä', 'b', 'C 9', 'C 10']);
  });
});

it('naturalCompare', () => {
  expect(naturalCompare('a2', 'a10')).toBeLessThan(0);
  expect(naturalCompare('Öl', 'Ofen')).toBeGreaterThan(0); // «ol» after «ofen»
  expect(naturalCompare('abc', 'ABD')).toBeLessThan(0);
  expect(naturalCompare('Straße', 'Strasse')).not.toBe(0);
});

it('#59 sortedNaturally (one key per item) sorts like naturalCompare', () => {
  const r = new Random(59);
  const pieces = ['a', 'B', 'ä', 'Ö', 'o', ' ', '2', '10', '007', 'ß', 'ss', 'x-1'];
  const texts = Array.from({ length: 500 }, () => {
    const parts: string[] = [];
    for (let j = r.nextInt(5); j >= 0; j--) parts.push(pieces[r.nextInt(pieces.length)] as string);
    return parts.join('');
  });
  expect(sortedNaturally(texts, (t) => t)).toEqual([...texts].sort(naturalCompare));
});
