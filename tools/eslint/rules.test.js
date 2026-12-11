// #169/AK5: negative tests of the architecture rules in eslint.config.js; each rule fails on a deliberate violation.
// Run by `make lint-ts`: node --test tools/eslint/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ESLint } from 'eslint';

const eslint = new ESLint();

/** Messages of [code] linted as if it stood at [path] (relative to the repository). */
async function lint(path, code) {
  const [result] = await eslint.lintText(code, { filePath: path });
  return result.messages.map((m) => `${m.ruleId}: ${m.message}`);
}

const only = async (path, code, rule) => {
  const messages = await lint(path, code);
  assert.ok(
    messages.some((m) => m.startsWith(rule)),
    `${rule} expected for ${path}, got ${JSON.stringify(messages)}`,
  );
};

test('#169/AK5 R-A1: domain logic does not import Tauri', async () => {
  await only(
    'packages/storage/src/x.ts',
    "import { invoke } from '@tauri-apps/api/core';\nvoid invoke;\n",
    'no-restricted-imports',
  );
  await only('apps/woodshed/src/lib/domain/x.ts', "import '@tauri-apps/api/core';\n", 'no-restricted-imports');
});

test('#202/AK2 R-A1: domain logic and its packages import neither Svelte nor the app', async () => {
  for (const path of [
    'packages/recording/src/x.ts',
    'packages/storage/src/x.ts',
    'apps/woodshed/src/lib/domain/x.ts',
  ]) {
    await only(path, "import { tick } from 'svelte';\nvoid tick;\n", 'no-restricted-imports');
    await only(path, "import { writable } from 'svelte/store';\nvoid writable;\n", 'no-restricted-imports');
    await only(path, "import View from './View.svelte';\nvoid View;\n", 'no-restricted-imports');
    await only(path, "import '@woodshed/app';\n", 'no-restricted-imports');
  }
  await only(
    'packages/recording/src/x.ts',
    "import { AppController } from '../../../apps/woodshed/src/lib/app/app-controller';\nvoid AppController;\n",
    'no-restricted-imports',
  );
  await only('packages/recording/src/x.ts', 'export const d = document;\n', 'no-restricted-globals');
  await only('packages/recording/src/x.ts', "import '@tauri-apps/api/window';\n", 'no-restricted-imports');
  // the app itself may use Svelte
  assert.deepEqual(await lint('apps/woodshed/src/lib/app/x.ts', "import { tick } from 'svelte';\nvoid tick;\n"), []);
});

test('#169/AK5 R-A1: domain logic does not use window, document or navigator', async () => {
  for (const name of ['window', 'document', 'navigator']) {
    await only('packages/sync/src/x.ts', `export const x = ${name};\n`, 'no-restricted-globals');
  }
});

test('#169/AK5 R-A1: the platform package may use the browser and Tauri', async () => {
  assert.deepEqual(
    await lint('packages/platform/src/x.ts', "import '@tauri-apps/api/core';\nexport const n = navigator;\n"),
    [],
  );
});

test('#169/AK5 R-A2: only audio-web and tauri-audio speak to the core', async () => {
  await only('packages/storage/src/x.ts', "import '../../audio-web/wasm/wp_core_web.mjs';\n", 'no-restricted-imports');
  await only('apps/woodshed/src/x.ts', "export const c = 'plugin:audio|play';\n", 'no-restricted-syntax');
  assert.deepEqual(await lint('packages/audio-web/src/x.ts', "import '../../audio-web/wasm/wp_core_web.mjs';\n"), []);
});

test('#169/AK5 R-A4: no UI text in Svelte templates', async () => {
  await only('apps/woodshed/src/X.svelte', '<p>Play</p>\n', 'woodshed/no-ui-text');
  await only('apps/woodshed/src/X.svelte', '<button title="Loop"></button>\n', 'woodshed/no-ui-text');
  await only('packages/ui-kit/src/X.svelte', '<img alt="Waveform" src="w.png" />\n', 'woodshed/no-ui-text');
});

test('#169/AK5 R-A4: no UI text assigned to the page in code', async () => {
  await only(
    'apps/woodshed/src/x.ts',
    "export const f = (e: HTMLElement) => { e.textContent = 'Play'; };\n",
    'woodshed/no-ui-text',
  );
  await only(
    'apps/woodshed/src/x.ts',
    'export const f = (e: HTMLElement, n: number) => { e.title = `${n} tracks`; };\n',
    'woodshed/no-ui-text',
  );
});

test('#169/AK5 R-A4: numbers, symbols, styles and translated texts are fine', async () => {
  const ok = [
    '<p>{label}</p>\n<span>0:00 / –</span>\n',
    '<button title={t.loop}></button>\n',
    '<style>\n  p { color: red; }\n</style>\n',
  ];
  for (const code of ok)
    assert.deepEqual(
      await lint(
        'apps/woodshed/src/X.svelte',
        `<script lang="ts">\n  const label = ''; const t = { loop: '' };\n</script>\n${code}`,
      ),
      [],
    );
  assert.deepEqual(
    await lint('apps/woodshed/src/x.ts', "export const f = (e: HTMLElement) => { e.textContent = '0:00'; };\n"),
    [],
  );
});
