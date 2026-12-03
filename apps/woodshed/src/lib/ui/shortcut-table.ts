// #148 (#175): every keyboard shortcut of the app in one table, grouped by area (shortcut_table.dart). The overview
// (ShortcutsDialog.svelte) shows it; a test presses every key of the table through the key handlers of shortcuts.ts
// and every other key, so a shortcut that works but is missing here, or one listed here that does not work, fails it
// (#148/AK15).
import type { Translator } from '@woodshed/i18n';
import type { PlatformKind } from '@woodshed/ui-kit';
import { isApplePlatform } from './ui-platform.ts';

/** The groups of the overview. */
export const shortcutGroups = ['general', 'player', 'practice', 'library'] as const;
export type ShortcutGroup = (typeof shortcutGroups)[number];

/** What a shortcut does; one text per action in the ARB files. */
export type ShortcutAction =
  | 'switchArea'
  | 'open'
  | 'newFolder'
  | 'search'
  | 'help'
  | 'shortcuts'
  | 'playerPlayPause'
  | 'shuffle'
  | 'repeat'
  | 'mute'
  | 'previousNext'
  | 'seek'
  | 'volume'
  | 'practicePlayPause'
  | 'metronome'
  | 'tap'
  | 'speed'
  | 'bpm'
  | 'bpm10'
  | 'loopStart'
  | 'loopEnd'
  | 'deleteTrack'
  | 'endSelection'
  | 'deleteSelection'
  | 'rangeClick'
  | 'toggleClick';

/** Names of keys that are words in the overview. */
export type KeyName = 'space' | 'escape' | 'delete' | 'backspace' | 'click';

/** One key with its modifiers. `shift` and `alt` null: the shortcut works with or without them, and the overview does
 *  not show them. `key` is `KeyboardEvent.key` (a letter in lower case, an arrow, a digit, «?»); a `character` key is
 *  found by the character it types, whatever the layout, and `shift` does not count. */
export interface ShortcutKey {
  readonly key: string;
  readonly name?: KeyName;
  readonly character?: boolean;
  readonly command: boolean;
  readonly shift: boolean | null;
  readonly alt: boolean | null;
}

/** A line of the overview: an action and its keys (alternatives such as ← and →). */
export interface ShortcutRow {
  readonly group: ShortcutGroup;
  readonly action: ShortcutAction;
  readonly keys: readonly ShortcutKey[];
}

const k = (key: string, o: Partial<Omit<ShortcutKey, 'key'>> = {}): ShortcutKey => ({
  key,
  command: false,
  shift: false,
  alt: false,
  ...o,
});
const named = (name: KeyName, key: string, o: Partial<Omit<ShortcutKey, 'key' | 'name'>> = {}): ShortcutKey =>
  k(key, { name, ...o });
const character = (c: string, o: { command?: boolean; alt?: boolean } = {}): ShortcutKey =>
  k(c, { character: true, shift: null, ...o });
const click = (o: { command?: boolean; shift?: boolean }): ShortcutKey => named('click', '', { alt: false, ...o });

const any = { shift: null, alt: null } as const;
const deleteKeys = [named('delete', 'Delete', any), named('backspace', 'Backspace', any)];

/** Every shortcut of the app. ⌘ means Ctrl outside Apple's platforms. */
export const shortcutTable: readonly ShortcutRow[] = [
  // General: HomePage.svelte (appKey), the Help menu on the Mac.
  {
    group: 'general',
    action: 'switchArea',
    keys: [k('1', { command: true }), k('2', { command: true }), k('3', { command: true })],
  },
  { group: 'general', action: 'open', keys: [k('o', { command: true })] },
  { group: 'general', action: 'newFolder', keys: [k('n', { command: true, shift: true })] },
  { group: 'general', action: 'search', keys: [k('k', { command: true })] },
  { group: 'general', action: 'help', keys: [character('?', { command: true })] },
  { group: 'general', action: 'shortcuts', keys: [character('?')] },
  // Player: playerKey.
  { group: 'player', action: 'playerPlayPause', keys: [named('space', ' ', { shift: null })] },
  { group: 'player', action: 'shuffle', keys: [k('s', { alt: true, shift: null })] },
  { group: 'player', action: 'repeat', keys: [k('r', { alt: true, shift: null })] },
  { group: 'player', action: 'mute', keys: [k('m', { shift: null })] },
  {
    group: 'player',
    action: 'previousNext',
    keys: [k('ArrowLeft', { command: true }), k('ArrowRight', { command: true })],
  },
  {
    group: 'player',
    action: 'seek',
    keys: [k('ArrowLeft', { command: true, shift: true }), k('ArrowRight', { command: true, shift: true })],
  },
  { group: 'player', action: 'volume', keys: [k('ArrowUp', { command: true }), k('ArrowDown', { command: true })] },
  // Practice and Metronome: practiceKey; ⇧ and ⌥ do not count, except ⇧ with ↑ and ↓.
  { group: 'practice', action: 'practicePlayPause', keys: [named('space', ' ', any)] },
  { group: 'practice', action: 'metronome', keys: [k('m', any)] },
  { group: 'practice', action: 'tap', keys: [k('t', any)] },
  { group: 'practice', action: 'speed', keys: [k('ArrowLeft', any), k('ArrowRight', any)] },
  { group: 'practice', action: 'bpm', keys: [k('ArrowUp', { alt: null }), k('ArrowDown', { alt: null })] },
  {
    group: 'practice',
    action: 'bpm10',
    keys: [k('ArrowUp', { shift: true, alt: null }), k('ArrowDown', { shift: true, alt: null })],
  },
  { group: 'practice', action: 'loopStart', keys: [k('s', any)] },
  { group: 'practice', action: 'loopEnd', keys: [k('e', any)] },
  { group: 'practice', action: 'deleteTrack', keys: deleteKeys },
  // Library: LibraryView, with a selection or in the search field.
  { group: 'library', action: 'endSelection', keys: [named('escape', 'Escape', any)] },
  { group: 'library', action: 'deleteSelection', keys: deleteKeys },
  { group: 'library', action: 'rangeClick', keys: [click({ shift: true })] },
  { group: 'library', action: 'toggleClick', keys: [click({ command: true })] },
];

function keyName(l: Translator, n: KeyName): string {
  switch (n) {
    case 'space':
      return l.t('spaceKey');
    case 'escape':
      return l.t('helpKeyEscape');
    case 'delete':
      return l.t('helpKeyDelete');
    case 'backspace':
      return l.t('helpKeyBackspace');
    case 'click':
      return l.t('helpKeyClick');
  }
}

const arrows: Readonly<Record<string, string>> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };

/** The key as the overview shows it: ⌥⇧⌘ on macOS and iPad, Ctrl+, Alt+, Shift+ elsewhere. */
export function shortcutKeyLabel(l: Translator, platform: PlatformKind, s: ShortcutKey): string {
  const key = s.name !== undefined ? keyName(l, s.name) : (arrows[s.key] ?? s.key.toUpperCase());
  const alt = s.alt ?? false;
  const shift = s.shift ?? false;
  let out = '';
  if (isApplePlatform(platform)) {
    // Apple's order: ⌥⇧⌘
    if (alt) out += '⌥';
    if (shift) out += '⇧';
    if (s.command) out += '⌘';
    if (s.name === 'click' && out !== '') out += '-';
  } else {
    if (s.command) out += 'Ctrl+';
    if (alt) out += 'Alt+';
    if (shift) out += 'Shift+';
  }
  return out + key;
}

/** Heading of a group. */
export function shortcutGroupLabel(l: Translator, g: ShortcutGroup): string {
  switch (g) {
    case 'general':
      return l.t('helpShortcutsGeneral');
    case 'player':
      return l.t('areaPlayer');
    case 'practice':
      return l.t('helpShortcutsPractice');
    case 'library':
      return l.t('library');
  }
}

const actionKeys = {
  switchArea: 'helpShortcutSwitchArea',
  open: 'helpShortcutOpen',
  newFolder: 'newFolder',
  search: 'helpShortcutSearch',
  help: 'helpTitle',
  shortcuts: 'helpShortcutsTitle',
  playerPlayPause: 'helpShortcutPlayPause',
  shuffle: 'helpShortcutShuffle',
  repeat: 'helpShortcutRepeat',
  mute: 'helpShortcutMute',
  previousNext: 'helpShortcutPreviousNext',
  seek: 'helpShortcutSeek',
  volume: 'helpShortcutVolume',
  practicePlayPause: 'helpShortcutPracticePlayPause',
  metronome: 'helpShortcutMetronome',
  tap: 'helpShortcutTap',
  speed: 'helpShortcutSpeed',
  bpm: 'helpShortcutBpm',
  bpm10: 'helpShortcutBpm10',
  loopStart: 'helpShortcutLoopStart',
  loopEnd: 'helpShortcutLoopEnd',
  deleteTrack: 'helpShortcutDeleteTrack',
  endSelection: 'helpShortcutEndSelection',
  deleteSelection: 'helpShortcutDeleteSelection',
  rangeClick: 'helpShortcutRangeClick',
  toggleClick: 'helpShortcutToggleClick',
} as const satisfies Record<ShortcutAction, string>;

/** What the shortcut does. */
export function shortcutActionLabel(l: Translator, a: ShortcutAction): string {
  return l.t(actionKeys[a]);
}
