// #10/AK3, AK8: damaged `library.json` and repeated migration, as random tests over the golden files, ported from
// app/test/property/library_files_property_test.dart. Stores in memory with generated audio bytes, never the real
// library. The texts of the messages in every language are checked with the UI texts (M7).
// - AK3: a damaged file (changed types, missing fields, wrong references, extreme values, truncated) never crashes
//   the load. Either the library opens consistently and can be saved and loaded again without a message, or the
//   message says the file was kept (or the library is from a newer app and read-only).
// - AK8: bringing an already migrated `library.json` up to date a second time changes nothing and reports nothing,
//   for the golden files and for damaged files that still open.
import type { MemoryFileStore } from '@woodshed/platform';
import { pick, property } from '@woodshed/test-kit/property';
import { afterAll, describe, expect, it } from 'vitest';
import { Library } from './library.ts';
import { migrateLegacyLibrary } from './migration.ts';
import { corrupt } from './testing/corrupt.ts';
import { etueden, files, goldens, goldenStore, open, t1, t2, t3, uuid1, uuid2 } from './testing/golden-library.ts';
import { text } from './testing/library-harness.ts';

/** Store of `golden` with `library.json` replaced by `bytes`. */
function damagedStore(golden: string, bytes: Uint8Array): MemoryFileStore {
  const s = goldenStore(golden);
  s.files.set(Library.indexName, bytes);
  return s;
}

const decoded = (s: MemoryFileStore): unknown => JSON.parse(text(s.files.get(Library.indexName)));

const shared = (l: Library) => Object.fromEntries(l.tracks.map((t) => [t.id, Object.fromEntries(t.toShared())]));

/** The library is usable: unique tracks, each in an existing folder or none. */
function checkConsistent(l: Library, what: string): void {
  const ids = l.tracks.map((t) => t.id);
  expect(new Set(ids).size, `duplicate track: ${what}`).toBe(ids.length);
  const folders = new Set(l.folders.map((f) => f.id));
  for (const t of l.tracks) {
    expect(t.folderId === null || folders.has(t.folderId), `track in a missing folder: ${what}`).toBe(true);
    expect(Number.isFinite(t.duration) && Number.isFinite(t.settings.speed)).toBe(true);
  }
  expect(l.sortedTracks.length, `sorted list: ${what}`).toBe(ids.length);
}

/** Loads, saves, loads and saves again: the second round must change nothing and report nothing. */
async function checkIdempotent(store: MemoryFileStore, what: string): Promise<void> {
  const first = open(store);
  await first.load();
  expect(first.lastError, `first load: ${what}`).toBeNull();
  await first.save();
  expect(first.lastError, `first save: ${what}`).toBeNull();
  const once = decoded(store);
  const second = open(store);
  await second.load();
  expect(second.lastError, `second load: ${what}`).toBeNull();
  expect(second.droppedMissing, `second load dropped: ${what}`).toBe(0);
  await second.save();
  expect(second.lastError, `second save: ${what}`).toBeNull();
  expect(decoded(store), `second migration changed: ${what}`).toEqual(once);
  expect(shared(second), what).toEqual(shared(first));
}

const ids = [
  '0F0E0D0C-0B0A-0908-0706-050403020100',
  '99999999-8888-7777-6666-555555555555',
  '11111111-2222-3333-4444-555555555555',
  'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE',
  '5e1f0a2b',
  '0f0f0f0f',
];
const referenceIds = [...ids, t1, t2, t3, uuid1, uuid2, etueden];
const goldenNames = Object.keys(goldens);
const golden = (g: string): unknown => JSON.parse(text(files.get(g)));

describe('#10/AK3 damaged library.json', () => {
  const outcomes = new Map<string, number>();
  const count = (k: string) => outcomes.set(k, (outcomes.get(k) ?? 0) + 1);

  property('#10/AK3 damaged library.json never crashes and is reported', async (r) => {
    const g = pick(r, goldenNames);
    const [bytes, damage] = corrupt(r, golden(g), { ids: referenceIds });
    const what = `${g}, ${damage}`;
    const store = damagedStore(g, bytes);
    const l = open(store);
    // must not throw
    await l.load();
    const msg = l.lastError;
    if (msg === null) {
      count('opened');
      checkConsistent(l, what);
      await l.save();
      expect(l.lastError, `save failed: ${what}`).toBeNull();
      const again = open(store);
      await again.load();
      expect(again.lastError, `reload: ${what}`).toBeNull();
      expect(shared(again), `reload changed the library: ${what}`).toEqual(shared(l));
    } else if (msg.kind === 'corrupt') {
      count('corrupt');
      // the damaged file is kept, the library is empty and works
      expect(store.files.get(msg.backupName), what).toEqual(bytes);
      expect(l.tracks).toHaveLength(0);
      // shown by the UI
      l.lastError = null;
      await l.save();
      expect(l.lastError, `save after reset: ${what}`).toBeNull();
    } else if (msg.kind === 'tooNew') {
      count('tooNew');
      expect(l.readOnly).toBe(true);
      await l.save();
      expect(store.files.get(Library.indexName), 'overwritten').toEqual(bytes);
    } else {
      expect.fail(`unexpected message ${JSON.stringify(msg)}: ${what}`);
    }
  });

  it('#10/AK3 a number beyond the range of a double makes the file damaged', async () => {
    // #10 regression (found bug 13 of the Flutter app): 1e400 is valid JSON, read as infinity, which could never be
    // written again.
    const source = text(files.get('library_v2.json'));
    expect(source).toContain('"duration": 183.5');
    const bytes = new TextEncoder().encode(source.replace('"duration": 183.5', '"duration": 1e400'));
    const store = damagedStore('library_v2.json', bytes);
    const l = open(store);
    await l.load();
    const msg = l.lastError;
    expect(msg?.kind).toBe('corrupt');
    expect(store.files.get((msg as { backupName: string }).backupName)).toEqual(bytes);
  });

  afterAll(() => {
    console.log(`damaged library.json: ${JSON.stringify(Object.fromEntries(outcomes))}`);
  });
});

describe('#10/AK8 migration is idempotent', () => {
  for (const g of goldenNames) {
    it(`#10/AK8 ${g}: a second migration changes nothing and reports nothing`, async () => {
      await checkIdempotent(goldenStore(g), g);
    });
  }

  it('#10/AK8 migrateLegacyLibrary twice on the same file gives the same result', async () => {
    for (const g of ['library_swift.json', 'library_swift_legacy.json']) {
      const store = goldenStore(g);
      const raw = store.files.get(Library.indexName) as Uint8Array;
      const a = await migrateLegacyLibrary(store, raw);
      const before = new Set(store.files.keys());
      const b = await migrateLegacyLibrary(store, raw);
      const sharedOf = (x: typeof a) => x.tracks.map((t) => Object.fromEntries(t.toShared()));
      expect(sharedOf(b)).toEqual(sharedOf(a));
      expect(b.missing).toBe(a.missing);
      expect(new Set(store.files.keys()), g).toEqual(before);
    }
  });

  property('#10/AK8 migration twice changes nothing and reports nothing', async (r) => {
    // damaged files that still open behave the same as the golden files
    const g = pick(r, goldenNames);
    const [bytes, damage] = corrupt(r, golden(g), { ids: referenceIds });
    const probe = open(damagedStore(g, bytes));
    await probe.load();
    // reported (AK3), nothing to migrate
    if (probe.lastError !== null) return;
    await checkIdempotent(damagedStore(g, bytes), `${g}, ${damage}`);
  });
});
