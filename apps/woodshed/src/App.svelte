<!-- #169: empty root view; the views follow from M5 on (texts only through @woodshed/i18n, R-A4). -->
<script lang="ts">
  import { appName } from './lib/domain/index.ts';

  // The window title comes from tauri.conf.json; the name is the accessible label of the empty view.
  const label = appName;
</script>

<main aria-label={label}></main>

<style>
  main {
    min-height: 100vh;
  }
</style>
