import { defineConfig } from 'vite';

// COOP/COEP like the web app's service worker (BP6), so the page runs cross-origin isolated.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  clearScreen: false,
  server: { headers: isolation },
  preview: { headers: isolation },
  build: { target: 'es2022' },
});
