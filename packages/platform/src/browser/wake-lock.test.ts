// #109: the Wake Lock of the browser, against a stand-in of `navigator.wakeLock` (Node); ported from
// app/test/web/web_wake_lock_test.dart and the browser part of app/test/wake_lock_test.dart.
import { describe, expect, it } from 'vitest';
import { WebWakeLock } from './wake-lock.ts';

class FakeSentinel {
  released = false;
  releases = 0;
  async release() {
    this.releases++;
    if (this.released) throw new Error('already released');
    this.released = true;
  }
}

class FakeDoc {
  visibilityState: DocumentVisibilityState = 'visible';
  listeners: [string, () => void][] = [];
  addEventListener(type: string, l: () => void) {
    this.listeners.push([type, l]);
  }
  fire(state: DocumentVisibilityState) {
    this.visibilityState = state;
    for (const [type, l] of this.listeners) if (type === 'visibilitychange') l();
  }
}

function lock(grant = true) {
  const sentinels: FakeSentinel[] = [];
  const types: string[] = [];
  const doc = new FakeDoc();
  const wakeLock = {
    request: async (type: string) => {
      types.push(type);
      if (!grant) throw new Error('NotAllowedError');
      const s = new FakeSentinel();
      sentinels.push(s);
      return s;
    },
  } as unknown as WakeLock;
  return { api: WebWakeLock.create({ wakeLock }, doc as unknown as Document) as WebWakeLock, sentinels, types, doc };
}

describe('#109 Wake Lock of the browser', () => {
  it('AK4: without the API no lock and no error', () => {
    expect(WebWakeLock.create({}, new FakeDoc() as unknown as Document)).toBeNull();
  });

  it('AK1: requests the screen lock and releases it', async () => {
    const { api, sentinels, types } = lock();
    const h = await api.request();
    expect(types).toEqual(['screen']);
    expect(h?.released).toBe(false);
    h?.release();
    expect(h?.released).toBe(true);
    h?.release(); // twice: no error
    await Promise.resolve();
    expect(sentinels[0]?.releases).toBe(2);
  });

  it('AK4: a refused lock is null', async () => {
    expect(await lock(false).api.request()).toBeNull();
  });

  it('AK3: the page reports its return through visibilitychange', () => {
    const { api, doc } = lock();
    let visible = 0;
    api.onVisible(() => visible++);
    doc.fire('hidden');
    expect(visible).toBe(0);
    doc.fire('visible');
    expect(visible).toBe(1);
  });
});
