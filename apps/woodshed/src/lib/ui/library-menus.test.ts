// #116, #120 (#175): the menu item «Trim start and end …» of the library menus, as app/test/trim_view_test.dart
// checks it through the view.
import { translator } from '@woodshed/i18n';
import type { Track } from '@woodshed/storage';
import { describe, expect, it } from 'vitest';
import { eventually, loadedApp, src, type TestApp, type TestAppOptions } from '../app/testing/test-app.ts';
import { entryMenu, type MenuDeps, openTrim, trackMenu, tracksMenu, trimMenuItem } from './library-menus.ts';
import type { MenuItem } from './overlays.svelte.ts';

const en = translator('en');

async function withTracks(...names: string[]): Promise<TestApp> {
  return withOptions({}, ...names);
}

async function withOptions(o: TestAppOptions, ...names: string[]): Promise<TestApp> {
  const a = await loadedApp(o);
  const f = a.controller.importFiles(names.map((n) => src(n)));
  await eventually(() => {
    a.finishLoads(10);
    return a.player.hasTrack;
  }, 'loaded');
  await f;
  return a;
}

function deps(a: TestApp, asked: string[]): MenuDeps {
  return {
    c: a.controller,
    l: en,
    touch: false,
    cacheControls: false,
    ask: {
      name: () => Promise.resolve(null),
      confirm: () => Promise.resolve(false),
      editTrack: () => Promise.resolve(null),
      trim: (id) => {
        asked.push(`${id}:${String(a.player.trackId)}:${String(a.player.preview !== null)}`);
        a.player.previewRange(0, 1);
        return Promise.resolve(true);
      },
      export: { progress: () => () => undefined, result: () => Promise.resolve(true) },
    },
  };
}

const byTitle = (a: TestApp, title: string): Track => a.library.tracks.find((t) => t.title === title) as Track;

describe('#116 «Trim start and end …» in the library menus', () => {
  it('#116/AK1 the item opens the trim view of the track, loading it first; listening stops on close', async () => {
    const a = await withTracks('a.mp3', 'b.mp3');
    const asked: string[] = [];
    const d = deps(a, asked);
    const b = byTitle(a, 'b');
    const item = trimMenuItem(d, b) as MenuItem;
    expect(item).toMatchObject({
      id: 'trimTrack',
      label: en.t('trimTrackEllipsis'),
      icon: 'scissors',
      disabled: false,
    });
    expect(item.hint).toBeUndefined();
    const opened = openTrim(d, b);
    await eventually(() => {
      a.finishLoads(10);
      return asked.length > 0;
    }, 'trim view');
    await opened;
    expect(asked).toEqual([`${b.id}:${b.id}:false`]);
    expect(a.player.preview).toBeNull();
  });

  it('#116/AK1 #120/AK1 a file type that cannot be trimmed: the item is off with the reason, nothing opens', async () => {
    const a = await withTracks('a.ogg');
    const asked: string[] = [];
    const d = deps(a, asked);
    const t = byTitle(a, 'a');
    const item = trimMenuItem(d, t) as MenuItem;
    expect(item.disabled).toBe(true);
    expect(item.hint).toBe(en.t('trimUnavailable'));
    await openTrim(d, t);
    expect(asked).toEqual([]);
  });

  it('the item is in the menu of a track and of a playlist entry, after «Edit»', async () => {
    const a = await withTracks('a.mp3');
    const d = deps(a, []);
    const t = byTitle(a, 'a');
    const ids = (m: ReturnType<typeof trackMenu>): (string | undefined)[] =>
      m.map((e) => (e === 'divider' ? 'divider' : e.id));
    const menu = ids(trackMenu(d, t, { selecting: false, startSelection: () => undefined }));
    expect(menu.indexOf('trimTrack')).toBe(menu.indexOf('editTrack') + 1);
    a.library.createPlaylist('P');
    const p = a.library.playlists[0];
    if (p === undefined) throw new Error('no playlist');
    expect(ids(entryMenu(d, p, 0, t))).toEqual(['removeFromPlaylist', 'editTrack', 'trimTrack']);
  });

  it('#141/AK4 with an exporter «Export as MP3 …» follows «Trim» and, for several tracks, «Move to folder»', async () => {
    const exporter = { run: () => Promise.reject(new Error('not run')) };
    const a = await withOptions({ exporter }, 'a.mp3', 'b.mp3');
    const d = deps(a, []);
    const t = byTitle(a, 'a');
    const ids = (m: ReturnType<typeof trackMenu>): (string | undefined)[] =>
      m.map((e) => (e === 'divider' ? 'divider' : e.id));
    const one = ids(trackMenu(d, t, { selecting: false, startSelection: () => undefined }));
    expect(one.indexOf('exportTracks')).toBe(one.indexOf('trimTrack') + 1);
    const several = ids(tracksMenu(d, [t.id, byTitle(a, 'b').id], () => undefined));
    expect(several.slice(-2)).toEqual(['exportTracks', 'deleteSelected']);
    const none = deps(await withTracks('a.mp3'), []);
    expect(ids(tracksMenu(none, [t.id], () => undefined))).not.toContain('exportTracks');
  });
});
