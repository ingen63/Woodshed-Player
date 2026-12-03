// #109, #157/AK7 (#176): the screen lock of the web app against a stand-in for `navigator.wakeLock`, as
// app/test/wake_lock_test.dart.
import { afterEach, describe, expect, it } from 'vitest';
import { MediaAction } from '@woodshed/platform';
import { ChangeNotifier } from '@woodshed/storage';
import { MediaSessionLink } from './media-session-link.ts';
import { FakeMediaSession, FakeWakeLock, loaded, settle } from './testing/media-fakes.ts';
import type { TestApp } from './testing/test-app.ts';
import { ValueNotifier } from './value-notifier.ts';
import { WakeLockLink } from './wake-lock-link.ts';

const links: { dispose(): void }[] = [];
afterEach(() => {
  for (const l of links.splice(0)) l.dispose();
});

function link(api: FakeWakeLock, a: TestApp): WakeLockLink {
  const l = new WakeLockLink(api, a.player);
  links.push(l);
  return l;
}

describe('#109 the screen lock', () => {
  it('#109/AK1 while a track plays, the screen lock is held', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    const l = link(api, a);
    await settle();
    expect(api.requests).toBe(0); // paused: the device timeout applies
    a.player.play();
    await settle();
    expect(api.requests).toBe(1);
    expect(l.lock).toBe(api.locks[0]);
    a.tick(); // ticks while playing ask for nothing new
    a.tick();
    await settle();
    expect(api.requests).toBe(1);
    expect(api.locks[0]?.released).toBe(false);
  });

  it('#109/AK1 a link made while a track plays takes the lock at once', async () => {
    const a = await loaded();
    a.player.play();
    const api = new FakeWakeLock();
    const l = link(api, a);
    await settle();
    expect(l.lock).toBe(api.locks[0]);
  });
});

describe('#109/AK2 pause, stop and the end of the track release the lock', () => {
  it('pause', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    const l = link(api, a);
    a.player.play();
    await settle();
    a.player.pause();
    expect(api.locks[0]?.releases).toBe(1);
    expect(l.lock).toBeNull();
    a.tick();
    expect(api.locks[0]?.releases).toBe(1); // released once
    a.player.play(); // a new lock for the next take
    await settle();
    expect(api.requests).toBe(2);
    expect(l.lock).toBe(api.locks[1]);
  });

  it('stop from the lock screen', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    const l = link(api, a);
    const media = new MediaSessionLink(new FakeMediaSession(), a.controller);
    links.push(media);
    a.player.play();
    await settle();
    media.handle(MediaAction.stop, null);
    expect(api.locks[0]?.released).toBe(true);
    expect(l.lock).toBeNull();
  });

  it('unloading the track', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    const l = link(api, a);
    a.player.play();
    await settle();
    a.player.unload();
    expect(a.player.hasTrack).toBe(false);
    expect(api.locks[0]?.released).toBe(true);
    expect(l.lock).toBeNull();
  });

  it('end of the track', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    const l = link(api, a);
    a.player.play();
    await settle();
    a.core.playing = false; // the core reached the end
    for (let i = 0; i < 5 && a.player.isPlaying; i++) a.tick();
    expect(a.player.isPlaying).toBe(false);
    expect(api.locks[0]?.released).toBe(true);
    expect(l.lock).toBeNull();
  });

  it('paused while the request is on its way', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    api.hold = true;
    const l = link(api, a);
    a.player.play();
    a.player.pause();
    api.complete();
    await settle();
    expect(api.locks[0]?.released).toBe(true);
    expect(l.lock).toBeNull();
  });

  it('dispose releases the lock and stops listening', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    const l = new WakeLockLink(api, a.player);
    a.player.play();
    await settle();
    l.dispose();
    expect(api.locks[0]?.released).toBe(true);
    expect(l.lock).toBeNull();
    a.player.pause();
    a.player.play();
    await settle();
    expect(api.requests).toBe(1);
  });
});

describe('#109/AK3 back from the background the lock is requested again', () => {
  it('playing: a new lock after the browser released the old one', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    const l = link(api, a);
    a.player.play();
    await settle();
    (api.locks[0] as { released: boolean }).released = true; // page hidden: the browser drops it
    api.visible?.();
    await settle();
    expect(api.requests).toBe(2);
    expect(l.lock).toBe(api.locks[1]);
    expect(l.lock?.released).toBe(false);
  });

  it('a lock still held is kept', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    link(api, a);
    a.player.play();
    await settle();
    api.visible?.();
    await settle();
    expect(api.requests).toBe(1);
  });

  it('paused: nothing is requested', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    link(api, a);
    a.player.play();
    await settle();
    a.player.pause();
    api.visible?.();
    await settle();
    expect(api.requests).toBe(1);
  });

  it('a request refused while hidden is repeated once visible', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    api.hold = true;
    const l = link(api, a);
    a.player.play(); // request from the hidden page …
    api.visible?.(); // … the page is visible before the answer
    api.grant = false;
    api.complete(); // refused: the page was hidden
    await settle();
    expect(api.requests).toBe(2);
    api.grant = true;
    api.complete();
    await settle();
    expect(l.lock).toBe(api.locks[0]);
    expect(api.requests).toBe(2);
  });

  it('a request granted but already released while hidden is repeated once visible', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    api.hold = true;
    const l = link(api, a);
    a.player.play();
    api.visible?.();
    api.complete();
    (api.locks[0] as { released: boolean }).released = true;
    await settle();
    expect(api.requests).toBe(2);
    api.complete();
    await settle();
    expect(l.lock).toBe(api.locks[1]);
  });

  it('a request granted while visible is not repeated', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    api.hold = true;
    const l = link(api, a);
    a.player.play();
    api.visible?.();
    api.complete();
    await settle();
    expect(api.requests).toBe(1);
    expect(l.lock).toBe(api.locks[0]);
  });
});

describe('#109/AK4 #157/AK7', () => {
  it('#109/AK4 a refused lock changes nothing in playback', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    api.grant = false;
    const l = link(api, a);
    a.player.play();
    await settle();
    expect(a.player.isPlaying).toBe(true);
    expect(l.lock).toBeNull();
    api.visible?.(); // tried again on return, still without error
    await settle();
    expect(api.requests).toBe(2);
    a.player.pause();
    expect(a.player.isPlaying).toBe(false);
  });

  it('#157/AK7 while a recording runs or «Armed» is on, the screen lock is held', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    const recording = new ValueNotifier(false);
    const l = new WakeLockLink(api, a.player, { recording: [recording], recordingActive: () => recording.value });
    await settle();
    expect(api.requests).toBe(0);
    recording.value = true;
    await settle();
    expect(api.requests).toBe(1);
    expect(l.lock).toBe(api.locks[0]);
    a.player.play(); // playing as well: the same lock
    await settle();
    expect(api.requests).toBe(1);
    a.player.pause();
    await settle();
    expect(api.locks[0]?.released).toBe(false); // still recording
    recording.value = false;
    await settle();
    expect(api.locks[0]?.released).toBe(true);
    expect(l.lock).toBeNull();
    l.dispose();
    recording.value = true; // no longer listened to
    await settle();
    expect(api.requests).toBe(1);
  });
});

describe('#109/AK4 a refused lock', () => {
  it('pausing without a lock releases nothing', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    api.grant = false;
    const l = link(api, a);
    a.player.play();
    await settle();
    expect(l.lock).toBeNull();
    const errors: unknown[] = [];
    const report = ChangeNotifier.onError;
    ChangeNotifier.onError = (e) => errors.push(e);
    try {
      a.player.pause();
    } finally {
      ChangeNotifier.onError = report;
    }
    expect(errors).toEqual([]);
    expect(l.lock).toBeNull();
  });

  it('a refused request that comes back after the pause releases nothing', async () => {
    const a = await loaded();
    const api = new FakeWakeLock();
    api.grant = false;
    api.hold = true;
    const l = link(api, a);
    a.player.play();
    a.player.pause();
    api.complete(); // a TypeError here would end the run as an unhandled rejection
    await settle();
    expect(l.lock).toBeNull();
  });
});
