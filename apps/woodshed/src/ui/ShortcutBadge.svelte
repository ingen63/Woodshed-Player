<!-- #175 (#148): label of a shortcut beside its button, only with a keyboard (KeyboardPresence). -->
<script lang="ts">
  import { shortcutLabel } from '@woodshed/ui-kit';
  import { app } from '../lib/ui/app-context.ts';

  let { key, command = false, shift = false }: { key: string; command?: boolean; shift?: boolean } = $props();
  const { platform, keyboard } = app();
</script>

{#if keyboard.available}
  <span class="badge ws-number" data-testid="shortcutBadge">{shortcutLabel(platform, key, { command, shift })}</span>
{/if}

<style>
  .badge {
    font-size: 11px;
    font-weight: 500;
    color: var(--ws-muted);
  }
</style>
