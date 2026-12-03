// #174 (docs/UMBAUPLAN-TAURI.md, M7): writes the ICU JSON and the types of the keys from the ARB files
// (packages/i18n/l10n/, #189) to packages/i18n/src/generated/. With --check it only compares and exits with 1 if a file is out of date.
// Run: node tools/arb-to-json.ts [--check]   (or: pnpm --filter @woodshed/i18n run generate)
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { generate, type Arb } from '../packages/i18n/src/arb.ts';

const root = join(import.meta.dirname, '..');
const arbDir = join(root, 'packages/i18n/l10n');
const outDir = join(root, 'packages/i18n/src/generated');

const arbs = new Map<string, Arb>();
for (const name of readdirSync(arbDir)) {
  const m = /^app_(\w+)\.arb$/.exec(name);
  if (m !== null) arbs.set(m[1] as string, JSON.parse(readFileSync(join(arbDir, name), 'utf8')) as Arb);
}

const check = process.argv.includes('--check');
const stale: string[] = [];
mkdirSync(outDir, { recursive: true });
for (const [name, contents] of generate(arbs)) {
  const path = join(outDir, name);
  const current = existsSync(path) ? readFileSync(path, 'utf8') : null;
  if (current === contents) continue;
  stale.push(name);
  if (!check) writeFileSync(path, contents);
}
if (check && stale.length > 0) {
  console.error(`out of date: ${stale.join(', ')} (run: node tools/arb-to-json.ts)`);
  process.exit(1);
}
console.log(check ? 'up to date' : `written: ${stale.length === 0 ? 'nothing (up to date)' : stale.join(', ')}`);
