// #177/AK2: the step of the new app in the cross test of the sync (tools/sync_cross_test.sh), apart from the tests of
// the package: it needs the files of the Flutter step before it.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // run from the root of the repository (tools/sync_cross_test.sh)
  test: { include: ['packages/sync/cross/sync-cross.step.ts'] },
});
