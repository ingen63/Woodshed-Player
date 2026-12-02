<!-- #175: heading of a section, folder or playlist in the library (_SectionHeader): opens and closes, takes drops,
     has a menu (right click or «⋯»); a folder can be dragged (#146). -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { FileDropTarget } from '@woodshed/platform';
  import type { IconName } from '../../lib/ui/icons.ts';
  import { type DragData, dragging } from '../../lib/ui/library-drop.ts';
  import type { MenuEntry } from '../../lib/ui/overlays.svelte.ts';
  import { app } from '../../lib/ui/app-context.ts';
  import Icon from '../Icon.svelte';
  import IconButton from '../IconButton.svelte';
  import DropZone from './DropZone.svelte';

  let {
    label,
    icon,
    testid,
    expanded = null,
    ontoggle = null,
    depth = 0,
    drag = null,
    accepts = () => false,
    ondrop = () => undefined,
    target = null,
    fileHover = false,
    menu = null,
    menuLabel = null,
    trailing = undefined,
  }: {
    label: string;
    icon: IconName;
    testid: string;
    expanded?: boolean | null;
    ontoggle?: (() => void) | null;
    depth?: number;
    drag?: DragData | null;
    accepts?: (d: DragData) => boolean;
    ondrop?: (d: DragData) => void;
    target?: FileDropTarget | null;
    fileHover?: boolean;
    menu?: (() => MenuEntry[]) | null;
    menuLabel?: string | null;
    trailing?: Snippet | undefined;
  } = $props();
  const { overlays, l } = app();
  let dimmed = $state(false);

  function openMenu(x: number, y: number): void {
    if (menu !== null) overlays.openMenu(menu(), x, y);
  }
</script>

<DropZone {accepts} {ondrop} {target} {fileHover}>
  <div
    class="header"
    class:dimmed
    data-testid={testid}
    style:padding-left="{12 + 16 * depth}px"
    draggable={drag !== null}
    role="button"
    tabindex="-1"
    aria-expanded={expanded ?? undefined}
    onclick={() => ontoggle?.()}
    onkeydown={(e) => {
      if (e.key === 'Enter') ontoggle?.();
    }}
    oncontextmenu={(e) => {
      if (menu === null) return;
      e.preventDefault();
      openMenu(e.clientX, e.clientY);
    }}
    ondragstart={(e) => {
      if (drag === null) return;
      dragging.start(drag);
      e.dataTransfer?.setData('text/plain', label);
      dimmed = true;
    }}
    ondragend={() => {
      dragging.end();
      dimmed = false;
    }}
  >
    <span class="chevron">
      {#if expanded !== null}<Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={12} />{/if}
    </span>
    <span class="symbol"><Icon name={icon} size={16} /></span>
    <span class="label ws-ellipsis">{label}</span>
    {@render trailing?.()}
    {#if menu !== null}
      <IconButton
        icon="ellipsis"
        compact
        size={16}
        label={menuLabel ?? l.t('folderActions')}
        testid="{testid}:menu"
        onclick={(e) => {
          e.stopPropagation();
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          openMenu(r.left, r.bottom);
        }}
      />
    {/if}
  </div>
</DropZone>

<style>
  .header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 10px 4px 4px 12px;
    cursor: pointer;
    user-select: none;
    min-height: 34px;
  }
  .header.dimmed {
    opacity: 0.4;
  }
  .chevron {
    width: 12px;
    display: inline-flex;
  }
  .symbol {
    color: var(--ws-amber);
    margin-right: 2px;
  }
  .label {
    flex: 1;
    font-size: 14px;
    font-weight: 500;
    color: var(--ws-muted);
  }
</style>
