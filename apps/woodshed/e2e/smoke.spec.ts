// #175/AK4: smoke test as app/integration_test/app_smoke_test.dart (#13/AK1, #17/AK7, #30/AK13), against the browser
// build with the fake platform: start, import, play/pause, loop with «S here» and «E here», tempo; then play/pause in
// every size. The core is the demo's fake with a running clock, not the real one (that is M9).
import { expect, test } from '@playwright/test';
import { importTrack, showArea, sizes, start, state, text, until, withHook } from './app.ts';

test('#175/AK4 (#13/AK1, #17/AK7) start, import, play/pause, loop, tempo', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await start(page);
  await expect(page.getByText(await text(page, 'library'), { exact: true }).first()).toBeVisible();
  expect((await state(page)).hasTrack).toBe(false);

  await importTrack(page, 'Sine test tone');
  await expect(page.getByTestId('track:Sine test tone')).toBeVisible();
  await showArea(page, 'practice');
  await expect(page.getByTestId('card:loop')).toBeVisible();

  // play/pause with the button; #115/AK12: a pause in Practice goes back to the start of the track
  await page.getByTestId('playPause').click();
  await until(page, (s) => s.playing && s.position > 0.2, 'playing');
  await page.getByTestId('playPause').click();
  const paused = await until(page, (s) => !s.playing && s.position === 0, 'paused');

  // loop with the «here» buttons: start where playback paused, end at least 1 s later while playing
  const begin = paused.position;
  await page.getByTestId('here:Anfang').click();
  let s = await state(page);
  expect(s.loopEnabled).toBe(true);
  expect(s.loopStart).toBe(begin);
  await page.getByTestId('playPause').click();
  await until(page, (x) => x.position >= begin + 1.2, 'start + 1.2 s');
  await page.getByTestId('here:Ende').click();
  s = await state(page);
  expect(s.loopEnd).toBeGreaterThanOrEqual(begin + 1.2);
  expect(s.activeLoop).toEqual([begin, s.loopEnd]);
  await expect(page.getByTestId('loopInfo')).toHaveText(
    new RegExp(`^${await text(page, 'loopLength', { seconds: s.loopEnd - begin })}`),
  );
  await until(page, (x) => x.position < begin + 0.5, 'jump back');
  expect((await state(page)).playing).toBe(true);
  await page.getByTestId('playPause').click();
  await until(page, (x) => !x.playing, 'paused in the loop');

  // tempo: speed card on, preset 0.75×
  expect((await state(page)).speedEnabled).toBe(false);
  await page.getByTestId(`switch:${await text(page, 'speed')}`).click();
  await until(page, (x) => x.speedEnabled, 'speed on');
  await page.getByTestId('preset:0.75').click();
  s = await state(page);
  expect(s.speed).toBe(0.75);
  await expect(page.getByTestId('speedValue')).toHaveText(await text(page, 'rate', { rate: 0.75 }));
});

test('#175/AK4 (#30/AK13) play/pause in every size', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await start(page);
  await importTrack(page, 'Sine test tone');
  for (const name of ['desktop', 'tablet', 'phone'] as const) {
    await page.setViewportSize(sizes[name]);
    await expect(page.getByTestId(`layout:${name}`)).toBeVisible();
    await showArea(page, 'practice');
    await expect(page.getByTestId('waveformOverview')).toBeVisible();
    await expect(page.getByTestId('waveformDetail')).toBeVisible();
    await showArea(page, 'player');
    if (name === 'phone') await page.getByTestId('openPlayer').click();
    await withHook(page, (w) => w.controller.player.seek(0), null);
    await until(page, (x) => x.position === 0, `${name}: at 0`);
    await page.getByTestId('playPause').click();
    const reached = (await until(page, (x) => x.playing && x.position > 0.2, `${name}: playing`)).position;
    await page.getByTestId('playPause').click();
    const s = await until(page, (x) => !x.playing, `${name}: paused`);
    // #106/AK2: a pause in Player keeps the position reached
    expect(s.position, name).toBeGreaterThanOrEqual(reached);
    if (name === 'phone') await page.getByTestId('backToLibrary').click();
  }
});

test('#175/AK4 (#99/AK4) recording button on the desktop and tablet', async ({ page }) => {
  for (const name of ['desktop', 'tablet'] as const) {
    await page.setViewportSize(sizes[name]);
    await start(page, { recording: '1' });
    await expect(page.getByTestId(`layout:${name}`)).toBeVisible();
    await expect(page.getByTestId('recordingButton')).toHaveCount(1);
  }
});
