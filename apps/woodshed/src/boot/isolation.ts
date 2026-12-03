// #41/AK2 (#176): cross-origin isolation of the web app, as the inline script of app/web/index.html. The service
// worker (src/sw/sw.ts) sets COOP/COEP. On the first visit the page itself was loaded without the worker, so it reloads
// once; then the app starts. Without service workers (e.g. no secure context), when the registration fails or when the
// worker does not become active in time (its install failed, or the browser blocks workers) the app starts anyway,
// just without SharedArrayBuffer.

/** What the check needs of the browser. */
export interface IsolationEnv {
  /** null: the browser has no service workers. */
  readonly serviceWorker: {
    register(url: string, options: { scope: string }): Promise<unknown>;
    readonly ready: Promise<unknown>;
  } | null;
  readonly secureContext: boolean;
  isolated(): boolean;
  readonly session: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  reload(): void;
  warn(message: string): void;
  /** Resolves after `ms` milliseconds. */
  wait(ms: number): Promise<void>;
}

/** How long the start waits for the worker to become active. */
export const readyTimeoutMs = 5000;

/** Session key that marks the one reload. */
export const reloadFlag = 'wp-isolation-reload';

/** Registers the worker; true when the page reloads (the app must not start then). */
export async function ensureIsolation(env: IsolationEnv): Promise<boolean> {
  if (env.serviceWorker === null || !env.secureContext) return false;
  try {
    await env.serviceWorker.register('sw.js', { scope: './' });
    const ready = await Promise.race([
      env.serviceWorker.ready.then(() => true),
      // Stryker disable next-line ArrowFunction: undefined is as falsy as false
      env.wait(readyTimeoutMs).then(() => false),
    ]);
    if (!ready) {
      env.warn('Service worker: not active, starting without cross-origin isolation');
      return false;
    }
    if (!env.isolated() && env.session.getItem(reloadFlag) === null) {
      env.session.setItem(reloadFlag, '1');
      env.reload();
      return true;
    }
    if (env.isolated()) env.session.removeItem(reloadFlag);
  } catch (err) {
    env.warn(`Service worker: ${String(err)}`);
  }
  return false;
}

/** The browser's values. */
// Stryker disable all: the browser itself, checked by e2e/isolation.spec.ts
export function browserIsolationEnv(): IsolationEnv {
  return {
    serviceWorker: 'serviceWorker' in navigator ? navigator.serviceWorker : null,
    secureContext: window.isSecureContext,
    isolated: () => self.crossOriginIsolated,
    session: sessionStorage,
    reload: () => location.reload(),
    warn: (m) => console.warn(m),
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
}
// Stryker restore all
