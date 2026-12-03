<!-- #175: one symbol of lib/ui/icons.ts in the current text colour; decorative unless it has a label. -->
<script lang="ts">
  import { icons, type IconName, type IconShape } from '../lib/ui/icons.ts';

  let { name, size = 16, label = null }: { name: IconName; size?: number; label?: string | null } = $props();
  const shape: IconShape = $derived(icons[name]);
</script>

<svg
  class="icon"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  role={label === null ? undefined : 'img'}
  aria-hidden={label === null ? 'true' : undefined}
  aria-label={label ?? undefined}
>
  {#each shape.fill ?? [] as d (d)}<path {d} fill="currentColor" />{/each}
  {#each shape.stroke ?? [] as d (d)}<path
      {d}
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
    />{/each}
  {#if shape.label !== undefined}<text
      x="12"
      y="15.2"
      text-anchor="middle"
      font-size="8.5"
      font-weight="700"
      letter-spacing="-0.3"
      fill="currentColor"
    >
      {shape.label}
    </text>{/if}
</svg>

<style>
  .icon {
    flex: none;
    display: block;
  }
</style>
