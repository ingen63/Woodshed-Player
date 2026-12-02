// #39/AK5: the Media Session of the browser, against a stand-in of `navigator.mediaSession` (Node).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ARTWORK, MediaAction, WebMediaSession } from './media-session.ts';

class FakeSession {
  metadata: unknown = 'none set';
  playbackState = 'none';
  position: unknown = null;
  handlers = new Map<string, (d: { seekTime?: number }) => void>();
  unsupported = false;
  setPositionState(p: unknown) {
    if (this.unsupported) throw new Error('NotSupported');
    this.position = p;
  }
  setActionHandler(a: string, h: (d: { seekTime?: number }) => void) {
    if (this.unsupported) throw new Error('NotSupported');
    this.handlers.set(a, h);
  }
}

afterEach(() => vi.unstubAllGlobals());

function session(fake = new FakeSession()) {
  vi.stubGlobal(
    'MediaMetadata',
    class {
      constructor(readonly init: unknown) {}
    },
  );
  return { fake, api: WebMediaSession.create({ mediaSession: fake as unknown as MediaSession }) as WebMediaSession };
}

describe('#39/AK5 Media Session of the browser', () => {
  it('none without the API', () => {
    expect(WebMediaSession.create({})).toBeNull();
  });

  it('title, artist and the icons of the app; none without a track', () => {
    const { fake, api } = session();
    api.setMetadata('Etude', null);
    expect(fake.metadata).toEqual({ init: { title: 'Etude', artist: '', artwork: ARTWORK } });
    api.setMetadata('Etude', 'Band');
    expect((fake.metadata as { init: { artist: string } }).init.artist).toBe('Band');
    api.setMetadata(null, null);
    expect(fake.metadata).toBeNull();
    expect(ARTWORK).toEqual([
      { src: 'icons/Icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'icons/Icon-512.png', sizes: '512x512', type: 'image/png' },
    ]);
  });

  it('state, position and actions reach the browser', () => {
    const { fake, api } = session();
    api.setPlaybackState('playing');
    expect(fake.playbackState).toBe('playing');
    api.setPositionState(120, 30, 0.5);
    expect(fake.position).toEqual({ duration: 120, position: 30, playbackRate: 0.5 });
    const got: (number | null)[] = [];
    api.setActionHandler(MediaAction.seekTo, (t) => got.push(t));
    api.setActionHandler(MediaAction.play, (t) => got.push(t));
    fake.handlers.get('seekto')?.({ seekTime: 42 });
    fake.handlers.get('play')?.({});
    expect(got).toEqual([42, null]);
  });

  it('what the browser does not support changes nothing', () => {
    const fake = new FakeSession();
    fake.unsupported = true;
    const { api } = session(fake);
    expect(() => api.setPositionState(1, 0, 1)).not.toThrow();
    expect(() => api.setActionHandler(MediaAction.seekForward, () => undefined)).not.toThrow();
    vi.stubGlobal('MediaMetadata', undefined);
    expect(() => api.setMetadata('x', null)).not.toThrow();
    expect(Object.values(MediaAction)).toEqual(['play', 'pause', 'stop', 'seekto', 'seekbackward', 'seekforward']);
  });
});
