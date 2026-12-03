// #148 (#175): the overview of the shortcuts (shortcut_table.dart) against the key handlers of the window
// (shortcuts.ts), as app/test/help_test.dart checks them: every key of the table works, every other key does nothing
// (#148/AK15); the labels per platform (AK4).
import { translator } from '@woodshed/i18n';
import type { PlatformKind } from '@woodshed/ui-kit';
import { describe, expect, it } from 'vitest';
import {
  type ShortcutGroup,
  shortcutActionLabel,
  shortcutGroupLabel,
  shortcutGroups,
  type ShortcutKey,
  shortcutKeyLabel,
  shortcutTable,
} from './shortcut-table.ts';
import { helpSectionBody, helpSections, helpSectionsOf, helpSectionTitle } from './help.ts';
import { appKey, type KeyInput, playerKey, practiceKey } from './shortcuts.ts';

const de = translator('de');
const en = translator('en');

/** The handler of a group with every action there; true if the key was taken. */
function handler(group: ShortcutGroup, apple: boolean): (e: KeyInput) => boolean {
  const none = (): void => undefined;
  switch (group) {
    case 'general':
      return (e) =>
        appKey(e, apple, false, {
          search: none,
          open: none,
          newFolder: none,
          area: none,
          shortcuts: none,
          help: none,
        });
    case 'player':
      return (e) =>
        playerKey(e, apple, {
          hasTrack: true,
          volume: 0.5,
          playPause: none,
          toggleMute: none,
          skip: none,
          setVolume: none,
          next: none,
          previous: none,
          toggleShuffle: none,
          cycleRepeat: none,
        });
    case 'practice':
      return (e) =>
        practiceKey(e, {
          playPause: none,
          changeBpm: none,
          toggleMetronome: none,
          tap: none,
          loopStart: none,
          loopEnd: none,
          speedStep: none,
          deleteTrack: none,
        });
    case 'library':
      return () => false;
  }
}

const code = (key: string): string =>
  /^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : key === ' ' ? 'Space' : key;

function input(key: string, apple: boolean, m: { command: boolean; shift: boolean; alt: boolean }): KeyInput {
  return {
    key: m.shift && /^[a-z]$/.test(key) ? key.toUpperCase() : key,
    code: key === '?' ? 'Slash' : code(key),
    meta: apple && m.command,
    ctrl: !apple && m.command,
    shift: m.shift || key === '?',
    alt: m.alt,
    repeat: false,
  };
}

/** `s` with every combination its null modifiers allow. */
function variants(s: ShortcutKey): { command: boolean; shift: boolean; alt: boolean }[] {
  const shifts = s.shift === null ? [false, true] : [s.shift];
  const alts = s.alt === null ? [false, true] : [s.alt];
  return shifts.flatMap((shift) => alts.map((alt) => ({ command: s.command, shift, alt })));
}

function listed(group: ShortcutGroup, key: string, m: { command: boolean; shift: boolean; alt: boolean }): boolean {
  return shortcutTable.some(
    (r) =>
      r.group === group &&
      r.keys.some(
        (s) =>
          s.key === key &&
          s.command === m.command &&
          (s.shift === null || s.shift === m.shift) &&
          (s.alt === null || s.alt === m.alt),
      ),
  );
}

describe('#148 the overview of the shortcuts', () => {
  for (const apple of [true, false]) {
    it(`#148/AK15 every key of the table works (${apple ? '⌘' : 'Ctrl'})`, () => {
      for (const row of shortcutTable) {
        if (row.group === 'library') continue; // LibraryView: Escape and Delete with a selection, clicks
        const take = handler(row.group, apple);
        for (const s of row.keys) {
          for (const m of variants(s)) {
            expect(take(input(s.key, apple, m)), `${row.action} ${s.key} ${JSON.stringify(m)}`).toBe(true);
          }
        }
      }
    });

    it(`#148/AK15 no key works that the table does not list (${apple ? '⌘' : 'Ctrl'})`, () => {
      const keys = [
        ...'abcdefghijklmnopqrstuvwxyz0123456789?'.split(''),
        ' ',
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'ArrowDown',
        'Delete',
        'Backspace',
        'Escape',
        'Enter',
        'Tab',
      ];
      const mods = [false, true].flatMap((command) =>
        [false, true].flatMap((shift) => [false, true].map((alt) => ({ command, shift, alt }))),
      );
      for (const group of ['general', 'player', 'practice'] as const) {
        const take = handler(group, apple);
        for (const key of keys) {
          for (const m of mods) {
            const e = input(key, apple, m);
            const asListed = listed(group, key, m);
            // «?» is listed without ⇧ (the character), so any ⇧ goes
            const question = key === '?' && listed(group, '?', { command: m.command, shift: false, alt: m.alt });
            if (take(e)) expect(asListed || question, `${group} ${key} ${JSON.stringify(m)}`).toBe(true);
          }
        }
      }
    });
  }

  it('#148/AK1 ⌘? opens the help only where the window has no menu bar for it', () => {
    const calls: string[] = [];
    const a = {
      search: () => undefined,
      open: () => undefined,
      newFolder: () => undefined,
      area: () => undefined,
      shortcuts: () => calls.push('shortcuts'),
    };
    const e = input('?', false, { command: true, shift: false, alt: false });
    expect(appKey(e, false, false, { ...a, help: () => calls.push('help') })).toBe(true);
    expect(appKey({ ...e, repeat: true }, false, false, { ...a, help: () => calls.push('help') })).toBe(true);
    expect(appKey({ ...e, key: '/' }, false, false, { ...a, help: () => calls.push('help') })).toBe(true);
    expect(appKey(e, false, false, { ...a, help: null })).toBe(false);
    expect(appKey(e, false, false, a)).toBe(false);
    expect(calls).toEqual(['help', 'help']);
  });

  const cases: [PlatformKind, string][] = [
    ['mac', '⌘'],
    ['ios', '⌘'],
    ['windows', 'Ctrl+'],
    ['android', 'Ctrl+'],
  ];
  for (const [platform, command] of cases) {
    it(`#148/AK4 every row, grouped, with ${command} on ${platform}`, () => {
      const apple = command === '⌘';
      const keys = (a: string): string =>
        (shortcutTable.find((r) => r.action === a)?.keys ?? [])
          .map((k) => shortcutKeyLabel(de, platform, k))
          .join(' / ');
      expect(keys('open')).toBe(`${command}O`);
      expect(keys('switchArea')).toBe(`${command}1 / ${command}2 / ${command}3`);
      expect(keys('newFolder')).toBe(apple ? '⇧⌘N' : 'Ctrl+Shift+N');
      expect(keys('search')).toBe(`${command}K`);
      expect(keys('help')).toBe(`${command}?`);
      expect(keys('shortcuts')).toBe('?');
      expect(keys('shuffle')).toBe(apple ? '⌥S' : 'Alt+S');
      expect(keys('repeat')).toBe(apple ? '⌥R' : 'Alt+R');
      expect(keys('playerPlayPause')).toBe('Leertaste');
      expect(keys('mute')).toBe('M');
      expect(keys('previousNext')).toBe(`${command}← / ${command}→`);
      expect(keys('seek')).toBe(apple ? '⇧⌘← / ⇧⌘→' : 'Ctrl+Shift+← / Ctrl+Shift+→');
      expect(keys('volume')).toBe(`${command}↑ / ${command}↓`);
      expect(keys('speed')).toBe('← / →');
      expect(keys('bpm')).toBe('↑ / ↓');
      expect(keys('bpm10')).toBe(apple ? '⇧↑ / ⇧↓' : 'Shift+↑ / Shift+↓');
      expect(keys('deleteTrack')).toBe('Entf / Rücktaste');
      expect(keys('endSelection')).toBe('Esc');
      expect(keys('deleteSelection')).toBe('Entf / Rücktaste');
      expect(keys('rangeClick')).toBe(apple ? '⇧-Klick' : 'Shift+Klick');
      expect(keys('toggleClick')).toBe(apple ? '⌘-Klick' : 'Ctrl+Klick');
    });
  }

  it('the overview names what the issue asks for, by group, each with its own text', () => {
    const group = (g: ShortcutGroup): string[] => shortcutTable.filter((r) => r.group === g).map((r) => r.action);
    expect(group('general')).toEqual(expect.arrayContaining(['switchArea', 'open', 'newFolder', 'search']));
    expect(group('player')).toEqual(['playerPlayPause', 'shuffle', 'repeat', 'mute', 'previousNext', 'seek', 'volume']);
    expect(group('library')).toEqual(['endSelection', 'deleteSelection', 'rangeClick', 'toggleClick']);
    for (const l of [de, en]) {
      expect(new Set(shortcutTable.map((r) => shortcutActionLabel(l, r.action))).size).toBe(shortcutTable.length);
      expect(new Set(shortcutGroups.map((g) => shortcutGroupLabel(l, g))).size).toBe(shortcutGroups.length);
    }
    expect(shortcutGroupLabel(en, 'player')).toBe(en.t('areaPlayer'));
    expect(shortcutGroupLabel(en, 'library')).toBe(en.t('library'));
  });
});

describe('#148 the sections of the help', () => {
  it('#148/AK13 the rules of the topics', () => {
    const base = ['areas', 'player', 'library', 'practice', 'metronome', 'sync', 'appearance'];
    expect(helpSectionsOf({})).toEqual(base);
    expect(helpSectionsOf({ web: true, keyboard: true })).toEqual([...base, 'web', 'shortcuts']);
    for (const [topics, section] of [
      [{ recording: true }, 'recording'],
      [{ export: true }, 'export'],
      [{ commandLine: true }, 'commandLine'],
    ] as const) {
      expect(helpSectionsOf(topics)).toContain(section);
      expect(helpSectionsOf(topics)).toHaveLength(8);
    }
  });

  it('#157/AK10 #162 #166 recording and command line follow the system; every section has its text', () => {
    expect(helpSectionBody(en, 'recording', 'browser')).toBe(en.t('helpRecordingBodyBrowser'));
    expect(helpSectionBody(en, 'recording', 'windows')).toBe(en.t('helpRecordingBodyDesktop'));
    expect(helpSectionBody(en, 'recording', 'linux')).toBe(en.t('helpRecordingBodyDesktop'));
    expect(helpSectionBody(en, 'recording', 'mac')).toBe(en.t('helpRecordingBody'));
    expect(helpSectionBody(en, 'commandLine', 'windows')).toBe(en.t('helpCommandLineBodyWindows'));
    expect(helpSectionBody(en, 'commandLine', 'linux')).toBe(en.t('helpCommandLineBodyLinux'));
    expect(helpSectionBody(en, 'commandLine', 'mac')).toBe(en.t('helpCommandLineBody'));
    expect(helpSectionBody(en, 'commandLine', 'browser')).toBe(en.t('helpCommandLineBody'));
    for (const l of [de, en]) {
      expect(new Set(helpSections.map((s) => helpSectionTitle(l, s))).size).toBe(helpSections.length);
      expect(new Set(helpSections.map((s) => helpSectionBody(l, s, 'mac'))).size).toBe(helpSections.length);
    }
    for (const s of helpSections) expect(helpSectionBody(de, s, 'mac')).not.toBe(helpSectionBody(en, s, 'mac'));
  });
});

describe('#148 the rows of the table in detail', () => {
  const keysOf = (action: string): readonly ShortcutKey[] => shortcutTable.find((r) => r.action === action)?.keys ?? [];

  it('«?» is found by its character; named keys carry their KeyboardEvent.key', () => {
    expect(keysOf('help')).toEqual([{ key: '?', command: true, shift: null, alt: false, character: true }]);
    expect(keysOf('shortcuts')).toEqual([{ key: '?', command: false, shift: null, alt: false, character: true }]);
    expect(keysOf('practicePlayPause')).toEqual([{ key: ' ', name: 'space', command: false, shift: null, alt: null }]);
    expect(keysOf('endSelection')).toEqual([{ key: 'Escape', name: 'escape', command: false, shift: null, alt: null }]);
    expect(keysOf('rangeClick')).toEqual([{ key: '', name: 'click', command: false, shift: true, alt: false }]);
    expect(shortcutKeyLabel(en, 'mac', keysOf('practicePlayPause')[0] as ShortcutKey)).toBe(en.t('spaceKey'));
  });

  it('a click without modifiers has no hyphen', () => {
    const click: ShortcutKey = { key: '', name: 'click', command: false, shift: false, alt: false };
    expect(shortcutKeyLabel(en, 'mac', click)).toBe(en.t('helpKeyClick'));
    expect(shortcutKeyLabel(en, 'windows', click)).toBe(en.t('helpKeyClick'));
  });

  it('every group has its heading', () => {
    expect(shortcutGroups.map((g) => shortcutGroupLabel(en, g))).toEqual([
      en.t('helpShortcutsGeneral'),
      en.t('areaPlayer'),
      en.t('helpShortcutsPractice'),
      en.t('library'),
    ]);
  });
});
