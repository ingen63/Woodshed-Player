// #54/AK1: IndexedDB as key-value store for the sign-in in the browser, as IdbSecretStore of the Flutter app
// (app/lib/sync/providers/idb_secret_store.dart): object store «kv» in database «woodshed-sync», version 1, the
// values as strings (Invariante 1), so a sign-in carries over. Not part of the library (OPFS): never synced.
import type { SecretStore } from '../types.ts';

export const IDB_DATABASE = 'woodshed-sync';
export const IDB_STORE = 'kv';

function settled<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(new Error(`IndexedDB: ${req.error?.message}`));
  });
}

export class IdbSecretStore implements SecretStore {
  readonly #factory: IDBFactory;
  readonly #database: string;
  #db: Promise<IDBDatabase> | null = null;

  constructor(factory: IDBFactory = indexedDB, database = IDB_DATABASE) {
    this.#factory = factory;
    this.#database = database;
  }

  #open(): Promise<IDBDatabase> {
    if (this.#db) return this.#db;
    const req = this.#factory.open(this.#database, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    return (this.#db = settled(req));
  }

  async #run(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest): Promise<unknown> {
    const tx = (await this.#open()).transaction(IDB_STORE, mode);
    const req = op(tx.objectStore(IDB_STORE));
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(new Error(`IndexedDB: ${tx.error?.message}`));
    });
  }

  async read(key: string): Promise<string | null> {
    const v = await this.#run('readonly', (s) => s.get(key));
    return typeof v === 'string' ? v : null;
  }

  async write(key: string, value: string): Promise<void> {
    await this.#run('readwrite', (s) => s.put(value, key));
  }

  async delete(key: string): Promise<void> {
    await this.#run('readwrite', (s) => s.delete(key));
  }
}
