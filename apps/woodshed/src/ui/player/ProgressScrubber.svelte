<!-- #175: the progress of a track as a bar (ProgressScrubber of timeline.dart): a tap or a drag seeks; the loop with
     its markers when there is no waveform. -->
<script lang="ts">
  import { keys } from '../../lib/ui/shortcuts.ts';
  import { type Span, timeAt, xOf } from '../../lib/ui/timeline.ts';
  import LoopMarker from './LoopMarker.svelte';

  let {
    position,
    duration,
    onseek,
    loop = null,
    onloopstart = null,
    onloopend = null,
    testid = 'timeline:progress',
  }: {
    position: number;
    duration: number;
    onseek: (t: number) => void;
    loop?: Span | null;
    onloopstart?: ((t: number) => void) | null;
    onloopend?: ((t: number) => void) | null;
    testid?: string;
  } = $props();
  let width = $state(0);
  let drag = $state<number | null>(null);
  const win = $derived<Span>([0, duration]);
  const x = $derived(xOf(drag ?? position, win, width));
  const shownLoop = $derived(duration > 0 ? loop : null);
  let lane = $state<HTMLElement | null>(null);
  const local = (e: PointerEvent) => e.clientX - (lane?.getBoundingClientRect().left ?? 0);
</script>

<div
  class="scrubber"
  data-testid={testid}
  bind:this={lane}
  bind:clientWidth={width}
  role="slider"
  aria-valuemin={0}
  aria-valuemax={duration}
  aria-valuenow={position}
  tabindex="-1"
  onpointerdown={(e) => {
    lane?.setPointerCapture(e.pointerId);
    drag = timeAt(local(e), win, width);
  }}
  onpointermove={(e) => {
    if (drag !== null) drag = timeAt(local(e), win, width);
  }}
  onpointerup={() => {
    if (drag !== null) onseek(drag);
    drag = null;
  }}
  onpointercancel={() => (drag = null)}
  onkeydown={() => undefined}
>
  <span class="bar track"></span>
  <span class="bar done" style:width="{x}px"></span>
  {#if shownLoop !== null}
    <span
      class="loop"
      data-testid="loopRange"
      style:left="{xOf(shownLoop[0], win, width)}px"
      style:width="{Math.max(3, xOf(shownLoop[1], win, width) - xOf(shownLoop[0], win, width))}px"
    ></span>
  {/if}
  <span class="head" style:left="{Math.min(Math.max(0, x - 1), Math.max(0, width - 2))}px"></span>
  {#if shownLoop !== null}
    <LoopMarker
      label={keys.loopStart}
      testid="loopStartMarker"
      x={xOf(shownLoop[0], win, width)}
      timeAt={(lx) => timeAt(lx, win, width)}
      ondrag={onloopstart}
      place="middle"
    />
    <LoopMarker
      label={keys.loopEnd}
      testid="loopEndMarker"
      x={xOf(shownLoop[1], win, width)}
      timeAt={(lx) => timeAt(lx, win, width)}
      ondrag={onloopend}
      place="middle"
    />
  {/if}
</div>

<style>
  .scrubber {
    position: relative;
    height: max(24px, var(--ws-target));
    cursor: pointer;
    touch-action: none;
  }
  .bar {
    position: absolute;
    left: 0;
    top: 50%;
    height: 6px;
    border-radius: 3px;
    transform: translateY(-50%);
  }
  .track {
    right: 0;
    background: var(--ws-border);
  }
  .done {
    background: var(--ws-muted);
  }
  .loop {
    position: absolute;
    top: 50%;
    height: 10px;
    transform: translateY(-50%);
    background: var(--ws-amber-soft);
    border: 1px solid var(--ws-amber);
    border-radius: 3px;
  }
  .head {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    background: var(--ws-text);
  }
</style>
