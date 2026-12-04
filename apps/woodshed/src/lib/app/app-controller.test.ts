// #17: library, player and metronome together without views, ported from app/test/app_controller_test.dart and
// app/test/app_controller_rules_test.dart (#61); #22 files dropped on the window. Libraries in memory, never the real
// library.
import { WpCode } from '@woodshed/audio-web';
import { MemoryFileStore } from '@woodshed/platform';
import { Library, PlaybackSettings, type Track } from '@woodshed/storage';
import { describe, expect, it } from 'vitest';
import { AppController, noSync, type SyncPort } from './app-controller.ts';
import { type CloudAccount, noCloud } from './cloud-account.ts';
import { eventually, loadedApp, sources, src, type TestApp } from './testing/test-app.ts';

const until = (done: () => boolean) => eventually(done, 'state reached');

/** Imports `file` through the controller (which loads the first track) and finishes the load with `loaded` s. */
async function importAndLoad(a: TestApp, file: string, loaded: number): Promise<string> {
  const f = a.controller.importFiles([src(file)]);
  await until(() => a.core.loadState === WpCode.loadRunning);
  a.finishLoads(loaded);
  return ((await f).imported[0] as Track).id;
}

describe('#17 app controller', () => {
  it('choosing a track loads it with its settings, without playing', async () => {
    const a = await loadedApp();
    const t = (await a.library.importFiles([src('a.mp3')])).imported[0] as Track;
    a.library.updateSettings(t.id, new PlaybackSettings({ speedEnabled: true, speed: 0.8 }));
    a.player.unload();
    const f = a.controller.select(a.library.track(t.id) as Track);
    a.finishLoads(30);
    expect(await f).toBe(true);
    expect(a.player.trackId).toBe(t.id);
    expect(a.player.title).toBe('a');
    expect(a.core.rateValue).toBeCloseTo(0.8, 9);
    expect(a.player.isPlaying).toBe(false);
    expect(a.controller.currentTrack?.id).toBe(t.id);
    expect(a.controller.currentTitle).toBe('a');
    expect(a.controller.currentArtwork).toBeNull();
  });

  it('#42/AK5: a track without a duration gets the one found on loading, kept after reload', async () => {
    const store = new MemoryFileStore();
    const a = await loadedApp({ duration: null, store });
    const id = await importAndLoad(a, 'a.wav', 6);
    expect(a.library.track(id)?.duration).toBe(6);
    await a.library.save();
    const reloaded = new Library(store, { probe: () => null, readSource: async (s) => sources.get(s) ?? null });
    await reloaded.load();
    expect(reloaded.track(id)?.duration).toBe(6);
  });

  it('#42/AK5: a known duration stays as it is', async () => {
    const a = await loadedApp();
    const id = await importAndLoad(a, 'a.mp3', 31);
    expect(a.player.trackId).toBe(id);
    expect(a.library.track(id)?.duration).toBe(30);
  });

  it('changes in the player reach the library', async () => {
    const a = await loadedApp();
    await importAndLoad(a, 'a.mp3', 30);
    a.player.setLoopStart(5);
    const id = a.player.trackId as string;
    expect(a.library.track(id)?.settings.loopStart).toBe(5);
    expect(a.library.track(id)?.settings.loopEnabled).toBe(true);
  });

  it('deleting the loaded track unloads the player', async () => {
    const a = await loadedApp();
    const f = a.controller.importFiles([src('a.mp3'), src('b.mp3')]);
    await until(() => a.core.loadState === WpCode.loadRunning);
    a.finishLoads();
    await f;
    const id = a.player.trackId as string;
    a.player.play();
    a.controller.deleteTracks(new Set([id]));
    expect(a.player.hasTrack).toBe(false);
    expect(a.player.isPlaying).toBe(false);
    expect(a.library.track(id)).toBeNull();
    expect(a.library.tracks).toHaveLength(1);
    expect(a.library.inUse).toBeNull();
  });

  it('deleting another track leaves the player alone', async () => {
    const a = await loadedApp();
    const f = a.controller.importFiles([src('a.mp3'), src('b.mp3')]);
    await until(() => a.core.loadState === WpCode.loadRunning);
    a.finishLoads();
    await f;
    const other = a.library.tracks.find((t) => t.id !== a.player.trackId) as Track;
    a.controller.deleteTracks(new Set([other.id]));
    expect(a.player.hasTrack).toBe(true);
    expect(a.library.inUse).toBe(a.player.trackId);
  });

  it('#22: files dropped on the window come into the library', async () => {
    const a = await loadedApp();
    a.files.drop([src('x.mp3'), src('y.flac')]);
    await until(() => a.library.tracks.length === 2);
    expect(a.library.tracks.map((t) => t.title).sort()).toEqual(['x', 'y']);
  });

  it('import errors are shown as a message', async () => {
    const a = await loadedApp();
    await a.controller.importFiles(['missing.mp3']);
    expect(a.controller.message).toEqual({ kind: 'importFailed', files: ['missing.mp3'] });
    a.controller.clearMessage();
    expect(a.controller.message).toBeNull();
  });

  it('pick and import: nothing picked imports nothing; picked files come into the folder', async () => {
    const a = await loadedApp();
    await a.controller.pickAndImport();
    expect(a.files.picks).toBe(1);
    expect(a.library.tracks).toHaveLength(0);
    const folder = a.library.createFolder('F');
    a.files.nextPick = [src('p.mp3')];
    const f = a.controller.pickAndImport({ folderId: folder.id });
    await until(() => a.core.loadState === WpCode.loadRunning);
    a.finishLoads();
    await f;
    expect(a.library.tracks[0]?.folderId).toBe(folder.id);
    expect(a.player.trackId).toBe(a.library.tracks[0]?.id);
  });

  it('#39/AK3, AK4: playing marks the track as used and shows the download while it runs', async () => {
    const other = await loadedApp({ store: new MemoryFileStore() });
    await other.library.importFiles([src('Etude.mp3')]);
    const fetched: string[] = [];
    let a: TestApp | null = null;
    // the download fails (offline); the case where it gets through: app-controller-rules.test.ts
    const sync: SyncPort = {
      ...noSync,
      status: 'idle',
      fetchAudio: async (t) => {
        fetched.push(t.id);
        return false;
      },
    };
    a = await loadedApp({ sync: () => sync });
    await a.library.mergeRemote(other.library.state);
    const t = a.library.tracks[0] as Track;
    expect(a.library.hasFile(t.id)).toBe(false);

    const seen: (string | null)[] = [];
    a.controller.addListener(() => seen.push((a as TestApp).controller.fetching));
    expect(await a.controller.select(t)).toBe(false);
    expect(fetched).toEqual([t.id]);
    expect(seen[0]).toBe(t.id); // the row shows the download
    expect(seen.at(-1)).toBeNull(); // and stops showing it
    expect(a.controller.message).toEqual({ kind: 'trackNotOnDevice', title: t.title });
    expect(a.library.inUse).toBeNull();
    expect(a.player.hasTrack).toBe(false);
    await until(() => (a as TestApp).library.device.lastUsed.has(t.id));
  });
});

describe('#17 messages for the UI (#61)', () => {
  it('showing and clearing a message notify', async () => {
    const a = await loadedApp();
    let n = 0;
    a.controller.addListener(() => n++);
    a.library.report({ kind: 'cloudTooNew', version: 3 });
    expect(a.controller.message).toEqual({ kind: 'cloudTooNew', version: 3 });
    expect(n).toBe(1);
    expect(a.library.lastError).toBeNull();
    a.controller.clearMessage();
    expect(a.controller.message).toBeNull();
    expect(n).toBe(2);
  });

  it('#152: the window follows the appearance, sent again only when it changes', async () => {
    const a = await loadedApp();
    expect(a.files.windowAppearances).toEqual(['dark']); // the standard without a choice (#149/AK1)
    a.library.notifyListeners();
    expect(a.files.windowAppearances).toEqual(['dark']);
    a.library.appearance = 'light';
    expect(a.files.windowAppearances).toEqual(['dark', 'light']);
  });

  it('#50/AK6: the window title carries version, build date and commit', async () => {
    const a = await loadedApp({ build: { tag: 'v1.0.1', date: '2026-12-02', commit: '68a619b' } });
    await until(() => a.files.windowTitles.length === 1);
    expect(a.controller.windowTitle.value).toBe(a.files.windowTitles[0]);
    expect(a.files.windowTitles[0]).toContain('68a619b');
  });
});

describe('#37/AK5 a track whose file is on another device only', () => {
  it('cannot be loaded without the cloud and says so', async () => {
    const other = await loadedApp();
    await other.library.importFiles([src('a.mp3')]);
    const a = await loadedApp({ store: new MemoryFileStore() });
    await a.library.mergeRemote(other.library.state);
    const t = a.library.tracks[0] as Track;
    expect(a.library.hasFile(t.id)).toBe(false);
    expect(await a.controller.select(t)).toBe(false);
    expect(a.controller.message?.kind).toBe('trackNotOnDevice');
    expect(a.player.hasTrack).toBe(false);
  });

  const cloudOnly = async (cloud: CloudAccount): Promise<TestApp> => {
    const other = await loadedApp();
    await other.library.importFiles([src('a.mp3')]);
    const a = await loadedApp({ store: new MemoryFileStore(), cloud });
    await a.library.mergeRemote(other.library.state);
    return a;
  };

  it('#192/AK3: with the sync chosen but nobody signed in, the message asks to sign in', async () => {
    const a = await cloudOnly({ ...noCloud, choice: 'google', signedIn: false });
    const t = a.library.tracks[0] as Track;
    expect(await a.controller.select(t)).toBe(false);
    expect(a.controller.message).toEqual({ kind: 'trackNeedsSignIn', title: t.title });
  });

  it('#192/AK3: a sign-in Google refused to renew asks to sign in too', async () => {
    const a = await cloudOnly({ ...noCloud, choice: 'google', signedIn: true, needsSignIn: true });
    expect(await a.controller.select(a.library.tracks[0] as Track)).toBe(false);
    expect(a.controller.message?.kind).toBe('trackNeedsSignIn');
  });

  it('#192/AK3: signed in, a file missing in the cloud is on another device only', async () => {
    const a = await cloudOnly({ ...noCloud, choice: 'google', signedIn: true });
    expect(await a.controller.select(a.library.tracks[0] as Track)).toBe(false);
    expect(a.controller.message?.kind).toBe('trackNotOnDevice');
  });
});

describe('#17 dispose', () => {
  it('ends the sync and no longer listens to the library or the window', async () => {
    let disposed = false;
    const sync: SyncPort = { ...noSync, dispose: () => (disposed = true) };
    const a = await loadedApp({ sync: () => sync });
    expect(a.controller).toBeInstanceOf(AppController);
    expect(a.files.fileDrag).not.toBeNull();
    a.controller.dispose();
    expect(disposed).toBe(true);
    expect(a.files.fileDrag).toBeNull();
    expect(a.library.onLocalChange).toBeNull();
    a.library.report({ kind: 'cloudTooNew', version: 3 });
    expect(a.controller.message).toBeNull();
    expect(() => a.controller.addListener(() => undefined)).toThrow();
  });

  it('#177: the cloud account is opened before the first sync and ended with the controller', async () => {
    const calls: string[] = [];
    const cloud: CloudAccount = {
      ...noCloud,
      open: async () => void calls.push('open'),
      dispose: () => void calls.push('dispose cloud'),
    };
    const sync: SyncPort = {
      ...noSync,
      start: async () => void calls.push('start'),
      dispose: () => void calls.push('dispose sync'),
    };
    const a = await loadedApp({ sync: () => sync, cloud });
    expect(a.controller.cloud).toBe(cloud);
    await a.controller.start();
    expect(calls).toEqual(['open', 'start']);
    a.controller.dispose();
    expect(calls).toEqual(['open', 'start', 'dispose sync', 'dispose cloud']);
  });

  it('a change of the library is told to the sync', async () => {
    let changes = 0;
    const a = await loadedApp({ sync: () => ({ ...noSync, localChanged: () => changes++ }) });
    a.library.onLocalChange?.();
    expect(changes).toBe(1);
  });

  it('start and resume go to the sync; a sync waiting offline goes on once playback stops (#54/AK5)', async () => {
    const calls: string[] = [];
    let status: SyncPort['status'] = 'idle';
    const sync: SyncPort = {
      ...noSync,
      get status() {
        return status;
      },
      start: async () => void calls.push('start'),
      resumed: () => void calls.push('resumed'),
    };
    const a = await loadedApp({ sync: () => sync });
    await a.controller.start();
    a.controller.resumed();
    expect(calls).toEqual(['start', 'resumed']);
    await importAndLoad(a, 'a.mp3', 30);
    a.player.play();
    a.tick();
    status = 'offline';
    a.player.pause();
    expect(calls).toEqual(['start', 'resumed', 'resumed']);
    a.player.notifyListeners(); // not playing before either: nothing
    expect(calls).toHaveLength(3);
    status = 'idle';
    a.player.play();
    a.tick();
    a.player.pause();
    expect(calls).toHaveLength(3);
  });
});
