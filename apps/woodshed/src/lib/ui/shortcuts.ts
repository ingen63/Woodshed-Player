// #175 (M8 step 3, #148): the shortcuts of the window, as PlayerShortcuts (areas.dart), PracticeShortcuts
// (practice_shortcuts.dart) and the bindings of home_page.dart. Pure functions over a key event, so that the tests run
// without a browser; the views hand in what the keys act on.
import type { AppArea } from '../app/app-controller.ts';

/** What the shortcuts need of a key event (KeyboardEvent). */
export interface KeyInput {
  /** `KeyboardEvent.key` (layout-dependent). */
  readonly key: string;
  /** `KeyboardEvent.code` (physical key, for ⌥ shortcuts whose `key` is a special character on macOS). */
  readonly code: string;
  readonly meta: boolean;
  readonly ctrl: boolean;
  readonly shift: boolean;
  readonly alt: boolean;
  readonly repeat: boolean;
}

export function keyInput(e: KeyboardEvent): KeyInput {
  return {
    key: e.key,
    code: e.code,
    meta: e.metaKey,
    ctrl: e.ctrlKey,
    shift: e.shiftKey,
    alt: e.altKey,
    repeat: e.repeat,
  };
}

/** Seek and volume steps of the area Player. */
export const seekStep = 15;
export const volumeStep = 0.1;

/** The keys of the loop markers, the mute and the metronome (shown on badges, not translated). */
export const keys = {
  loopStart: 'S',
  loopEnd: 'E',
  mute: 'M',
  metronome: 'M',
  tap: 'T',
  open: 'O',
  search: 'K',
  newFolder: 'N',
  shortcuts: '?',
} as const;

/** ⌘ on Apple platforms, Ctrl elsewhere; `apple`: which of the two is the command key. */
function command(e: KeyInput, apple: boolean): boolean {
  return apple ? e.meta : e.ctrl;
}

const letter = (e: KeyInput, l: string) => e.key.toLowerCase() === l || e.code === `Key${l.toUpperCase()}`;

/** Actions of the window's own shortcuts (home_page.dart). */
export interface AppKeyActions {
  search(): void;
  open(): void;
  newFolder(): void;
  area(a: AppArea): void;
  shortcuts(): void;
  /** #148/AK1: ⌘? (Ctrl+? outside Apple) opens the help; null or missing where the menu bar has it (the Mac app). */
  help?: (() => void) | null;
}

/** #148: ⌘K search, ⌘O import, ⇧⌘N new folder, ⌘1–3 the areas, ⌘? the help (without a menu bar), «?» the shortcut
 *  overview (not while typing). True if the key was taken. */
export function appKey(e: KeyInput, apple: boolean, typing: boolean, a: AppKeyActions): boolean {
  if (command(e, apple) && !e.alt) {
    const help = a.help ?? null;
    // «?» by the character it types; ⌘⇧/ reports «/» on some systems
    if (help !== null && (e.key === '?' || (e.shift && e.code === 'Slash'))) {
      if (!e.repeat) help();
    } else if (letter(e, 'k') && !e.shift) a.search();
    else if (letter(e, 'o') && !e.shift) a.open();
    else if (letter(e, 'n') && e.shift) a.newFolder();
    else if (!e.shift && (e.code === 'Digit1' || e.key === '1')) a.area('player');
    else if (!e.shift && (e.code === 'Digit2' || e.key === '2')) a.area('practice');
    else if (!e.shift && (e.code === 'Digit3' || e.key === '3')) a.area('metronome');
    else return false;
    return true;
  }
  if (!typing && e.key === '?' && !e.meta && !e.ctrl && !e.alt) {
    if (!e.repeat) a.shortcuts();
    return true;
  }
  return false;
}

/** What the keys of the area Player act on. */
export interface PlayerKeyActions {
  readonly hasTrack: boolean;
  readonly volume: number;
  playPause(): void;
  toggleMute(): void;
  skip(seconds: number): void;
  setVolume(v: number): void;
  next(): void;
  previous(): void;
  toggleShuffle(): void;
  cycleRepeat(): void;
}

/** #115: Space, M, ⌥S, ⌥R, ⌘←/→ (with ⇧: ±15 s), ⌘↑/↓ volume. True if the key was taken. */
export function playerKey(e: KeyInput, apple: boolean, p: PlayerKeyActions): boolean {
  const cmd = command(e, apple);
  if (cmd && !e.alt) {
    if (e.key === 'ArrowRight') {
      if (e.shift) p.skip(seekStep);
      else if (!e.repeat) p.next();
    } else if (e.key === 'ArrowLeft') {
      if (e.shift) p.skip(-seekStep);
      else if (!e.repeat) p.previous();
    } else if (e.key === 'ArrowUp' && !e.shift) p.setVolume(p.volume + volumeStep);
    else if (e.key === 'ArrowDown' && !e.shift) p.setVolume(p.volume - volumeStep);
    else return false;
    return true;
  }
  if (e.meta || e.ctrl || e.repeat) return false;
  if (e.alt) {
    if (e.code === 'KeyS') p.toggleShuffle();
    else if (e.code === 'KeyR') p.cycleRepeat();
    else return false;
    return true;
  }
  if (e.key === ' ') {
    if (p.hasTrack) p.playPause();
  } else if (letter(e, 'm')) p.toggleMute();
  else return false;
  return true;
}

/** What the keys of the areas Practice and Metronome act on (null: not there). */
export interface PracticeKeyActions {
  playPause(): void;
  changeBpm(delta: number): void;
  toggleMetronome(): void;
  tap(): void;
  loopStart: (() => void) | null;
  loopEnd: (() => void) | null;
  speedStep: ((steps: number) => void) | null;
  deleteTrack: (() => void) | null;
}

/** #30, #31: ←/→ speed, ↑/↓ tempo (⇧: ±10), M metronome, T tap, Space play, S/E loop, Delete the track. */
export function practiceKey(e: KeyInput, p: PracticeKeyActions): boolean {
  if (e.meta || e.ctrl) return false;
  if (e.key === 'ArrowLeft' && p.speedStep !== null) p.speedStep(-1);
  else if (e.key === 'ArrowRight' && p.speedStep !== null) p.speedStep(1);
  else if (e.key === 'ArrowUp') p.changeBpm(e.shift ? 10 : 1);
  else if (e.key === 'ArrowDown') p.changeBpm(e.shift ? -10 : -1);
  else if (e.repeat) return false;
  else if (letter(e, 'm')) p.toggleMetronome();
  else if (letter(e, 't')) p.tap();
  else if (e.key === ' ') p.playPause();
  else if (letter(e, 's') && p.loopStart !== null) p.loopStart();
  else if (letter(e, 'e') && p.loopEnd !== null) p.loopEnd();
  else if ((e.key === 'Delete' || e.key === 'Backspace') && p.deleteTrack !== null) p.deleteTrack();
  else return false;
  return true;
}
