// #35/AK1, #35/AK5, #172/AK2: the library in the OPFS, against a stand-in of the browser's file system (Node).
import { describe, expect, it } from 'vitest';
import { FakeDir, FakeStorage } from '../testing/fake-opfs.ts';
import { fileStoreSuite } from '../testing/file-store-suite.ts';
import { OPFS_DIR, OpfsFileStore } from './opfs-file-store.ts';

fileStoreSuite('OPFS', async () => OpfsFileStore.open(OPFS_DIR, new FakeStorage().asManager()));

describe('OPFS: same folder and names as the Flutter app (Invariante 1)', () => {
  it('keeps the library in WoodshedPlayer/ with the names as given', async () => {
    const storage = new FakeStorage();
    const store = await OpfsFileStore.open(undefined, storage.asManager());
    await store.write('library.json', new Uint8Array([1]));
    await store.write('Tracks/abc.wav', new Uint8Array([2, 3]));
    expect([...storage.origin.files().keys()]).toEqual([
      'WoodshedPlayer/library.json',
      'WoodshedPlayer/Tracks/abc.wav',
    ]);
    expect(OPFS_DIR).toBe('WoodshedPlayer');
    expect(store.locate('Tracks/abc.wav')).toBe('Tracks/abc.wav');
    expect(store.localPath()).toBeNull();
  });

  it('reads the library the Flutter app left there', async () => {
    const storage = new FakeStorage();
    const dir = await storage.origin.getDirectoryHandle('WoodshedPlayer', { create: true });
    const file = await dir.getFileHandle('library.json', { create: true });
    const w = await file.createWritable();
    await w.write(new Uint8Array([123, 125]));
    await w.close();
    const store = await OpfsFileStore.open(undefined, storage.asManager());
    expect(await store.read('library.json')).toEqual(new Uint8Array([123, 125]));
  });

  it('reading creates no folders; a missing folder never leads to a file elsewhere', async () => {
    const root = new FakeDir();
    const store = OpfsFileStore.at(root.asHandle(), new FakeStorage());
    await store.write('x', new Uint8Array([1]));
    expect(await store.read('Missing/x')).toBeNull();
    expect(await store.exists('Missing/x')).toBe(false);
    expect(await store.size('Missing/x')).toBeNull();
    await store.delete('Missing/x');
    expect([...root.entries.keys()]).toEqual(['x']);
    await expect(store.rename('Missing/x', 'y')).rejects.toThrow('Missing/x is missing');
  });

  it('a file where a folder is expected counts as missing', async () => {
    const root = new FakeDir();
    const store = OpfsFileStore.at(root.asHandle(), new FakeStorage());
    await store.write('Tracks', new Uint8Array([1]));
    expect(await store.read('Tracks/a.wav')).toBeNull();
    expect(await store.exists('Tracks/a.wav')).toBe(false);
    await store.write('Dir/x', new Uint8Array([1]));
    expect(await store.read('Dir')).toBeNull();
  });
});

describe('#215 only a missing file counts as missing', () => {
  function named(name: string): Error {
    const e = new Error(name);
    e.name = name;
    return e;
  }

  async function broken(name: string) {
    const root = new FakeDir();
    const store = OpfsFileStore.at(root.asHandle(), new FakeStorage());
    await store.write('x', new Uint8Array([1]));
    const fail = () => Promise.reject(named(name));
    const { getFileHandle, removeEntry } = root;
    root.getFileHandle = fail;
    root.removeEntry = fail;
    const repair = () => Object.assign(root, { getFileHandle, removeEntry });
    return { store, repair };
  }

  it.each(['NotFoundError', 'TypeMismatchError'])('#215/AK1 %s: missing', async (name) => {
    const { store } = await broken(name);
    expect(await store.read('x')).toBeNull();
    expect(await store.size('x')).toBeNull();
    expect(await store.exists('x')).toBe(false);
    await expect(store.delete('x')).resolves.toBeUndefined();
  });

  it.each(['NotAllowedError', 'NotReadableError'])('#215/AK2–AK4 %s: rejects, later calls work', async (name) => {
    const { store, repair } = await broken(name);
    await expect(store.read('x')).rejects.toThrow(name);
    await expect(store.size('x')).rejects.toThrow(name);
    await expect(store.exists('x')).rejects.toThrow(name);
    await expect(store.delete('x')).rejects.toThrow(name);
    repair();
    expect(await store.read('x')).toEqual(new Uint8Array([1]));
    await store.delete('x');
    expect(await store.exists('x')).toBe(false);
  });
});

describe('#35/AK5 persistent storage and storage usage', () => {
  it('usage and quota of the page, and whether it is persistent', async () => {
    const storage = new FakeStorage();
    const store = OpfsFileStore.at(new FakeDir().asHandle(), storage);
    expect(await store.storageInfo()).toStrictEqual({ used: 1234, quota: 5678, persisted: false });
    storage.estimate = async () => ({});
    expect(await store.storageInfo()).toStrictEqual({ used: 0, persisted: false });
  });

  it('requests persist() once, not when already granted, false on an error', async () => {
    const storage = new FakeStorage();
    const store = OpfsFileStore.at(new FakeDir().asHandle(), storage);
    expect(await store.requestPersistence()).toBe(true);
    expect(await store.requestPersistence()).toBe(true);
    expect(storage.persistCalls).toBe(1);
    const refused = new FakeStorage();
    refused.grant = false;
    expect(await OpfsFileStore.at(new FakeDir().asHandle(), refused).requestPersistence()).toBe(false);
    const failing = new FakeStorage();
    failing.failPersist = true;
    expect(await OpfsFileStore.at(new FakeDir().asHandle(), failing).requestPersistence()).toBe(false);
  });
});
