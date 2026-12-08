// #169: all Vitest projects of the workspace in one run (used by Stryker, make mutants-ts).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      'packages/{audio-web,tauri-audio,platform,recording,storage,sync,ui-kit,i18n,test-kit}',
      'apps/woodshed',
    ],
  },
});
