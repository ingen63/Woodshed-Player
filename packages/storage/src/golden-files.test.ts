// Ported from app/test/golden_files_test.dart (#10/AK5) and app/test/migration_fixtures_test.dart (#167/AK6): every
// version of `library.json` (the golden files, copied byte for byte into packages/test-kit/fixtures/library, which the
// Flutter test checks) and the image of the web app's storage in OPFS load in the new stack as in the Flutter app.
// In memory with generated audio bytes, never the real library. The expected values are read by hand from the files.
import { MemoryFileStore, sha256Hex } from '@woodshed/platform';
import { readFixtures } from '@woodshed/test-kit';
import { describe, expect, it } from 'vitest';
import { Library } from './library.ts';
import { bytes, hash, text } from './testing/library-harness.ts';
import { Random } from './testing/random.ts';
import type { LoopRange, Track } from './track.ts';

/** Every golden file of `library.json`: name → the version that wrote it. */
const goldens: { [name: string]: string } = {
  'library_swift_legacy.json': 'format 1, Swift app: [Track]',
  'library_swift.json': 'format 1, Swift app: {folders, tracks}',
  'library_v2_36.json': 'format 2 (#36): one loop field per track',
  'library_v2.json': 'format 2 (#37): loops per ID, noUpload, folder sync',
};
const files = readFixtures('library');

// Swift golden files: former UUIDs; after the migration the ID is the SHA-256 of the audio file.
const uuid1 = '0F0E0D0C-0B0A-0908-0706-050403020100';
const uuid2 = '99999999-8888-7777-6666-555555555555';
const etueden = '11111111-2222-3333-4444-555555555555';
const t1 = 'a1'.repeat(32);
const t2 = 'b2'.repeat(32);
const t3 = 'c3'.repeat(32);

/** A store with `golden` as `library.json` and the audio files its tracks name. */
function goldenStore(golden: string): MemoryFileStore {
  const store = new MemoryFileStore();
  store.files.set(Library.indexName, files.get(golden) as Uint8Array);
  if (golden.startsWith('library_swift')) {
    store.files.set(`Tracks/${uuid1}.mp3`, bytes('mp3'));
    store.files.set(`Tracks/${uuid1}.artwork`, bytes('jpg'));
    store.files.set(`Tracks/${uuid2}.flac`, bytes('flac'));
  } else {
    store.files.set(`Tracks/${t1}.mp3`, bytes('mp3 a1'));
    store.files.set(`Tracks/${t2}.flac`, bytes('flac b2'));
  }
  return store;
}

const open = (store: MemoryFileStore, now = new Date(Date.UTC(2026, 10, 19)), seed = 1) =>
  new Library(store, {
    probe: () => 1,
    readSource: async () => null,
    now: () => now,
    saveDelay: 0,
    random: new Random(seed),
  });

async function loadGolden(golden: string): Promise<Library> {
  const l = open(goldenStore(golden));
  await l.load();
  return l;
}

const activeLoopRange = (t: Track): LoopRange | null => (t.loopId === null ? null : (t.loops.get(t.loopId) ?? null));

it('#10/AK5 every golden file of library.json is a fixture', () => {
  expect(new Set([...files.keys()].filter((n) => n.endsWith('.json')))).toEqual(new Set(Object.keys(goldens)));
});

describe('#10/AK5 the current version reads every golden file', () => {
  for (const [g, version] of Object.entries(goldens)) {
    it(`${g} (${version}): no message, nothing dropped`, async () => {
      const l = await loadGolden(g);
      expect(l.lastError).toBeNull();
      expect(l.droppedMissing).toBe(0);
      expect(l.readOnly).toBe(false);
      expect(l.tracks).toHaveLength(2);
      // every track shows in an existing folder or without one
      const folders = new Set(l.folders.map((f) => f.id));
      for (const t of l.tracks) expect(t.folderId === null || folders.has(t.folderId)).toBe(true);
    });
  }

  for (const g of ['library_swift_legacy.json', 'library_swift.json']) {
    it(`${g}: Swift fields, loop and tempo carried over`, async () => {
      const l = await loadGolden(g);
      const a = l.track(await hash(bytes('mp3'))) as Track;
      expect(a.title).toBe('Übung in C');
      expect(a.artist).toBe('Testband');
      expect(a.duration).toBe(183.456);
      expect(a.settings.speed).toBe(0.75);
      expect(activeLoopRange(a)?.equals({ start: 12.5, end: 47 })).toBe(false); // a plain object is no LoopRange
      expect([activeLoopRange(a)?.start, activeLoopRange(a)?.end]).toEqual([12.5, 47]);
      expect(l.track(await hash(bytes('flac')))?.title).toBe('sinus');
      if (g === 'library_swift.json') {
        expect(a.folderId).toBe(etueden);
        expect(l.folders.map((f) => f.name)).toEqual(['Etüden', 'Swing 2']);
      } else {
        // [Track] has no folders: the folder ID of the entry points nowhere, the track shows without one
        expect(a.folderId).toBeNull();
        expect(l.folders).toEqual([]);
      }
    });
  }

  for (const g of ['library_v2_36.json', 'library_v2.json']) {
    it(`${g}: stamps, tombstones, loop, settings`, async () => {
      const l = await loadGolden(g);
      const a = l.track(t1) as Track;
      // the later title from the second device
      expect(a.title).toBe('Übung in G (langsam)');
      expect(a.folderId).toBe(etueden);
      expect(a.settings.speedEnabled).toBe(true);
      expect(a.settings.speed).toBe(0.75);
      expect(a.settings.rampEnabled).toBe(true);
      expect(a.settings.rampTarget).toBe(90);
      expect(a.settings.rampPasses).toBe(4);
      expect([a.settings.loopEnabled, a.settings.loopStart, a.settings.loopEnd]).toEqual([true, 12.5, 47]);
      // #36: the one loop gets the ID «0»; #37: the active one of two IDs
      expect(a.loopId).toBe(g === 'library_v2_36.json' ? '0' : '5e1f0a2b');
      expect(l.track(t2)?.noUpload).toBe(g === 'library_v2.json');
      expect(l.track(t3)).toBeNull(); // deleted
      expect(l.state.tracks.get(t3)?.alive).toBe(false); // tombstone kept
      expect(l.folders.map((f) => f.name)).toEqual(['Etüden']);
      expect(l.folders[0]?.sync).toBe(g !== 'library_v2.json');
      expect(l.sortOrder).toBe('custom');
      expect(l.appearance).toBe('dark');
      expect(l.metronomePreset?.['meter']).toBe(3);
    });
  }

  it('library_v2.json is what the current version writes', async () => {
    // A changed format needs a new golden file (README.md); then this test names the change.
    const store = goldenStore('library_v2.json');
    const json = (): unknown => JSON.parse(text(store.files.get(Library.indexName)));
    const before = json();
    const l = open(store);
    await l.load();
    await l.save();
    expect(json()).toEqual(before); // same contents (the order of keys carries no meaning)
  });
});

describe('#167/AK6 fixtures of the migration to Tauri', () => {
  const at167 = (store: MemoryFileStore) => open(store, new Date(Date.UTC(2026, 11, 2, 9)), 167);

  for (const name of Object.keys(goldens)) {
    it(`${name} loads in the new stack`, async () => {
      const library = at167(goldenStore(name));
      await library.load();
      expect(library.lastError).toBeNull();
      expect(library.tracks.length).toBeGreaterThan(0);
    });
  }

  it('#173 the OPFS image of the web app loads in the new stack', async () => {
    const image = readFixtures('opfs/WoodshedPlayer');
    expect([...image.keys()]).toEqual(expect.arrayContaining([Library.indexName, 'device.json']));
    const store = new MemoryFileStore();
    for (const [k, v] of image) store.files.set(k, v);
    const library = at167(store);
    await library.load();
    expect(library.lastError).toBeNull();
    expect(new Set(library.tracks.map((t) => t.title))).toEqual(new Set(['Sinus 440 Hz', 'Klick 120 BPM']));
    for (const t of library.tracks) {
      const audio = await library.readAudio(t);
      expect(audio).not.toBeNull();
      // the track ID is the SHA-256 of its audio file (#36)
      expect(await sha256Hex(audio as Uint8Array)).toBe(t.id);
    }
  });
});
