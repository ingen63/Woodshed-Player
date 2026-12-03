// #175: the menus of the library (library_view.dart): of a track, of several selected tracks (#122), of a folder
// (#146) and of a playlist (#114), as entries for the menu of Overlays. Questions (names, confirmations) go through
// `ask`.
import type { Translator } from '@woodshed/i18n';
import { Library, type Playlist, type PlaylistSortKey, type Track, type TrackFolder } from '@woodshed/storage';
import type { AppController } from '../app/app-controller.ts';
import { type ExportDialogs, exportMenuItem } from './export-flow.ts';

/** The export item as a list: empty where the export is not offered. */
function exportItems(d: MenuDeps, ids: readonly string[]): MenuEntry[] {
  const item = exportMenuItem(d.c, d.l, d.ask.export, ids);
  return item === null ? [] : [item];
}
import type { MenuEntry } from './overlays.svelte.ts';

export interface Ask {
  name(title: string, initial?: string): Promise<string | null>;
  confirm(title: string, text: string, action: string): Promise<boolean>;
  editTrack(t: Track): Promise<{ title: string; artist: string } | null>;
  /** #116: shows the trim view of the loaded track `trackId` until it is closed. */
  trim(trackId: string): Promise<unknown>;
  /** #141: the dialogs of the export. */
  readonly export: ExportDialogs;
}

export interface MenuDeps {
  readonly c: AppController;
  readonly l: Translator;
  readonly ask: Ask;
  /** Touch device: «Select» starts the selection mode (#122/AK2). */
  readonly touch: boolean;
  readonly cacheControls: boolean;
}

const sortKeys: readonly PlaylistSortKey[] = ['title', 'artist', 'duration', 'dateAdded'];

/** «Move to folder»: without a folder, every folder (indented), a new one; the folder all of them are in is off. */
export function folderMenu(d: MenuDeps, ids: readonly string[]): MenuEntry {
  const { c, l } = d;
  const lib = c.library;
  // Stryker disable next-line OptionalChaining: the menus are opened on tracks of the library
  const folders = new Set(ids.map((id) => lib.track(id)?.folderId ?? null));
  const only = folders.size === 1 ? [...folders][0] : undefined;
  const move = (folderId: string | null) => lib.moveTracks(new Set(ids), folderId);
  return {
    id: 'moveToFolder',
    label: l.t('moveToFolder'),
    icon: 'folder',
    children: [
      { id: 'moveToNoFolder', label: l.t('noFolder'), disabled: only === null, onSelect: () => move(null) },
      ...lib.folderTree.map(({ folder, depth }): MenuEntry => ({
        id: `moveTo:${folder.name}`,
        label: `${' '.repeat(depth)}${folder.name}`,
        disabled: only === folder.id,
        onSelect: () => move(folder.id),
      })),
      'divider',
      {
        label: l.t('newFolderEllipsis'),
        onSelect: () =>
          void d.ask.name(l.t('newFolder')).then((name) => {
            if (name !== null) move(lib.createFolder(name, { fallback: l.t('newFolder') }).id);
          }),
      },
    ],
  };
}

/** «Add to playlist»: every playlist, a new one. */
export function playlistMenu(d: MenuDeps, ids: readonly string[]): MenuEntry {
  const { c, l } = d;
  const lib = c.library;
  return {
    id: 'addToPlaylist',
    label: l.t('addToPlaylist'),
    icon: 'musicNoteList',
    children: [
      ...lib.sortedPlaylists.map((p): MenuEntry => ({
        id: `addTo:${p.name}`,
        label: p.name,
        onSelect: () => lib.addToPlaylist(p.id, [...ids]),
      })),
      ...(lib.playlists.length > 0 ? (['divider'] as const) : []),
      {
        id: 'addToNewPlaylist',
        label: l.t('newPlaylistEllipsis'),
        onSelect: () =>
          void d.ask.name(l.t('newPlaylist')).then((name) => {
            if (name !== null)
              lib.addToPlaylist(lib.createPlaylist(name, { fallback: l.t('newPlaylist') }).id, [...ids]);
          }),
      },
    ],
  };
}

export async function editTrack(d: MenuDeps, t: Track): Promise<void> {
  const r = await d.ask.editTrack(t);
  if (r !== null) d.c.library.editMetadata(t.id, { title: r.title, artist: r.artist });
}

export async function confirmDeleteTrack(d: MenuDeps, t: Track): Promise<void> {
  const { l } = d;
  if (await d.ask.confirm(l.t('deleteNamedTitle', { name: t.title }), l.t('deleteTrackText'), l.t('delete'))) {
    d.c.deleteTracks(new Set([t.id]));
  }
}

/** #122/AK5: deletes the selected tracks after one question; true if deleted. */
export async function deleteSelected(d: MenuDeps, ids: readonly string[]): Promise<boolean> {
  const { l } = d;
  if (!(await d.ask.confirm(l.t('deleteTracksTitle', { count: ids.length }), l.t('deleteTracksText'), l.t('delete')))) {
    return false;
  }
  d.c.deleteTracks(new Set(ids));
  return true;
}

/** #116/AK1: loads `t` if needed, shows the trim view and stops listening to the range when it closes. */
export async function openTrim(d: MenuDeps, t: Track): Promise<void> {
  if (!Library.trimmable(t)) return;
  if (!(await d.c.openForTrim(t))) return;
  await d.ask.trim(t.id);
  d.c.player.stopPreview();
}

/** #116/AK1: «Trim start and end …»; off for file types that cannot be trimmed, with the reason below it (#120). */
export function trimMenuItem(d: MenuDeps, t: Track): MenuEntry {
  const can = Library.trimmable(t);
  return {
    id: 'trimTrack',
    label: d.l.t('trimTrackEllipsis'),
    icon: 'scissors',
    disabled: !can,
    ...(can ? {} : { hint: d.l.t('trimUnavailable') }),
    onSelect: () => void openTrim(d, t),
  };
}

/** The menu of one track (`startSelection`: the item «Select» of touch devices). */
export function trackMenu(d: MenuDeps, t: Track, o: { selecting: boolean; startSelection: () => void }): MenuEntry[] {
  const { c, l } = d;
  const lib = c.library;
  return [
    ...(d.touch && !o.selecting
      ? [{ id: 'selectTracks', label: l.t('selectTracks'), icon: 'checkCircle', onSelect: o.startSelection } as const]
      : []),
    { id: 'editTrack', label: l.t('editTrackEllipsis'), icon: 'pencil', onSelect: () => void editTrack(d, t) },
    trimMenuItem(d, t),
    ...exportItems(d, [t.id]),
    folderMenu(d, [t.id]),
    playlistMenu(d, [t.id]),
    {
      id: 'dontUpload',
      label: l.t('dontUpload'),
      checked: t.noUpload,
      onSelect: () => lib.setNoUpload(new Set([t.id]), !t.noUpload),
    },
    ...(d.cacheControls
      ? [
          {
            id: 'keepOffline',
            label: l.t('keepOffline'),
            checked: lib.keptOffline(t.id),
            onSelect: () => void lib.setKeepOffline(new Set([t.id]), !lib.keptOffline(t.id)),
          },
        ]
      : []),
    { id: 'deleteTrack', label: l.t('delete'), icon: 'trash', onSelect: () => void confirmDeleteTrack(d, t) },
  ];
}

/** #122: the menu of several selected tracks (`done`: after deleting them). */
export function tracksMenu(d: MenuDeps, ids: readonly string[], done: () => void): MenuEntry[] {
  return [
    playlistMenu(d, ids),
    folderMenu(d, ids),
    ...exportItems(d, ids),
    {
      id: 'deleteSelected',
      label: d.l.t('delete'),
      icon: 'trash',
      onSelect: () =>
        void deleteSelected(d, ids).then((deleted) => {
          if (deleted) done();
        }),
    },
  ];
}

/** #146: the menu of a folder. */
export function folderActions(d: MenuDeps, f: TrackFolder): MenuEntry[] {
  const { c, l } = d;
  const lib = c.library;
  return [
    { label: l.t('addMp3Ellipsis'), icon: 'add', onSelect: () => void c.pickAndImport({ folderId: f.id }) },
    {
      id: `newSubfolder:${f.name}`,
      label: l.t('newSubfolderEllipsis'),
      icon: 'folder',
      onSelect: () =>
        void d.ask.name(l.t('newSubfolder')).then((name) => {
          if (name === null) return;
          lib.createFolder(name, { fallback: l.t('newFolder'), parentId: f.id });
          void lib.setFolderClosed(f.id, false);
        }),
    },
    {
      label: l.t('renameEllipsis'),
      icon: 'pencil',
      onSelect: () =>
        void d.ask.name(l.t('renameFolder'), f.name).then((name) => {
          if (name !== null) lib.renameFolder(f.id, name);
        }),
    },
    {
      id: `syncFolder:${f.name}`,
      label: l.t('syncFolder'),
      checked: f.sync,
      onSelect: () => lib.setFolderSync(f.id, !f.sync),
    },
    {
      id: `deleteFolder:${f.name}`,
      label: l.t('deleteFolder'),
      icon: 'trash',
      onSelect: () => {
        const n = lib.folderContents(f.id);
        const text =
          n.folders === 0
            ? l.t('deleteFolderText')
            : l.t('deleteFolderTreeText', { folders: n.folders + 1, tracks: n.tracks });
        void d.ask.confirm(l.t('deleteNamedTitle', { name: f.name }), text, l.t('deleteFolder')).then((yes) => {
          if (yes) lib.deleteFolder(f.id);
        });
      },
    },
  ];
}

/** #114: the menu of a playlist (`shared`: it was moved between this device and all, under a new ID). */
export function playlistActions(d: MenuDeps, p: Playlist, count: number, shared: (next: string) => void): MenuEntry[] {
  const { c, l } = d;
  const lib = c.library;
  return [
    { label: l.t('playPlaylist'), icon: 'play', disabled: count === 0, onSelect: () => void c.playPlaylist(p.id) },
    {
      label: l.t('renameEllipsis'),
      icon: 'pencil',
      onSelect: () =>
        void d.ask.name(l.t('renamePlaylist'), p.name).then((name) => {
          if (name !== null) lib.renamePlaylist(p.id, name);
        }),
    },
    {
      id: `sortPlaylist:${p.name}`,
      label: l.t('sortPlaylistBy'),
      icon: 'sort',
      children: sortKeys.flatMap((key) =>
        [false, true].map((descending): MenuEntry => ({
          id: `sortBy:${key}:${descending ? 'desc' : 'asc'}`,
          // Stryker disable next-line StringLiteral: «ascending» is the `other` case of the message, as any other word
          label: l.t('sortPlaylistOption', { key, direction: descending ? 'descending' : 'ascending' }),
          onSelect: () => c.sortPlaylist(p.id, key, { descending }),
        })),
      ),
    },
    {
      id: `shareAll:${p.name}`,
      label: l.t('playlistOnAllDevices'),
      checked: p.shared,
      onSelect: () => shared(c.setPlaylistShared(p.id, true)),
    },
    {
      id: `shareLocal:${p.name}`,
      label: l.t('playlistOnThisDevice'),
      checked: !p.shared,
      onSelect: () => shared(c.setPlaylistShared(p.id, false)),
    },
    {
      id: `deletePlaylist:${p.name}`,
      label: l.t('deletePlaylist'),
      icon: 'trash',
      onSelect: () =>
        void d.ask
          .confirm(l.t('deleteNamedTitle', { name: p.name }), l.t('deletePlaylistText'), l.t('deletePlaylist'))
          .then((yes) => {
            if (yes) lib.deletePlaylist(p.id);
          }),
    },
  ];
}

/** #114: the menu of a playlist entry. */
export function entryMenu(d: MenuDeps, p: Playlist, index: number, t: Track): MenuEntry[] {
  return [
    {
      id: 'removeFromPlaylist',
      label: d.l.t('removeFromPlaylist'),
      icon: 'close',
      onSelect: () => d.c.library.removeFromPlaylist(p.id, index),
    },
    { id: 'editTrack', label: d.l.t('editTrackEllipsis'), icon: 'pencil', onSelect: () => void editTrack(d, t) },
    trimMenuItem(d, t),
  ];
}
