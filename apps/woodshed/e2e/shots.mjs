// Screenshots of the demo state (?demo=studio) for review; not a test. Usage: node e2e/shots.mjs <baseUrl> <outDir>
import { chromium } from '@playwright/test';
const [base, out] = process.argv.slice(2);
const sizes = { desktop: [1280, 800, 'mac'], tablet: [820, 1180, 'ios'], phone: [390, 844, 'ios'] };
const browser = await chromium.launch();
for (const [name, [w, h, platform]] of Object.entries(sizes)) {
  for (const theme of ['dark', 'light']) {
    for (const area of ['player', 'practice']) {
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(`${base}/?demo=studio&lang=en&platform=${platform}&theme=${theme}`);
      await page.waitForTimeout(400);
      if (area === 'practice') {
        const b = page.getByRole('button', { name: 'Practice', exact: true });
        if (await b.count()) await b.first().click();
        else await page.getByText('Practice', { exact: true }).first().click();
        await page.waitForTimeout(300);
      }
      await page.screenshot({ path: `${out}/svelte-${name}-${area}-${theme}.png` });
      if (errors.length) console.log(name, theme, area, errors);
      await page.close();
    }
  }
}
await browser.close();
