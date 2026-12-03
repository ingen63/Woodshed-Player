<!-- #175: on/off switch of a card header (Switch). -->
<script lang="ts">
  let {
    checked,
    label,
    onchange,
    testid = undefined,
  }: { checked: boolean; label: string; onchange: (on: boolean) => void; testid?: string | undefined } = $props();
</script>

<button
  class="switch"
  class:on={checked}
  role="switch"
  aria-checked={checked}
  aria-label={label}
  data-testid={testid}
  onclick={() => onchange(!checked)}
>
  <span class="track"><span class="knob"></span></span>
</button>

<style>
  /* the tap target (padded on touch platforms, lib/ui/ui-platform.ts) around the track of 52 × 32 */
  .switch {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--ws-switch-w, 52px);
    height: var(--ws-switch-h, 32px);
    flex: none;
    border: none;
    background: none;
    padding: 0;
  }
  .track {
    position: relative;
    width: 52px;
    height: 32px;
    border-radius: 16px;
    border: 2px solid var(--ws-border);
    background: var(--ws-panel2);
  }
  .switch.on .track {
    background: var(--ws-amber);
    border-color: var(--ws-amber);
  }
  .knob {
    position: absolute;
    top: 50%;
    left: 6px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--ws-muted);
    transform: translateY(-50%);
    transition: left 0.15s;
  }
  .on .knob {
    left: 22px;
    width: 24px;
    height: 24px;
    background: var(--ws-on-amber);
  }
</style>
