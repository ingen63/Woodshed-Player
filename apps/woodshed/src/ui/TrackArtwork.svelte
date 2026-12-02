<!-- #175: cover of a track (TrackArtwork), or a note on a grey square without one. -->
<script lang="ts">
  import Icon from './Icon.svelte';

  let { url, size }: { url: string | null; size: number } = $props();
  let failed = $state(false);
</script>

<div class="art" style:width="{size}px" style:height="{size}px" style:border-radius="{size > 60 ? 4 : 3}px">
  {#if url !== null && !failed}
    <img src={url} alt="" width={size} height={size} onerror={() => (failed = true)} />
  {:else}
    <Icon name="musicNote" size={size * 0.5} />
  {/if}
</div>

<style>
  .art {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    background: var(--ws-panel2);
    color: var(--ws-muted);
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
</style>
