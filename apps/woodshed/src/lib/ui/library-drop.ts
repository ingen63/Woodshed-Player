// #175: dragging within the library (library_view.dart): tracks (one or the selected ones, #122) onto a track, a
// folder or a playlist; a folder into another (#146); a playlist entry to another place (#114). What a row takes and
// what a drop does, without the browser's drag and drop.
import type { Library } from '@woodshed/storage';

export type DragData =
  | { readonly kind: 'tracks'; readonly ids: readonly string[] }
  | { readonly kind: 'folder'; readonly id: string }
  | { readonly kind: 'entry'; readonly playlistId: string; readonly index: number; readonly trackId: string };

/** The tracks a drag carries; null for a folder. An entry carries its track. */
export function trackIdsOf(d: DragData): readonly string[] | null {
  return d.kind === 'tracks' ? d.ids : null;
}

/** A track row takes tracks other than itself and places them before it. */
export function acceptsOnTrack(d: DragData, trackId: string): boolean {
  const ids = trackIdsOf(d);
  return ids !== null && !ids.includes(trackId);
}

export function dropOnTrack(lib: Library, d: DragData, trackId: string): void {
  const t = lib.track(trackId);
  // Stryker disable next-line ArrayDeclaration: placeTracks skips IDs that are not in the library
  if (t !== null) lib.placeTracks(new Set(trackIdsOf(d) ?? []), t.folderId, { beforeId: t.id });
}

/** A folder heading (null: «Without folder») takes tracks and a folder that can move into it and is not there. */
export function acceptsOnFolder(lib: Library, d: DragData, folderId: string | null): boolean {
  if (d.kind === 'folder') {
    // Stryker disable next-line ConditionalExpression,OptionalChaining: canMoveFolder refuses a folder into itself and a
    // folder that is not there; the drag starts from a folder row, so the folder exists
    return d.id !== folderId && lib.folder(d.id)?.parentId !== folderId && lib.canMoveFolder(d.id, folderId);
  }
  return trackIdsOf(d) !== null;
}

export function dropOnFolder(lib: Library, d: DragData, folderId: string | null): void {
  if (d.kind === 'folder') lib.moveFolder(d.id, folderId);
  else {
    // Stryker disable next-line ArrayDeclaration: placeTracks skips IDs that are not in the library
    lib.placeTracks(new Set(trackIdsOf(d) ?? []), folderId);
  }
}

/** A playlist (its heading, `at` null: the end; or entry `at`) takes tracks and entries; an entry not onto itself. */
export function acceptsOnPlaylist(d: DragData, playlistId: string, at: number | null): boolean {
  // Stryker disable next-line ConditionalExpression: an index is never null, so `d.index !== at` holds for null too
  if (d.kind === 'entry') return at === null || d.playlistId !== playlistId || d.index !== at;
  return trackIdsOf(d) !== null;
}

/** Moves an entry within its playlist, adds an entry of another one or the dragged tracks at `at` (null: the end). */
export function dropOnPlaylist(lib: Library, d: DragData, playlistId: string, at: number | null): void {
  const end = at ?? lib.playlistTracks(playlistId).length;
  // Stryker disable next-line ConditionalExpression: only an entry has a playlist ID, so the second part decides alone
  if (d.kind === 'entry' && d.playlistId === playlistId) lib.movePlaylistEntry(playlistId, d.index, end);
  else if (d.kind === 'entry') lib.addToPlaylist(playlistId, [d.trackId], { at: end });
  else {
    // Stryker disable next-line ArrayDeclaration: entries are handled above; a folder is never accepted here
    lib.addToPlaylist(playlistId, [...(trackIdsOf(d) ?? [])], { at: end });
  }
}

/** A placeholder (empty folder or playlist, no tracks without a folder) takes tracks. */
export function acceptsOnPlaceholder(d: DragData): boolean {
  return trackIdsOf(d) !== null;
}

export function dropOnPlaceholder(
  lib: Library,
  d: DragData,
  into: { folderId: string | null } | { playlistId: string },
): void {
  // Stryker disable next-line ArrayDeclaration: a placeholder accepts only tracks (acceptsOnPlaceholder)
  const ids = trackIdsOf(d) ?? [];
  if ('playlistId' in into) lib.addToPlaylist(into.playlistId, [...ids]);
  else lib.placeTracks(new Set(ids), into.folderId);
}

/** The drag in progress within the window (the browser shows its data only on drop). */
let current: DragData | null = null;
export const dragging = {
  get data(): DragData | null {
    return current;
  },
  start(d: DragData): void {
    current = d;
  },
  end(): void {
    current = null;
  },
};
