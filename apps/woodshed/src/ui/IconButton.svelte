<!-- #175: a plain symbol button with a tooltip (IconButton). -->
<script lang="ts">
  import type { IconName } from '../lib/ui/icons.ts';
  import Icon from './Icon.svelte';

  let {
    icon,
    label,
    onclick,
    size = 18,
    compact = false,
    disabled = false,
    testid = undefined,
  }: {
    icon: IconName;
    label: string;
    onclick: (e: MouseEvent) => void;
    size?: number;
    compact?: boolean;
    disabled?: boolean;
    testid?: string | undefined;
  } = $props();
</script>

<button class="ws-icon-button" class:compact data-testid={testid} title={label} aria-label={label} {disabled} {onclick}>
  <Icon name={icon} {size} />
</button>
