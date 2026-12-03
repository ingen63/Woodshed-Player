// #169: Vite with Svelte 5, no SvelteKit (BP8). Port fixed for `tauri dev`.
// #176 (M9): the build info of the window title comes from WP_GIT_TAG, WP_BUILD_DATE and WP_GIT_COMMIT (as the
// --dart-define of the Flutter app); the files of the WASM core lie in public/wp_core/ (app/tool/build_web_core.sh).
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [svelte()],
  envPrefix: ['VITE_', 'WP_'],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  test: { include: ['src/**/*.test.ts'] },
});
