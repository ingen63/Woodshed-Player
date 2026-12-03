// #175: the rows of the library list (library_view.dart): placeholders, closed playlists and the loop strip of a row.
import type { Track } from '@woodshed/storage';
import { describe, expect, it } from 'vitest';
import { loadedApp, src } from '../app/testing/test-app.ts';
import { libraryRows, loopShare } from './library-rows.ts';

const kinds = (rows: ReturnType<typeof libraryRows>): string[] =>
  rows.map((r) => (r.kind === 'placeholder' ? `placeholder:${r.text}` : r.kind));

describe('#175 the rows of the library', () => {
  it('an empty library has no placeholder for tracks without a folder', async () => {
    const a = await loadedApp();
    expect(kinds(libraryRows(a.library, new Set()))).toEqual(['library', 'playlists']);
  });

  it('tracks without a folder and no folders: no placeholder either', async () => {
    const a = await loadedApp();
    await a.library.importFiles([src('a.mp3')]);
    expect(kinds(libraryRows(a.library, new Set()))).toEqual(['library', 'track', 'playlists']);
  });

  it('folders but no track outside them: the placeholder takes dropped tracks without a folder', async () => {
    const a = await loadedApp();
    a.library.createFolder('F');
    const rows = libraryRows(a.library, new Set());
    expect(kinds(rows)).toEqual([
      'library',
      'noFolder',
      'placeholder:noTracksWithoutFolder',
      'folder',
      'placeholder:emptyFolder',
      'playlists',
    ]);
    expect(rows[2]).toEqual({
      kind: 'placeholder',
      text: 'noTracksWithoutFolder',
      into: { folderId: null },
      target: { kind: 'folder', folderId: null },
    });
  });

  it('#114 a closed playlist shows no entries, an open one each', async () => {
    const a = await loadedApp();
    await a.library.importFiles([src('a.mp3')]);
    const p = a.library.createPlaylist('P');
    a.library.addToPlaylist(
      p.id,
      a.library.tracks.map((t) => t.id),
    );
    expect(kinds(libraryRows(a.library, new Set()))).toEqual(['library', 'track', 'playlists', 'playlist']);
    expect(kinds(libraryRows(a.library, new Set([p.id])))).toEqual([
      'library',
      'track',
      'playlists',
      'playlist',
      'entry',
    ]);
  });
});

describe('#175 the loop strip of a row', () => {
  const track = (duration: number, loopEnabled: boolean, loopStart: number, loopEnd: number): Track =>
    ({ duration, settings: { loopEnabled, loopStart, loopEnd } }) as unknown as Track;

  it('shows an active loop as shares of the length', () => {
    expect(loopShare(track(100, true, 25, 50))).toEqual([0.25, 0.5]);
  });

  it('nothing without an active loop, without a length or with an empty loop', () => {
    expect(loopShare(track(100, false, 25, 50))).toBeNull();
    expect(loopShare(track(0, true, 0, 0))).toBeNull();
    expect(loopShare(track(0, true, 25, 50))).toBeNull();
    expect(loopShare(track(100, true, 50, 50))).toBeNull();
    expect(loopShare(track(100, true, 60, 50))).toBeNull();
  });
});

describe('#175 the placeholder without a folder', () => {
  it('is not shown when tracks lie outside the folders', async () => {
    const a = await loadedApp();
    await a.library.importFiles([src('a.mp3')]);
    a.library.createFolder('F');
    expect(kinds(libraryRows(a.library, new Set()))).toEqual([
      'library',
      'noFolder',
      'track',
      'folder',
      'placeholder:emptyFolder',
      'playlists',
    ]);
  });
});
