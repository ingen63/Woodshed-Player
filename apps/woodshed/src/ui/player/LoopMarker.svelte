<!-- #175 (#22): a loop marker «S» or «E», dragged along its lane; the grip is at least the touch target. -->
<script lang="ts">
  let {
    label,
    testid,
    x,
    timeAt,
    ondrag = null,
    place,
  }: {
    label: string;
    testid: string;
    x: number;
    timeAt: (localX: number) => number;
    ondrag?: ((t: number) => void) | null;
    /** On a waveform: at the top on the desktop, at the bottom on touch devices; on the progress bar: centred. */
    place: 'top' | 'bottom' | 'middle';
  } = $props();
  let grip = $state<HTMLElement | null>(null);
  let dragging = false;

  function move(e: PointerEvent): void {
    const lane = grip?.parentElement;
    if (!dragging || lane === null || lane === undefined || ondrag === null) return;
    ondrag(timeAt(e.clientX - lane.getBoundingClientRect().left));
  }
</script>

<div
  bind:this={grip}
  class="grip {place}"
  class:active={ondrag !== null}
  data-testid={testid}
  style:left="{x}px"
  role="slider"
  aria-label={label}
  aria-valuenow={x}
  tabindex="-1"
  onpointerdown={(e) => {
    if (ondrag === null) return;
    e.stopPropagation();
    e.preventDefault();
    dragging = true;
    grip?.setPointerCapture(e.pointerId);
  }}
  onpointermove={move}
  onpointerup={() => (dragging = false)}
  onpointercancel={() => (dragging = false)}
  onclick={(e) => e.stopPropagation()}
  onkeydown={() => undefined}
>
  <span class="flag">{label}</span>
</div>

<style>
  .grip {
    position: absolute;
    width: max(var(--ws-target), var(--ws-marker-size));
    height: max(var(--ws-target), var(--ws-marker-size));
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    justify-content: center;
    touch-action: none;
    z-index: 2;
  }
  .grip.active {
    cursor: ew-resize;
  }
  .grip.top {
    top: calc(-2px - (max(var(--ws-target), var(--ws-marker-size)) - var(--ws-marker-size) * 0.8) / 2);
  }
  .grip.bottom {
    bottom: calc(-6px - (max(var(--ws-target), var(--ws-marker-size)) - var(--ws-marker-size)) / 2);
  }
  .grip.middle {
    top: 50%;
    transform: translate(-50%, -50%);
  }
  .flag {
    width: var(--ws-marker-size);
    height: calc(var(--ws-marker-size) * 0.8);
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 4px;
    background: var(--ws-amber);
    color: var(--ws-on-amber);
    font-weight: 700;
    font-size: 12px;
  }
  @media (max-width: 1000px) {
    .flag {
      height: var(--ws-marker-size);
      border-radius: 10px;
      font-size: 16px;
    }
  }
</style>
