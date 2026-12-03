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
    /** Smaller (28 px); `desktop`: only in the desktop layout, full size on tablet and phone (as visualDensity
     *  `touch ? null : compact`). */
    compact?: boolean | 'desktop';
    disabled?: boolean;
    testid?: string | undefined;
  } = $props();
</script>

<button
  class="ws-icon-button"
  class:compact={compact !== false}
  class:desktop-compact={compact === 'desktop'}
  data-testid={testid}
  title={label}
  aria-label={label}
  {disabled}
  {onclick}
>
  <Icon name={icon} {size} />
</button>
