// #168: the WASM core of the web app (built by app/tool/build_web_core.sh into app/web/wp_core) and its
// worklet from packages/audio-core/web, copied next to the page.
import { cpSync, existsSync, mkdirSync } from 'node:fs';

const out = 'public/wp_core';
mkdirSync(out, { recursive: true });
const wasm = '../../app/web/wp_core/wp_core_web.wasm';
if (!existsSync(wasm)) {
  console.error(`${wasm} missing: build it first with app/tool/build_web_core.sh`);
  process.exit(1);
}
cpSync(wasm, `${out}/wp_core_web.wasm`);
for (const f of ['wp_core_web.mjs', 'wp_worklet.js']) cpSync(`../../packages/audio-core/web/${f}`, `${out}/${f}`);
