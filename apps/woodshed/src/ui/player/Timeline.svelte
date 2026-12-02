<!-- #175 (#28, #22): the timeline (timeline.dart): the whole track as an overview with the window shown below, the
     time axis and the detailed waveform of the window with the loop and its markers; a progress bar while there is
     no waveform. A tap seeks; the window stays still while a marker is dragged. -->
<script lang="ts">
  import { untrack } from 'svelte';
  import type { Waveform } from '@woodshed/audio-web';
  import type { Size } from '@woodshed/ui-kit';
  import { formatTime } from '../../lib/domain/index.ts';
  import { keys } from '../../lib/ui/shortcuts.ts';
  import { axisTimes, type Span, timeAt, timelineWindow, xOf } from '../../lib/ui/timeline.ts';
  import LoopMarker from './LoopMarker.svelte';
  import ProgressScrubber from './ProgressScrubber.svelte';
  import WaveCanvas from './WaveCanvas.svelte';

  let {
    position,
    duration,
    loop,
    onseek,
    onloopstart,
    onloopend,
    waveform,
    trackKey,
    size,
    touch,
  }: {
    position: number;
    duration: number;
    loop: Span | null;
    onseek: (t: number) => void;
    onloopstart: (t: number) => void;
    onloopend: (t: number) => void;
    waveform: ((start: number, end: number, count: number) => Waveform | null) | null;
    trackKey: string | null;
    size: Size;
    touch: boolean;
  } = $props();

  let width = $state(0);
  let frozen = $state<Span | null>(null);
  // the waveforms asked for, by track, length, window and count (another track asks anew)
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- a plain cache: reading it must not track, writing it must not rerun anything
  const cache = new Map<string, Waveform>();

  // another track or length: the window follows the position again
  $effect(() => {
    void trackKey;
    void duration;
    untrack(() => (frozen = null));
  });

  function query(a: number, b: number, count: number): Waveform | null {
    if (waveform === null || count <= 0 || b <= a) return null;
    const key = `${String(trackKey)}:${String(duration)}:${String(a)}:${String(b)}:${String(count)}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const w = waveform(a, b, count);
    if (w !== null) {
      if (cache.size > 12) cache.clear();
      cache.set(key, w);
    }
    return w;
  }

  const count = $derived(Math.max(1, Math.floor(width / 3)));
  const overview = $derived(duration > 0 && width > 0 ? query(0, duration, count) : null);
  const win = $derived(frozen ?? timelineWindow(position, duration, loop));
  const detail = $derived(overview === null ? null : query(win[0], win[1], count));
  const all = $derived<Span>([0, duration]);

  let lane = $state<HTMLElement | null>(null);
  let drag = $state<number | null>(null);
  const local = (e: PointerEvent) => e.clientX - (lane?.getBoundingClientRect().left ?? 0);
  const freezing = (f: (t: number) => void) => (t: number) => {
    frozen ??= win;
    f(t);
  };
  const lx = (t: number) => xOf(t, win, width);
</script>

<svelte:window onpointerup={() => (frozen = null)} />

<div class="timeline" bind:clientWidth={width}>
  {#if overview === null}
    <ProgressScrubber {position} {duration} {loop} {onseek} {onloopstart} {onloopend} />
  {:else}
    <div class="waveform" data-testid="timeline:waveform">
      <div
        class="overview"
        data-testid="waveformOverview"
        role="presentation"
        onclick={(e) => onseek(timeAt(e.clientX - e.currentTarget.getBoundingClientRect().left, all, width))}
      >
        <WaveCanvas wave={overview} win={all} {loop} />
        <span
          class="window"
          style:left="{xOf(win[0], all, width)}px"
          style:width="{Math.max(4, xOf(win[1], all, width) - xOf(win[0], all, width))}px"
        ></span>
        <span class="head thin" style:left="{xOf(position, all, width) - 0.5}px"></span>
      </div>
      {#if size !== 'phone'}
        <div class="axis">
          {#each axisTimes(win) as t, i (i)}<span class="ws-number">{formatTime(t)}</span>{/each}
        </div>
      {/if}
      {#if detail !== null}
        <div
          class="lane"
          data-testid="waveformDetail"
          bind:this={lane}
          role="slider"
          aria-valuemin={win[0]}
          aria-valuemax={win[1]}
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
          <WaveCanvas wave={detail} {win} {loop} />
          {#if loop !== null}
            <span
              class="loop"
              data-testid="loopRange"
              style:left="{lx(loop[0])}px"
              style:width="{Math.max(2, lx(loop[1]) - lx(loop[0]))}px"
            ></span>
          {/if}
          <span class="head" data-testid="playhead" style:left="{lx(drag ?? position) - 1}px"></span>
          {#if loop !== null}
            <LoopMarker
              label={keys.loopStart}
              testid="loopStartMarker"
              x={lx(loop[0])}
              timeAt={(x) => timeAt(x, win, width)}
              ondrag={freezing(onloopstart)}
              place={touch ? 'bottom' : 'top'}
            />
            <LoopMarker
              label={keys.loopEnd}
              testid="loopEndMarker"
              x={lx(loop[1])}
              timeAt={(x) => timeAt(x, win, width)}
              ondrag={freezing(onloopend)}
              place={touch ? 'bottom' : 'top'}
            />
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .waveform {
    display: flex;
    flex-direction: column;
    gap: var(--ws-space-s);
  }
  .overview {
    position: relative;
    height: var(--ws-overview-height);
    cursor: pointer;
  }
  .window {
    position: absolute;
    top: -2px;
    bottom: -2px;
    border: 1px solid var(--ws-text);
    border-radius: 3px;
  }
  .axis {
    display: flex;
    justify-content: space-between;
  }
  .axis span {
    font-size: 11px;
    font-weight: 500;
    color: var(--ws-muted);
  }
  .lane {
    position: relative;
    height: var(--ws-detail-height);
    cursor: pointer;
    touch-action: none;
  }
  .loop {
    position: absolute;
    top: 0;
    bottom: 0;
    background: color-mix(in srgb, var(--ws-amber-soft) 70%, transparent);
    border-left: 2px solid var(--ws-amber);
    border-right: 2px solid var(--ws-amber);
  }
  .head {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    background: var(--ws-text);
  }
  .head.thin {
    width: 1px;
  }
</style>
