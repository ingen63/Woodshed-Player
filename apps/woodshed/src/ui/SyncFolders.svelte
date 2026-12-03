<!-- #175 (#54/AK10): after the first sign-in on the desktop: which folders go to Google Drive, with their size and the
     free space there. The sync starts once confirmed. -->
<script lang="ts">
  import { SvelteMap } from 'svelte/reactivity';
  import { formatBytes } from '@woodshed/i18n';
  import { app } from '../lib/ui/app-context.ts';
  import { freeSpace } from '../lib/ui/sync-settings.ts';

  let { close }: { close: () => void } = $props();
  const { c, l } = app();
  const locale = l.locale === 'pseudo' ? 'en' : l.locale;
  const data = Promise.all([c.cloud.folderSizes(), c.cloud.space()]);
  const chosen = new SvelteMap<string, boolean>();

  function start(): void {
    void c.cloud.confirmFolders(new Map(chosen));
    close();
  }
</script>

<div class="folders" data-testid="syncFolders">
  <h2>{l.t('syncFoldersTitle')}</h2>
  {#await data}
    <div class="wait" role="progressbar"></div>
  {:then [folders, space]}
    {@const free = freeSpace(space)}
    <p>{l.t('syncFoldersText')}</p>
    <p data-testid="syncFree">
      {free === null ? l.t('syncFreeUnknown') : l.t('syncFree', { size: formatBytes(free, locale) })}
    </p>
    {#if folders.length === 0}<p>{l.t('syncNoFolders')}</p>{/if}
    {#each folders as f (f.folder.id)}
      <label class="folder" data-testid="syncFolder-{f.folder.id}">
        <input
          type="checkbox"
          checked={chosen.get(f.folder.id) ?? f.folder.sync}
          onchange={(e) => chosen.set(f.folder.id, e.currentTarget.checked)}
        />
        <span class="name">{f.folder.name}</span>
        <span data-testid="syncFolderSize-{f.folder.id}">{formatBytes(f.bytes, locale)}</span>
      </label>
    {/each}
  {/await}
  <div class="actions">
    <button class="filled" data-testid="syncFoldersStart" onclick={start}>{l.t('syncStart')}</button>
  </div>
</div>

<style>
  .folders {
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
  .folder {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: var(--ws-target);
  }
  .name {
    flex: 1;
  }
  input[type='checkbox'] {
    accent-color: var(--ws-amber);
    width: 18px;
    height: 18px;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
  }
  .filled {
    min-height: var(--ws-target);
    padding: 0 16px;
    border: none;
    border-radius: 999px;
    background: var(--ws-amber);
    color: var(--ws-bg);
    font-weight: 600;
  }
</style>
