// #175/AK4: the app in the pseudo language (packages/i18n/src/pseudo.ts: every text marked ⟦…⟧ and 40 % longer) in
// every size with a loaded track, as app/integration_test/pseudo_locale_test.dart (#13/AK7): no text of the app is cut
// off (its box or a box around it clips it sideways, or it ends in an ellipsis) and the page does not overflow sideways.
import { expect, type Page, test } from '@playwright/test';
import { importTrack, showArea, sizes, start, withHook } from './app.ts';

/** The texts of the app that are cut off on screen, with the reason. */
function cutTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const cut: string[] = [];
    const clips = (s: CSSStyleDeclaration): boolean => s.overflowX !== 'visible' || s.overflow !== 'visible';
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
      const t = n.textContent ?? '';
      if (!t.includes('⟦')) continue;
      const el = n.parentElement;
      if (el === null) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue; // not shown
      const style = getComputedStyle(el);
      if (style.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) {
        cut.push(`ellipsis: ${t.trim()}`);
        continue;
      }
      for (let a: HTMLElement | null = el; a !== null && a !== document.body; a = a.parentElement) {
        const s = getComputedStyle(a);
        if (!clips(s) || s.overflowX === 'auto' || s.overflowX === 'scroll') continue;
        const b = a.getBoundingClientRect();
        if (r.right > b.right + 1 || r.left < b.left - 1) {
          cut.push(`clipped by ${a.className || a.tagName}: ${t.trim()}`);
          break;
        }
      }
    }
    if (document.documentElement.scrollWidth > innerWidth + 1) cut.push('page overflows sideways');
    return cut;
  });
}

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
