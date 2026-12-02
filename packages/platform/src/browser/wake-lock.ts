// #109: the screen stays on in the web app while a track plays, through `navigator.wakeLock`, as WebWakeLock of the
// Flutter app (app/lib/app/wake_lock_web.dart). The link to the player (WakeLockLink) follows in M9.
import type { WakeLockApi, WakeLockHandle } from '../types.ts';

class Sentinel implements WakeLockHandle {
  readonly #s: WakeLockSentinel;

  constructor(s: WakeLockSentinel) {
    this.#s = s;
  }

  get released(): boolean {
    return this.#s.released;
  }

  release(): void {
    this.#s.release().catch(() => undefined); // already released
  }
}

export class WebWakeLock implements WakeLockApi {
  readonly #lock: WakeLock;
  readonly #doc: Pick<Document, 'addEventListener' | 'visibilityState'>;

  private constructor(lock: WakeLock, doc: Pick<Document, 'addEventListener' | 'visibilityState'>) {
    this.#lock = lock;
    this.#doc = doc;
  }

  /** #109/AK4: null where the browser has no Wake Lock API. */
  static create(
    nav: { wakeLock?: WakeLock } = navigator,
    doc: Pick<Document, 'addEventListener' | 'visibilityState'> = document,
  ): WebWakeLock | null {
    return nav.wakeLock ? new WebWakeLock(nav.wakeLock, doc) : null;
  }

  async request(): Promise<WakeLockHandle | null> {
    try {
      return new Sentinel(await this.#lock.request('screen'));
    } catch {
      return null; // page hidden, battery saver or policy
    }
  }

  /** #109/AK3: the page reports its return through `visibilitychange`. */
  onVisible(handler: () => void): void {
    this.#doc.addEventListener('visibilitychange', () => {
      if (this.#doc.visibilityState === 'visible') handler();
    });
  }
}
