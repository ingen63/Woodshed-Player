<!-- #175: button with a border (BorderedButton of style.dart); `selected` in amber, at least the touch target high. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { IconName } from '../lib/ui/icons.ts';
  import Icon from './Icon.svelte';
  import ShortcutBadge from './ShortcutBadge.svelte';

  let {
    label,
    icon = null,
    onclick = undefined,
    selected = false,
    tooltip = null,
    iconOnly = false,
    shortcut = null,
    mono = false,
    expand = false,
    disabled = false,
    testid = undefined,
    children = undefined,
  }: {
    label: string;
    icon?: IconName | null;
    onclick?: ((e: MouseEvent) => void) | undefined;
    selected?: boolean;
    tooltip?: string | null;
    iconOnly?: boolean;
    shortcut?: { key: string; command?: boolean; shift?: boolean } | null;
    mono?: boolean;
    expand?: boolean;
    disabled?: boolean;
    testid?: string | undefined;
    children?: Snippet | undefined;
  } = $props();
</script>

<button
  class="bordered"
  class:selected
  class:mono
  class:expand
  data-testid={testid}
  title={tooltip ?? (iconOnly ? label : undefined)}
  aria-label={iconOnly ? label : undefined}
  aria-pressed={selected ? 'true' : undefined}
  {disabled}
  {onclick}
>
  {#if icon !== null}<Icon name={icon} />{/if}
  {#if !iconOnly || icon === null}<span class="ws-ellipsis">{label}</span>{/if}
  {#if shortcut !== null}<ShortcutBadge
      key={shortcut.key}
      command={shortcut.command ?? false}
      shift={shortcut.shift ?? false}
    />{/if}
  {@render children?.()}
</button>

<style>
  .bordered {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-width: calc(var(--ws-target) + var(--ws-density, 0px));
    min-height: calc(var(--ws-target) + var(--ws-density, 0px));
    padding: 0 calc(10px + var(--ws-density-pad, 0px));
    border: 1px solid var(--ws-border);
    border-radius: 6px;
    background: var(--ws-panel2);
    color: var(--ws-text);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    min-inline-size: 0;
  }
  @media (max-width: 1000px) {
    .bordered {
      border-radius: 8px;
      font-size: 15px;
    }
  }
  .bordered.selected {
    background: var(--ws-amber-soft);
    border-color: var(--ws-amber);
    font-weight: 600;
  }
  .bordered.mono {
    font-family: var(--ws-font-number);
    font-variant-numeric: tabular-nums;
  }
  .bordered.expand {
    width: 100%;
  }
  .bordered:hover:not(:disabled) {
    filter: brightness(1.08);
  }
</style>
