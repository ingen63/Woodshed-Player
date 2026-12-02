<!-- #175: bar of what runs in another area, with its play button (MiniBar of areas.dart); a tap opens it. -->
<script lang="ts">
  import type { IconName } from '../lib/ui/icons.ts';
  import Icon from './Icon.svelte';

  let {
    icon,
    title,
    subtitle,
    playing,
    toggleLabel,
    ontoggle,
    onopen = null,
    blue = false,
    testid,
  }: {
    icon: IconName;
    title: string;
    subtitle: string;
    playing: boolean;
    toggleLabel: string;
    ontoggle: () => void;
    onopen?: (() => void) | null;
    blue?: boolean;
    testid: string;
  } = $props();
</script>

<div class="mini" data-testid={testid}>
  <button class="open" onclick={() => onopen?.()} disabled={onopen === null} tabindex="-1">
    <span class="symbol" class:blue><Icon name={icon} size={18} /></span>
    <span class="texts">
      <span class="title ws-ellipsis">{title}</span>
      {#if subtitle !== ''}<span class="subtitle ws-ellipsis">{subtitle}</span>{/if}
    </span>
  </button>
  <button
    class="ws-icon-button"
    data-testid="miniToggle"
    title={toggleLabel}
    aria-label={toggleLabel}
    tabindex="-1"
    onclick={ontoggle}
  >
    <Icon name={playing ? 'pause' : 'play'} size={20} />
  </button>
</div>

<style>
  .mini {
    display: flex;
    align-items: center;
    gap: var(--ws-space-m);
    min-height: calc(var(--ws-target) + 8px);
    padding: 4px 8px 4px 16px;
    background: var(--ws-panel);
    border-top: 1px solid var(--ws-border);
  }
  .open {
    flex: 1;
    display: flex;
    align-items: center;
    gap: var(--ws-space-m);
    min-width: 0;
    border: none;
    background: transparent;
    padding: 0;
    text-align: left;
    color: var(--ws-text);
  }
  .open:disabled {
    cursor: default;
    color: var(--ws-text);
  }
  .symbol {
    color: var(--ws-amber);
  }
  .symbol.blue {
    color: var(--ws-blue);
  }
  .texts {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .title {
    font-weight: 600;
  }
  .subtitle {
    font-size: 12px;
    color: var(--ws-muted);
  }
</style>
