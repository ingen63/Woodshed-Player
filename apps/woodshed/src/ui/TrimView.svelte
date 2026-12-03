<!-- #175 (#116): the trim view of the loaded track (trim_view.dart): the waveform of the whole track with a handle at
     the new start and end (dragged, or typed as mm:ss.d), listening to the part between them, and a question before
     the file is cut, because the parts cut off are deleted. -->
<script lang="ts">
  import { untrack } from 'svelte';
  import type { Waveform } from '@woodshed/audio-web';
  import { formatTimePrecise } from '../lib/domain/index.ts';
  import { app } from '../lib/ui/app-context.ts';
  import { listen } from '../lib/ui/listen.svelte.ts';
  import { timePattern } from '../lib/ui/messages.ts';
  import { fullRange, nearerIsStart, typed, validRange, withEnd, withStart } from '../lib/ui/trim-range.ts';
  import Icon from './Icon.svelte';
  import WaveCanvas from './player/WaveCanvas.svelte';

  let { trackId, close }: { trackId: string; close: () => void } = $props();
  const { c, l, overlays } = app();
  const w = listen(c, c.player);
  const duration = untrack(() => c.player.duration);
  let range = $state(fullRange(duration));
  let startText = $state(formatTimePrecise(0));
  let endText = $state(formatTimePrecise(duration));
  let width = $state(0);
  let dragStart: boolean | null = null;
  let wave = $state<Waveform | null>(null);

  const s = $derived.by(() => {
    void w.version;
    return {
      title: c.library.track(trackId)?.title ?? '',
      busy: c.trimming !== null,
      previewing: c.player.preview !== null,
      position: c.player.position,
    };
  });
  const valid = $derived(validRange(range));

  // the waveform of the whole track, about one bar per 3 px; in the browser it arrives shortly after loading
  $effect(() => {
    const count = Math.max(1, Math.floor(width / 3));
    if (width <= 0) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const ask = (): void => {
      const got = c.player.waveform(0, duration, count);
      if (got !== null) wave = got;
      else timer = setTimeout(ask, 200);
    };
    ask();
    return () => {
      if (timer !== null) clearTimeout(timer);
    };
  });

  function show(): void {
    startText = formatTimePrecise(range.start);
    endText = formatTimePrecise(range.end);
  }

  function set(t: number, start: boolean): void {
    range = start ? withStart(range, t) : withEnd(range, t, duration);
    show();
  }

  function enter(which: 'start' | 'end'): void {
    const before = range;
    range = typed(range, which === 'start' ? startText : endText, which, duration);
    if (range.start !== before.start || range.end !== before.end) show();
    else if (which === 'start' && !range.startInvalid) startText = formatTimePrecise(range.start);
    else if (which === 'end' && !range.endInvalid) endText = formatTimePrecise(range.end);
  }

  const x = (t: number): number => (duration > 0 ? (width * t) / duration : 0);
  const timeAt = (e: PointerEvent): number => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1) * duration;
  };

  function down(e: PointerEvent): void {
    if (s.busy) return;
    const t = timeAt(e);
    dragStart = nearerIsStart(range, t);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    set(t, dragStart);
  }
  function move(e: PointerEvent): void {
    if (dragStart !== null) set(timeAt(e), dragStart);
  }
  function up(): void {
    dragStart = null;
  }

  function togglePreview(): void {
    if (c.player.preview !== null) c.player.stopPreview();
    else c.player.previewRange(range.start, range.end);
  }

  async function apply(): Promise<void> {
    c.player.stopPreview();
    const ok = await overlays.confirm(
      l.t('trimConfirmTitle'),
      l.t('trimConfirmText', {
        title: s.title,
        start: formatTimePrecise(range.start),
        end: formatTimePrecise(range.end),
      }),
      l.t('trimConfirm'),
    );
    if (!ok) return;
    if ((await c.trimTrack(trackId, range.start, range.end)) !== null) close();
  }
</script>

<div class="trim" data-testid="trimView">
  <h2>{l.t('trimTitle', { title: s.title })}</h2>
  <div
    class="wave"
    role="slider"
    tabindex="-1"
    aria-valuemin={0}
    aria-valuemax={duration}
    aria-valuenow={range.start}
    data-testid="trimWaveform"
    bind:clientWidth={width}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
  >
    {#if wave !== null}
      <WaveCanvas {wave} win={[0, duration]} loop={[range.start, range.end]} />
    {:else}
      <div class="line"></div>
    {/if}
    <div class="cut" style:left="0" style:width="{x(range.start)}px"></div>
    <div class="cut" style:left="{x(range.end)}px" style:right="0"></div>
    <div class="position" style:left="{x(Math.min(Math.max(s.position, 0), duration)) - 0.5}px"></div>
    <div class="handle" data-testid="trimStartHandle" aria-label={l.t('trimStart')} style:left="{x(range.start) - 8}px">
      <span></span>
    </div>
    <div class="handle" data-testid="trimEndHandle" aria-label={l.t('trimEnd')} style:left="{x(range.end) - 8}px">
      <span></span>
    </div>
  </div>
  <div class="fields">
    <label class:invalid={range.startInvalid}>
      {l.t('trimStart')}
      <input
        data-testid="trimStartField"
        bind:value={startText}
        placeholder={timePattern}
        disabled={s.busy}
        onkeydown={(e) => {
          if (e.key === 'Enter') enter('start');
        }}
        onblur={() => enter('start')}
      />
      {#if range.startInvalid}<small>{l.t('trimTimeHint')}</small>{/if}
    </label>
    <label class:invalid={range.endInvalid}>
      {l.t('trimEnd')}
      <input
        data-testid="trimEndField"
        bind:value={endText}
        placeholder={timePattern}
        disabled={s.busy}
        onkeydown={(e) => {
          if (e.key === 'Enter') enter('end');
        }}
        onblur={() => enter('end')}
      />
      {#if range.endInvalid}<small>{l.t('trimTimeHint')}</small>{/if}
    </label>
  </div>
  <p class="remaining" class:invalid={!valid} data-testid="trimRemaining">
    {valid ? l.t('trimRemaining', { length: formatTimePrecise(range.end - range.start) }) : l.t('trimRangeInvalid')}
  </p>
  <div class="actions">
    <button class="text-button" data-testid="trimPreview" disabled={s.busy || !valid} onclick={togglePreview}>
      <Icon name={s.previewing ? 'pause' : 'play'} size={16} />
      {s.previewing ? l.t('trimStopPreview') : l.t('trimPreview')}
    </button>
    <span class="grow"></span>
    <button class="text-button" data-testid="trimClose" disabled={s.busy} onclick={close}>{l.t('cancel')}</button>
    <button class="text-button" data-testid="trimApply" disabled={s.busy || !valid} onclick={() => void apply()}>
      {s.busy ? l.t('trimming') : l.t('trimApply')}
    </button>
  </div>
</div>

<style>
  .trim {
    display: flex;
    flex-direction: column;
    gap: var(--ws-space-m);
  }
  h2 {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
  }
  .wave {
    position: relative;
    height: 96px;
    touch-action: none;
    cursor: ew-resize;
  }
  .line {
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
    height: 1px;
    background: var(--ws-wave);
  }
  .cut {
    position: absolute;
    top: 0;
    bottom: 0;
    background: color-mix(in srgb, var(--ws-bg) 50%, transparent);
  }
  .position {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: var(--ws-text);
  }
  .handle {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 16px;
    display: flex;
    justify-content: center;
  }
  .handle span {
    width: 3px;
    border-radius: 2px;
    background: var(--ws-amber);
  }
  .fields {
    display: flex;
    gap: var(--ws-space-m);
  }
  label {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
    color: var(--ws-muted);
  }
  label.invalid,
  .remaining.invalid {
    color: var(--ws-record);
  }
  input {
    padding: 8px 10px;
    border-radius: 6px;
    border: 1px solid var(--ws-border);
    background: var(--ws-bg);
    font-family: var(--ws-font-number);
    font-size: 15px;
  }
  label.invalid input {
    border-color: var(--ws-record);
  }
  .remaining {
    margin: 0;
    color: var(--ws-muted);
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .grow {
    flex: 1;
  }
  .text-button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border: none;
    background: transparent;
    color: var(--ws-amber);
    font-weight: 600;
    padding: 8px 12px;
    border-radius: 6px;
  }
  .text-button:disabled {
    color: var(--ws-muted);
  }
</style>
