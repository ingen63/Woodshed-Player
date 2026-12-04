// #175: the texts the views put together (messages.dart) and the rows of the library (library_view.dart), checked
// with fixed languages (CLAUDE.md: never the system language).
import { describe, expect, it } from 'vitest';
import { translator } from '@woodshed/i18n';
import { WpCode } from '@woodshed/audio-web';
import { PlaybackSettings } from '@woodshed/storage';
import { LoadError } from '../domain/index.ts';
import { loadedApp, src } from '../app/testing/test-app.ts';
import {
  appearanceLabel,
  areaLabel,
  boldMark,
  emptyLibraryHint,
  heldNamesShown,
  heldNamesText,
  libraryMessageText,
  loadErrorMessage,
  openFileHint,
  rampStatus,
  sortOrderLabel,
  storageLabel,
  subdivisionLabel,
  withBold,
} from './messages.ts';
import { folderShownOpen, libraryRows, loopShare, searchTracks, trackOrder } from './library-rows.ts';
import { densityCss, isApplePlatform, isTouchPlatform, platformKind, tapTargetCss } from './ui-platform.ts';

const en = translator('en');
const de = translator('de');

describe('#175 texts of the views', () => {
  it('#30 the hint of «Open file» and of the empty library per platform', () => {
    expect(openFileHint(en, 'browser')).toBe(en.t('openFileHintBrowser'));
    expect(openFileHint(en, 'desktop')).toBe(en.t('openFileHintDrop'));
    expect(openFileHint(en, 'mobile')).toBe(en.t('openFileHintFiles'));
    expect(emptyLibraryHint(en, 'browser')).toBe(en.t('emptyLibraryHintBrowser'));
    expect(emptyLibraryHint(en, 'desktop')).toBe(en.t('emptyLibraryHintDrop'));
    expect(emptyLibraryHint(en, 'mobile')).toBe(en.t('emptyLibraryHint'));
  });

  it('#43/AK4 the storage line in the notation of the language', () => {
    expect(storageLabel(en, { used: 1_200_000 })).toBe('1.2 MB used');
    expect(storageLabel(de, { used: 1_200_000, quota: 3_000_000_000, persisted: true })).toBe(
      `1,2 MB ${de.t('storageUsed', { size: '' }).trim()} · ${de.t('storageFree', { size: '3,0 GB' })} · ${de.t('storagePersisted')}`,
    );
    expect(storageLabel(en, { used: 5_000, quota: 1_000, persisted: false })).toBe(
      `5.0 KB used · ${en.t('storageFree', { size: '0 B' })} · ${en.t('storageNotPersisted')}`,
    );
  });

  it('every load error has its text', () => {
    const f = 'a.mp3';
    expect(loadErrorMessage(en, new LoadError(WpCode.fileNotFound, f))).toBe(en.t('loadNotFound', { file: f }));
    expect(loadErrorMessage(en, new LoadError(WpCode.unsupportedFormat, f))).toBe(en.t('loadUnsupported', { file: f }));
    expect(loadErrorMessage(en, new LoadError(WpCode.fileUnreadable, f))).toBe(en.t('loadUnreadable', { file: f }));
    expect(loadErrorMessage(en, new LoadError(WpCode.deviceUnavailable, f))).toBe(en.t('loadNoDevice'));
    expect(loadErrorMessage(en, new LoadError(WpCode.outOfMemory, f))).toBe(en.t('loadOutOfMemory', { file: f }));
    expect(loadErrorMessage(en, new LoadError(WpCode.cancelled, f))).toBe(en.t('loadCancelled'));
    expect(loadErrorMessage(en, new LoadError(WpCode.busy, f))).toBe(en.t('loadBusy'));
    expect(loadErrorMessage(en, new LoadError(WpCode.unsupportedSampleRate, f))).toContain('8 to 192 kHz');
    expect(loadErrorMessage(en, new LoadError(WpCode.invalidArgument, f))).toBe(en.t('loadInvalid'));
    expect(loadErrorMessage(en, new LoadError(-99, f))).toBe(en.t('loadUnknown', { code: -99 }));
  });

  it('every library message has its text', () => {
    expect(libraryMessageText(en, { kind: 'corrupt', backupName: 'b.json' })).toBe(
      en.t('libraryCorrupt', { backup: 'b.json' }),
    );
    expect(libraryMessageText(en, { kind: 'saveFailed', detail: 'x' })).toBe(
      en.t('librarySaveFailed', { detail: 'x' }),
    );
    expect(libraryMessageText(en, { kind: 'tooNew', version: 9 })).toBe(en.t('libraryTooNew'));
    expect(libraryMessageText(en, { kind: 'importFailed', files: ['a', 'b'] })).toBe(
      en.t('importFailed', { files: 'a\nb' }),
    );
    expect(libraryMessageText(en, { kind: 'trackNotOnDevice', title: 'T' })).toBe(
      en.t('trackNotOnDevice', { title: 'T' }),
    );
    // #192/AK3
    expect(libraryMessageText(en, { kind: 'trackNeedsSignIn', title: 'T' })).toBe(
      en.t('trackNeedsSignIn', { title: 'T' }),
    );
    expect(libraryMessageText(en, { kind: 'cloudTooNew', version: 9 })).toBe(en.t('cloudStateTooNew'));
    const trim = {
      format: 'trimFailedFormat',
      multipleTracks: 'trimFailedMultipleTracks',
      fragmented: 'trimFailedFragmented',
      tooShort: 'trimFailedTooShort',
      notOnDevice: 'trimFailedNotOnDevice',
      noSpace: 'trimFailedNoSpace',
      memory: 'trimFailedMemory',
      readOnly: 'trimFailedReadOnly',
      failed: 'trimFailedOther',
    } as const;
    for (const [problem, key] of Object.entries(trim)) {
      expect(libraryMessageText(en, { kind: 'trimFailed', title: 'T', problem: problem as keyof typeof trim })).toBe(
        en.t(key, { title: 'T' }),
      );
    }
  });

  it('labels of sort orders, appearances, areas and the sync status', () => {
    expect(['alphabetical', 'dateAdded', 'custom'].map((o) => sortOrderLabel(en, o as 'custom'))).toEqual([
      en.t('sortAlphabetical'),
      en.t('sortDateAdded'),
      en.t('sortCustom'),
    ]);
    expect(['system', 'light', 'dark'].map((a) => appearanceLabel(en, a as 'dark'))).toEqual([
      en.t('appearanceSystem'),
      en.t('appearanceLight'),
      en.t('appearanceDark'),
    ]);
    expect(['player', 'practice', 'metronome'].map((a) => areaLabel(en, a as 'player'))).toEqual([
      en.t('areaPlayer'),
      en.t('areaPractice'),
      en.t('areaMetronome'),
    ]);
    expect([1, 2, 3, 4, 5].map((x) => subdivisionLabel(de, x))).toEqual([
      de.t('subdivisionQuarter'),
      de.t('subdivisionEighth'),
      de.t('subdivisionTriplet'),
      de.t('subdivisionSixteenth'),
      '',
    ]);
  });

  it('#29 the status of the ramp: on the way and at the target', () => {
    const s = new PlaybackSettings().copyWith({
      speed: 0.75,
      rampEnabled: true,
      rampStart: 60,
      rampTarget: 100,
      rampPasses: 10,
    });
    expect(rampStatus(en, s, 7)).toBe('75% · 7 of 10');
    expect(rampStatus(en, s.copyWith({ speed: 1 }), 3)).toBe(en.t('rampStatusTarget', { percent: 100, passes: 3 }));
  });

  it('the value in bold within a message', () => {
    expect(withBold(en.t('loopPass', { current: boldMark, total: '10' }), '7')).toEqual(['pass ', '7', ' of 10']);
    expect(withBold('no mark', '7')).toEqual(['no mark', null, '']);
  });

  it('the density of the buttons: compact on the desktop platforms, as Flutter', () => {
    for (const p of ['mac', 'windows', 'linux'] as const) {
      expect(densityCss(p)).toBe(':root { --ws-density: -8px; --ws-density-pad: -4px; }');
    }
    for (const p of ['ios', 'android'] as const) {
      expect(densityCss(p)).toBe(':root { --ws-density: 0px; --ws-density-pad: 0px; }');
    }
  });

  it('#30/AK8 the tap target of a switch: padded on touch platforms, as Flutter', () => {
    expect(tapTargetCss('ios')).toBe(':root { --ws-switch-w: 60px; --ws-switch-h: 48px; }');
    expect(tapTargetCss('android')).toBe(':root { --ws-switch-w: 60px; --ws-switch-h: 48px; }');
    expect(tapTargetCss('mac')).toBe(':root { --ws-switch-w: 52px; --ws-switch-h: 32px; }');
  });

  it('the platform from the user agent, or as named', () => {
    expect(platformKind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe('mac');
    expect(platformKind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ios');
    expect(platformKind('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 5)).toBe('ios');
    expect(platformKind('Mozilla/5.0 (Linux; Android 14)', 5)).toBe('android');
    expect(platformKind('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0)).toBe('windows');
    expect(platformKind('Mozilla/5.0 (X11; Linux x86_64)', 0)).toBe('linux');
    expect(platformKind('Mozilla/5.0 (X11; Linux x86_64)', 0, 'ios')).toBe('ios');
    expect(platformKind('Mozilla/5.0 (Windows NT 10.0)', 0, 'nonsense')).toBe('windows');
    expect([isTouchPlatform('ios'), isTouchPlatform('android'), isTouchPlatform('mac')]).toEqual([true, true, false]);
    expect([isApplePlatform('mac'), isApplePlatform('ios'), isApplePlatform('windows')]).toEqual([true, true, false]);
  });
});

async function library() {
  const app = await loadedApp();
  await app.library.importFiles(['C.mp3', 'A.mp3', 'B.mp3', 'D.mp3'].map((n) => src(n)));
  app.library.sortOrder = 'alphabetical';
  const lib = app.library;
  const id = (title: string) => (lib.tracks.find((t) => t.title === title) as { id: string }).id;
  return { app, lib, id };
}

describe('#107/AK7 the names in the question about held entries', () => {
  it('lists up to ten names and counts the rest', () => {
    const en = translator('en');
    const names = Array.from({ length: 12 }, (_, i) => `N${i + 1}`);
    expect(heldNamesShown).toBe(10);
    expect(heldNamesText(en, ['A', 'B'])).toBe('• A\n• B');
    expect(heldNamesText(en, names.slice(0, 10)).split('\n')).toHaveLength(10);
    expect(heldNamesText(en, names.slice(0, 11)).split('\n').at(-1)).toBe('and 1 more');
    const lines = heldNamesText(en, names).split('\n');
    expect(lines).toHaveLength(11);
    expect(lines.slice(0, 10)).toEqual(names.slice(0, 10).map((n) => `• ${n}`));
    expect(lines.at(-1)).toBe(en.t('heldMore', { count: 2 }));
    expect(lines.at(-1)).toBe('and 2 more');
    expect(heldNamesText(en, [])).toBe('');
  });
});

describe('#175 rows of the library', () => {
  it('#123 the section «Library» closed: its count and the playlists only', async () => {
    const { lib } = await library();
    await lib.setLibraryOpen(false);
    expect(libraryRows(lib, new Set())).toEqual([{ kind: 'library', open: false, count: 4 }, { kind: 'playlists' }]);
  });

  it('#123 open without folders: the tracks only, without the heading «Without folder»', async () => {
    const { lib } = await library();
    const rows = libraryRows(lib, new Set());
    expect(rows.map((r) => (r.kind === 'track' ? `${r.track.title}/${r.depth}` : r.kind))).toEqual([
      'library',
      'A/0',
      'B/0',
      'C/0',
      'D/0',
      'playlists',
    ]);
    expect(rows[1]).toMatchObject({ target: { kind: 'folder', folderId: null } });
  });

  it('#146 folders nest; a closed folder hides its tracks and subfolders; an empty one shows a placeholder', async () => {
    const { lib, id } = await library();
    const top = lib.createFolder('Top');
    const sub = lib.createFolder('Sub', { parentId: top.id });
    const empty = lib.createFolder('Empty');
    lib.moveTracks(new Set([id('A'), id('B'), id('C'), id('D')]), top.id);
    lib.moveTracks(new Set([id('D')]), sub.id);
    const shape = () =>
      libraryRows(lib, new Set()).map((r) =>
        r.kind === 'track'
          ? `${r.track.title}/${r.depth}`
          : r.kind === 'folder'
            ? `[${r.folder.name}/${r.depth}${r.open ? '' : ' closed'}]`
            : r.kind === 'placeholder'
              ? `(${r.text})`
              : r.kind,
      );
    expect(shape()).toEqual([
      'library',
      'noFolder',
      '(noTracksWithoutFolder)',
      '[Empty/0]',
      '(emptyFolder)',
      '[Top/0]',
      'A/1',
      'B/1',
      'C/1',
      '[Sub/1]',
      'D/2',
      'playlists',
    ]);
    await lib.setFolderClosed(top.id, true);
    expect(shape()).toEqual([
      'library',
      'noFolder',
      '(noTracksWithoutFolder)',
      '[Empty/0]',
      '(emptyFolder)',
      '[Top/0 closed]',
      'playlists',
    ]);
    await lib.setFolderClosed(top.id, false);
    await lib.setFolderClosed(sub.id, true);
    expect(shape()).toContain('[Sub/1 closed]');
    expect(shape()).not.toContain('D/2');
    expect(libraryRows(lib, new Set()).find((r) => r.kind === 'placeholder' && r.text === 'emptyFolder')).toMatchObject(
      {
        into: { folderId: empty.id },
        target: { kind: 'folder', folderId: empty.id },
      },
    );
    expect(folderShownOpen(lib, sub.id)).toBe(false);
    expect(folderShownOpen(lib, top.id)).toBe(true);
    expect(folderShownOpen(lib, null)).toBe(true);
  });

  it('a folder with only subfolders shows no placeholder', async () => {
    const { lib } = await library();
    const top = lib.createFolder('Top');
    lib.createFolder('Sub', { parentId: top.id });
    const rows = libraryRows(lib, new Set());
    expect(rows.filter((r) => r.kind === 'placeholder' && r.text === 'emptyFolder')).toHaveLength(1);
  });

  it('#114 playlists closed until opened; open with their entries or a placeholder', async () => {
    const { lib, id } = await library();
    const full = lib.createPlaylist('Full');
    const empty = lib.createPlaylist('Empty');
    lib.addToPlaylist(full.id, [id('C'), id('A')]);
    const closed = libraryRows(lib, new Set()).filter((r) => r.kind === 'playlist');
    expect(closed.map((r) => (r.kind === 'playlist' ? `${r.playlist.name}:${r.open}:${r.tracks.length}` : ''))).toEqual(
      ['Empty:false:0', 'Full:false:2'],
    );
    const open = libraryRows(lib, new Set([full.id, empty.id]));
    const tail = open.slice(open.findIndex((r) => r.kind === 'playlists'));
    expect(
      tail.map((r) =>
        r.kind === 'entry' ? `${r.index}:${r.track.title}` : r.kind === 'placeholder' ? `(${r.text})` : r.kind,
      ),
    ).toEqual(['playlists', 'playlist', '(emptyPlaylist)', 'playlist', '0:C', '1:A']);
    expect(tail[2]).toMatchObject({
      into: { playlistId: empty.id },
      target: { kind: 'playlist', playlistId: empty.id, at: null },
    });
  });

  it('#115/AK11 the search finds title or artist, any case', async () => {
    const { lib, id } = await library();
    lib.editMetadata(id('B'), { title: 'B', artist: 'Trio' });
    expect(searchTracks(lib, 'b').map((t) => t.title)).toEqual(['B']);
    expect(searchTracks(lib, 'TRIO').map((t) => t.title)).toEqual(['B']);
    expect(searchTracks(lib, 'zz')).toEqual([]);
  });

  it('#122/AK3 the rows shown first, then the hidden tracks; the search shows only what it finds', async () => {
    const { lib, id } = await library();
    const f = lib.createFolder('F');
    lib.moveTracks(new Set([id('A')]), f.id);
    await lib.setFolderClosed(f.id, true);
    const titles = (ids: string[]) => ids.map((i) => lib.track(i)?.title);
    expect(titles(trackOrder(lib, '').shown)).toEqual(['B', 'C', 'D']);
    expect(titles(trackOrder(lib, '').order)).toEqual(['B', 'C', 'D', 'A']);
    expect(titles(trackOrder(lib, 'a').shown)).toEqual(['A']);
    expect(titles(trackOrder(lib, 'a').order)).toEqual(['A', 'B', 'C', 'D']);
    await lib.setLibraryOpen(false);
    expect(trackOrder(lib, '').shown).toEqual([]);
    expect(titles(trackOrder(lib, '').order)).toEqual(['B', 'C', 'D', 'A']);
  });

  it('#30 the loop strip of a row: shares of the length, none without an active loop', async () => {
    const { lib, id } = await library();
    const t = lib.track(id('A'));
    if (t === null) throw new Error('no track');
    expect(loopShare(t)).toBeNull();
    lib.updateSettings(t.id, t.settings.copyWith({ loopEnabled: true, loopStart: 3, loopEnd: 15 }));
    expect(loopShare(lib.track(t.id) as typeof t)).toEqual([0.1, 0.5]);
    lib.updateSettings(t.id, t.settings.copyWith({ loopEnabled: true, loopStart: 15, loopEnd: 15 }));
    expect(loopShare(lib.track(t.id) as typeof t)).toBeNull();
    lib.updateSettings(t.id, t.settings.copyWith({ loopEnabled: false, loopStart: 3, loopEnd: 15 }));
    expect(loopShare(lib.track(t.id) as typeof t)).toBeNull();
  });
});
