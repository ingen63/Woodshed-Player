<!-- #175 (#148): the help as a page of its own (help_page.dart): the contents on the left and the section on the right;
     narrower than 600 px a list that opens a section. All texts come from the ARB files; nothing is loaded. -->
<script lang="ts">
  import { app } from '../lib/ui/app-context.ts';
  import {
    type HelpSection,
    helpSectionBody,
    helpSectionsOf,
    helpSectionTitle,
    type HelpTopics,
  } from '../lib/ui/help.ts';
  import { openShortcuts } from '../lib/ui/help-open.ts';
  import { micSystem } from '../lib/ui/recording-texts.ts';
  import Icon from './Icon.svelte';
  import IconButton from './IconButton.svelte';

  let { topics, close }: { topics: HelpTopics; close: () => void } = $props();
  const ctx = app();
  const { l, hint, platform } = ctx;
  const mic = micSystem(hint === 'browser', platform);
  const sections = $derived(helpSectionsOf(topics));
  let width = $state(innerWidth);
  let chosen = $state<HelpSection | null>(null);
  const wide = $derived(width >= 600);
  const selected = $derived(chosen !== null && sections.includes(chosen) ? chosen : (sections[0] ?? 'areas'));
</script>

<svelte:window bind:innerWidth={width} />

{#snippet section(s: HelpSection)}
  <div class="section" data-testid="helpSection:{s}">
    <h2>{helpSectionTitle(l, s)}</h2>
    {#each helpSectionBody(l, s, mic).split('\n\n') as p, i (i)}<p>{p}</p>{/each}
    {#if s === 'shortcuts'}
      <div>
        <button class="outlined" data-testid="helpShowShortcuts" onclick={() => void openShortcuts(ctx)}>
          {l.t('helpShortcutsShow')}
        </button>
      </div>
    {/if}
  </div>
{/snippet}

<div class="page" data-testid="helpPage">
  <header>
    {#if !wide && chosen !== null}
      <IconButton icon="chevronLeft" label={l.t('helpTitle')} testid="helpBack" onclick={() => (chosen = null)} />
      <h1>{helpSectionTitle(l, chosen)}</h1>
    {:else}
      <h1>{l.t('helpTitle')}</h1>
    {/if}
    <IconButton icon="close" label={l.t('close')} testid="helpClose" onclick={close} />
  </header>
  {#if wide}
    <div class="body">
      <nav data-testid="helpContents">
        {#each sections as s (s)}
          <button
            class="topic"
            class:selected={s === selected}
            data-testid="helpTopic:{s}"
            onclick={() => (chosen = s)}
          >
            {helpSectionTitle(l, s)}
          </button>
        {/each}
      </nav>
      <main>{@render section(selected)}</main>
    </div>
  {:else if chosen === null}
    <nav class="list" data-testid="helpContents">
      {#each sections as s (s)}
        <button class="topic" data-testid="helpTopic:{s}" onclick={() => (chosen = s)}>
          <span>{helpSectionTitle(l, s)}</span><Icon name="chevronRight" size={16} />
        </button>
      {/each}
    </nav>
  {:else}
    <main>{@render section(chosen)}</main>
  {/if}
</div>

<style>
  .page {
    position: fixed;
    inset: 0;
    z-index: 51;
    display: flex;
    flex-direction: column;
    background: var(--ws-bg);
  }
  header {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 56px;
    padding: 0 8px 0 16px;
    background: var(--ws-panel);
    border-bottom: 1px solid var(--ws-border);
  }
  h1 {
    flex: 1;
    margin: 0;
    font-size: 20px;
    font-weight: 600;
  }
  .body {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  nav {
    width: 240px;
    flex: none;
    overflow: auto;
    border-right: 1px solid var(--ws-border);
    padding: 8px 0;
  }
  nav.list {
    width: auto;
    flex: 1;
    border: none;
  }
  .topic {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    min-height: 48px;
    padding: 0 16px;
    border: none;
    background: transparent;
    text-align: left;
    font-size: 15px;
  }
  .topic.selected {
    color: var(--ws-amber);
    background: var(--ws-amber-soft);
  }
  main {
    flex: 1;
    overflow: auto;
  }
  .section {
    max-width: 680px;
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    user-select: text;
  }
  h2 {
    margin: 0;
    font-size: 22px;
    font-weight: 700;
  }
  p {
    margin: 0;
    line-height: 1.5;
    white-space: pre-line;
  }
  .outlined {
    min-height: var(--ws-target);
    padding: 0 16px;
    border: 1px solid var(--ws-border);
    border-radius: 999px;
    background: transparent;
    color: var(--ws-amber);
    font-weight: 600;
  }
</style>
