// #169: Vite with Svelte 5, no SvelteKit (BP8). Port fixed for `tauri dev`.
// #176 (M9): the build info of the window title comes from WP_GIT_TAG, WP_BUILD_DATE and WP_GIT_COMMIT (as the
// --dart-define of the Flutter app); the files of the WASM core lie in public/wp_core/ (app/tool/build_web_core.sh).
// Relative paths (base ./): the web app lives under …/Woodshed-Player/app/ (invariant 1). The web build (every mode
// but «tauri», which `tauri build` uses) gets the service worker (BP6, src/sw/sw.ts, built as sw.js with the file
// list of the build) and the Content Security Policy of the web app (#58, as app/web/index.html); Tauri sets its own
// CSP (tauri.conf.json, BP4).
import { svelte } from '@sveltejs/vite-plugin-svelte';
import type { Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

/** #58: only the own origin and the API and sign-in hosts of the cloud providers (#38). */
export const webCsp = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "connect-src 'self' https://www.googleapis.com https://oauth2.googleapis.com https://accounts.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

/** Writes the CSP of the web app into the built page. */
const csp: Plugin = {
  name: 'woodshed-web-csp',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: webCsp }, injectTo: 'head-prepend' },
  ],
};

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [
    svelte(),
    ...(mode === 'tauri'
      ? []
      : [
          csp,
          VitePWA({
            strategies: 'injectManifest',
            srcDir: 'src/sw',
            filename: 'sw.ts',
            injectRegister: false,
            manifest: false,
            injectManifest: {
              globPatterns: ['**/*.{html,js,mjs,css,wasm,png,json,ttf}'],
              maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
            },
          }),
        ]),
  ],
  envPrefix: ['VITE_', 'WP_'],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  test: {
    include: ['src/**/*.test.ts'],
    // #202: the tests of the app check @woodshed/recording through its adapter. The package from its source in this
    // tree, not through the link in node_modules: in Stryker's copy (make mutants-ts) they then test the mutated one.
    alias: {
      '@woodshed/recording': decodeURIComponent(
        new URL('../../packages/recording/src/index.ts', import.meta.url).pathname,
      ),
    },
  },
}));
