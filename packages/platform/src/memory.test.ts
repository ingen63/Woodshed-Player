// The stores in memory (tests, fake platform of M8) pass the same cases as the real ones.
import { describe, expect, it } from 'vitest';
import * as platform from './index.ts';
import { MemoryFileStore, MemorySecretStore } from './memory.ts';
import { fileStoreSuite } from './testing/file-store-suite.ts';

fileStoreSuite('memory', async () => new MemoryFileStore());

describe('stores in memory', () => {
  it('a file store without paths and persistence; copies, so a caller cannot change a stored file', async () => {
    const store = new MemoryFileStore();
    const bytes = new Uint8Array([1, 2]);
    await store.write('a', bytes);
    bytes[0] = 9;
    const read = (await store.read('a')) as Uint8Array;
    read[1] = 9;
    expect(await store.read('a')).toEqual(new Uint8Array([1, 2]));
    expect(store.locate('a')).toBe('a');
    expect(store.localPath()).toBeNull();
    expect(await store.storageInfo()).toEqual({ used: 2 });
    expect(await store.requestPersistence()).toBeNull();
    await expect(store.rename('x', 'y')).rejects.toThrow('x is missing');
  });

  it('a secret store', async () => {
    const store = new MemorySecretStore();
    expect(await store.read('k')).toBeNull();
    await store.write('k', 'v');
    expect(await store.read('k')).toBe('v');
    await store.delete('k');
    expect(store.values.size).toBe(0);
  });

  it('#169/AK3 the package exports its name and its parts', () => {
    expect(platform.packageName).toBe('@woodshed/platform');
    expect(platform.OPFS_DIR).toBe('WoodshedPlayer');
    expect(typeof platform.TauriPlatform).toBe('function');
  });
});
