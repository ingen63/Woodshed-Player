// The cases every FileStore passes (#35/AK1, #172/AK2), run by the tests of each implementation with the same
// expected values.
import { readFixtures } from '@woodshed/test-kit';
import { describe, expect, it } from 'vitest';
import type { FileStore } from '../types.ts';

const bytes = (s: string) => new TextEncoder().encode(s);

export function fileStoreSuite(name: string, make: () => Promise<FileStore>): void {
  describe(`${name}: #35/AK1 FileStore`, () => {
    it('write, read, rename, delete, hash', async () => {
      const store = await make();
      expect(await store.read('library.json')).toBeNull();
      expect(await store.exists('library.json')).toBe(false);
      expect(await store.sha256('library.json')).toBeNull();
      expect(await store.size('library.json')).toBeNull();
      await store.write('Tracks/a.mp3', bytes('abc'));
      expect(await store.read('Tracks/a.mp3')).toEqual(bytes('abc'));
      expect(await store.exists('Tracks/a.mp3')).toBe(true);
      expect(await store.size('Tracks/a.mp3')).toBe(3);
      expect(await store.sha256('Tracks/a.mp3')).toBe(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      );
      await store.write('Tracks/a.mp3', bytes('de')); // replaces the whole file
      expect(await store.read('Tracks/a.mp3')).toEqual(bytes('de'));
      await store.rename('Tracks/a.mp3', 'Tracks/b.mp3');
      expect(await store.exists('Tracks/a.mp3')).toBe(false);
      expect(await store.read('Tracks/b.mp3')).toEqual(bytes('de'));
      await store.delete('Tracks/b.mp3');
      await store.delete('Tracks/b.mp3'); // already gone: no error
      await store.delete('Missing/c.mp3'); // folder missing: no error
      expect(await store.read('Tracks/b.mp3')).toBeNull();
      expect(await store.read('Missing/c.mp3')).toBeNull();
      await expect(store.rename('Tracks/b.mp3', 'Tracks/c.mp3')).rejects.toThrow();
    });

    it('a write runs after the calls before it', async () => {
      const store = await make();
      const done = [
        store.write('x', bytes('1')),
        store.write('x', bytes('2')),
        store.delete('x'),
        store.write('x', bytes('3')),
      ];
      await Promise.all(done);
      expect(await store.read('x')).toEqual(bytes('3'));
    });
  });

  describe(`${name}: #172/AK2 fixtures of M0`, () => {
    it('are read and written back unchanged (byte for byte)', async () => {
      const store = await make();
      const fixtures = readFixtures('opfs/WoodshedPlayer');
      for (const [file, content] of fixtures) await store.write(file, content);
      for (const [file, content] of fixtures) {
        const back = (await store.read(file)) as Uint8Array;
        expect(back, file).toEqual(content);
        await store.write(file, back);
        expect(await store.read(file), file).toEqual(content);
      }
      // a track is named by the SHA-256 of its contents (#35/AK2)
      for (const file of fixtures.keys()) {
        const m = /^Tracks\/([0-9a-f]{64})\.wav$/.exec(file);
        if (m) expect(await store.sha256(file)).toBe(m[1]);
      }
      for (const [file, content] of readFixtures('library')) {
        await store.write('library.json', content);
        expect(await store.read('library.json'), file).toEqual(content);
      }
    });
  });
}
