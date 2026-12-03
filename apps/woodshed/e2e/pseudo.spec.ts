// #175/AK4: the app in the pseudo language (packages/i18n/src/pseudo.ts: every text marked ⟦…⟧ and 40 % longer) in
// every size with a loaded track, as app/integration_test/pseudo_locale_test.dart (#13/AK7): no text of the app is cut
// off (its box or a box around it clips it sideways, or it ends in an ellipsis) and the page does not overflow sideways.
import { expect, test } from '@playwright/test';
import { cutTexts, importTrack, showArea, sizes, start, withHook } from './app.ts';

test('#175/AK4 (#13/AK7) pseudo language: nothing cut off or overflowing', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await start(page, { lang: 'pseudo' });
  const marked = await page.evaluate(() => document.body.innerText.split('⟦').length - 1);
  expect(marked).toBeGreaterThan(5);
  await importTrack(page, 'Sine test tone');
  await withHook(
    page,
    (w) => {
      w.controller.player.setLoopStart(0.5);
      w.controller.player.setLoopEnd(2.0);
    },
    null,
  );
  for (const name of ['desktop', 'tablet', 'phone'] as const) {
    await page.setViewportSize(sizes[name]);
    await expect(page.getByTestId(`layout:${name}`)).toBeVisible();
    expect(await cutTexts(page), `${name}: library`).toEqual([]);
    if (name === 'phone') {
      await page.getByTestId('openPlayer').click();
      expect(await cutTexts(page), 'phone player').toEqual([]);
    }
    for (const area of ['practice', 'metronome', 'player'] as const) {
      await showArea(page, area);
      expect(await cutTexts(page), `${name} ${area}`).toEqual([]);
    }
    if (name === 'phone') await page.getByTestId('backToLibrary').click();
  }
});
