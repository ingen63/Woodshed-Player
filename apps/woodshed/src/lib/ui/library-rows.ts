// #175: the rows of the library as the list shows them (library_view.dart): the section «Library» with the tracks
// without a folder and the folder tree, then the playlists; or the search results. Also the order of the tracks for
// ⇧-click and the selection (#122).
import type { FileDropTarget } from '@woodshed/platform';
import type { Library, Playlist, Track, TrackFolder } from '@woodshed/storage';

export type LibraryRow =
  | { readonly kind: 'library'; readonly open: boolean; readonly count: number }
  | { readonly kind: 'noFolder' }
  | { readonly kind: 'track'; readonly track: Track; readonly depth: number; readonly target: FileDropTarget | null }
  | { readonly kind: 'folder'; readonly folder: TrackFolder; readonly depth: number; readonly open: boolean }
  | {
      readonly kind: 'placeholder';
      readonly text: 'noTracksWithoutFolder' | 'emptyFolder' | 'emptyPlaylist';
      /** Where tracks dropped on it go. */
      readonly into: { readonly folderId: string | null } | { readonly playlistId: string };
      readonly target: FileDropTarget;
    }
  | { readonly kind: 'playlists' }
  | {
      readonly kind: 'playlist';
      readonly playlist: Playlist;
      readonly open: boolean;
      readonly tracks: readonly Track[];
    }
  | { readonly kind: 'entry'; readonly playlist: Playlist; readonly index: number; readonly track: Track };

/** #115/AK11: tracks whose title or artist contain `query` (any case), in the order of the library. */
export function searchTracks(lib: Library, query: string): Track[] {
  const q = query.toLowerCase();
  return lib.sortedTracks.filter(
    (t) => t.title.toLowerCase().includes(q) || (t.artist?.toLowerCase().includes(q) ?? false),
  );
}

/** #146/AK2: the contents of folder `id` show: it and every folder above it are open (null: no folder). */
export function folderShownOpen(lib: Library, id: string | null): boolean {
  const seen = new Set<string>();
  // Stryker disable next-line LogicalOperator,ConditionalExpression,OptionalChaining: the library keeps no cycle and no
  // folder ID of a missing folder (canMoveFolder, deleteFolder); `seen` and `?.` only guard against a damaged file
  for (let f = id; f !== null && !seen.has(f); f = lib.folder(f)?.parentId ?? null) {
    // Stryker disable next-line CallExpression: see above, only a cycle would need it
    seen.add(f);
    if (lib.folderClosed(f)) return false;
  }
  return true;
}

const folderTarget = (folderId: string | null): FileDropTarget => ({ kind: 'folder', folderId });

/** The rows of the list without a search (`openPlaylists`: playlists shown open, #114). */
export function libraryRows(lib: Library, openPlaylists: ReadonlySet<string>): LibraryRow[] {
  const rows: LibraryRow[] = [{ kind: 'library', open: lib.libraryOpen, count: lib.tracks.length }];
  if (lib.libraryOpen) {
    const folders = lib.sortedFolders;
    const loose = lib.sortedTracksIn(null);
    if (folders.length > 0) rows.push({ kind: 'noFolder' });
    for (const t of loose) rows.push({ kind: 'track', track: t, depth: 0, target: folderTarget(null) });
    if (loose.length === 0 && folders.length > 0) {
      rows.push({
        kind: 'placeholder',
        text: 'noTracksWithoutFolder',
        into: { folderId: null },
        target: folderTarget(null),
      });
    }
    for (const { folder: f, depth } of lib.folderTree) {
      if (!folderShownOpen(lib, f.parentId)) continue;
      const open = !lib.folderClosed(f.id);
      rows.push({ kind: 'folder', folder: f, depth, open });
      if (!open) continue;
      const tracks = lib.sortedTracksIn(f.id);
      for (const t of tracks) rows.push({ kind: 'track', track: t, depth: depth + 1, target: folderTarget(f.id) });
      if (tracks.length === 0 && !lib.folders.some((s) => s.parentId === f.id)) {
        rows.push({ kind: 'placeholder', text: 'emptyFolder', into: { folderId: f.id }, target: folderTarget(f.id) });
      }
    }
  }
  rows.push({ kind: 'playlists' });
  for (const p of lib.sortedPlaylists) {
    const open = openPlaylists.has(p.id);
    const tracks = lib.playlistTracks(p.id);
    rows.push({ kind: 'playlist', playlist: p, open, tracks });
    if (!open) continue;
    tracks.forEach((track, index) => rows.push({ kind: 'entry', playlist: p, index, track }));
    if (tracks.length === 0) {
      rows.push({
        kind: 'placeholder',
        text: 'emptyPlaylist',
        into: { playlistId: p.id },
        target: { kind: 'playlist', playlistId: p.id, at: null },
      });
    }
  }
  return rows;
}

/** #122: the track rows shown (for ⇧-click) and all tracks in the order of the list, the hidden ones after them
 *  (AK3). */
export function trackOrder(lib: Library, query: string): { shown: string[]; order: string[] } {
  const listed = lib.listedTracks;
  const shown =
    query !== ''
      ? searchTracks(lib, query).map((t) => t.id)
      : lib.libraryOpen
        ? listed.filter((t) => folderShownOpen(lib, t.folderId)).map((t) => t.id)
        : [];
  const s = new Set(shown);
  return { shown, order: [...shown, ...listed.filter((t) => !s.has(t.id)).map((t) => t.id)] };
}

/** The loop of a track as shares of its length for the strip of its row; null without an active loop. */
export function loopShare(t: Track): [number, number] | null {
  const s = t.settings;
  return s.loopEnabled && t.duration > 0 && s.loopEnd > s.loopStart
    ? [s.loopStart / t.duration, s.loopEnd / t.duration]
    : null;
}
