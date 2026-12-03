// #41/AK2 (#176): the one reload for cross-origin isolation, against stand-ins for the browser.
import { describe, expect, it } from 'vitest';
import { ensureIsolation, type IsolationEnv, readyTimeoutMs, reloadFlag } from './isolation.ts';

class FakeEnv implements IsolationEnv {
  readonly registered: [string, { scope: string }][] = [];
  failRegister = false;
  serviceWorker: IsolationEnv['serviceWorker'] = {
    register: async (url: string, options: { scope: string }) => {
      this.registered.push([url, options]);
      if (this.failRegister) throw new Error('refused');
      return {};
    },
    ready: Promise.resolve({}),
  };
  secureContext = true;
  isolatedNow = false;
  isolated(): boolean {
    return this.isolatedNow;
  }
  readonly store = new Map<string, string>();
  readonly session = {
    getItem: (k: string) => this.store.get(k) ?? null,
    setItem: (k: string, v: string) => void this.store.set(k, v),
    removeItem: (k: string) => void this.store.delete(k),
  };
  reloads = 0;
  reload(): void {
    this.reloads++;
  }
  readonly warnings: string[] = [];
  warn(m: string): void {
    this.warnings.push(m);
  }
  readonly waits: number[] = [];
  /** false: the time never runs out (the worker answers first). */
  timesOut = false;
  wait(ms: number): Promise<void> {
    this.waits.push(ms);
    return this.timesOut ? Promise.resolve() : new Promise(() => undefined);
  }
}

describe('#41/AK2 cross-origin isolation', () => {
  it('first visit: registers sw.js with scope ./ and reloads once', async () => {
    const env = new FakeEnv();
    expect(await ensureIsolation(env)).toBe(true);
    expect(env.registered).toEqual([['sw.js', { scope: './' }]]);
    expect(env.reloads).toBe(1);
    expect(env.store.get(reloadFlag)).toBe('1');
    expect(reloadFlag).toBe('wp-isolation-reload'); // the key of the Flutter app (app/web/index.html)
  });

  it('after the reload with the worker: isolated, the flag is gone, the app starts', async () => {
    const env = new FakeEnv();
    env.store.set(reloadFlag, '1');
    env.isolatedNow = true;
    expect(await ensureIsolation(env)).toBe(false);
    expect(env.reloads).toBe(0);
    expect(env.store.has(reloadFlag)).toBe(false);
  });

  it('still not isolated after the reload: the app starts without isolation, no second reload', async () => {
    const env = new FakeEnv();
    env.store.set(reloadFlag, '1');
    expect(await ensureIsolation(env)).toBe(false);
    expect(env.reloads).toBe(0);
    expect(env.store.get(reloadFlag)).toBe('1');
  });

  it('isolated at once: no reload', async () => {
    const env = new FakeEnv();
    env.isolatedNow = true;
    expect(await ensureIsolation(env)).toBe(false);
    expect(env.reloads).toBe(0);
  });

  it('without service workers or a secure context the app starts without one', async () => {
    const none = new FakeEnv();
    none.serviceWorker = null;
    expect(await ensureIsolation(none)).toBe(false);
    expect(none.warnings).toEqual([]);
    const insecure = new FakeEnv();
    insecure.secureContext = false;
    expect(await ensureIsolation(insecure)).toBe(false);
    expect(insecure.registered).toEqual([]);
    expect(insecure.reloads).toBe(0);
  });

  it('a failed registration is reported and the app starts', async () => {
    const env = new FakeEnv();
    env.failRegister = true;
    expect(await ensureIsolation(env)).toBe(false);
    expect(env.warnings).toEqual(['Service worker: Error: refused']);
    expect(env.reloads).toBe(0);
  });

  it('a worker that does not become active in time: the app starts without isolation, no reload', async () => {
    const env = new FakeEnv();
    env.serviceWorker = { register: async () => ({}), ready: new Promise(() => undefined) };
    env.timesOut = true;
    expect(await ensureIsolation(env)).toBe(false);
    expect(env.waits).toEqual([readyTimeoutMs]);
    expect(readyTimeoutMs).toBe(5000);
    expect(env.reloads).toBe(0);
    expect(env.store.has(reloadFlag)).toBe(false);
    expect(env.warnings).toEqual(['Service worker: not active, starting without cross-origin isolation']);
  });
});
