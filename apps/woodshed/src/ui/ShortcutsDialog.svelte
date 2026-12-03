<!-- #175 (#148): the keyboard shortcuts as a dialog of their own, grouped by area (ShortcutsDialog of help_page.dart). -->
<script lang="ts">
  import { app } from '../lib/ui/app-context.ts';
  import {
    shortcutActionLabel,
    shortcutGroupLabel,
    shortcutGroups,
    shortcutKeyLabel,
    shortcutTable,
  } from '../lib/ui/shortcut-table.ts';

  let { close }: { close: () => void } = $props();
  const { l, platform } = app();
</script>

<div class="shortcuts" data-testid="shortcutsDialog">
  <h2>{l.t('helpShortcutsTitle')}</h2>
  <div class="scroll">
    {#each shortcutGroups as g (g)}
      <h3 data-testid="shortcutGroup:{g}">{shortcutGroupLabel(l, g)}</h3>
      {#each shortcutTable.filter((r) => r.group === g) as row (row.action)}
        <div class="row" data-testid="shortcut:{row.action}">
          <span class="keys ws-number">{row.keys.map((k) => shortcutKeyLabel(l, platform, k)).join(' / ')}</span>
          <span>{shortcutActionLabel(l, row.action)}</span>
        </div>
      {/each}
    {/each}
  </div>
  <div class="actions">
    <button class="text-button" data-testid="shortcutsClose" onclick={close}>{l.t('close')}</button>
  </div>
</div>

<style>
  .shortcuts {
    display: flex;
    flex-direction: column;
    max-height: calc(100vh - 80px);
  }
  h2 {
    margin: 0 0 4px;
    font-size: 20px;
    font-weight: 600;
  }
  .scroll {
    overflow: auto;
  }
  h3 {
    margin: 12px 0 8px;
    font-size: 14px;
    font-weight: 700;
  }
  .row {
    display: flex;
    gap: 12px;
    padding: 3px 0;
  }
  .keys {
    flex: none;
    width: 170px;
    font-size: 13px;
    color: var(--ws-amber);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 12px;
  }
  .text-button {
    border: none;
    background: transparent;
    color: var(--ws-amber);
    font-weight: 600;
    padding: 8px 12px;
  }
</style>
