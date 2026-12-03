// #175/AK5: image comparison of the Svelte app with the screenshots of the Flutter app in docs/screenshots/ (three
// widths, light and dark), not a test: the shots of the demo state (?demo=studio, area Practice) are compared pixel by
// pixel in Chromium (no image library), a pixel counts as different when a channel differs by more than the
// tolerance. The state is that of app/tool/screenshots_test.dart: playing (held still), a keyboard on the desktop and
// tablet, none on the phone. Writes the shots, a diff image per pair (different pixels red) and report.md.
// Usage: node e2e/compare.mjs <baseUrl> <outDir> [referenceDir (default docs/screenshots)] [prefix (default studio)]
//        [tolerance 0–255, default 40]
// The reference of the current Flutter layout: screenshots_test.dart with the area Practice, written to referenceDir.
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { pathToFileURL } from 'node:url';

const [base, out, refDir, prefix = 'studio', tol = '40'] = process.argv.slice(2);
const tolerance = Number(tol);
const reference = refDir ? pathToFileURL(`${refDir}/`) : new URL('../../../docs/screenshots/', import.meta.url);
// as screenshots_test.dart: macOS on the desktop, iOS on the tablet (with a keyboard) and the phone
const sizes = { desktop: [1280, 800, 'mac'], tablet: [820, 1180, 'ios'], phone: [390, 844, 'ios'] };
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const rows = [];
for (const [name, [w, h, platform]] of Object.entries(sizes)) {
  for (const theme of ['dark', 'light']) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await page.goto(`${base}/?demo=studio&lang=en&platform=${platform}&theme=${theme}`);
    if (name === 'tablet') await page.keyboard.press('Shift'); // a hardware keyboard: the shortcut badges
    await page.getByTestId('area:practice').first().click();
    // playing, held at 51.3 s: the clock of the fake core stands still
    await page.evaluate(() => {
      const w = globalThis.woodshed;
      w.core.advance = () => {};
      w.core.playing = true;
      w.controller.player.tick();
    });
    await page.waitForTimeout(400); // the waveform arrives after the first frames
    const shot = await page.screenshot();
    writeFileSync(join(out, `svelte-${name}-${theme}.png`), shot);
    const ref = readFileSync(new URL(`${prefix}-${name}-${theme}.png`, reference));
    const result = await page.evaluate(
      async ([a, b, t]) => {
        const load = async (b64) => {
          const img = new Image();
          img.src = `data:image/png;base64,${b64}`;
          await img.decode();
          return img;
        };
        const [ia, ib] = await Promise.all([load(a), load(b)]);
        const cw = Math.max(ia.width, ib.width);
        const ch = Math.max(ia.height, ib.height);
        const pixels = (img) => {
          const c = new OffscreenCanvas(cw, ch);
          const g = c.getContext('2d');
          g.drawImage(img, 0, 0);
          return g.getImageData(0, 0, cw, ch).data;
        };
        const pa = pixels(ia);
        const pb = pixels(ib);
        const diff = new OffscreenCanvas(cw, ch);
        const g = diff.getContext('2d');
        const d = g.createImageData(cw, ch);
        let different = 0;
        for (let i = 0; i < pa.length; i += 4) {
          const delta = Math.max(
            Math.abs(pa[i] - pb[i]),
            Math.abs(pa[i + 1] - pb[i + 1]),
            Math.abs(pa[i + 2] - pb[i + 2]),
          );
          const grey = (pa[i] + pa[i + 1] + pa[i + 2]) / 3;
          if (delta > t) {
            different++;
            d.data.set([255, 0, 0, 255], i);
          } else d.data.set([grey, grey, grey, 96], i);
        }
        g.putImageData(d, 0, 0);
        const blob = await diff.convertToBlob({ type: 'image/png' });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let s = '';
        for (const x of bytes) s += String.fromCharCode(x);
        return {
          share: different / (cw * ch),
          diff: btoa(s),
          sameSize: ia.width === ib.width && ia.height === ib.height,
        };
      },
      [shot.toString('base64'), ref.toString('base64'), tolerance],
    );
    writeFileSync(join(out, `diff-${name}-${theme}.png`), Buffer.from(result.diff, 'base64'));
    rows.push(`| ${name} | ${theme} | ${(result.share * 100).toFixed(1)} % | ${result.sameSize ? 'yes' : 'no'} |`);
    await page.close();
  }
}
await browser.close();
const report = [
  `# Image comparison (#175/AK5), tolerance ${String(tolerance)} per channel`,
  '',
  '| Width | Theme | Different pixels | Same size |',
  '|---|---|---|---|',
  ...rows,
  '',
].join('\n');
writeFileSync(join(out, 'report.md'), report);
console.log(report);
