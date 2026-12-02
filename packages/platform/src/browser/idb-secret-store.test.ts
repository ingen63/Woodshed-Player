// #54/AK1, #172 (Invariante 1): the sign-in of the browser in IndexedDB, against a stand-in (Node).
import { describe, expect, it } from 'vitest';
import { FakeIdb } from '../testing/fake-idb.ts';
import { IDB_DATABASE, IDB_STORE, IdbSecretStore } from './idb-secret-store.ts';

describe('#54/AK1 IndexedDB secret store', () => {
  it('writes, reads and deletes values', async () => {
    const idb = new FakeIdb();
    const store = new IdbSecretStore(idb.asFactory());
    expect(await store.read('google.token')).toBeNull();
    await store.write('google.token', 't1');
    await store.write('google.token', 't2');
    expect(await store.read('google.token')).toBe('t2');
    await store.delete('google.token');
    expect(await store.read('google.token')).toBeNull();
    expect(idb.opens).toBe(1); // opened once
    expect(idb.modes).toEqual(['readonly', 'readwrite', 'readwrite', 'readonly', 'readwrite', 'readonly']);
  });

  it('#172/AK3 reads what the Flutter app stored: database woodshed-sync v1, store kv, strings', async () => {
    const idb = new FakeIdb();
    const flutter = new IdbSecretStore(idb.asFactory());
    await flutter.write('google.signedIn', 'true'); // creates the database as the Flutter app does
    expect(IDB_DATABASE).toBe('woodshed-sync');
    expect(IDB_STORE).toBe('kv');
    const entry = idb.dbs.get('woodshed-sync');
    expect(entry?.version).toBe(1);
    entry?.db.stores.get('kv')?.set('google.token', '{"access":"x"}');
    entry?.db.stores.get('kv')?.set('google.number', 7);
    const store = new IdbSecretStore(idb.asFactory());
    expect(await store.read('google.token')).toBe('{"access":"x"}');
    expect(await store.read('google.signedIn')).toBe('true');
    expect(await store.read('google.number')).toBeNull(); // not a string
  });

  it('reports errors of the database', async () => {
    const idb = new FakeIdb();
    idb.fail = true;
    await expect(new IdbSecretStore(idb.asFactory()).read('k')).rejects.toThrow('IndexedDB: blocked');
    const ok = new FakeIdb();
    const store = new IdbSecretStore(ok.asFactory(), 'test-db');
    await store.write('k', 'v');
    expect(ok.dbs.has('test-db')).toBe(true);
    ok.fail = true;
    await expect(store.write('k', 'w')).rejects.toThrow('IndexedDB: quota');
  });

  it('reports errors the browser gives without a message', async () => {
    const idb = new FakeIdb();
    idb.fail = idb.noError = true;
    await expect(new IdbSecretStore(idb.asFactory()).read('k')).rejects.toThrow('IndexedDB: undefined');
    const ok = new FakeIdb();
    const store = new IdbSecretStore(ok.asFactory());
    await store.write('k', 'v');
    ok.fail = ok.noError = true;
    await expect(store.delete('k')).rejects.toThrow('IndexedDB: undefined');
  });
});
