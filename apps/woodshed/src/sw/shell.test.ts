// #41/AK2, #39/AK1 (#176): the logic of the service worker against stand-ins for the caches and the network.
import { describe, expect, it } from 'vitest';
import { cachePrefix, isolate, Shell, shellVersion, type ShellEntry, type WorkerScope } from './shell.ts';

class FakeCache {
  readonly entries = new Map<string, Response>();
  async match(key: string): Promise<Response | undefined> {
    return this.entries.get(key)?.clone();
  }
  async put(key: string, r: Response): Promise<void> {
    this.entries.set(key, r);
  }
}

class FakeCaches {
  readonly stores = new Map<string, FakeCache>();
  readonly deleted: string[] = [];
  async open(name: string): Promise<FakeCache> {
    let c = this.stores.get(name);
    if (c === undefined) {
      c = new FakeCache();
      this.stores.set(name, c);
    }
    return c;
  }
  async keys(): Promise<string[]> {
    return [...this.stores.keys()];
  }
  async delete(name: string): Promise<boolean> {
    this.deleted.push(name);
    return this.stores.delete(name);
  }
}

const base = 'https://example.test/app/';

class FakeScope implements WorkerScope {
  readonly scope = base;
  readonly origin = 'https://example.test';
  readonly fakeCaches = new FakeCaches();
  readonly caches = this.fakeCaches as unknown as CacheStorage;
  /** url → body; missing: 404; `offline`: the network fails. */
  readonly files = new Map<string, string>();
  offline = false;
  readonly fetched: string[] = [];
  readonly inits: (RequestInit | undefined)[] = [];
  skipped = 0;
  claimed = 0;
  async fetch(r: Request | string, init?: RequestInit): Promise<Response> {
    const url = typeof r === 'string' ? r : r.url;
    this.fetched.push(url);
    this.inits.push(init);
    if (this.offline) throw new TypeError('offline');
    const body = this.files.get(url);
    if (body === undefined) return new Response('missing', { status: 404 });
    if (url.endsWith('partial')) return new Response(body, { status: 206 });
    return new Response(body, { status: 200, headers: { 'Content-Type': 'text/plain' } });
  }
  async skipWaiting(): Promise<void> {
    this.skipped++;
  }
  async claim(): Promise<void> {
    this.claimed++;
  }
}

function request(
  url: string,
  o: { mode?: RequestMode; method?: string; cache?: RequestCache; range?: boolean } = {},
): Request {
  const headers = new Headers();
  if (o.range === true) headers.set('Range', 'bytes=0-1');
  return { url, mode: o.mode ?? 'cors', method: o.method ?? 'GET', cache: o.cache ?? 'default', headers } as Request;
}

const entries: ShellEntry[] = [
  { url: 'index.html', revision: '1' },
  { url: 'assets/app.js', revision: null },
];

describe('#39/AK1 the version of the shell', () => {
  it('is «dev» without files and changes with the files and their revisions', () => {
    expect(shellVersion([])).toBe('dev');
    const v = shellVersion(entries);
    expect(v).toMatch(/^[0-9a-f]{8}$/);
    expect(shellVersion(entries)).toBe(v);
    expect(shellVersion([{ url: 'index.html', revision: '2' }, entries[1] as ShellEntry])).not.toBe(v);
    expect(shellVersion([entries[0] as ShellEntry])).not.toBe(v);
  });

  it('is the FNV-1a hash of the list, padded to 8 digits', () => {
    // fixed values: a change of the hash would make every browser load the shell again
    // (computed independently in Python: FNV-1a 32 bit over the compact JSON of [[url, revision], …])
    expect(shellVersion([{ url: 'a', revision: null }])).toBe('8e84a457');
    expect(shellVersion(entries)).toBe('0247285e');
    expect(shellVersion([{ url: 'x', revision: '7' }])).toBe('39b58374');
    expect(shellVersion([{ url: 'f27', revision: null }])).toBe('0f9ad921');
  });
});

describe('#41/AK2 COOP/COEP', () => {
  it('every response gets the headers of cross-origin isolation, the rest stays', async () => {
    const r = isolate(new Response('body', { status: 201, statusText: 'Made', headers: { 'X-A': '1' } }));
    expect(r.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
    expect(r.headers.get('Cross-Origin-Embedder-Policy')).toBe('require-corp');
    expect(r.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
    expect(r.headers.get('X-A')).toBe('1');
    expect(r.status).toBe(201);
    expect(r.statusText).toBe('Made');
    expect(await r.text()).toBe('body');
  });

  it('an opaque response stays as it is', () => {
    const opaque = { status: 0 } as Response;
    expect(isolate(opaque)).toBe(opaque);
  });
});

describe('#39/AK1 install and activate', () => {
  it('install stores the files of the list (isolated) and takes over at once; a missing file does not stop it', async () => {
    const s = new FakeScope();
    s.files.set(`${base}index.html`, 'page');
    const shell = new Shell(s, entries);
    expect(shell.cacheName).toBe(cachePrefix + shellVersion(entries));
    await shell.install();
    const cache = s.fakeCaches.stores.get(shell.cacheName);
    expect([...(cache?.entries.keys() ?? [])]).toEqual([`${base}index.html`]);
    expect(cache?.entries.get(`${base}index.html`)?.headers.get('Cross-Origin-Embedder-Policy')).toBe('require-corp');
    expect(s.fetched).toEqual([`${base}index.html`, `${base}assets/app.js`]);
    expect(s.inits).toEqual([{ cache: 'no-cache' }, { cache: 'no-cache' }]);
    expect(s.skipped).toBe(1);
  });

  it('install offline still takes over (COOP/COEP must work)', async () => {
    const s = new FakeScope();
    s.offline = true;
    await new Shell(s, entries).install();
    expect(s.skipped).toBe(1);
  });

  it('activate deletes the caches of older versions, also of the Flutter app, and nothing else', async () => {
    const s = new FakeScope();
    const shell = new Shell(s, entries);
    for (const n of [`${cachePrefix}old`, `${cachePrefix}dev`, shell.cacheName, 'other']) await s.fakeCaches.open(n);
    await shell.activate();
    expect(s.fakeCaches.deleted).toEqual([`${cachePrefix}old`, `${cachePrefix}dev`]);
    expect([...s.fakeCaches.stores.keys()]).toEqual([shell.cacheName, 'other']);
    expect(s.claimed).toBe(1);
  });
});

describe('#41/AK2 which requests the worker answers', () => {
  const shell = new Shell(new FakeScope(), entries);

  it('own origin yes, other origins no', () => {
    expect(shell.handles(request(`${base}x.js`))).toBe(true);
    expect(shell.handles(request('https://www.googleapis.com/drive'))).toBe(false);
  });

  it('only-if-cached only for same-origin mode', () => {
    expect(shell.handles(request(`${base}x.js`, { cache: 'only-if-cached' }))).toBe(false);
    expect(shell.handles(request(`${base}x.js`, { cache: 'only-if-cached', mode: 'same-origin' }))).toBe(true);
  });
});

describe('#39/AK1 answers', () => {
  async function installed(): Promise<{ s: FakeScope; shell: Shell }> {
    const s = new FakeScope();
    s.files.set(`${base}index.html`, 'page v1');
    s.files.set(`${base}assets/app.js`, 'code v1');
    const shell = new Shell(s, entries);
    await shell.install();
    s.fetched.length = 0;
    return { s, shell };
  }

  it('files of the shell come from the cache', async () => {
    const { s, shell } = await installed();
    s.files.set(`${base}assets/app.js`, 'code v2');
    const r = await shell.respond(request(`${base}assets/app.js`));
    expect(await r.text()).toBe('code v1');
    expect(s.fetched).toEqual([]);
  });

  it('pages come from the network first and are cached as index.html', async () => {
    const { s, shell } = await installed();
    s.files.set(base, 'page v2');
    const r = await shell.respond(request(base, { mode: 'navigate' }));
    expect(await r.text()).toBe('page v2');
    expect(r.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
    const cached = await s.fakeCaches.stores.get(shell.cacheName)?.match(`${base}index.html`);
    expect(await cached?.text()).toBe('page v2');
  });

  it('offline, the page comes from the cache', async () => {
    const { s, shell } = await installed();
    s.offline = true;
    const r = await shell.respond(request(`${base}index.html`, { mode: 'navigate' }));
    expect(await r.text()).toBe('page v1');
  });

  it('offline without a cached copy, the error of the network stays', async () => {
    const { s, shell } = await installed();
    s.offline = true;
    await expect(shell.respond(request(`${base}other.js`))).rejects.toThrow('offline');
  });

  it('a request with a range goes to the network', async () => {
    const { s, shell } = await installed();
    s.files.set(`${base}assets/app.js`, 'code v2');
    const r = await shell.respond(request(`${base}assets/app.js`, { range: true }));
    expect(await r.text()).toBe('code v2');
  });

  it('other methods go to the network, isolated, and are not cached', async () => {
    const { s, shell } = await installed();
    s.files.set(`${base}api`, 'posted');
    const r = await shell.respond(request(`${base}api`, { method: 'POST' }));
    expect(await r.text()).toBe('posted');
    expect(r.headers.get('Cross-Origin-Embedder-Policy')).toBe('require-corp');
    expect(s.fakeCaches.stores.get(shell.cacheName)?.entries.has(`${base}api`)).toBe(false);
  });

  it('files outside the shell are fetched and cached; errors and partial answers are not cached', async () => {
    const { s, shell } = await installed();
    s.files.set(`${base}extra.png`, 'image');
    s.files.set(`${base}partial`, 'part');
    expect(await (await shell.respond(request(`${base}extra.png`))).text()).toBe('image');
    expect((await shell.respond(request(`${base}nothing`))).status).toBe(404);
    expect((await shell.respond(request(`${base}partial`))).status).toBe(206);
    const cache = s.fakeCaches.stores.get(shell.cacheName);
    expect(cache?.entries.has(`${base}extra.png`)).toBe(true);
    expect(cache?.entries.has(`${base}nothing`)).toBe(false);
    expect(cache?.entries.has(`${base}partial`)).toBe(false);
    s.offline = true;
    expect(await (await shell.respond(request(`${base}extra.png`))).text()).toBe('image');
  });

  it('without a file list (development) files come from the network first', async () => {
    const s = new FakeScope();
    s.files.set(`${base}a.js`, 'v1');
    const shell = new Shell(s, []);
    expect(shell.version).toBe('dev');
    await shell.respond(request(`${base}a.js`));
    s.files.set(`${base}a.js`, 'v2');
    expect(await (await shell.respond(request(`${base}a.js`))).text()).toBe('v2');
  });
});
