<!-- #175: a row that takes drags from within the library (DragTarget) and files from outside (FileDropRegion, #121):
     it is highlighted while one is over it; `data-drop` names its place for the hit test of the window. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { FileDropTarget } from '@woodshed/platform';
  import { type DragData, dragging } from '../../lib/ui/library-drop.ts';

  let {
    accepts,
    ondrop,
    target = null,
    fileHover = false,
    hint = 'fill',
    children,
  }: {
    accepts: (d: DragData) => boolean;
    ondrop: (d: DragData) => void;
    target?: FileDropTarget | null;
    fileHover?: boolean;
    /** How the highlight shows: the whole row, or a line above it (before a track). */
    hint?: 'fill' | 'line';
    children: Snippet;
  } = $props();

  let over = $state(false);
  const drop = $derived(target === null ? undefined : JSON.stringify(target));

  function dragover(e: DragEvent): void {
    const d = dragging.data;
    if (d === null || !accepts(d)) return;
    e.preventDefault();
    if (e.dataTransfer !== null) e.dataTransfer.dropEffect = 'move';
    over = true;
  }
  function dropped(e: DragEvent): void {
    over = false;
    const d = dragging.data;
    if (d === null || !accepts(d)) return;
    e.preventDefault();
    dragging.end();
    ondrop(d);
  }
</script>

<div
  class="zone {hint}"
  class:over={over || fileHover}
  data-drop={drop}
  role="presentation"
  ondragover={dragover}
  ondragleave={() => (over = false)}
  ondrop={dropped}
>
  {@render children()}
</div>

<style>
  .zone.fill.over {
    background: var(--ws-amber-soft);
  }
  .zone.line.over {
    box-shadow: inset 0 2px 0 var(--ws-amber);
  }
</style>
