// #41/AK2 (#176, BP6): the service worker of the web build sets COOP/COEP. The first visit reloads once, after that
// the page is cross-origin isolated (SharedArrayBuffer for the WASM core); without service workers the app starts
// anyway, without isolation. The demo registers the worker only with ?sw=1 (src/main.ts).
import { expect, test } from '@playwright/test';

const url = '/?lang=en&platform=mac&demo=1&sw=1';
const layout = '[data-testid^="layout:"]';

test('#41/AK2 after the second load the app is cross-origin isolated', async ({ page }) => {
  const loads: string[] = [];
  page.on('load', () => loads.push(page.url()));
  await page.goto(url);
  await expect(page.locator(layout)).toHaveCount(1);
  expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);
  expect(loads.length).toBe(2); // the first load without the worker, the reload with it
  expect(await page.evaluate(() => typeof SharedArrayBuffer)).toBe('function');
  expect(await page.evaluate(() => sessionStorage.getItem('wp-isolation-reload'))).toBeNull();

  // the next start is isolated at once, served through the worker
  await page.reload();
  await expect(page.locator(layout)).toHaveCount(1);
  expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(true);
  expect(loads.length).toBe(3);
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(new URL(scope).pathname).toBe('/');
});

test.describe('without service workers', () => {
  test.use({ serviceWorkers: 'block' });

  test('#41/AK2 the app starts without isolation', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(url);
    // the worker never becomes active: the start waits readyTimeoutMs (5 s, src/boot/isolation.ts)
    await expect(page.locator(layout)).toHaveCount(1, { timeout: 15_000 });
    expect(await page.evaluate(() => self.crossOriginIsolated)).toBe(false);
    expect(errors).toEqual([]);
  });
});
