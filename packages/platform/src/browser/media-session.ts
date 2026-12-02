// #39/AK5: the system's media controls (lock screen, headphones) through `navigator.mediaSession`, as WebMediaSession of
// the Flutter app (app/lib/app/media_session_web.dart). The link to the player follows in M9.
import { MediaAction, type MediaSessionApi } from '../types.ts';

/** The icons of the web app as artwork. */
export const ARTWORK: MediaImage[] = [
  { src: 'icons/Icon-192.png', sizes: '192x192', type: 'image/png' },
  { src: 'icons/Icon-512.png', sizes: '512x512', type: 'image/png' },
];

/** An action or state the browser does not support changes nothing. */
function attempt(f: () => void): void {
  try {
    f();
  } catch {
    // not supported by this browser
  }
}

export class WebMediaSession implements MediaSessionApi {
  readonly #session: MediaSession;

  private constructor(session: MediaSession) {
    this.#session = session;
  }

  /** Null where the browser has no Media Session. */
  static create(nav: { mediaSession?: MediaSession } = navigator): WebMediaSession | null {
    return nav.mediaSession ? new WebMediaSession(nav.mediaSession) : null;
  }

  setMetadata(title: string | null, artist: string | null): void {
    attempt(() => {
      this.#session.metadata =
        title === null ? null : new MediaMetadata({ title, artist: artist ?? '', artwork: ARTWORK });
    });
  }

  setPlaybackState(state: 'none' | 'paused' | 'playing'): void {
    attempt(() => (this.#session.playbackState = state));
  }

  setPositionState(duration: number, position: number, rate: number): void {
    attempt(() => this.#session.setPositionState({ duration, position, playbackRate: rate }));
  }

  setActionHandler(action: MediaAction, handler: (time: number | null) => void): void {
    attempt(() => this.#session.setActionHandler(action, (details) => handler(details.seekTime ?? null)));
  }
}

export { MediaAction };
