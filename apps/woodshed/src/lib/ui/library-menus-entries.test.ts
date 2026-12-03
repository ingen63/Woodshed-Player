// #175: the entries of the library menus (library_view.dart) and what each one does: of a track, of several selected
// tracks (#122), of a folder (#146) and of a playlist (#114).
import { translator } from '@woodshed/i18n';
import type { Playlist, Track, TrackFolder } from '@woodshed/storage';
import { describe, expect, it, vi } from 'vitest';
import { eventually, loadedApp, settle, src, type TestApp } from '../app/testing/test-app.ts';
import {
  confirmDeleteTrack,
  deleteSelected,
  editTrack,
  entryMenu,
  folderActions,
  folderMenu,
  type MenuDeps,
  playlistActions,
  playlistMenu,
  trackMenu,
  tracksMenu,
} from './library-menus.ts';
import type { MenuEntry, MenuItem } from './overlays.svelte.ts';

const en = translator('en');

interface Answers {
  name?: string | null;
  confirm?: boolean;
  edit?: { title: string; artist: string } | null;
}

/** Menu dependencies whose questions answer from `answers` and are recorded in `asked`. */
function deps(a: TestApp, answers: Answers, asked: unknown[][] = [], o: Partial<MenuDeps> = {}): MenuDeps {
  return {
    c: a.controller,
    l: en,
    touch: false,
    cacheControls: false,
    ask: {
      name: (...args) => {
        asked.push(['name', ...args]);
        return Promise.resolve(answers.name ?? null);
      },
      confirm: (...args) => {
        asked.push(['confirm', ...args]);
        return Promise.resolve(answers.confirm ?? false);
      },
      editTrack: (t) => {
        asked.push(['editTrack', t.id]);
        return Promise.resolve(answers.edit ?? null);
      },
      trim: () => Promise.resolve(true),
      export: { progress: () => () => undefined, result: () => Promise.resolve(true) },
    },
    ...o,
  };
}

async function withTracks(...names: string[]): Promise<TestApp> {
  const a = await loadedApp();
  const f = a.controller.importFiles(names.map((n) => src(n)));
  await eventually(() => {
    a.finishLoads(10);
    return a.player.hasTrack;
  }, 'loaded');
  await f;
  return a;
}

const byTitle = (a: TestApp, title: string): Track => a.library.tracks.find((t) => t.title === title) as Track;

/** An entry without its action, the children likewise. */
type Shape = 'divider' | (Omit<MenuItem, 'onSelect' | 'children'> & { children?: Shape[] });
function shape(entries: readonly MenuEntry[]): Shape[] {
  return entries.map((e) => {
    if (e === 'divider') return e;
    const rest: Record<string, unknown> = { ...e };
    delete rest['onSelect'];
    delete rest['children'];
    return (e.children === undefined ? rest : { ...rest, children: shape(e.children) }) as Shape;
  });
}

/** The entry with this ID or label. */
function entry(entries: readonly MenuEntry[], key: string): MenuItem {
  const e = entries.find((x) => x !== 'divider' && (x.id === key || x.label === key));
  if (e === undefined || e === 'divider') throw new Error(`no entry ${key}`);
  return e;
}

function select(entries: readonly MenuEntry[], key: string): void {
  const s = entry(entries, key).onSelect;
  if (s === undefined) throw new Error(`entry ${key} has no action`);
  s();
}

const folder = (a: TestApp, name: string): TrackFolder => a.library.folders.find((f) => f.name === name) as TrackFolder;
const playlist = (a: TestApp, name: string): Playlist => a.library.playlists.find((p) => p.name === name) as Playlist;

describe('#175 «Move to folder»', () => {
  it('lists no folder, every folder indented by depth, a divider and «New folder …»; the common folder is off', async () => {
    const a = await withTracks('a.mp3', 'b.mp3');
    const top = a.library.createFolder('Top');
    const sub = a.library.createFolder('Sub', { parentId: top.id });
    const ta = byTitle(a, 'a');
    const tb = byTitle(a, 'b');
    const d = deps(a, {});
    expect(shape([folderMenu(d, [ta.id])])).toEqual([
      {
        id: 'moveToFolder',
        label: en.t('moveToFolder'),
        icon: 'folder',
        children: [
          { id: 'moveToNoFolder', label: en.t('noFolder'), disabled: true },
          { id: 'moveTo:Top', label: 'Top', disabled: false },
          { id: 'moveTo:Sub', label: '\u2003Sub', disabled: false },
          'divider',
          { label: en.t('newFolderEllipsis') },
        ],
      },
    ]);
    a.library.moveTracks(new Set([ta.id]), sub.id);
    const one = shape((folderMenu(d, [ta.id]) as MenuItem).children ?? []);
    expect(one.slice(0, 3)).toEqual([
      { id: 'moveToNoFolder', label: en.t('noFolder'), disabled: false },
      { id: 'moveTo:Top', label: 'Top', disabled: false },
      { id: 'moveTo:Sub', label: '\u2003Sub', disabled: true },
    ]);
    // tracks in different folders: none is off
    const both = shape((folderMenu(d, [ta.id, tb.id]) as MenuItem).children ?? []);
    expect(both.slice(0, 3).map((e) => (e === 'divider' ? e : e.disabled))).toEqual([false, false, false]);
  });

  it('moves the tracks to a folder, out of every folder and into a new one', async () => {
    const a = await withTracks('a.mp3', 'b.mp3');
    const top = a.library.createFolder('Top');
    const ids = [byTitle(a, 'a').id, byTitle(a, 'b').id];
    const asked: unknown[][] = [];
    const children = (answers: Answers): readonly MenuEntry[] =>
      (folderMenu(deps(a, answers, asked), ids) as MenuItem).children ?? [];
    select(children({}), 'moveTo:Top');
    expect(ids.map((id) => a.library.track(id)?.folderId)).toEqual([top.id, top.id]);
    select(children({}), 'moveToNoFolder');
    expect(ids.map((id) => a.library.track(id)?.folderId)).toEqual([null, null]);
    // «New folder …» cancelled: nothing changes
    select(children({ name: null }), en.t('newFolderEllipsis'));
    await settle();
    expect(a.library.folders.map((f) => f.name)).toEqual(['Top']);
    const create = vi.spyOn(a.library, 'createFolder');
    select(children({ name: 'New' }), en.t('newFolderEllipsis'));
    await settle();
    expect(asked).toEqual([
      ['name', en.t('newFolder')],
      ['name', en.t('newFolder')],
    ]);
    expect(create).toHaveBeenCalledWith('New', { fallback: en.t('newFolder') });
    const made = folder(a, 'New');
    expect(ids.map((id) => a.library.track(id)?.folderId)).toEqual([made.id, made.id]);
  });
});

describe('#175 «Add to playlist»', () => {
  it('without playlists only «New playlist …»; with them each by name, sorted, and a divider', async () => {
    const a = await withTracks('a.mp3');
    const d = deps(a, {});
    const t = byTitle(a, 'a');
    expect(shape([playlistMenu(d, [t.id])])).toEqual([
      {
        id: 'addToPlaylist',
        label: en.t('addToPlaylist'),
        icon: 'musicNoteList',
        children: [{ id: 'addToNewPlaylist', label: en.t('newPlaylistEllipsis') }],
      },
    ]);
    a.library.createPlaylist('B');
    a.library.createPlaylist('A');
    expect(shape((playlistMenu(d, [t.id]) as MenuItem).children ?? [])).toEqual([
      { id: 'addTo:A', label: 'A' },
      { id: 'addTo:B', label: 'B' },
      'divider',
      { id: 'addToNewPlaylist', label: en.t('newPlaylistEllipsis') },
    ]);
  });

  it('adds the tracks to a playlist or to a new one; a cancelled name adds nothing', async () => {
    const a = await withTracks('a.mp3', 'b.mp3');
    const ids = [byTitle(a, 'a').id, byTitle(a, 'b').id];
    a.library.createPlaylist('P');
    const asked: unknown[][] = [];
    const children = (answers: Answers): readonly MenuEntry[] =>
      (playlistMenu(deps(a, answers, asked), ids) as MenuItem).children ?? [];
    select(children({}), 'addTo:P');
    expect(playlist(a, 'P').entries).toEqual(ids);
    select(children({ name: null }), 'addToNewPlaylist');
    await settle();
    expect(a.library.playlists.map((p) => p.name)).toEqual(['P']);
    const create = vi.spyOn(a.library, 'createPlaylist');
    select(children({ name: 'Q' }), 'addToNewPlaylist');
    await settle();
    expect(asked).toEqual([
      ['name', en.t('newPlaylist')],
      ['name', en.t('newPlaylist')],
    ]);
    expect(create).toHaveBeenCalledWith('Q', { fallback: en.t('newPlaylist') });
    expect(playlist(a, 'Q').entries).toEqual(ids);
  });
});

describe('#175 the menu of a track', () => {
  it('has its entries in order; «Select» only on touch outside the selection, «Keep offline» only with a cache', async () => {
    const a = await withTracks('a.mp3');
    const t = byTitle(a, 'a');
    const start = (): void => undefined;
    const ids = (d: MenuDeps, selecting: boolean): (string | undefined)[] =>
      trackMenu(d, t, { selecting, startSelection: start }).map((e) => (e === 'divider' ? e : e.id));
    const plain = ['editTrack', 'trimTrack', 'moveToFolder', 'addToPlaylist', 'dontUpload', 'deleteTrack'];
    expect(ids(deps(a, {}), false)).toEqual(plain);
    expect(ids(deps(a, {}, [], { touch: true }), true)).toEqual(plain);
    expect(ids(deps(a, {}, [], { touch: true }), false)).toEqual(['selectTracks', ...plain]);
    expect(ids(deps(a, {}, [], { cacheControls: true }), false)).toEqual([
      ...plain.slice(0, 5),
      'keepOffline',
      'deleteTrack',
    ]);
    const menu = trackMenu(deps(a, {}, [], { touch: true, cacheControls: true }), t, {
      selecting: false,
      startSelection: start,
    });
    expect(shape(menu.filter((e) => e === 'divider' || (e.id !== 'moveToFolder' && e.id !== 'addToPlaylist')))).toEqual(
      [
        { id: 'selectTracks', label: en.t('selectTracks'), icon: 'checkCircle' },
        { id: 'editTrack', label: en.t('editTrackEllipsis'), icon: 'pencil' },
        { id: 'trimTrack', label: en.t('trimTrackEllipsis'), icon: 'scissors', disabled: false },
        { id: 'dontUpload', label: en.t('dontUpload'), checked: false },
        { id: 'keepOffline', label: en.t('keepOffline'), checked: false },
        { id: 'deleteTrack', label: en.t('delete'), icon: 'trash' },
      ],
    );
    expect(entry(menu, 'selectTracks').onSelect).toBe(start);
  });

  it("«Don't upload» and «Keep offline» switch the track", async () => {
    const a = await withTracks('a.mp3');
    const menu = (): readonly MenuEntry[] =>
      trackMenu(deps(a, {}, [], { cacheControls: true }), byTitle(a, 'a'), {
        selecting: false,
        startSelection: () => undefined,
      });
    const id = byTitle(a, 'a').id;
    select(menu(), 'dontUpload');
    expect(byTitle(a, 'a').noUpload).toBe(true);
    expect(entry(menu(), 'dontUpload').checked).toBe(true);
    select(menu(), 'dontUpload');
    expect(byTitle(a, 'a').noUpload).toBe(false);
    select(menu(), 'keepOffline');
    await settle();
    expect(a.library.keptOffline(id)).toBe(true);
    expect(entry(menu(), 'keepOffline').checked).toBe(true);
    select(menu(), 'keepOffline');
    await settle();
    expect(a.library.keptOffline(id)).toBe(false);
  });

  it('«Edit …» changes title and artist only when the dialog is confirmed', async () => {
    const a = await withTracks('a.mp3');
    const t = byTitle(a, 'a');
    const asked: unknown[][] = [];
    await editTrack(deps(a, { edit: null }, asked), t);
    expect(byTitle(a, 'a').artist).toBe(t.artist);
    const edit = vi.spyOn(a.library, 'editMetadata');
    await editTrack(deps(a, { edit: { title: 'New', artist: 'Someone' } }, asked), t);
    expect(edit).toHaveBeenCalledWith(t.id, { title: 'New', artist: 'Someone' });
    expect(a.library.track(t.id)?.title).toBe('New');
    expect(asked).toEqual([
      ['editTrack', t.id],
      ['editTrack', t.id],
    ]);
    // through the menu as well
    select(
      trackMenu(deps(a, { edit: null }, asked), t, { selecting: false, startSelection: () => undefined }),
      'editTrack',
    );
    await settle();
    expect(asked).toHaveLength(3);
  });

  it('«Delete» asks by name and deletes only on yes', async () => {
    const a = await withTracks('a.mp3', 'b.mp3');
    const t = byTitle(a, 'a');
    const asked: unknown[][] = [];
    await confirmDeleteTrack(deps(a, { confirm: false }, asked), t);
    expect(a.library.track(t.id)).not.toBeNull();
    const del = vi.spyOn(a.controller, 'deleteTracks');
    select(
      trackMenu(deps(a, { confirm: true }, asked), t, { selecting: false, startSelection: () => undefined }),
      'deleteTrack',
    );
    await settle();
    const question = ['confirm', en.t('deleteNamedTitle', { name: 'a' }), en.t('deleteTrackText'), en.t('delete')];
    expect(asked).toEqual([question, question]);
    expect(del).toHaveBeenCalledWith(new Set([t.id]));
    expect(a.library.track(t.id)).toBeNull();
    expect(byTitle(a, 'b')).toBeDefined();
  });
});

describe('#122 the menu of several tracks', () => {
  it('has «Add to playlist», «Move to folder» and «Delete»', async () => {
    const a = await withTracks('a.mp3', 'b.mp3');
    const ids = [byTitle(a, 'a').id, byTitle(a, 'b').id];
    const menu = tracksMenu(deps(a, {}), ids, () => undefined);
    expect(menu.map((e) => (e === 'divider' ? e : e.id))).toEqual(['addToPlaylist', 'moveToFolder', 'deleteSelected']);
    expect(shape([entry(menu, 'deleteSelected')])).toEqual([
      { id: 'deleteSelected', label: en.t('delete'), icon: 'trash' },
    ]);
  });

  it('#122/AK5 «Delete» asks once with the count and ends the selection only after deleting', async () => {
    const a = await withTracks('a.mp3', 'b.mp3', 'c.mp3');
    const ids = [byTitle(a, 'a').id, byTitle(a, 'b').id];
    const asked: unknown[][] = [];
    let done = 0;
    select(
      tracksMenu(deps(a, { confirm: false }, asked), ids, () => done++),
      'deleteSelected',
    );
    await settle();
    expect(done).toBe(0);
    expect(a.library.tracks).toHaveLength(3);
    expect(await deleteSelected(deps(a, { confirm: false }, asked), ids)).toBe(false);
    const del = vi.spyOn(a.controller, 'deleteTracks');
    select(
      tracksMenu(deps(a, { confirm: true }, asked), ids, () => done++),
      'deleteSelected',
    );
    await settle();
    expect(done).toBe(1);
    expect(del).toHaveBeenCalledWith(new Set(ids));
    expect(a.library.tracks.map((t) => t.title)).toEqual(['c']);
    const question = ['confirm', en.t('deleteTracksTitle', { count: 2 }), en.t('deleteTracksText'), en.t('delete')];
    expect(asked).toEqual([question, question, question]);
    expect(await deleteSelected(deps(a, { confirm: true }, asked), [byTitle(a, 'c').id])).toBe(true);
  });
});

describe('#146 the menu of a folder', () => {
  it('has its entries', async () => {
    const a = await withTracks('a.mp3');
    const f = a.library.createFolder('F');
    expect(shape(folderActions(deps(a, {}), f))).toEqual([
      { label: en.t('addMp3Ellipsis'), icon: 'add' },
      { id: 'newSubfolder:F', label: en.t('newSubfolderEllipsis'), icon: 'folder' },
      { label: en.t('renameEllipsis'), icon: 'pencil' },
      { id: 'syncFolder:F', label: en.t('syncFolder'), checked: f.sync },
      { id: 'deleteFolder:F', label: en.t('deleteFolder'), icon: 'trash' },
    ]);
  });

  it('«Add MP3 …» imports into the folder', async () => {
    const a = await withTracks('a.mp3');
    const f = a.library.createFolder('F');
    a.files.nextPick = [src('n.mp3')];
    const pick = vi.spyOn(a.controller, 'pickAndImport');
    select(folderActions(deps(a, {}), f), en.t('addMp3Ellipsis'));
    expect(pick).toHaveBeenCalledWith({ folderId: f.id });
    await eventually(() => a.library.tracks.length === 2, 'imported');
    expect(byTitle(a, 'n').folderId).toBe(f.id);
  });

  it('«New subfolder …» creates one in the folder and opens it; cancelled, nothing', async () => {
    const a = await withTracks('a.mp3');
    const f = a.library.createFolder('F');
    await a.library.setFolderClosed(f.id, true);
    const asked: unknown[][] = [];
    select(folderActions(deps(a, { name: null }, asked), f), 'newSubfolder:F');
    await settle();
    expect(a.library.folders).toHaveLength(1);
    expect(a.library.folderClosed(f.id)).toBe(true);
    const create = vi.spyOn(a.library, 'createFolder');
    select(folderActions(deps(a, { name: 'S' }, asked), f), 'newSubfolder:F');
    await settle();
    expect(asked).toEqual([
      ['name', en.t('newSubfolder')],
      ['name', en.t('newSubfolder')],
    ]);
    expect(create).toHaveBeenCalledWith('S', { fallback: en.t('newFolder'), parentId: f.id });
    expect(folder(a, 'S').parentId).toBe(f.id);
    expect(a.library.folderClosed(f.id)).toBe(false);
  });

  it('«Rename …» asks with the old name and renames only on an answer', async () => {
    const a = await withTracks('a.mp3');
    const f = a.library.createFolder('F');
    const asked: unknown[][] = [];
    select(folderActions(deps(a, { name: null }, asked), f), en.t('renameEllipsis'));
    await settle();
    expect(a.library.folders.map((x) => x.name)).toEqual(['F']);
    select(folderActions(deps(a, { name: 'G' }, asked), f), en.t('renameEllipsis'));
    await settle();
    expect(asked).toEqual([
      ['name', en.t('renameFolder'), 'F'],
      ['name', en.t('renameFolder'), 'F'],
    ]);
    expect(a.library.folders.map((x) => x.name)).toEqual(['G']);
  });

  it('«Sync this folder» switches it', async () => {
    const a = await withTracks('a.mp3');
    const f = a.library.createFolder('F');
    const before = f.sync;
    select(folderActions(deps(a, {}), f), 'syncFolder:F');
    expect(folder(a, 'F').sync).toBe(!before);
    expect(entry(folderActions(deps(a, {}), folder(a, 'F')), 'syncFolder:F').checked).toBe(!before);
    select(folderActions(deps(a, {}), folder(a, 'F')), 'syncFolder:F');
    expect(folder(a, 'F').sync).toBe(before);
  });

  it('#146/AK5 «Delete folder» names subfolders and tracks when there are subfolders and deletes only on yes', async () => {
    const a = await withTracks('a.mp3', 'b.mp3');
    const f = a.library.createFolder('F');
    const asked: unknown[][] = [];
    select(folderActions(deps(a, { confirm: false }, asked), f), 'deleteFolder:F');
    await settle();
    expect(a.library.folders).toHaveLength(1);
    const s = a.library.createFolder('S', { parentId: f.id });
    a.library.moveTracks(new Set([byTitle(a, 'a').id]), f.id);
    a.library.moveTracks(new Set([byTitle(a, 'b').id]), s.id);
    select(folderActions(deps(a, { confirm: true }, asked), f), 'deleteFolder:F');
    await settle();
    const title = en.t('deleteNamedTitle', { name: 'F' });
    expect(asked).toEqual([
      ['confirm', title, en.t('deleteFolderText'), en.t('deleteFolder')],
      ['confirm', title, en.t('deleteFolderTreeText', { folders: 2, tracks: 2 }), en.t('deleteFolder')],
    ]);
    expect(a.library.folders).toHaveLength(0);
    expect(a.library.tracks).toHaveLength(2);
  });
});

describe('#114 the menu of a playlist', () => {
  it('has its entries; «Play» is off without tracks; the sort options cover every key both ways', async () => {
    const a = await withTracks('a.mp3');
    const p = a.library.createPlaylist('P');
    const sorts = ['title', 'artist', 'duration', 'dateAdded'].flatMap((key) =>
      [false, true].map((descending) => ({
        id: `sortBy:${key}:${descending ? 'desc' : 'asc'}`,
        label: en.t('sortPlaylistOption', { key, direction: descending ? 'descending' : 'ascending' }),
      })),
    );
    expect(shape(playlistActions(deps(a, {}), p, 0, () => undefined))).toEqual([
      { label: en.t('playPlaylist'), icon: 'play', disabled: true },
      { label: en.t('renameEllipsis'), icon: 'pencil' },
      { id: 'sortPlaylist:P', label: en.t('sortPlaylistBy'), icon: 'sort', children: sorts },
      { id: 'shareAll:P', label: en.t('playlistOnAllDevices'), checked: p.shared },
      { id: 'shareLocal:P', label: en.t('playlistOnThisDevice'), checked: !p.shared },
      { id: 'deletePlaylist:P', label: en.t('deletePlaylist'), icon: 'trash' },
    ]);
    expect(
      entry(
        playlistActions(deps(a, {}), p, 1, () => undefined),
        en.t('playPlaylist'),
      ).disabled,
    ).toBe(false);
  });

  it('«Play» plays the playlist; «Rename …» renames only on an answer', async () => {
    const a = await withTracks('a.mp3');
    const p = a.library.createPlaylist('P');
    const play = vi.spyOn(a.controller, 'playPlaylist').mockResolvedValue(true);
    select(
      playlistActions(deps(a, {}), p, 1, () => undefined),
      en.t('playPlaylist'),
    );
    expect(play).toHaveBeenCalledWith(p.id);
    const asked: unknown[][] = [];
    select(
      playlistActions(deps(a, { name: null }, asked), p, 1, () => undefined),
      en.t('renameEllipsis'),
    );
    await settle();
    expect(playlist(a, 'P')).toBeDefined();
    select(
      playlistActions(deps(a, { name: 'Q' }, asked), p, 1, () => undefined),
      en.t('renameEllipsis'),
    );
    await settle();
    expect(asked).toEqual([
      ['name', en.t('renamePlaylist'), 'P'],
      ['name', en.t('renamePlaylist'), 'P'],
    ]);
    expect(a.library.playlists.map((x) => x.name)).toEqual(['Q']);
  });

  it('sorts by the chosen key and direction', async () => {
    const a = await withTracks('a.mp3');
    const p = a.library.createPlaylist('P');
    const sort = vi.spyOn(a.controller, 'sortPlaylist').mockImplementation(() => undefined);
    const children =
      entry(
        playlistActions(deps(a, {}), p, 1, () => undefined),
        'sortPlaylist:P',
      ).children ?? [];
    select(children, 'sortBy:artist:asc');
    select(children, 'sortBy:duration:desc');
    expect(sort.mock.calls).toEqual([
      [p.id, 'artist', { descending: false }],
      [p.id, 'duration', { descending: true }],
    ]);
  });

  it('moves the playlist between all devices and this device and reports the new ID', async () => {
    const a = await withTracks('a.mp3');
    const p = a.library.createPlaylist('P');
    const share = vi.spyOn(a.controller, 'setPlaylistShared').mockImplementation((_, on) => (on ? 'all' : 'local'));
    const moved: string[] = [];
    const menu = playlistActions(deps(a, {}), p, 1, (id) => moved.push(id));
    select(menu, 'shareAll:P');
    select(menu, 'shareLocal:P');
    expect(share.mock.calls).toEqual([
      [p.id, true],
      [p.id, false],
    ]);
    expect(moved).toEqual(['all', 'local']);
  });

  it('«Delete playlist» asks by name and deletes only on yes', async () => {
    const a = await withTracks('a.mp3');
    const p = a.library.createPlaylist('P');
    const asked: unknown[][] = [];
    select(
      playlistActions(deps(a, { confirm: false }, asked), p, 1, () => undefined),
      'deletePlaylist:P',
    );
    await settle();
    expect(a.library.playlists).toHaveLength(1);
    select(
      playlistActions(deps(a, { confirm: true }, asked), p, 1, () => undefined),
      'deletePlaylist:P',
    );
    await settle();
    const question = [
      'confirm',
      en.t('deleteNamedTitle', { name: 'P' }),
      en.t('deletePlaylistText'),
      en.t('deletePlaylist'),
    ];
    expect(asked).toEqual([question, question]);
    expect(a.library.playlists).toHaveLength(0);
  });
});

describe('#114 #116 #141 more entries', () => {
  it('the menu of a playlist entry removes it, edits and trims the track', async () => {
    const a = await withTracks('a.mp3', 'b.mp3');
    const t = byTitle(a, 'b');
    const p = a.library.createPlaylist('P');
    a.library.addToPlaylist(p.id, [byTitle(a, 'a').id, t.id]);
    const asked: unknown[][] = [];
    const menu = entryMenu(deps(a, {}, asked), playlist(a, 'P'), 1, t);
    expect(shape(menu)).toEqual([
      { id: 'removeFromPlaylist', label: en.t('removeFromPlaylist'), icon: 'close' },
      { id: 'editTrack', label: en.t('editTrackEllipsis'), icon: 'pencil' },
      { id: 'trimTrack', label: en.t('trimTrackEllipsis'), icon: 'scissors', disabled: false },
    ]);
    select(menu, 'editTrack');
    await settle();
    expect(asked).toEqual([['editTrack', t.id]]);
    select(menu, 'removeFromPlaylist');
    expect(playlist(a, 'P').entries).toEqual([byTitle(a, 'a').id]);
  });

  it('«Trim …» of the track menu opens the trim view', async () => {
    const a = await withTracks('a.mp3');
    const t = byTitle(a, 'a');
    const trimmed: string[] = [];
    const d = deps(a, {});
    const menu = trackMenu({ ...d, ask: { ...d.ask, trim: (id) => Promise.resolve(trimmed.push(id)) } }, t, {
      selecting: false,
      startSelection: () => undefined,
    });
    select(menu, 'trimTrack');
    await eventually(() => {
      a.finishLoads(10);
      return trimmed.length > 0;
    }, 'trim view');
    expect(trimmed).toEqual([t.id]);
  });

  it('the submenus and the export of the track menu act on that track', async () => {
    const titles: string[][] = [];
    const exporter = {
      run: (tracks: readonly Track[]) => {
        titles.push(tracks.map((x) => x.title));
        return Promise.resolve({ exported: [], failures: [], cancelled: false });
      },
    };
    const a = await loadedApp({ exporter });
    const f = a.controller.importFiles([src('a.mp3'), src('b.mp3')]);
    await eventually(() => {
      a.finishLoads(10);
      return a.player.hasTrack;
    }, 'loaded');
    await f;
    a.files.nextFolder = '/out';
    const t = byTitle(a, 'b');
    const folder = a.library.createFolder('F');
    a.library.createPlaylist('P');
    const menu = (): readonly MenuEntry[] =>
      trackMenu(deps(a, {}), t, { selecting: false, startSelection: () => undefined });
    select(entry(menu(), 'moveToFolder').children ?? [], 'moveTo:F');
    expect(byTitle(a, 'b').folderId).toBe(folder.id);
    expect(byTitle(a, 'a').folderId).toBeNull();
    select(entry(menu(), 'addToPlaylist').children ?? [], 'addTo:P');
    expect(playlist(a, 'P').entries).toEqual([t.id]);
    select(menu(), 'exportTracks');
    await eventually(() => titles.length > 0, 'exported');
    expect(titles).toEqual([['b']]);
  });
});
