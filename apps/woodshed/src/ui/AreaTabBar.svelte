<!-- #175: the areas as a tab bar at the bottom of a phone (AreaTabBar of areas.dart). -->
<script lang="ts">
  import { appAreas, type AppArea } from '../lib/app/app-controller.ts';
  import { app } from '../lib/ui/app-context.ts';
  import type { IconName } from '../lib/ui/icons.ts';
  import { areaLabel } from '../lib/ui/messages.ts';
  import Icon from './Icon.svelte';

  let { area, running, onselect }: { area: AppArea; running: ReadonlySet<AppArea>; onselect: (a: AppArea) => void } =
    $props();
  const { l } = app();
  const icon: Record<AppArea, IconName> = { player: 'musicNote', practice: 'slider', metronome: 'metronome' };
</script>

<nav class="tabs" aria-label={l.t('areas')} data-testid="areaTabBar">
  {#each appAreas as a (a)}
    {@const label = areaLabel(l, a)}
    {@const on = running.has(a)}
    <button
      class="tab"
      class:selected={a === area}
      data-testid="area:{a}"
      aria-pressed={a === area}
      aria-label={on ? l.t('areaRunning', { area: label }) : label}
      onclick={() => onselect(a)}
    >
      <span class="symbol">
        <Icon name={icon[a]} size={22} />
        {#if on}<span class="dot" data-testid="running:{a}"></span>{/if}
      </span>
      <span class="ws-ellipsis label">{label}</span>
    </button>
  {/each}
</nav>

<style>
  .tabs {
    display: flex;
    background: var(--ws-panel);
    border-top: 1px solid var(--ws-border);
    padding-bottom: env(safe-area-inset-bottom);
  }
  .tab {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-height: calc(var(--ws-target) + 8px);
    border: none;
    background: transparent;
    color: var(--ws-muted);
    min-width: 0;
  }
  .tab.selected {
    color: var(--ws-amber);
  }
  .symbol {
    position: relative;
  }
  .dot {
    position: absolute;
    right: -6px;
    top: -2px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ws-amber);
  }
  .label {
    font-size: 11px;
    font-weight: 600;
    max-width: 100%;
  }
</style>
