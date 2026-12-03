// #144/AK3 (#176): the attribute lang of <html> is the language the app shows, as
// app/test/web/document_language_web_test.dart; the pseudo language of the tests counts as English.
import { expect, test } from '@playwright/test';
import { start } from './app.ts';

for (const [lang, expected] of [
  ['de', 'de'],
  ['en', 'en'],
  ['pseudo', 'en'],
] as const) {
  test(`#144/AK3 lang of the page for ${lang}`, async ({ page }) => {
    await start(page, { lang });
    await expect(page.locator('html')).toHaveAttribute('lang', expected);
  });
}
