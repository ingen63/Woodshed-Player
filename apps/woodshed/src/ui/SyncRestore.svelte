<!-- #175 (#54/AK9): the backups of this device, newest first; the chosen one becomes the state of all devices. -->
<script lang="ts">
  import type { CloudBackup } from '../lib/app/cloud-account.ts';
  import { app } from '../lib/ui/app-context.ts';
  import { syncTime } from '../lib/ui/sync-settings.ts';

  let { close }: { close: (b: CloudBackup | null) => void } = $props();
  const { c, l } = app();
  const list = c.cloud.backups();
</script>

<div class="restore" data-testid="syncRestoreDialog">
  <h2>{l.t('syncRestoreTitle')}</h2>
  {#await list}
    <div class="wait" role="progressbar"></div>
  {:then backups}
    {#if backups.length === 0}
      <p data-testid="syncRestoreNone">{l.t('syncRestoreNone')}</p>
    {:else}
      <p>{l.t('syncRestoreText')}</p>
      {#each backups as b, i (b.name)}
        <button class="item" data-testid="syncBackup-{i}" onclick={() => close(b)}>
          {b.written === null ? l.t('syncUnknown') : l.t('syncBackupOf', { time: syncTime(l, b.written) })}
        </button>
      {/each}
    {/if}
  {/await}
  <div class="actions"><button class="text-button" onclick={() => close(null)}>{l.t('cancel')}</button></div>
</div>

<style>
  .restore {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  h2 {
    margin: 0 0 4px;
    font-size: 20px;
    font-weight: 600;
  }
  p {
    margin: 0;
  }
  .wait {
    height: 60px;
  }
  .item {
    min-height: var(--ws-target);
    padding: 0;
    border: none;
    background: transparent;
    text-align: left;
  }
  .item:hover {
    color: var(--ws-amber);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
  }
  .text-button {
    border: none;
    background: transparent;
    color: var(--ws-amber);
    font-weight: 600;
    padding: 8px 12px;
  }
</style>
