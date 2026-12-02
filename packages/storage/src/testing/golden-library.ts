// The golden files of `library.json` (packages/test-kit/fixtures/library) in a store in memory, as the helpers of
// app/test/golden_files_test.dart; shared by the golden and the random tests (#10/AK5, AK3, AK8).
import { MemoryFileStore } from '@woodshed/platform';
import { readFixtures } from '@woodshed/test-kit';
import { Library } from '../library.ts';
import { bytes } from './library-harness.ts';
import { Random } from './random.ts';

/** Every golden file of `library.json`: name → the version that wrote it. */
export const goldens: { [name: string]: string } = {
  'library_swift_legacy.json': 'format 1, Swift app: [Track]',
  'library_swift.json': 'format 1, Swift app: {folders, tracks}',
  'library_v2_36.json': 'format 2 (#36): one loop field per track',
  'library_v2.json': 'format 2 (#37): loops per ID, noUpload, folder sync',
};
export const files = readFixtures('library');

// Swift golden files: former UUIDs; after the migration the ID is the SHA-256 of the audio file.
export const uuid1 = '0F0E0D0C-0B0A-0908-0706-050403020100';
export const uuid2 = '99999999-8888-7777-6666-555555555555';
export const etueden = '11111111-2222-3333-4444-555555555555';
export const t1 = 'a1'.repeat(32);
export const t2 = 'b2'.repeat(32);
export const t3 = 'c3'.repeat(32);

/** A store with `golden` as `library.json` and the audio files its tracks name. */
export function goldenStore(golden: string): MemoryFileStore {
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

export const open = (store: MemoryFileStore, now = new Date(Date.UTC(2026, 10, 19)), seed = 1) =>
  new Library(store, {
    probe: () => 1,
    readSource: async () => null,
    now: () => now,
    saveDelay: 0,
    random: new Random(seed),
  });
