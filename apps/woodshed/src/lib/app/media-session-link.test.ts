// #39/AK2 (#176): the lock screen and the headphone buttons against a stand-in for `navigator.mediaSession`, as the
// group «#39/AK2 Media Session» of app/test/pwa_test.dart.
import { MediaAction } from '@woodshed/platform';
import { afterEach, describe, expect, it } from 'vitest';
import { MediaSessionLink } from './media-session-link.ts';
import { FakeMediaSession, loaded } from './testing/media-fakes.ts';
import { eventually, loadedApp, src, type TestApp } from './testing/test-app.ts';

const links: MediaSessionLink[] = [];
afterEach(() => {
  for (const l of links.splice(0)) l.dispose();
});

function link(api: FakeMediaSession, a: TestApp): MediaSessionLink {
  const l = new MediaSessionLink(api, a.controller);
  links.push(l);
  return l;
}

const press = (api: FakeMediaSession, action: MediaAction, time: number | null = null): void => {
  const h = api.handlers.get(action);
  if (h === undefined) throw new Error(`no handler for ${action}`);
  h(time);
};

const last = (api: FakeMediaSession, kind: string): string | undefined =>
  api.log.filter((l) => l.startsWith(`${kind} `)).at(-1);

const positions = (api: FakeMediaSession): number[][] =>
  api.log.filter((l) => l.startsWith('position ')).map((l) => l.split(' ').slice(1).map(Number));

describe('#39/AK2 Media Session', () => {
  it('title, state and position follow the player; the handlers control it', async () => {
    const a = await loadedApp();
    await a.library.importFiles([src('Etude.mp3')]);
    const api = new FakeMediaSession();
    link(api, a);
    expect([...api.handlers.keys()]).toEqual(
      expect.arrayContaining(['play', 'pause', 'stop', 'seekto', 'seekbackward', 'seekforward']),
    );
    expect(api.log).toEqual(['metadata null null', 'state none']);

    const track = a.library.tracks[0];
    if (track === undefined) throw new Error('no track');
    const loading = a.controller.select(track);
    await eventually(() => a.player.isLoading, 'load started');
    a.finishLoads(30);
    expect(await loading).toBe(true);
    expect(last(api, 'metadata')).toBe('metadata Etude null');
    expect(last(api, 'state')).toBe('state paused');

    press(api, MediaAction.play); // lock screen / headphone button
    expect(a.player.isPlaying).toBe(true);
    a.tick();
    expect(last(api, 'state')).toBe('state playing');
    expect(positions(api).at(-1)?.[0]).toBe(30);

    press(api, MediaAction.seekTo, 12.5);
    a.tick();
    expect(a.player.position).toBeCloseTo(12.5, 2);
    expect(positions(api).at(-1)?.[1]).toBeCloseTo(12.5, 2);

    press(api, MediaAction.seekForward);
    expect(a.player.position).toBeCloseTo(12.5 + MediaSessionLink.skipSeconds, 2);
    press(api, MediaAction.seekBackward);
    expect(a.player.position).toBeCloseTo(12.5, 2);

    press(api, MediaAction.pause);
    a.tick();
    expect(a.player.isPlaying).toBe(false);
    expect(last(api, 'state')).toBe('state paused');

    // the metronome stops when the title starts (#3/AK20), also from the lock screen
    a.controller.metronome.start();
    press(api, MediaAction.play);
    expect(a.controller.metronome.running).toBe(false);
  });

  it('stop pauses like pause; play while playing and pause while paused do not reach the core', async () => {
    const a = await loaded();
    const api = new FakeMediaSession();
    link(api, a);
    const calls = (what: string): number => a.core.calls.filter((c) => c === what).length;
    press(api, MediaAction.pause);
    expect(calls('pause')).toBe(0);
    press(api, MediaAction.play);
    press(api, MediaAction.play);
    expect(a.player.isPlaying).toBe(true);
    expect(calls('play')).toBe(1);
    press(api, MediaAction.stop);
    expect(a.player.isPlaying).toBe(false);
    press(api, MediaAction.stop);
    expect(calls('pause')).toBe(1);
  });

  it('seekto without a time does nothing', async () => {
    const a = await loaded();
    a.player.seek(7);
    a.tick();
    const api = new FakeMediaSession();
    link(api, a);
    press(api, MediaAction.seekTo, null);
    a.tick();
    expect(a.player.position).toBeCloseTo(7, 2);
  });

  it('without a track the buttons do nothing', async () => {
    const a = await loadedApp();
    const api = new FakeMediaSession();
    link(api, a);
    press(api, MediaAction.play);
    expect(a.player.isPlaying).toBe(false);
    press(api, MediaAction.seekForward);
    expect(a.player.position).toBe(0);
    a.controller.metronome.start();
    press(api, MediaAction.play); // nothing to play: the metronome keeps running
    expect(a.controller.metronome.running).toBe(true);
  });

  it('the position is sent again only for a new state, tempo or a jump', async () => {
    const a = await loaded();
    const api = new FakeMediaSession();
    link(api, a);
    press(api, MediaAction.seekTo, 10);
    a.tick();
    const paused = positions(api).length;
    press(api, MediaAction.play);
    a.tick();
    const sent = positions(api).length;
    expect(sent).toBe(paused + 1); // play: the system moves it on now

    // playback moves the position on by itself: nothing to send
    a.core.pos = 10.5;
    a.tick();
    a.core.pos = 11.5; // exactly 1 s since the last tick
    a.tick();
    expect(positions(api).length).toBe(sent);

    a.core.pos = 20; // a jump (loop, seek in the core)
    a.tick();
    expect(positions(api).length).toBe(sent + 1);
    expect(positions(api).at(-1)?.[1]).toBe(20);

    a.player.setSpeedEnabled(true);
    a.player.setSpeed(0.5);
    a.tick();
    expect(positions(api).at(-1)?.[2]).toBe(0.5);
  });

  it('while paused, a small jump of the position is sent', async () => {
    const a = await loaded();
    const api = new FakeMediaSession();
    link(api, a);
    const before = positions(api).length;
    a.player.seek(0.04);
    expect(positions(api).length).toBe(before);
    a.player.seek(0.2);
    expect(positions(api).length).toBe(before + 1);
    expect(positions(api).at(-1)).toEqual([30, 0.2, 1]);
  });

  it('title changes in the library reach the lock screen', async () => {
    const a = await loaded();
    const api = new FakeMediaSession();
    const l = new MediaSessionLink(api, a.controller);
    const t = a.library.tracks[0];
    if (t === undefined) throw new Error('no track');
    a.library.editMetadata(t.id, { title: 'Etude Nr. 2', artist: 'Band' });
    expect(last(api, 'metadata')).toBe('metadata Etude Nr. 2 Band');
    const count = api.log.length;

    l.dispose();
    a.library.editMetadata(t.id, { title: 'Etude Nr. 3' });
    press(api, MediaAction.play); // a handler still runs; updates stop
    a.tick();
    expect(a.player.isPlaying).toBe(true);
    expect(api.log.length).toBe(count);
  });

  it('the same title and state are not sent twice', async () => {
    const a = await loaded();
    const api = new FakeMediaSession();
    link(api, a);
    a.player.play();
    a.tick();
    a.tick();
    expect(api.log.filter((x) => x.startsWith('metadata '))).toEqual(['metadata Etude null']);
    expect(api.log.filter((x) => x.startsWith('state '))).toEqual(['state paused', 'state playing']);
  });

  it('another track sends its position, even at the same place and state', async () => {
    const a = await loaded();
    await a.library.importFiles([src('Prelude.mp3')]);
    const api = new FakeMediaSession();
    link(api, a);
    const other = a.library.tracks.find((t) => t.id !== a.player.trackId);
    if (other === undefined) throw new Error('no second track');
    const loading = a.controller.select(other);
    await eventually(() => a.player.isLoading, 'load started');
    a.finishLoads(20);
    await loading;
    expect(positions(api).at(-1)).toEqual([20, 0, 1]);
  });

  it('a track without a duration sends no position', async () => {
    const a = await loadedApp({ duration: null });
    await a.library.importFiles([src('Etude.mp3')]);
    const api = new FakeMediaSession();
    link(api, a);
    const track = a.library.tracks[0];
    if (track === undefined) throw new Error('no track');
    const loading = a.controller.select(track);
    await eventually(() => a.player.isLoading, 'load started');
    a.finishLoads(0);
    await loading;
    expect(a.player.hasTrack).toBe(true);
    expect(last(api, 'state')).toBe('state paused');
    expect(positions(api)).toEqual([]);
  });
});
