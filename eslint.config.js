// #169 (docs/UMBAUPLAN-TAURI.md, M2): ESLint for the TypeScript and Svelte parts, with the architecture rules
// R-A1, R-A2 and R-A4 (R-A3 and R-A5: tools/architecture_check.py). Negative tests: tools/eslint/rules.test.js.
import svelte from 'eslint-plugin-svelte';
import tseslint from 'typescript-eslint';
import woodshed from './tools/eslint/woodshed-rules.js';

/** R-A1: domain logic knows neither Tauri nor the browser. */
const DOMAIN = [
  'packages/storage/src/**',
  'packages/sync/src/**',
  // #202: the recordings without the app
  'packages/recording/src/**',
  'apps/woodshed/src/lib/domain/**',
];
/** R-A2: only these speak to the audio core. */
const CORE_CLIENTS = ['packages/audio-web/**', 'packages/tauri-audio/**'];
/** R-A4: code that renders the user interface. */
const UI = ['apps/woodshed/src/**', 'packages/ui-kit/src/**'];

const coreImports = {
  group: ['**/audio-core/**', '**/wp_core*'],
  message: 'R-A2: only @woodshed/audio-web and tauri-audio speak to the audio core.',
};
const tauriImports = {
  group: ['@tauri-apps/*'],
  message: 'R-A1: domain logic does not import Tauri; go through @woodshed/platform.',
};
/** R-A1 (#202/AK2): domain logic and its packages depend neither on Svelte nor on the app. */
const appImports = {
  group: ['svelte', 'svelte/*', '**/*.svelte', '@woodshed/app', '@woodshed/app/*', '**/apps/**'],
  message: 'R-A1: domain logic does not import Svelte or the app; the app adapts to it (e.g. RecordingHost).',
};
const browserGlobals = ['window', 'document', 'navigator'].map((name) => ({
  name,
  message: `R-A1: domain logic does not use «${name}»; go through @woodshed/platform.`,
}));
const corePluginCommand = {
  selector: 'Literal[value=/^plugin:audio\\|/]',
  message: 'R-A2: only @woodshed/audio-web and tauri-audio speak to the audio core.',
};

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/target/**',
      '**/gen/**',
      'app/**',
      'apps/spike/**',
      'packages/audio-core/**',
      'packages/audio-web/wasm/**',
      // #176: copies of packages/audio-web/wasm and the WASM build (app/tool/build_web_core.sh)
      'apps/woodshed/public/wp_core/**',
      'WoodshedPlayer/**',
      'web/**',
      'site/**',
      'local/**',
      'tools/**/fixtures/**',
    ],
  },
  { files: ['**/*.{ts,js}'], extends: [tseslint.configs.recommended] },
  {
    files: ['**/*.svelte'],
    extends: [svelte.configs['flat/recommended']],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
  },
  {
    files: ['**/*.{ts,js,svelte}'],
    ignores: CORE_CLIENTS,
    rules: {
      'no-restricted-imports': ['error', { patterns: [coreImports] }],
      'no-restricted-syntax': ['error', corePluginCommand],
    },
  },
  {
    files: DOMAIN,
    rules: {
      'no-restricted-imports': ['error', { patterns: [coreImports, tauriImports, appImports] }],
      'no-restricted-globals': ['error', ...browserGlobals],
    },
  },
  {
    files: UI,
    plugins: { woodshed },
    rules: { 'woodshed/no-ui-text': 'error' },
  },
);
