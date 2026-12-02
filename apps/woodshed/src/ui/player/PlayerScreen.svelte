<!-- #175 (#115): the area Player (player_screen.dart): cover, title and artist, progress, the controls with shuffle
     and repeat, where the track plays from and the volume; «Open file» without a track. -->
<script lang="ts">
  import { metrics, sizeForWidth } from '@woodshed/ui-kit';
  import { formatTime } from '../../lib/domain/index.ts';
  import { app } from '../../lib/ui/app-context.ts';
  import { listen } from '../../lib/ui/listen.svelte.ts';
  import { keys } from '../../lib/ui/shortcuts.ts';
  import BorderedButton from '../BorderedButton.svelte';
  import Icon from '../Icon.svelte';
  import IconButton from '../IconButton.svelte';
  import ShortcutBadge from '../ShortcutBadge.svelte';
  import TrackArtwork from '../TrackArtwork.svelte';
  import ProgressScrubber from './ProgressScrubber.svelte';
  import Volume from './Volume.svelte';

  let { onback = null }: { onback?: (() => void) | null } = $props();
  const { c, l, platform, artworkUrl } = app();
  const w = listen(c, c.player, c.library);
  let width = $state(innerWidth);
  const size = $derived(sizeForWidth(width));
  const m = $derived(metrics(size, platform));

  const s = $derived.by(() => {
    void w.version;
    const p = c.player;
    const q = c.queue;
    const list =
      q === null
        ? null
        : q.playlistId !== null
          ? (c.library.playlist(q.playlistId)?.name ?? null)
          : q.folderId === null
            ? l.t('noFolder')
            : (c.library.folder(q.folderId)?.name ?? null);
    return {
      loaded: p.hasTrack && p.duration > 0,
      title: c.currentTitle ?? '',
      artist: c.currentTrack?.artist ?? null,
      artwork: artworkUrl(c.currentArtwork),
      position: p.position,
      duration: p.duration,
      playing: p.isPlaying,
      volume: p.volume,
      shuffle: c.shuffle,
      repeat: c.repeat,
      list,
    };
  });
  const cover = $derived(size === 'desktop' ? 260 : size === 'tablet' ? 360 : 280);
  const big = $derived(m.touch ? 72 : 60);
  const small = $derived(Math.max(m.target, m.touch ? 52 : 40));
  const repeatLabel = $derived(
    s.repeat === 'off' ? l.t('repeatOff') : s.repeat === 'list' ? l.t('repeatList') : l.t('repeatTrack'),
  );
</script>

<svelte:window bind:innerWidth={width} />

<div class="scroll" style:padding="{m.pad}px">
  <div class="screen" data-testid="playerScreen" style:gap="{m.touch ? 16 : 12}px">
    {#if onback !== null}
      <span class="back">
        <IconButton icon="chevronDown" label={l.t('backToLibrary')} testid="backToLibrary" onclick={onback} />
      </span>
    {/if}
    <span class="cover" style:width="min({cover}px, 100%)">
      <TrackArtwork url={s.loaded ? s.artwork : null} size={cover} />
    </span>
    <div class="titles">
      <h1 data-testid="playerTitle" class:phone={size === 'phone'}>{s.loaded ? s.title : l.t('noTrackSelected')}</h1>
      {#if s.loaded && s.artist !== null}<p class="artist ws-ellipsis">{s.artist}</p>{/if}
      {#if !s.loaded}
        <BorderedButton
          label={l.t('openFile')}
          icon="folder"
          testid="openFile"
          shortcut={{ key: keys.open, command: true }}
          onclick={() => void c.pickAndImport()}
        />
      {/if}
    </div>
    {#if s.loaded}
      <div class="progress">
        <ProgressScrubber
          testid="playerProgress"
          position={s.position}
          duration={s.duration}
          onseek={(t) => c.player.seek(t)}
        />
        <div class="times ws-number">
          <span data-testid="playerPosition">{formatTime(s.position)}</span>
          <span>{formatTime(s.duration)}</span>
        </div>
      </div>
      <div class="controls" data-testid="playerControls" style:gap="{m.touch ? 16 : 12}px">
        {#snippet toggle(
          name: string,
          icon: 'shuffle' | 'repeat' | 'repeatOne',
          label: string,
          on: boolean,
          onclick: () => void,
          badge: string | null,
        )}
          <button
            class="toggle"
            class:on
            data-testid={name}
            title={label}
            aria-label={label}
            aria-pressed={on}
            tabindex="-1"
            style:width="{small}px"
            style:height="{small}px"
            {onclick}
          >
            <span class="symbol">
              <Icon name={icon} size={22} />{#if badge !== null}<span class="badge ws-number">{badge}</span>{/if}
            </span>
            <span class="dot" data-testid={on ? `${name}:on` : undefined}></span>
          </button>
        {/snippet}
        {@render toggle(
          'shuffle',
          'shuffle',
          s.shuffle ? l.t('shuffleOn') : l.t('shuffle'),
          s.shuffle,
          () => c.toggleShuffle(),
          null,
        )}
        <button
          class="step"
          data-testid="previous"
          title={l.t('previousTrack')}
          aria-label={l.t('previousTrack')}
          tabindex="-1"
          style:width="{small}px"
          style:height="{small}px"
          onclick={() => void c.previous()}
        >
          <Icon name="backwardEnd" size={26} />
        </button>
        <button
          class="play"
          data-testid="playPause"
          title={s.playing ? l.t('pause') : l.t('play')}
          aria-label={s.playing ? l.t('pause') : l.t('play')}
          tabindex="-1"
          style:width="{big}px"
          style:height="{big}px"
          onclick={() => c.session.toggleTitle()}
        >
          <Icon name={s.playing ? 'pause' : 'play'} size={28} />
        </button>
        <button
          class="step"
          data-testid="next"
          title={l.t('nextTrack')}
          aria-label={l.t('nextTrack')}
          tabindex="-1"
          style:width="{small}px"
          style:height="{small}px"
          onclick={() => void c.next()}
        >
          <Icon name="forwardEnd" size={26} />
        </button>
        {@render toggle(
          'repeat',
          s.repeat === 'track' ? 'repeatOne' : 'repeat',
          repeatLabel,
          s.repeat !== 'off',
          () => c.cycleRepeat(),
          s.repeat === 'track' ? '1' : null,
        )}
      </div>
      {#if s.list !== null}<p class="from" data-testid="playingFrom">{l.t('playingFrom', { list: s.list })}</p>{/if}
      <div class="volume" data-testid="playerVolume">
        <Volume
          value={s.volume}
          width={200}
          onchange={(v) => c.player.setVolume(v)}
          onmute={() => c.player.toggleMute()}
        />
        <ShortcutBadge key={keys.mute} />
      </div>
    {/if}
  </div>
</div>

<style>
  .scroll {
    flex: 1;
    overflow: auto;
  }
  .screen {
    max-width: 580px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .back {
    align-self: flex-start;
  }
  .cover {
    display: flex;
    justify-content: center;
    aspect-ratio: 1;
  }
  .cover :global(.art) {
    max-width: 100%;
    max-height: 100%;
  }
  .titles {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    max-width: 100%;
  }
  h1 {
    margin: 0;
    font-size: 26px;
    font-weight: 700;
    text-align: center;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  h1.phone {
    font-size: 22px;
  }
  .titles :global(button) {
    margin-top: var(--ws-space-s);
  }
  .artist {
    margin: 0;
    color: var(--ws-muted);
    font-size: calc(var(--ws-body) + 1px);
  }
  .progress {
    align-self: stretch;
    display: flex;
    flex-direction: column;
    gap: var(--ws-space-xs);
  }
  .times {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    color: var(--ws-muted);
  }
  .controls {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .controls button {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
    border-radius: 999px;
    padding: 0;
  }
  .controls .toggle.on {
    color: var(--ws-amber);
  }
  .symbol {
    position: relative;
    display: inline-flex;
  }
  .badge {
    position: absolute;
    right: -7px;
    top: -5px;
    font-size: 10px;
    color: var(--ws-amber);
  }
  .dot {
    width: 4px;
    height: 4px;
    margin-top: 2px;
    border-radius: 50%;
  }
  .on .dot {
    background: var(--ws-amber);
  }
  .controls .play {
    background: var(--ws-text);
    color: var(--ws-bg);
  }
  .from {
    margin: 0;
    color: var(--ws-muted);
    font-size: 12px;
  }
  .volume {
    display: flex;
    align-items: center;
    gap: 4px;
  }
</style>
