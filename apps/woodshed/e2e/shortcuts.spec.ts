// #175/AK4: keyboard shortcuts as app/integration_test/shortcuts_test.dart (#13/AK1, #115/AK11), against the browser
// build with the fake platform: in Player space, ⌥S, ⌥R, M, ⌘↑; ⌘2 to Practice; there space, S/E, ←/→, ↑/↓ (⇧: ±10),
// T with a clock set by the test, M for the metronome. Then ⌘? opens the help (#148/AK1, no menu bar in the browser)
// and «?» the shortcuts. On Windows and Linux Ctrl takes the place of ⌘.
import { expect, test } from '@playwright/test';
import { importTrack, sizes, start, state, until, withHook } from './app.ts';

for (const [platform, command] of [
  ['mac', 'Meta'],
  ['windows', 'Control'],
] as const) {
  test(`#175/AK4 (#13/AK1) keyboard shortcuts (${platform})`, async ({ page }) => {
    await page.setViewportSize(sizes.desktop);
    await start(page, { platform });
    await importTrack(page, 'Sine test tone');
    const k = page.keyboard;

    // #115/AK11 area Player: space keeps the position at a pause
    let s = await state(page);
    expect(s.area).toBe('player');
    await k.press('Space');
    await until(page, (x) => x.playing && x.position > 0.2, 'playing');
    await k.press('Space');
    s = await until(page, (x) => !x.playing, 'paused');
    expect(s.position).toBeGreaterThan(0.2);
    await k.press('Alt+KeyS');
    await until(page, (x) => x.shuffle, 'shuffle on');
    await k.press('Alt+KeyR');
    await until(page, (x) => x.repeat === 'list', 'repeat list');
    await withHook(page, (w) => w.controller.player.setVolume(0), null);
    await k.press('KeyM'); // silent: back to full
    await until(page, (x) => x.volume === 1, 'full');
    await k.press('KeyM');
    await until(page, (x) => x.volume === 0, 'muted');
    await k.press(`${command}+ArrowUp`);
    await until(page, (x) => Math.abs(x.volume - 0.1) < 1e-9, 'louder');
    await withHook(page, (w) => w.controller.player.setVolume(0), null);
    expect((await state(page)).metronomeRunning).toBe(false); // M is not the metronome in Player

    // ⌘2: the area Practice
    await k.press(`${command}+Digit2`);
    await until(page, (x) => x.area === 'practice', 'practice');

    // space: play, again: pause (#115/AK12: back to the start)
    await k.press('Space');
    await until(page, (x) => x.playing && x.position > 0.2, 'playing');
    await k.press('Space');
    s = await until(page, (x) => !x.playing && x.position === 0, 'paused at 0');

    // S: loop start at the paused playhead; E at least 1 s later while playing: loop end, jump back
    const begin = s.position;
    await k.press('KeyS');
    s = await until(page, (x) => x.loopEnabled, 'loop on');
    expect(s.loopStart).toBe(begin);
    await k.press('Space');
    await until(page, (x) => x.position >= begin + 1.2, 'start + 1.2 s');
    await k.press('KeyE');
    s = await until(page, (x) => x.loopEnd >= begin + 1.2, 'loop end');
    expect(s.activeLoop).toEqual([begin, s.loopEnd]);
    await until(page, (x) => x.position < begin + 0.5, 'jump back');
    await k.press('Space');
    await until(page, (x) => !x.playing, 'paused in the loop');

    // → and ←: speed in steps of 0.05, switches the speed on (1.0 → 1.05 → 0.95)
    await k.press('ArrowRight');
    s = await until(page, (x) => x.speedEnabled, 'speed on');
    expect(s.speed).toBeCloseTo(1.05, 9);
    await k.press('ArrowLeft');
    await k.press('ArrowLeft');
    await until(page, (x) => Math.abs(x.speed - 0.95) < 1e-9, 'speed 0.95');

    // ↑/↓: metronome ±1, with shift ±10
    await withHook(page, (w) => w.controller.metronome.setBpm(100), null);
    await k.press('ArrowUp');
    await until(page, (x) => x.bpm === 101, 'bpm 101');
    await k.press('ArrowDown');
    await k.press('ArrowDown');
    await until(page, (x) => x.bpm === 99, 'bpm 99');
    await k.press('Shift+ArrowUp');
    await until(page, (x) => x.bpm === 109, 'bpm 109');

    // T: taps 0.5 s apart on the clock of the test = 120 BPM
    await withHook(page, (w) => (w.tapClock.now = 1_000_000), null);
    await k.press('KeyT');
    await withHook(page, (w) => (w.tapClock.now = 1_000_500), null);
    await k.press('KeyT');
    await until(page, (x) => x.bpm === 120, 'bpm 120');

    // M: metronome on, again: off
    await k.press('KeyM');
    await until(page, (x) => x.metronomeRunning, 'metronome running');
    await k.press('KeyM');
    await until(page, (x) => !x.metronomeRunning, 'metronome stopped');

    // #148/AK1: ⌘? opens the help (the browser has no menu bar), Escape closes it; «?» the shortcuts
    await k.press(`${command}+Shift+Slash`);
    await expect(page.getByTestId('helpPage')).toBeVisible();
    await k.press('Escape');
    await expect(page.getByTestId('helpPage')).toHaveCount(0);
    await k.press('Shift+Slash');
    await expect(page.getByTestId('shortcutsDialog')).toBeVisible();
    await k.press('Escape');
    await expect(page.getByTestId('shortcutsDialog')).toHaveCount(0);
  });
}
