// #39, #109 (#176): stand-ins for `navigator.mediaSession` and `navigator.wakeLock`, as FakeMediaSession
// (app/test/pwa_test.dart) and FakeWakeLock (app/test/wake_lock_test.dart).
import type { MediaAction, MediaSessionApi, WakeLockApi, WakeLockHandle } from '@woodshed/platform';
import { eventually, loadedApp, src, type TestApp } from './test-app.ts';

export class FakeLock implements WakeLockHandle {
  released = false;
  releases = 0;
  release(): void {
    this.releases++;
    this.released = true;
  }
}

/** Records what the app asks; `grant` false: the browser refuses. `hold` keeps requests open until `complete`. */
export class FakeWakeLock implements WakeLockApi {
  grant = true;
  hold = false;
  readonly locks: FakeLock[] = [];
  readonly open: ((lock: WakeLockHandle | null) => void)[] = [];
  visible: (() => void) | null = null;
  requests = 0;

  request(): Promise<WakeLockHandle | null> {
    this.requests++;
    if (this.hold) return new Promise((resolve) => this.open.push(resolve));
    return Promise.resolve(this.#answer());
  }

  #answer(): FakeLock | null {
    if (!this.grant) return null;
    const l = new FakeLock();
    this.locks.push(l);
    return l;
  }

  /** Answers the oldest open request. */
  complete(): void {
    this.open.shift()?.(this.#answer());
  }

  onVisible(handler: () => void): void {
    this.visible = handler;
  }
}

/** Records what the app tells the lock screen. */
export class FakeMediaSession implements MediaSessionApi {
  readonly log: string[] = [];
  readonly handlers = new Map<MediaAction, (time: number | null) => void>();
  setMetadata(title: string | null, artist: string | null): void {
    this.log.push(`metadata ${String(title)} ${String(artist)}`);
  }
  setPlaybackState(state: 'none' | 'paused' | 'playing'): void {
    this.log.push(`state ${state}`);
  }
  setPositionState(duration: number, position: number, rate: number): void {
    this.log.push(`position ${String(duration)} ${String(position)} ${String(rate)}`);
  }
  setActionHandler(action: MediaAction, handler: (time: number | null) => void): void {
    this.handlers.set(action, handler);
  }
}

/** A loaded track «Etude» (30 s), paused at 0. */
export async function loaded(): Promise<TestApp> {
  const a = await loadedApp();
  const f = a.controller.importFiles([src('Etude.mp3')]);
  await eventually(() => {
    a.finishLoads(30);
    return a.player.hasTrack;
  }, 'loaded');
  await f;
  return a;
}

/** Lets pending requests come back. */
export const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
