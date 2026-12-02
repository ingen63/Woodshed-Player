<!-- #175: the three areas as segments in the title bar (AreaSwitcher of areas.dart), a dot on a running one. -->
<script lang="ts">
  import { shortcutLabel } from '@woodshed/ui-kit';
  import { appAreas, type AppArea } from '../lib/app/app-controller.ts';
  import { app } from '../lib/ui/app-context.ts';
  import { areaLabel } from '../lib/ui/messages.ts';

  let { area, running, onselect }: { area: AppArea; running: ReadonlySet<AppArea>; onselect: (a: AppArea) => void } =
    $props();
  const { l, platform, keyboard } = app();
</script>

<div class="switcher" role="group" aria-label={l.t('areas')} data-testid="areaSwitcher">
  {#each appAreas as a, i (a)}
    {@const label = areaLabel(l, a)}
    {@const on = running.has(a)}
    <button
      class="segment"
      class:selected={a === area}
      data-testid="area:{a}"
      aria-pressed={a === area}
      aria-label={on ? l.t('areaRunning', { area: label }) : label}
      title={keyboard.available ? shortcutLabel(platform, String(i + 1), { command: true }) : undefined}
      tabindex="-1"
      onclick={() => onselect(a)}
    >
      {label}
      {#if on}<span class="dot" data-testid="running:{a}"></span>{/if}
    </button>
  {/each}
</div>

<style>
  .switcher {
    display: inline-flex;
    gap: 2px;
    padding: 3px;
    border-radius: 8px;
    background: var(--ws-panel2);
    border: 1px solid var(--ws-border);
  }
  .segment {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 28px;
    padding: 0 18px;
    border: none;
    border-radius: 6px;
    background: transparent;
    font-size: var(--ws-body);
    font-weight: 600;
    white-space: nowrap;
  }
  @media (max-width: 1000px) {
    .switcher {
      border-radius: 12px;
    }
    .segment {
      min-height: var(--ws-target);
      padding: 0 22px;
      border-radius: 9px;
    }
  }
  .segment.selected {
    background: var(--ws-amber);
    color: var(--ws-bg);
  }
  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ws-amber);
  }
  .selected .dot {
    background: var(--ws-bg);
  }
</style>
