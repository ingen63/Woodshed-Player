// #116 trimming and #4/#140/#147 recordings through the app controller (the views call it; the rules of the library
// are tested in packages/storage). New tests of the controller's part; library in memory, the core a fake.
import { type AudioTrimmer, TrimCode, type Track } from '@woodshed/storage';
import { describe, expect, it } from 'vitest';
import { appVersion, privacyUrl, repositoryUrl, siteUrl, termsUrl } from './app-info.ts';
import { eventually, loadedApp, settle, sources, src, type TestApp } from './testing/test-app.ts';
import { ValueNotifier } from './value-notifier.ts';

/** Cuts nothing but marks the bytes, so the trimmed file differs (as the core gives a new file). */
const fakeTrim: AudioTrimmer = async (b, start, end) => ({
  code: TrimCode.ok,
  bytes: new Uint8Array([...b, ...new TextEncoder().encode(`|${String(start)}-${String(end)}`)]),
  start,
  end,
});

async function withTrack(o: { trimmer?: AudioTrimmer } = {}): Promise<[TestApp, Track]> {
  const a = await loadedApp(o);
  const f = a.controller.importFiles([src('t.mp3')]);
  await eventually(() => {
    a.finishLoads(10);
    return a.player.hasTrack;
  }, 'loaded');
  await f;
  return [a, a.library.tracks[0] as Track];
}

describe('#116 trimming through the controller', () => {
  it('without a trimmer nothing is cut', async () => {
    const [a, t] = await withTrack();
    expect(a.controller.trimmer).toBeNull();
    let notified = 0;
    a.controller.addListener(() => notified++);
    a.player.play();
    expect(await a.controller.trimTrack(t.id, 1, 5)).toBeNull();
    expect(a.library.track(t.id)).not.toBeNull();
    expect(a.player.isPlaying).toBe(true);
    expect(notified).toBe(0);
  });

  it('the loaded track is paused, cut and loaded again with its new file', async () => {
    const [a, t] = await withTrack({ trimmer: fakeTrim });
    a.player.previewRange(1, 3);
    expect(a.player.preview).not.toBeNull();
    const seen: (string | null)[] = [];
    a.controller.addListener(() => seen.push(a.controller.trimming));
    const f = a.controller.trimTrack(t.id, 1, 5);
    expect(a.player.isPlaying).toBe(false);
    expect(a.player.preview).toBeNull();
    expect(a.controller.trimming).toBe(t.id);
    expect(await a.controller.trimTrack(t.id, 1, 5)).toBeNull(); // one at a time
    await eventually(() => {
      a.finishLoads(4);
      return a.controller.trimming === null;
    }, 'trimmed');
    const next = (await f) as string;
    expect(next).not.toBe(t.id);
    expect(a.player.trackId).toBe(next);
    expect(seen).toEqual([t.id, null]);
    expect(a.core.calls.filter((c) => c.startsWith('load'))).toHaveLength(2);
  });

  it('a playing track is paused before it is cut', async () => {
    const [a, t] = await withTrack({ trimmer: fakeTrim });
    a.player.play();
    a.tick();
    const f = a.controller.trimTrack(t.id, 1, 5);
    expect(a.player.isPlaying).toBe(false);
    await eventually(() => {
      a.finishLoads(4);
      return a.controller.trimming === null;
    }, 'trimmed');
    expect(await f).not.toBeNull();
  });

  it('another track is cut without touching the player; a failure keeps the track', async () => {
    const failing: AudioTrimmer = async () => ({ code: TrimCode.unsupportedFormat, bytes: null, start: 0, end: 0 });
    const [a, loaded] = await withTrack({ trimmer: fakeTrim });
    const other = (await a.library.importFiles([src('o.mp3')])).imported[0] as Track;
    const loads = a.core.calls.length;
    const next = await a.controller.trimTrack(other.id, 1, 5);
    expect(next).not.toBeNull();
    expect(a.player.trackId).toBe(loaded.id);
    expect(a.core.calls.slice(loads).filter((c) => c.startsWith('load') || c === 'pause')).toEqual([]);

    const [b, t] = await withTrack({ trimmer: failing });
    expect(await b.controller.trimTrack(t.id, 1, 5)).toBeNull();
    expect(b.player.trackId).toBe(t.id);
    expect(b.controller.message?.kind).toBe('trimFailed');
  });

  it('#116/AK1 opening a track for trimming loads it unless it is loaded', async () => {
    const [a, t] = await withTrack();
    const loads = a.core.calls.length;
    expect(await a.controller.openForTrim(t)).toBe(true);
    expect(a.core.calls.length).toBe(loads);
    const other = (await a.library.importFiles([src('o.mp3')])).imported[0] as Track;
    const f = a.controller.openForTrim(other);
    a.finishLoads();
    expect(await f).toBe(true);
    expect(a.player.trackId).toBe(other.id);
  });
});

describe('#4 #140 #147 recordings', () => {
  it('a recording comes into the library and plays; title, artist and year replace those of the file', async () => {
    const a = await loadedApp();
    const f = a.controller.addRecording(src('rec.wav'), { title: 'Take 1', artist: 'Me', year: 2026 });
    await eventually(() => {
      a.finishLoads();
      return a.player.isPlaying;
    }, 'playing');
    const t = (await f) as Track;
    expect([t.title, t.artist, t.year]).toEqual(['Take 1', 'Me', 2026]);
    expect(a.player.trackId).toBe(t.id);
  });

  it('only the title or only the artist: the other stays as the file has it', async () => {
    const a = await loadedApp();
    const t = (await a.controller.addRecording(src('only.wav'), { artist: 'Me', select: false })) as Track;
    expect([t.title, t.artist]).toEqual(['only', 'Me']);
    const u = (await a.controller.addRecording(src('other.wav'), { title: 'T', select: false })) as Track;
    expect([u.title, u.artist]).toEqual(['T', null]);
  });

  it('#147: into its folder path, without loading when not chosen', async () => {
    const a = await loadedApp();
    const t = (await a.controller.addRecording(src('rec.wav'), {
      folders: ['Practice', 'Today'],
      select: false,
    })) as Track;
    expect(t.folderId).not.toBeNull();
    expect(a.library.folders.map((x) => x.name).sort()).toEqual(['Practice', 'Today']);
    expect(a.player.hasTrack).toBe(false);
    const u = (await a.controller.addRecording(src('flat.wav'), { folders: [], select: false })) as Track;
    expect(u.folderId).toBeNull();
    expect(a.core.calls).toEqual([]);
  });

  it('a recording the library cannot read is none', async () => {
    const a = await loadedApp();
    expect(await a.controller.addRecording('gone.wav')).toBeNull();
    sources.delete('gone.wav');
    await settle();
    expect(a.library.tracks).toEqual([]);
  });

  it('a recording whose load fails is in the library but does not play', async () => {
    const a = await loadedApp();
    const f = a.controller.addRecording(src('x.wav'));
    await eventually(() => a.core.loadState === 1, 'loading');
    a.core.failLoad(-3);
    a.tick();
    const t = (await f) as Track | null;
    expect(t).not.toBeNull();
    expect(a.player.isPlaying).toBe(false);
  });
});

describe('#50 app info and values', () => {
  it('version and public addresses', () => {
    expect(appVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(siteUrl).toBe('https://ingen63.github.io/Woodshed-Player/');
    expect(privacyUrl).toBe('https://ingen63.github.io/Woodshed-Player/datenschutz.html');
    expect(termsUrl).toBe('https://ingen63.github.io/Woodshed-Player/nutzungsbedingungen.html');
    expect(repositoryUrl).toBe('https://github.com/ingen63/Woodshed-Player');
  });

  it('a value tells its listeners only of a change', () => {
    const v = new ValueNotifier(1);
    let n = 0;
    v.addListener(() => n++);
    v.value = 1;
    expect(n).toBe(0);
    v.value = 2;
    expect([n, v.value]).toEqual([1, 2]);
  });
});
