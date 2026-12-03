// #41/AK2, #39/AK1 (#176, BP6): the logic of the service worker of the web app, as app/web/sw.js. GitHub Pages does not
// allow custom headers, so the worker sets COOP/COEP on every same-origin response; the app is then cross-origin
// isolated and gets SharedArrayBuffer. It is also the offline start: vite-plugin-pwa (injectManifest) writes the
// build's file list into the worker; on install it stores these files in the cache «wp-shell-<version>», once active
// it deletes the caches of older versions (also those of the Flutter app, same prefix). Files of the shell come from
// the cache first; pages and everything else from the network, falling back to the cache when offline. Requests to
// other origins are not touched. Without a file list (development) the worker caches what it fetches.

/** An entry of the file list of vite-plugin-pwa. */
export interface ShellEntry {
  readonly url: string;
  readonly revision: string | null;
}

/** What the worker needs of its global scope (ServiceWorkerGlobalScope). */
export interface WorkerScope {
  /** Scope of the registration (…/app/). */
  readonly scope: string;
  /** Origin of the worker. */
  readonly origin: string;
  readonly caches: CacheStorage;
  fetch(request: Request | string, init?: RequestInit): Promise<Response>;
  skipWaiting(): Promise<void>;
  claim(): Promise<void>;
}

export const cachePrefix = 'wp-shell-';

/** Version of a file list: «dev» without files, otherwise a hash of the files and their revisions. */
export function shellVersion(entries: readonly ShellEntry[]): string {
  if (entries.length === 0) return 'dev';
  // FNV-1a over the list: a new build changes it, the same build keeps it
  let h = 0x811c9dc5;
  for (const c of JSON.stringify(entries.map((e) => [e.url, e.revision]))) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Copies a response and adds the headers for cross-origin isolation. */
export function isolate(response: Response): Response {
  if (response.status === 0) return response; // opaque or opaque-redirect response, cannot be changed
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export class Shell {
  readonly #scope: WorkerScope;
  readonly #files: readonly string[];
  readonly version: string;

  constructor(scope: WorkerScope, entries: readonly ShellEntry[]) {
    this.#scope = scope;
    this.version = shellVersion(entries);
    this.#files = entries.map((e) => this.#url(e.url));
  }

  get cacheName(): string {
    return cachePrefix + this.version;
  }

  /** Absolute URL of a file of the app (paths are relative to the worker's scope). */
  #url(path: string): string {
    return new URL(path, this.#scope.scope).href;
  }

  /** Stores the files of the shell; a file that fails does not stop the install (COOP/COEP must work in any case),
   *  it is cached when the app fetches it. */
  async install(): Promise<void> {
    const cache = await this.#scope.caches.open(this.cacheName);
    await Promise.allSettled(
      this.#files.map(async (u) => {
        // network-free: own origin, files of this app listed by vite-plugin-pwa (#39/AK1)
        const response = await this.#scope.fetch(u, { cache: 'no-cache' });
        if (response.ok) await cache.put(u, isolate(response));
      }),
    );
    await this.#scope.skipWaiting();
  }

  /** Deletes the caches of older versions and takes over the open pages. */
  async activate(): Promise<void> {
    for (const name of await this.#scope.caches.keys()) {
      if (name.startsWith(cachePrefix) && name !== this.cacheName) await this.#scope.caches.delete(name);
    }
    await this.#scope.claim();
  }

  /** The worker answers only requests to its own origin; others go to the network untouched. */
  handles(request: Request): boolean {
    if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return false;
    return new URL(request.url).origin === this.#scope.origin;
  }

  /** The page itself (…/app/ or …/app/index.html) is cached as index.html. */
  #key(request: Request): string {
    return request.mode === 'navigate' ? this.#url('index.html') : request.url;
  }

  /** Files: cache first (built with a file list). Pages and development: network first, the cache when offline. */
  async respond(request: Request): Promise<Response> {
    const cache = await this.#scope.caches.open(this.cacheName);
    const key = this.#key(request);
    // network-free: own origin, `handles` passes only same-origin requests (#58)
    if (request.method !== 'GET') return isolate(await this.#scope.fetch(request));
    if (this.version !== 'dev' && request.mode !== 'navigate' && !request.headers.has('range')) {
      const hit = await cache.match(key);
      if (hit) return hit;
    }
    try {
      // network-free: own origin, `handles` passes only same-origin requests (#58)
      const response = isolate(await this.#scope.fetch(request));
      if (response.status === 200) await cache.put(key, response.clone());
      return response;
    } catch (err) {
      const hit = await cache.match(key);
      if (hit) return hit;
      throw err;
    }
  }
}
