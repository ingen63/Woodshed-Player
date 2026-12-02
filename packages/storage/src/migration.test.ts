// Ported from app/test/migration_rules_test.dart (same cases, same expected values). #61: rules of the migration from
// format 1 (#36/AK3), one per test. Works on stores in memory, never on the real library.
import { MemoryFileStore, sha256Hex } from '@woodshed/platform';
import { describe, expect, it } from 'vitest';
import { LibraryFiles, legacyBackupName, legacyIdsName, migrateLegacyLibrary, readLegacyIndex } from './migration.ts';

const bytes = (s: string) => new TextEncoder().encode(s);
const hash = (s: string) => sha256Hex(bytes(s));
const entry = (id: string, fileName: string, h?: string) => ({
  id,
  fileName,
  title: id,
  dateAdded: 0,
  duration: 1,
  customOrder: 0,
  ...(h === undefined ? {} : { contentHash: h }),
});
const index = (tracks: unknown[]) => bytes(JSON.stringify({ folders: [], tracks }));
const store = (files: Record<string, string>) => {
  const s = new MemoryFileStore();
  for (const [k, v] of Object.entries(files)) s.files.set(k, bytes(v));
  return s;
};

describe('#36/AK3 migration of the former library.json', () => {
  it('a file name without extension (or only a dot at the start) gets .mp3', async () => {
    const s = store({ 'Tracks/NOEXT': 'one', 'Tracks/.flac': 'two' });
    const r = await migrateLegacyLibrary(s, index([entry('A', 'NOEXT'), entry('B', '.flac')]));
    expect(r.tracks.map((t) => t.fileName)).toEqual([`${await hash('one')}.mp3`, `${await hash('two')}.mp3`]);
  });

  it('every entry without its audio file counts as missing', async () => {
    const s = store({ 'Tracks/C.mp3': 'c' });
    const r = await migrateLegacyLibrary(
      s,
      index([
        entry('A', 'A.mp3'), // no file, no stored hash
        entry('B', 'B.mp3', await hash('b')), // stored hash, but no file
        entry('C', 'C.mp3'),
      ]),
    );
    expect(r.missing).toBe(2);
    expect(r.tracks.map((t) => t.id)).toEqual([await hash('c')]);
  });

  it('the ID mapping is written only when it gets a new entry', async () => {
    const s = store({ 'Tracks/A.mp3': 'a' });
    const raw = index([entry('A', 'A.mp3')]);
    await migrateLegacyLibrary(s, raw);
    const ids = s.files.get(legacyIdsName);
    expect(JSON.parse(new TextDecoder().decode(ids))).toEqual({ A: await hash('a') });
    // a repeated run (after an interruption) knows every ID already
    await migrateLegacyLibrary(s, raw);
    expect(s.files.get(legacyIdsName)).toBe(ids);
  });
});

describe('#173 migration: details', () => {
  it('files and artwork are renamed, the backup kept, a second entry with the same contents dropped', async () => {
    const s = store({ 'Tracks/A.mp3': 'same', 'Tracks/B.mp3': 'same', 'Tracks/A.artwork': 'art' });
    const h = await hash('same');
    const raw = bytes(
      JSON.stringify([
        { ...entry('a', 'A.mp3'), contentHash: h.toUpperCase() },
        { ...entry('B', 'B.mp3'), contentHash: 'not a hash' },
      ]),
    );
    const r = await migrateLegacyLibrary(s, raw);
    expect(r.tracks.map((t) => [t.id, t.fileName])).toEqual([[h, `${h}.mp3`]]);
    expect(r.missing).toBe(0);
    expect(r.folders).toEqual([]);
    expect(new TextDecoder().decode(s.files.get(LibraryFiles.artworkName(h)))).toBe('art');
    expect(s.files.has('Tracks/A.mp3')).toBe(false);
    expect(s.files.has('Tracks/B.mp3')).toBe(true); // stays under the old name
    expect(s.files.get(legacyBackupName)).toEqual(raw);
    // an existing backup is kept
    const other = bytes('[]');
    await migrateLegacyLibrary(s, other);
    expect(s.files.get(legacyBackupName)).toEqual(raw);
    expect(new TextDecoder().decode(s.files.get(legacyIdsName))).toBe(`{\n  "A": "${h}",\n  "B": "${h}"\n}`);
  });

  it('a target that exists already is not overwritten; a renamed file that vanished counts as missing', async () => {
    const s = store({ 'Tracks/A.mp3': 'a' });
    const h = await hash('a');
    s.files.set(`Tracks/${h}.mp3`, bytes('there'));
    const r = await migrateLegacyLibrary(s, index([entry('A', 'A.mp3')]));
    expect(r.tracks.length).toBe(1);
    expect(new TextDecoder().decode(s.files.get(`Tracks/${h}.mp3`))).toBe('there');
    expect(s.files.has('Tracks/A.mp3')).toBe(true);
    // the mapping names a hash whose file is gone
    const gone = store({});
    gone.files.set(legacyIdsName, bytes('{"A":"' + h + '"}'));
    expect((await migrateLegacyLibrary(gone, index([entry('A', 'A.mp3')]))).missing).toBe(1);
  });

  it('a damaged mapping is started anew; a mapping with a value that is not text fails', async () => {
    const s = store({ 'Tracks/A.mp3': 'a', [legacyIdsName]: '{' });
    expect((await migrateLegacyLibrary(s, index([entry('A', 'A.mp3')]))).tracks.length).toBe(1);
    const t = store({ 'Tracks/A.mp3': 'a', [legacyIdsName]: '{"A":7}' });
    await expect(migrateLegacyLibrary(t, index([entry('A', 'A.mp3')]))).rejects.toThrow(TypeError);
    const u = store({ 'Tracks/A.mp3': 'a', 'Tracks/B.mp3': 'b', [legacyIdsName]: '{"A":7}' });
    await expect(migrateLegacyLibrary(u, index([entry('A', 'A.mp3'), entry('B', 'B.mp3')]))).rejects.toThrow(TypeError);
  });

  it('unreadable indexes throw', () => {
    for (const json of ['x', 7, null, { tracks: 'x' }, { tracks: [1] }, [1], { folders: [{ name: 'x' }] }]) {
      expect(() => readLegacyIndex(json), JSON.stringify(json)).toThrow();
    }
    expect(readLegacyIndex({})).toEqual([[], []]);
  });
});

// #173: rules the cases above leave implicit (found by mutation testing of the port, make mutants-ts).
describe('#173 migration rules', () => {
  it('the backup and the mapping have the names of the Flutter app', () => {
    expect([legacyBackupName, legacyIdsName]).toEqual(['library.v1.json', 'library.v1-ids.json']);
  });

  it('a stored hash of 64 hex digits is the ID, in either case; anything else is computed', async () => {
    const stored = 'ab'.repeat(32);
    const s = store({ 'Tracks/A.mp3': 'a', 'Tracks/B.mp3': 'b', 'Tracks/C.mp3': 'c', 'Tracks/D.mp3': 'd' });
    s.files.set(`Tracks/${stored}.mp3`, bytes('a'));
    const r = await migrateLegacyLibrary(
      s,
      index([
        entry('A', 'A.mp3', stored.toUpperCase()),
        entry('B', 'B.mp3', `x${'cd'.repeat(32)}`),
        entry('C', 'C.mp3', `${'cd'.repeat(32)}x`),
        entry('D', 'D.mp3', 'g'.repeat(64)),
      ]),
    );
    expect(r.tracks.map((t) => t.id)).toEqual([stored, await hash('b'), await hash('c'), await hash('d')]);
  });

  it('an entry without audio stays missing even if a file is called null', async () => {
    const s = store({ 'Tracks/null.mp3': 'x' });
    const r = await migrateLegacyLibrary(s, index([entry('A', 'A.mp3')]));
    expect([r.missing, r.tracks.length]).toEqual([1, 0]);
  });

  it('an index with a byte order mark or bytes that are no UTF-8 is unreadable', async () => {
    const raw = index([entry('A', 'A.mp3')]);
    // 0xff inside the title «A» of the entry: readable JSON if it were replaced by U+FFFD
    const title = new TextDecoder().decode(raw).indexOf('"title":"A"') + 9;
    expect(raw[title]).toBe(0x41);
    for (const bad of [
      new Uint8Array([0xef, 0xbb, 0xbf, ...raw]),
      new Uint8Array([...raw.slice(0, title), 0xff, ...raw.slice(title + 1)]),
    ]) {
      await expect(migrateLegacyLibrary(store({ 'Tracks/A.mp3': 'a' }), bad)).rejects.toThrow();
    }
  });

  it('a mapping that is no UTF-8 is started anew', async () => {
    const s = store({ 'Tracks/A.mp3': 'a' });
    s.files.set(legacyIdsName, new Uint8Array([...bytes('{"A":"'), 0xff, ...bytes('"}')]));
    const r = await migrateLegacyLibrary(s, index([entry('A', 'A.mp3')]));
    expect(r.tracks.map((t) => t.id)).toEqual([await hash('a')]);
  });
});
