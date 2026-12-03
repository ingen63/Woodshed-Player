// #175/AK4 (M8): Playwright against the browser build (dist/, `vite build` first) with the fake platform of the demo
// (src/demo/demo-app.ts). Run: make test-e2e.
import { defineConfig, devices } from '@playwright/test';

const port = 4319;

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.ts',
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  reporter: [['dot']],
  use: { baseURL: `http://127.0.0.1:${String(port)}`, ...devices['Desktop Chrome'] },
  webServer: {
    command: `node node_modules/vite/bin/vite.js preview --port ${String(port)} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${String(port)}`,
    reuseExistingServer: false,
  },
});
