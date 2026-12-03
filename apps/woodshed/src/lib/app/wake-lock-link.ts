// #109 (#176): the screen stays on in the web app while a track plays (Screen Wake Lock API); pause, stop and the end
// of the track release the lock. The browser releases it when the page is hidden; back with playback running it is
// requested again. #157/AK7: also while a recording runs or «Armed» is on. WakeLockLink of app/lib/app/wake_lock.dart;
// WebWakeLock of @woodshed/platform speaks to `navigator.wakeLock`.
import type { WakeLockApi, WakeLockHandle } from '@woodshed/platform';
import type { PlayerService } from '../domain/index.ts';

interface Listenable {
  addListener(listener: () => void): void;
  removeListener(listener: () => void): void;
}

export class WakeLockLink {
  readonly #api: WakeLockApi;
  readonly #player: PlayerService;
  readonly #recording: readonly Listenable[];
  readonly #recordingActive: () => boolean;
  readonly #update = (): void => this.#refresh();
  #wanted = false;
  #requesting = false;
  #again = false;
  #lock: WakeLockHandle | null = null;

  constructor(
    api: WakeLockApi,
    player: PlayerService,
    o: { recording?: readonly Listenable[]; recordingActive?: () => boolean } = {},
  ) {
    this.#api = api;
    this.#player = player;
    this.#recording = o.recording ?? [];
    // Stryker disable next-line ArrowFunction: undefined is as falsy as false
    this.#recordingActive = o.recordingActive ?? (() => false);
    api.onVisible(() => this.#resume());
    player.addListener(this.#update);
    for (const r of this.#recording) r.addListener(this.#update);
    this.#refresh();
  }

  /** The lock currently held (tests). */
  get lock(): WakeLockHandle | null {
    return this.#lock;
  }

  #refresh(): void {
    const wanted = (this.#player.hasTrack && this.#player.isPlaying) || this.#recordingActive();
    if (wanted === this.#wanted) return;
    this.#wanted = wanted;
    if (wanted) {
      void this.#acquire();
    } else {
      this.#lock?.release();
      this.#lock = null;
    }
  }

  /** The browser released the lock while the page was hidden: request it again if it is still wanted. */
  #resume(): void {
    if (this.#wanted && (this.#lock?.released ?? true)) {
      this.#lock = null;
      void this.#acquire();
    }
  }

  async #acquire(): Promise<void> {
    if (this.#requesting) {
      this.#again = true; // e.g. visible again while a request from the hidden page is still running
      return;
    }
    this.#requesting = true;
    const lock = await this.#api.request();
    this.#requesting = false;
    const again = this.#again;
    this.#again = false;
    if (!this.#wanted) {
      lock?.release(); // paused while the request was on its way
      return;
    }
    this.#lock = lock;
    if (again && (lock === null || lock.released)) await this.#acquire();
  }

  dispose(): void {
    this.#player.removeListener(this.#update);
    for (const r of this.#recording) r.removeListener(this.#update);
    this.#lock?.release();
    this.#lock = null;
  }
}
