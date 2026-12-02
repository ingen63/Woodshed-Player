// A stand-in of IndexedDB for the tests in Node: databases with object stores of key → value, requests and
// transactions answered asynchronously as in the browser. `fail` makes the next open or transaction fail.
type Handler = ((this: unknown, ev: Event) => unknown) | null;

class Req<T = unknown> {
  result!: T;
  error: { message: string } | null = null;
  onsuccess: Handler = null;
  onerror: Handler = null;
  onupgradeneeded: Handler = null;
}

class Tx {
  error: { message: string } | null = null;
  oncomplete: Handler = null;
  onerror: Handler = null;
  onabort: Handler = null;
  constructor(
    readonly store: Map<string, unknown>,
    readonly db: FakeDb,
  ) {}
  objectStore() {
    const store = this.store;
    const req = <T>(f: () => T) => {
      const r = new Req<T>();
      r.result = f();
      setTimeout(() => (this.db.factory.fail ? this.fail() : this.oncomplete?.call(this, new Event('complete'))));
      return r;
    };
    return {
      get: (k: string) => req(() => store.get(k)),
      put: (v: unknown, k: string) => req(() => void store.set(k, v)),
      delete: (k: string) => req(() => void store.delete(k)),
    };
  }
  fail() {
    this.error = this.db.factory.noError ? null : { message: 'quota' };
    this.onerror?.call(this, new Event('error'));
  }
}

class FakeDb {
  readonly stores = new Map<string, Map<string, unknown>>();
  constructor(readonly factory: FakeIdb) {}
  createObjectStore(name: string) {
    this.stores.set(name, new Map());
  }
  transaction(name: string, mode: string) {
    this.factory.modes.push(mode);
    return new Tx(this.stores.get(name) as Map<string, unknown>, this);
  }
}

export class FakeIdb {
  readonly dbs = new Map<string, { version: number; db: FakeDb }>();
  fail = false;
  /** The error of a failing request or transaction is null (the browser may leave it so). */
  noError = false;
  opens = 0;
  readonly modes: string[] = [];

  open(name: string, version: number) {
    this.opens++;
    const req = new Req<FakeDb>();
    setTimeout(() => {
      if (this.fail) {
        req.error = this.noError ? null : { message: 'blocked' };
        req.onerror?.call(req, new Event('error'));
        return;
      }
      let entry = this.dbs.get(name);
      const upgrade = !entry || entry.version < version;
      if (!entry) this.dbs.set(name, (entry = { version, db: new FakeDb(this) }));
      entry.version = version;
      req.result = entry.db;
      if (upgrade) req.onupgradeneeded?.call(req, new Event('upgradeneeded'));
      req.onsuccess?.call(req, new Event('success'));
    });
    return req;
  }

  asFactory(): IDBFactory {
    return this as unknown as IDBFactory;
  }
}
