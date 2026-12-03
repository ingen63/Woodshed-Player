// #163 (#179): the flow of the smoke test of dropping files (drop-smoke.ts) with the test app, as
// app/test/drop_smoke_test.dart; the built app runs it with the drop handling of its window in tools/smoke_app.sh
// (mode drop, CI on Windows and Linux; the files: src-tauri/src/smoke.rs).
import type { FileDropTarget, Point } from '@woodshed/platform';
import { afterEach, describe, expect, it } from 'vitest';
import { dropTitles, pollFor, smokeDrop } from './drop-smoke.ts';
import { loadedApp, src, type TestApp } from './testing/test-app.ts';

const folder = String.raw`C:\Users\runner\Übungen Café #1 50% v1.2`;
const files = [
  src(`${folder}\\${dropTitles[0]}.wav`),
  src(`${String.raw`\\localhost\C$\Users\runner\Übungen Café #1 50% v1.2`}\\${dropTitles[1]}.WAV`),
  src(`${folder}\\Notiz.txt`),
  src(`${folder}\\Liesmich`),
];
const at: Point = { x: 40, y: 120 };

const running: ReturnType<typeof setInterval>[] = [];
afterEach(() => running.splice(0).forEach(clearInterval));

/** A test app whose loads finish on their own, as in the app. */
async function startedApp(): Promise<TestApp> {
  const a = await loadedApp();
  running.push(setInterval(() => a.finishLoads(), 1));
  return a;
}

/** The window: the playlist is shown at `at` once it exists; a drop goes through the platform's drag events. */
function windowOf(app: TestApp, shown = true) {
  const dropped: (readonly string[])[] = [];
  return {
    dropped,
    find: (target: FileDropTarget): Point | null =>
      shown && target.kind === 'playlist' && app.library.playlist(target.playlistId) !== null ? at : null,
    drop: (paths: readonly string[], p: Point): Promise<void> => {
      dropped.push(paths);
      const audio = paths.filter((x) => /\.wav$/i.test(x)); // as audioPaths of the Tauri platform
      app.controller.dropTargetAt = (q) =>
        q.x === at.x && q.y === at.y ? { kind: 'playlist', playlistId: app.library.playlists[0]!.id, at: null } : null;
      if (audio.length > 0) {
        app.files.fileDrag?.({ kind: 'over', position: p });
        app.files.fileDrag?.({ kind: 'drop', paths: audio, position: p });
      }
      return Promise.resolve();
    },
  };
}

describe('#163 smoke test of dropping files', () => {
  it('#163/AK1 #163/AK2 the audio files land in the playlist they are dropped on, other files stay out', async () => {
    const app = await startedApp();
    const w = windowOf(app);
    expect(
      await smokeDrop(app.controller, { files, find: w.find, drop: w.drop, settleMs: 10, guardMs: 1000 }),
    ).toBeNull();
    expect(w.dropped).toEqual([files, files.slice(2)]);
    const list = app.library.playlists[0]!;
    expect(list.name).toBe('Drop');
    expect(app.library.playlistTracks(list.id).map((t) => t.title)).toEqual([...dropTitles]);
    // the flow stops listening to the highlight
    expect(app.controller.fileDropHover.hasListeners).toBe(false);
  });

  it('names a playlist that is not shown and a drop that took nothing', async () => {
    const hidden = await startedApp();
    expect(await smokeDrop(hidden.controller, { files, ...windowOf(hidden, false), guardMs: 30, settleMs: 0 })).toBe(
      'playlist not shown',
    );
    const lost = await startedApp();
    const r = await smokeDrop(lost.controller, {
      files,
      find: windowOf(lost).find,
      drop: () => Promise.resolve(),
      guardMs: 30,
      settleMs: 0,
    });
    expect(r).toBe('playlist holds []');
  });

  it('names a drop that took the other files', async () => {
    const app = await startedApp();
    const w = windowOf(app);
    const r = await smokeDrop(app.controller, {
      files,
      find: w.find,
      // a platform that takes something of the drop without audio files
      drop: async (paths, p) => {
        if (paths.length === 2) {
          await app.controller.dropFiles([src('/x/taken.wav')], null);
          return;
        }
        await w.drop(paths, p);
      },
      settleMs: 10,
    });
    expect(r).toBe('other files taken');
  });

  it('needs the four files of smoke.rs', async () => {
    const app = await startedApp();
    expect(await smokeDrop(app.controller, { files: files.slice(0, 2), ...windowOf(app) })).toBe(
      '2 files instead of 4',
    );
  });

  it('names a playlist that was not highlighted', async () => {
    const app = await startedApp();
    const other = app.library.createPlaylist('Other');
    const r = await smokeDrop(app.controller, {
      files,
      find: windowOf(app).find,
      // the drag lit another playlist (and a place without a target) before the files landed in ours
      drop: async (paths) => {
        if (paths.length === 2) return;
        const ours = app.library.playlists.find((p) => p.name === 'Drop')!;
        app.controller.fileDropHover.value = { kind: 'playlist', playlistId: other.id, at: null };
        app.controller.fileDropHover.value = null;
        await app.controller.dropFiles(paths.slice(0, 2), { kind: 'playlist', playlistId: ours.id, at: null });
      },
      settleMs: 0,
    });
    expect(r).toBe('playlist not highlighted');
  });

  it('names a drop that took more than the two audio files', async () => {
    const app = await startedApp();
    const w = windowOf(app);
    const r = await smokeDrop(app.controller, {
      files,
      find: w.find,
      drop: async (paths, p) => {
        await w.drop(paths, p);
        if (paths.length === 4) await app.controller.dropFiles([src('/x/extra.wav')], null);
      },
      settleMs: 0,
    });
    expect(r).toBe('3 tracks instead of 2');
  });

  it('names other files that put a track in the playlist', async () => {
    const app = await startedApp();
    const w = windowOf(app);
    const r = await smokeDrop(app.controller, {
      files,
      find: w.find,
      drop: async (paths, p) => {
        if (paths.length === 4) return w.drop(paths, p);
        const ours = app.library.playlists[0]!;
        app.library.addToPlaylist(ours.id, [app.library.tracks[0]!.id]);
      },
      settleMs: 0,
    });
    expect(r).toBe('other files taken');
  });

  it('pollFor answers as soon as there is a value, null after the guard', async () => {
    let n = 0;
    expect(await pollFor(() => (++n >= 3 ? n : null), 1000, 1)).toBe(3);
    expect(await pollFor(() => null, 5, 1)).toBeNull();
  });
});
