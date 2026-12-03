// #175: dragging within the library (library_view.dart, #114, #122, #146): what a row takes and what a drop does.
import { describe, expect, it } from 'vitest';
import { loadedApp, src } from '../app/testing/test-app.ts';
import {
  acceptsOnFolder,
  acceptsOnPlaceholder,
  acceptsOnPlaylist,
  acceptsOnTrack,
  type DragData,
  dropOnFolder,
  dropOnPlaceholder,
  dropOnPlaylist,
  dragging,
  dropOnTrack,
  trackIdsOf,
} from './library-drop.ts';

async function setup() {
  const app = await loadedApp();
  await app.library.importFiles(['A.mp3', 'B.mp3', 'C.mp3', 'D.mp3'].map((n) => src(n)));
  const lib = app.library;
  lib.sortOrder = 'alphabetical';
  const id = (t: string) => (lib.tracks.find((x) => x.title === t) as { id: string }).id;
  const titles = (folder: string | null) => lib.sortedTracksIn(folder).map((t) => t.title);
  const list = (p: string) => lib.playlistTracks(p).map((t) => t.title);
  return { lib, id, titles, list };
}

const tracks = (...ids: string[]): DragData => ({ kind: 'tracks', ids });

describe('#175 dragging within the library', () => {
  it('a drag carries tracks; a folder or an entry none', () => {
    expect(trackIdsOf(tracks('a', 'b'))).toEqual(['a', 'b']);
    expect(trackIdsOf({ kind: 'folder', id: 'f' })).toBeNull();
    expect(trackIdsOf({ kind: 'entry', playlistId: 'p', index: 0, trackId: 't' })).toBeNull();
  });

  it('#122/AK4 tracks onto a track: before it, in their order; never onto one of themselves', async () => {
    const { lib, id, titles } = await setup();
    expect(acceptsOnTrack(tracks(id('C'), id('D')), id('A'))).toBe(true);
    expect(acceptsOnTrack(tracks(id('C'), id('A')), id('A'))).toBe(false);
    expect(acceptsOnTrack({ kind: 'folder', id: 'x' }, id('A'))).toBe(false);
    dropOnTrack(lib, tracks(id('C'), id('D')), id('A'));
    expect(titles(null)).toEqual(['C', 'D', 'A', 'B']);
    dropOnTrack(lib, tracks(id('B')), 'gone');
    expect(titles(null)).toEqual(['C', 'D', 'A', 'B']);
  });

  it('#122/AK4 tracks onto a folder or «Without folder»', async () => {
    const { lib, id, titles } = await setup();
    const f = lib.createFolder('F');
    expect(acceptsOnFolder(lib, tracks(id('A')), f.id)).toBe(true);
    expect(acceptsOnFolder(lib, tracks(id('A')), null)).toBe(true);
    dropOnFolder(lib, tracks(id('B'), id('A')), f.id);
    expect(titles(f.id)).toEqual(['A', 'B']);
    dropOnFolder(lib, tracks(id('A')), null);
    expect(titles(null)).toEqual(['A', 'C', 'D']);
  });

  it('#146 a folder into another, not into itself, not where it is, not into one of its own', async () => {
    const { lib } = await setup();
    const a = lib.createFolder('A');
    const b = lib.createFolder('B');
    const sub = lib.createFolder('Sub', { parentId: a.id });
    const folder = (id: string): DragData => ({ kind: 'folder', id });
    expect(acceptsOnFolder(lib, folder(a.id), a.id)).toBe(false);
    expect(acceptsOnFolder(lib, folder(sub.id), a.id)).toBe(false);
    expect(acceptsOnFolder(lib, folder(a.id), sub.id)).toBe(false);
    expect(acceptsOnFolder(lib, folder(b.id), null)).toBe(false);
    expect(acceptsOnFolder(lib, folder(sub.id), null)).toBe(true);
    expect(acceptsOnFolder(lib, folder(a.id), b.id)).toBe(true);
    dropOnFolder(lib, folder(a.id), b.id);
    expect(lib.folder(a.id)?.parentId).toBe(b.id);
  });

  it('#114 onto a playlist: tracks at its end or before an entry; an entry moves within it or is copied from another', async () => {
    const { lib, id, list } = await setup();
    const p = lib.createPlaylist('P');
    const q = lib.createPlaylist('Q');
    expect(acceptsOnPlaylist(tracks(id('A')), p.id, null)).toBe(true);
    expect(acceptsOnPlaylist({ kind: 'folder', id: 'f' }, p.id, null)).toBe(false);
    dropOnPlaylist(lib, tracks(id('A'), id('B')), p.id, null);
    dropOnPlaylist(lib, tracks(id('C')), p.id, 1);
    expect(list(p.id)).toEqual(['A', 'C', 'B']);
    const entry = (playlistId: string, index: number, trackId: string): DragData => ({
      kind: 'entry',
      playlistId,
      index,
      trackId,
    });
    expect(acceptsOnPlaylist(entry(p.id, 1, id('C')), p.id, 1)).toBe(false);
    expect(acceptsOnPlaylist(entry(p.id, 1, id('C')), p.id, 0)).toBe(true);
    expect(acceptsOnPlaylist(entry(p.id, 1, id('C')), p.id, null)).toBe(true);
    expect(acceptsOnPlaylist(entry(p.id, 1, id('C')), q.id, 1)).toBe(true);
    dropOnPlaylist(lib, entry(p.id, 2, id('B')), p.id, 0);
    expect(list(p.id)).toEqual(['B', 'A', 'C']);
    dropOnPlaylist(lib, entry(p.id, 0, id('B')), p.id, null);
    expect(list(p.id)).toEqual(['A', 'C', 'B']);
    dropOnPlaylist(lib, entry(p.id, 0, id('A')), q.id, null);
    dropOnPlaylist(lib, entry(p.id, 1, id('C')), q.id, 0);
    expect(list(q.id)).toEqual(['C', 'A']);
    expect(list(p.id)).toEqual(['A', 'C', 'B']);
  });

  it('a placeholder takes tracks into its folder or playlist', async () => {
    const { lib, id, titles, list } = await setup();
    const f = lib.createFolder('F');
    const p = lib.createPlaylist('P');
    expect(acceptsOnPlaceholder(tracks(id('A')))).toBe(true);
    expect(acceptsOnPlaceholder({ kind: 'folder', id: f.id })).toBe(false);
    dropOnPlaceholder(lib, tracks(id('D'), id('C')), { folderId: f.id });
    expect(titles(f.id)).toEqual(['C', 'D']);
    dropOnPlaceholder(lib, tracks(id('D')), { folderId: null });
    expect(titles(null)).toEqual(['A', 'B', 'D']);
    dropOnPlaceholder(lib, tracks(id('B'), id('A')), { playlistId: p.id });
    expect(list(p.id)).toEqual(['B', 'A']);
  });
});

describe('#175 the drag in progress', () => {
  it('an entry goes onto no folder; the drag in progress is kept until it ends', () => {
    const entry: DragData = { kind: 'entry', playlistId: 'p', index: 0, trackId: 't' };
    expect(acceptsOnFolder({} as never, entry, null)).toBe(false);
    expect(dragging.data).toBeNull();
    dragging.start(entry);
    expect(dragging.data).toBe(entry);
    dragging.end();
    expect(dragging.data).toBeNull();
  });
});
