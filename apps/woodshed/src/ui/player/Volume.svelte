<!-- #175: volume with its speaker symbol (the symbol mutes in the area Player). -->
<script lang="ts">
  import { rangeFill } from '../../lib/ui/range-fill.ts';
  import { app } from '../../lib/ui/app-context.ts';
  import type { IconName } from '../../lib/ui/icons.ts';
  import Icon from '../Icon.svelte';

  let {
    value,
    width,
    onchange,
    onmute = null,
  }: { value: number; width: number; onchange: (v: number) => void; onmute?: (() => void) | null } = $props();
  const { l } = app();
  const symbol: IconName = $derived(
    value <= 0 ? 'speakerOff' : value < 0.34 ? 'speaker1' : value < 0.67 ? 'speaker2' : 'speaker3',
  );
</script>

<span class="volume" data-testid="volume">
  {#if onmute !== null}
    <button
      class="ws-icon-button"
      data-testid="mute"
      title={l.t('volume')}
      aria-label={l.t('volume')}
      tabindex="-1"
      onclick={onmute}
    >
      <Icon name={symbol} size={18} />
    </button>
  {:else}
    <span class="symbol"><Icon name={symbol} size={18} /></span>
  {/if}
  <input
    type="range"
    min="0"
    max="1"
    step="0.01"
    tabindex="-1"
    aria-label={l.t('volume')}
    style:width="{width}px"
    value={Math.min(1, Math.max(0, value))}
    use:rangeFill={Math.min(1, Math.max(0, value))}
    oninput={(e) => onchange(Number(e.currentTarget.value))}
  />
</span>

<style>
  .volume {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--ws-muted);
  }
  /* PlayerView's volume: a 3 px track in the muted colour, thumb radius 7 (touch 10) */
  input {
    --track: 3px;
    --thumb: 14px;
    --active: var(--ws-muted);
  }
  @media (max-width: 1000px) {
    input {
      --thumb: 20px;
    }
  }
</style>
