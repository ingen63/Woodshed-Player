// #121: where files dragged in from outside the app (Finder, file explorer) are dropped, as app/lib/app/file_drop.dart.

/** A place in the library that takes dropped files. */
export type FileDropTarget =
  /** Into playlist `playlistId` before row `at` of its visible list; at its end if `at` is null. */
  | { readonly kind: 'playlist'; readonly playlistId: string; readonly at: number | null }
  /** Into folder `folderId`; null is «Without folder». */
  | { readonly kind: 'folder'; readonly folderId: string | null };

/** Equal targets are the same place (the highlight stays while the files move over it). */
export function sameDropTarget(a: FileDropTarget | null, b: FileDropTarget | null): boolean {
  if (a === null || b === null) return a === b;
  // a target of the other kind lacks the fields compared (undefined), so it is never equal
  const other = b as Partial<Record<'playlistId' | 'at' | 'folderId', unknown>>;
  if (a.kind === 'playlist') return a.playlistId === other.playlistId && a.at === other.at;
  return a.folderId === other.folderId;
}
