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
  <span class="knob"></span>
</button>

<style>
  .switch {
    position: relative;
    width: 52px;
    height: 32px;
    flex: none;
    border-radius: 16px;
    border: 2px solid var(--ws-border);
    background: var(--ws-panel2);
    padding: 0;
  }
  .switch.on {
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
