<!-- #175: a track of the library (_TrackRow): cover, title, length, artist, the loop as a strip and the speed; the
     playing one framed, selected ones in amber (#122), check marks in the selection mode; dragged with the mouse or
     after a long press; a menu with a right click or «⋯». -->
<script lang="ts">
  import type { FileDropTarget } from '@woodshed/platform';
  import type { Track } from '@woodshed/storage';
  import { formatTime } from '../../lib/domain/index.ts';
  import { app } from '../../lib/ui/app-context.ts';
  import { loopShare } from '../../lib/ui/library-rows.ts';
  import { type DragData, dragging } from '../../lib/ui/library-drop.ts';
  import type { MenuEntry } from '../../lib/ui/overlays.svelte.ts';
  import Icon from '../Icon.svelte';
  import IconButton from '../IconButton.svelte';
  import TrackArtwork from '../TrackArtwork.svelte';
  import DropZone from './DropZone.svelte';

  let {
    track,
    testid,
    artwork,
    selected,
    marked = false,
    checked = null,
    onlyElsewhere = false,
    depth,
    drag,
    accepts,
    ondrop,
    target = null,
    fileHover = false,
    onclick,
    onlongpress = null,
    menu,
  }: {
    track: Track;
    testid: string;
    artwork: string | null;
    selected: boolean;
    marked?: boolean;
    checked?: boolean | null;
    onlyElsewhere?: boolean;
    depth: number;
    drag: DragData;
    accepts: (d: DragData) => boolean;
    ondrop: (d: DragData) => void;
    target?: FileDropTarget | null;
    fileHover?: boolean;
    onclick: (e: MouseEvent) => void;
    onlongpress?: (() => void) | null;
    menu: () => MenuEntry[];
  } = $props();

  const { l, overlays } = app();
  const speed = $derived(track.settings.speedEnabled ? track.settings.speed : 1);
  const loop = $derived(loopShare(track));
  let dimmed = $state(false);

  // #122/AK2: a long press on a touch device starts the selection mode
  let press: ReturnType<typeof setTimeout> | null = null;
  let pressed = false;
  let touchPointer = false;
  function down(e: PointerEvent): void {
    touchPointer = e.pointerType !== 'mouse';
    if (onlongpress === null || !touchPointer) return;
    pressed = false;
    press = setTimeout(() => {
      pressed = true;
      onlongpress?.();
    }, 500);
  }
  function cancel(): void {
    if (press !== null) clearTimeout(press);
    press = null;
  }
  function click(e: MouseEvent): void {
    if (pressed) {
      pressed = false;
      return;
    }
    onclick(e);
  }
</script>

<DropZone {accepts} {ondrop} {target} {fileHover} hint="line">
  <div
    class="row"
    class:selected
    class:marked
    class:dimmed
    data-testid={testid}
    data-marked={marked ? 'true' : undefined}
    style:padding-left="{12 + 16 * depth}px"
    draggable="true"
    role="button"
    tabindex="-1"
    onclick={click}
    onkeydown={(e) => {
      if (e.key === 'Enter') onclick(e as unknown as MouseEvent);
    }}
    onpointerdown={down}
    onpointerup={cancel}
    onpointerleave={cancel}
    onpointercancel={cancel}
    oncontextmenu={(e) => {
      e.preventDefault();
      cancel();
      // a long press on a touch device selects (the timer above); the menu is behind «⋯»
      if (onlongpress !== null && touchPointer) return;
      overlays.openMenu(menu(), e.clientX, e.clientY);
    }}
    ondragstart={(e) => {
      cancel();
      dragging.start(drag);
      e.dataTransfer?.setData('text/plain', track.title);
      dimmed = true;
    }}
    ondragend={() => {
      dragging.end();
      dimmed = false;
    }}
  >
    {#if checked !== null}
      <span class="check" class:on={checked} data-testid="{checked ? 'checked' : 'unchecked'}:{track.title}">
        <Icon name={checked ? 'checkCircle' : 'circle'} size={20} />
      </span>
    {/if}
    <TrackArtwork url={artwork} size={36} />
    <div class="texts">
      <div class="line">
        <span class="title ws-ellipsis">{track.title}</span>
        <span class="ws-number time">{formatTime(track.duration)}</span>
      </div>
      {#if onlyElsewhere}
        <span class="elsewhere ws-ellipsis" data-testid="onlyElsewhere:{track.title}">{l.t('fileOnOneDevice')}</span>
      {/if}
      {#if track.artist !== null && track.artist !== undefined}
        <span class="artist ws-ellipsis">{track.artist}</span>
      {/if}
      <div class="line">
        <span class="strip">
          {#if loop !== null}
            <span
              class="loop"
              style:left="{Math.min(1, Math.max(0, loop[0])) * 100}%"
              style:width="{Math.min(1, Math.max(0.02, loop[1] - loop[0])) * 100}%"
            ></span>
          {/if}
        </span>
        <span class="ws-number rate" class:changed={Math.abs(speed - 1) >= 0.001}>{l.t('rate', { rate: speed })}</span>
      </div>
    </div>
    <IconButton
      icon="ellipsis"
      compact="desktop"
      size={16}
      label={l.t('trackActions')}
      testid="menu:{track.title}"
      onclick={(e) => {
        e.stopPropagation();
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        overlays.openMenu(menu(), r.left, r.bottom);
      }}
    />
  </div>
</DropZone>

<style>
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 4px 6px 12px;
    border: 1px solid transparent;
    cursor: pointer;
    user-select: none;
    -webkit-touch-callout: none;
  }
  @media (max-width: 1000px) {
    .row {
      min-height: 48px;
    }
  }
  .row:hover {
    background: color-mix(in srgb, var(--ws-panel2) 60%, transparent);
  }
  .row.selected {
    background: var(--ws-panel2);
    border-color: var(--ws-border);
  }
  .row.marked {
    background: var(--ws-amber-soft);
  }
  .row.dimmed {
    opacity: 0.4;
  }
  .check {
    color: var(--ws-muted);
  }
  .check.on {
    color: var(--ws-amber);
  }
  .texts {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .line {
    display: flex;
    align-items: center;
    gap: var(--ws-space-s);
  }
  .title {
    flex: 1;
    font-weight: 500;
  }
  .time {
    font-size: 12px;
    font-weight: 500;
    color: var(--ws-muted);
  }
  .artist {
    font-size: 12px;
    color: var(--ws-muted);
  }
  .elsewhere {
    font-size: 12px;
    color: var(--ws-amber);
  }
  .strip {
    position: relative;
    flex: 1;
    height: 4px;
    border-radius: 2px;
    background: var(--ws-border);
    overflow: hidden;
  }
  .loop {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: 2px;
    background: var(--ws-amber);
  }
  .rate {
    font-size: 11px;
    font-weight: 500;
    color: var(--ws-muted);
  }
  .rate.changed {
    color: var(--ws-amber);
  }
</style>
