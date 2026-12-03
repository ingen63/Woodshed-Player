// #175 (M8 step 3, #148): the shortcuts of the window as pure functions (areas.dart, practice_shortcuts.dart,
// home_page.dart); the Playwright test checks them in the browser.
import { describe, expect, it } from 'vitest';
import {
  appKey,
  type KeyInput,
  keyInput,
  playerKey,
  type PlayerKeyActions,
  practiceKey,
  type PracticeKeyActions,
} from './shortcuts.ts';

const k = (key: string, o: Partial<KeyInput> = {}): KeyInput => ({
  key,
  code:
    o.code ??
    (key.length === 1 && /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : key),
  meta: false,
  ctrl: false,
  shift: false,
  alt: false,
  repeat: false,
  ...o,
});

function appSpy() {
  const calls: string[] = [];
  return {
    calls,
    a: {
      search: () => calls.push('search'),
      open: () => calls.push('open'),
      newFolder: () => calls.push('newFolder'),
      area: (x: string) => calls.push(`area ${x}`),
      shortcuts: () => calls.push('shortcuts'),
    },
  };
}

function playerSpy(hasTrack = true, volume = 0.5) {
  const calls: string[] = [];
  const p: PlayerKeyActions = {
    hasTrack,
    volume,
    playPause: () => calls.push('playPause'),
    toggleMute: () => calls.push('mute'),
    skip: (s) => calls.push(`skip ${s}`),
    setVolume: (v) => calls.push(`volume ${v.toFixed(1)}`),
    next: () => calls.push('next'),
    previous: () => calls.push('previous'),
    toggleShuffle: () => calls.push('shuffle'),
    cycleRepeat: () => calls.push('repeat'),
  };
  return { calls, p };
}

function practiceSpy(withTrack = true) {
  const calls: string[] = [];
  const p: PracticeKeyActions = {
    playPause: () => calls.push('playPause'),
    changeBpm: (d) => calls.push(`bpm ${d}`),
    toggleMetronome: () => calls.push('metronome'),
    tap: () => calls.push('tap'),
    loopStart: withTrack ? () => calls.push('S') : null,
    loopEnd: withTrack ? () => calls.push('E') : null,
    speedStep: withTrack ? (n) => calls.push(`speed ${n}`) : null,
    deleteTrack: withTrack ? () => calls.push('delete') : null,
  };
  return { calls, p };
}

describe('#148 shortcuts of the window', () => {
  it('⌘ on Apple platforms, Ctrl elsewhere: search, open, new folder, areas', () => {
    const { calls, a } = appSpy();
    expect(appKey(k('k', { meta: true }), true, false, a)).toBe(true);
    expect(appKey(k('o', { meta: true }), true, false, a)).toBe(true);
    expect(appKey(k('N', { meta: true, shift: true }), true, false, a)).toBe(true);
    expect(appKey(k('1', { meta: true }), true, false, a)).toBe(true);
    expect(appKey(k('2', { ctrl: true }), false, false, a)).toBe(true);
    expect(appKey(k('3', { ctrl: true }), false, false, a)).toBe(true);
    expect(calls).toEqual(['search', 'open', 'newFolder', 'area player', 'area practice', 'area metronome']);
  });

  it('the other command key, ⌥, ⇧ where none belongs or another key do nothing', () => {
    const { calls, a } = appSpy();
    expect(appKey(k('k', { ctrl: true }), true, false, a)).toBe(false);
    expect(appKey(k('k', { meta: true }), false, false, a)).toBe(false);
    expect(appKey(k('k', { meta: true, alt: true }), true, false, a)).toBe(false);
    expect(appKey(k('K', { meta: true, shift: true }), true, false, a)).toBe(false);
    expect(appKey(k('O', { meta: true, shift: true }), true, false, a)).toBe(false);
    expect(appKey(k('n', { meta: true }), true, false, a)).toBe(false);
    expect(appKey(k('!', { code: 'Digit1', meta: true, shift: true }), true, false, a)).toBe(false);
    expect(appKey(k('"', { code: 'Digit2', meta: true, shift: true }), true, false, a)).toBe(false);
    expect(appKey(k('§', { code: 'Digit3', meta: true, shift: true }), true, false, a)).toBe(false);
    expect(appKey(k('x', { meta: true }), true, false, a)).toBe(false);
    expect(appKey(k('k'), true, false, a)).toBe(false);
    expect(calls).toEqual([]);
  });

  it('a layout whose digits need ⇧ still reaches the areas by the physical key', () => {
    const { calls, a } = appSpy();
    expect(appKey(k('&', { code: 'Digit1', meta: true }), true, false, a)).toBe(true);
    expect(appKey(k('2', { code: 'Numpad2', meta: true }), true, false, a)).toBe(true);
    expect(appKey(k('3', { code: 'Numpad3', meta: true }), true, false, a)).toBe(true);
    expect(calls).toEqual(['area player', 'area practice', 'area metronome']);
  });

  it('«?» opens the shortcuts, not while typing and not repeated', () => {
    const { calls, a } = appSpy();
    expect(appKey(k('?', { shift: true }), true, false, a)).toBe(true);
    expect(appKey(k('?', { shift: true, repeat: true }), true, false, a)).toBe(true);
    expect(appKey(k('?'), true, true, a)).toBe(false);
    expect(appKey(k('?', { meta: true }), true, false, a)).toBe(false);
    expect(appKey(k('?', { ctrl: true }), false, false, a)).toBe(false);
    expect(appKey(k('?', { alt: true }), true, false, a)).toBe(false);
    expect(calls).toEqual(['shortcuts']);
  });

  it('keyInput takes what the shortcuts need of a KeyboardEvent', () => {
    const e = { key: 'a', code: 'KeyA', metaKey: true, ctrlKey: false, shiftKey: true, altKey: false, repeat: true };
    expect(keyInput(e as KeyboardEvent)).toEqual({
      key: 'a',
      code: 'KeyA',
      meta: true,
      ctrl: false,
      shift: true,
      alt: false,
      repeat: true,
    });
  });
});

describe('#115 keys of the area Player', () => {
  it('Space plays or pauses only with a track; M mutes', () => {
    const { calls, p } = playerSpy();
    expect(playerKey(k(' ', { code: 'Space' }), true, p)).toBe(true);
    expect(playerKey(k('m'), true, p)).toBe(true);
    expect(calls).toEqual(['playPause', 'mute']);
    const none = playerSpy(false);
    expect(playerKey(k(' ', { code: 'Space' }), true, none.p)).toBe(true);
    expect(none.calls).toEqual([]);
  });

  it('⌘←/→ previous and next (not repeated), with ⇧ 15 s back and forth; ⌘↑/↓ the volume', () => {
    const { calls, p } = playerSpy();
    for (const e of [
      k('ArrowRight', { meta: true }),
      k('ArrowLeft', { meta: true }),
      k('ArrowRight', { meta: true, repeat: true }),
      k('ArrowLeft', { meta: true, repeat: true }),
      k('ArrowRight', { meta: true, shift: true }),
      k('ArrowLeft', { meta: true, shift: true, repeat: true }),
      k('ArrowUp', { meta: true }),
      k('ArrowDown', { meta: true }),
    ]) {
      expect(playerKey(e, true, p)).toBe(true);
    }
    expect(calls).toEqual(['next', 'previous', 'skip 15', 'skip -15', 'volume 0.6', 'volume 0.4']);
  });

  it('⇧⌘↑/↓, ⌘ with ⌥ and other ⌘ keys belong to others', () => {
    const { calls, p } = playerSpy();
    expect(playerKey(k('ArrowUp', { meta: true, shift: true }), true, p)).toBe(false);
    expect(playerKey(k('ArrowDown', { meta: true, shift: true }), true, p)).toBe(false);
    expect(playerKey(k('ArrowRight', { meta: true, alt: true }), true, p)).toBe(false);
    expect(playerKey(k('x', { meta: true }), true, p)).toBe(false);
    expect(playerKey(k('ArrowRight', { ctrl: true }), true, p)).toBe(false);
    expect(playerKey(k('m', { ctrl: true }), true, p)).toBe(false);
    expect(calls).toEqual([]);
  });

  it('⌥S shuffle and ⌥R repeat by the physical key; held keys do not repeat', () => {
    const { calls, p } = playerSpy();
    expect(playerKey(k('ß', { code: 'KeyS', alt: true }), true, p)).toBe(true);
    expect(playerKey(k('®', { code: 'KeyR', alt: true }), true, p)).toBe(true);
    expect(playerKey(k('x', { alt: true }), true, p)).toBe(false);
    expect(playerKey(k('m', { repeat: true }), true, p)).toBe(false);
    expect(playerKey(k('x'), true, p)).toBe(false);
    expect(calls).toEqual(['shuffle', 'repeat']);
  });
});

describe('#30, #31 keys of the areas Practice and Metronome', () => {
  it('←/→ speed, ↑/↓ tempo (⇧: ±10), M, T, Space, S, E and Delete', () => {
    const { calls, p } = practiceSpy();
    for (const e of [
      k('ArrowLeft'),
      k('ArrowRight', { repeat: true }),
      k('ArrowUp'),
      k('ArrowUp', { shift: true }),
      k('ArrowDown'),
      k('ArrowDown', { shift: true }),
      k('m'),
      k('t'),
      k(' ', { code: 'Space' }),
      k('s'),
      k('e'),
      k('Delete'),
      k('Backspace'),
    ]) {
      expect(practiceKey(e, p)).toBe(true);
    }
    expect(calls).toEqual([
      'speed -1',
      'speed 1',
      'bpm 1',
      'bpm 10',
      'bpm -1',
      'bpm -10',
      'metronome',
      'tap',
      'playPause',
      'S',
      'E',
      'delete',
      'delete',
    ]);
  });

  it('without a track only metronome, tap, tempo and Space; ⌘ keys and held letters are not taken', () => {
    const { calls, p } = practiceSpy(false);
    for (const key of ['ArrowLeft', 'ArrowRight', 's', 'e', 'Delete', 'Backspace', 'x'])
      expect(practiceKey(k(key), p)).toBe(false);
    expect(practiceKey(k('m', { meta: true }), p)).toBe(false);
    expect(practiceKey(k('ArrowUp', { ctrl: true }), p)).toBe(false);
    expect(practiceKey(k('m', { repeat: true }), p)).toBe(false);
    expect(practiceKey(k(' ', { code: 'Space', repeat: true }), p)).toBe(false);
    expect(practiceKey(k('ArrowUp', { repeat: true }), p)).toBe(true);
    expect(calls).toEqual(['bpm 1']);
  });
});

describe('#148 #115 shortcuts by character or by physical key', () => {
  it('letters count by the character or by the physical key, whichever matches', () => {
    const { calls, a } = appSpy();
    // Dvorak: «k» lies on the key of V; a Cyrillic layout types «л» on the key of K
    expect(appKey(k('k', { code: 'KeyV', meta: true }), true, false, a)).toBe(true);
    expect(appKey(k('K', { code: 'KeyV', meta: true }), true, false, a)).toBe(true);
    expect(appKey(k('л', { code: 'KeyK', meta: true }), true, false, a)).toBe(true);
    expect(appKey(k('щ', { code: 'KeyO', meta: true }), true, false, a)).toBe(true);
    expect(appKey(k('x', { code: 'KeyX', meta: true }), true, false, a)).toBe(false);
    expect(calls).toEqual(['search', 'search', 'search', 'open']);
  });

  it('the digits count by the character or by the physical key', () => {
    const { calls, a } = appSpy();
    expect(appKey(k('1', { code: 'Numpad1', meta: true }), true, false, a)).toBe(true);
    expect(appKey(k('é', { code: 'Digit2', meta: true }), true, false, a)).toBe(true);
    expect(appKey(k('"', { code: 'Digit3', meta: true }), true, false, a)).toBe(true);
    expect(appKey(k('4', { code: 'Digit4', meta: true }), true, false, a)).toBe(false);
    expect(calls).toEqual(['area player', 'area practice', 'area metronome']);
  });

  it('#148/AK1 ⌘? opens the help by the character «?» or by ⇧ and the key of «/»', () => {
    const calls: string[] = [];
    const a = { ...appSpy().a, help: () => calls.push('help') };
    expect(appKey(k('?', { code: 'Minus', shift: true, meta: true }), true, false, a)).toBe(true);
    expect(appKey(k('/', { code: 'Slash', shift: true, meta: true }), true, false, a)).toBe(true);
    expect(appKey(k('/', { code: 'Slash', meta: true }), true, false, a)).toBe(false);
    expect(appKey(k('?', { code: 'Minus', shift: true, meta: true, repeat: true }), true, false, a)).toBe(true);
    expect(calls).toEqual(['help', 'help']);
  });

  it('a held «?» opens the shortcuts only once, at the first press', () => {
    const { calls, a } = appSpy();
    appKey(k('?', { shift: true, repeat: true }), true, false, a);
    expect(calls).toEqual([]);
    appKey(k('?', { shift: true }), true, false, a);
    expect(calls).toEqual(['shortcuts']);
  });

  it('a held ⌘← or ⌘→ steps only at the first press', () => {
    const { calls, p } = playerSpy();
    playerKey(k('ArrowLeft', { meta: true, repeat: true }), true, p);
    playerKey(k('ArrowRight', { meta: true, repeat: true }), true, p);
    expect(calls).toEqual([]);
    playerKey(k('ArrowLeft', { meta: true }), true, p);
    expect(calls).toEqual(['previous']);
  });
});
