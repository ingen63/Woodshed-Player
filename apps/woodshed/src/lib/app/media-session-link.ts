// #39/AK2 (#176): the lock screen, the notification and headphone buttons show the loaded track and control play,
// pause and seek (MediaSessionLink of app/lib/app/media_session.dart). The logic without the browser; WebMediaSession
// of @woodshed/platform speaks to `navigator.mediaSession`.
import { MediaAction, type MediaSessionApi } from '@woodshed/platform';
import type { AppController } from './app-controller.ts';

type PlaybackState = 'none' | 'paused' | 'playing';

export class MediaSessionLink {
  /** Seconds for the skip buttons, as the ±15 s buttons of the player. */
  static readonly skipSeconds = 15;

  readonly #api: MediaSessionApi;
  readonly #c: AppController;
  readonly #update = (): void => this.#refresh();
  #metadata: string | null = null;
  #state: PlaybackState | null = null;
  #trackId: string | null = null;
  #playing: boolean | null = null;
  #rate: number | null = null;
  #position = 0;

  constructor(api: MediaSessionApi, c: AppController) {
    this.#api = api;
    this.#c = c;
    for (const a of Object.values(MediaAction)) api.setActionHandler(a, (t) => this.handle(a, t));
    c.player.addListener(this.#update);
    c.library.addListener(this.#update);
    this.#refresh();
  }

  /** Runs `action` as if the button in the app was pressed. */
  handle(action: MediaAction, time: number | null): void {
    const p = this.#c.player;
    if (!p.hasTrack) return;
    switch (action) {
      case MediaAction.play:
        // Stryker disable next-line ConditionalExpression: play while playing does nothing, and a running metronome
        // has already paused the title (#3/AK20)
        if (!p.isPlaying) this.#c.session.playTitle();
        break;
      case MediaAction.pause:
      case MediaAction.stop:
        if (p.isPlaying) p.pause();
        break;
      case MediaAction.seekTo:
        if (time !== null) p.seek(time);
        break;
      case MediaAction.seekBackward:
        p.skip(-MediaSessionLink.skipSeconds);
        break;
      case MediaAction.seekForward:
        p.skip(MediaSessionLink.skipSeconds);
    }
  }

  #refresh(): void {
    const p = this.#c.player;
    const title = p.hasTrack ? this.#c.currentTitle : null;
    // Stryker disable next-line OptionalChaining: a loaded track is in the library (removing it unloads it first)
    const artist = p.hasTrack ? (this.#c.currentTrack?.artist ?? null) : null;
    const metadata = JSON.stringify([title, artist]);
    if (metadata !== this.#metadata) {
      this.#metadata = metadata;
      this.#api.setMetadata(title, artist);
    }
    const state: PlaybackState = !p.hasTrack ? 'none' : p.isPlaying ? 'playing' : 'paused';
    if (state !== this.#state) {
      this.#state = state;
      this.#api.setPlaybackState(state);
    }
    if (!p.hasTrack || p.duration <= 0) {
      this.#trackId = null;
      return;
    }
    const s = p.settings;
    const rate = s.speedEnabled ? s.speed : 1;
    // The system moves the position on by itself; it is sent again only when something changes: another track,
    // play or pause, tempo, or a jump (seek, loop) away from where the position should be.
    const jumped = Math.abs(p.position - this.#position) > (p.isPlaying ? 1 : 0.05);
    if (p.trackId !== this.#trackId || p.isPlaying !== this.#playing || rate !== this.#rate || jumped) {
      this.#trackId = p.trackId;
      this.#playing = p.isPlaying;
      this.#rate = rate;
      this.#api.setPositionState(p.duration, Math.min(Math.max(p.position, 0), p.duration), rate);
    }
    // position at this tick; between two ticks playback moves it on by a fraction of a second only
    this.#position = p.position;
  }

  dispose(): void {
    this.#c.player.removeListener(this.#update);
    this.#c.library.removeListener(this.#update);
  }
}
