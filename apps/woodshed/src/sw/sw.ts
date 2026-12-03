// #41/AK2, #39/AK1 (#176): the service worker of the web app (built by vite-plugin-pwa as sw.js, scope ./ as the
// worker of the Flutter app). The logic is in shell.ts; here only the events of the worker. `self.__WB_MANIFEST` is
// replaced by the file list of the build.
import { Shell, type ShellEntry, type WorkerScope } from './shell.ts';

interface ExtendableEvent extends Event {
  waitUntil(p: Promise<unknown>): void;
}
interface FetchEvent extends ExtendableEvent {
  readonly request: Request;
  respondWith(r: Promise<Response>): void;
}
interface ServiceWorkerSelf {
  readonly registration: { readonly scope: string };
  readonly location: Location;
  readonly caches: CacheStorage;
  readonly clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', l: (e: ExtendableEvent) => void): void;
  addEventListener(type: 'fetch', l: (e: FetchEvent) => void): void;
}

const sw = self as unknown as ServiceWorkerSelf;
// written out as `self.__WB_MANIFEST`, the injection point of vite-plugin-pwa
const manifest = (self as unknown as { __WB_MANIFEST: readonly (ShellEntry | string)[] }).__WB_MANIFEST;
const entries = manifest.map((e) => (typeof e === 'string' ? { url: e, revision: null } : e));
const scope: WorkerScope = {
  scope: sw.registration.scope,
  origin: sw.location.origin,
  caches: sw.caches,
  fetch: (r, init) => fetch(r, init),
  skipWaiting: () => sw.skipWaiting(),
  claim: () => sw.clients.claim(),
};
const shell = new Shell(scope, entries);

sw.addEventListener('install', (e) => e.waitUntil(shell.install()));
sw.addEventListener('activate', (e) => e.waitUntil(shell.activate()));
sw.addEventListener('fetch', (e) => {
  if (shell.handles(e.request)) e.respondWith(shell.respond(e.request));
});
