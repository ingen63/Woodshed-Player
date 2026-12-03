<!-- #175: the window (home_page.dart): desktop with the areas in the title bar and the library beside the player (its
     edge drags, #129), tablet with the library in a drawer, phone with a tab bar; mini bars of what runs elsewhere;
     the shortcuts of the window (#148). -->
<script lang="ts">
  import { metrics, sizeForWidth } from '@woodshed/ui-kit';
  import type { AppArea } from '../lib/app/app-controller.ts';
  import { sidebarWidth } from '../lib/app/sidebar-width.ts';
  import { app } from '../lib/ui/app-context.ts';
  import { listen } from '../lib/ui/listen.svelte.ts';
  import { connectMenuBar } from '../lib/ui/app-menu-bar.ts';
  import { dropTargetAt } from '../lib/ui/drop-hit.ts';
  import { openHelp, openShortcuts } from '../lib/ui/help-open.ts';
  import { libraryMessageText } from '../lib/ui/messages.ts';
  import { appKey, keyInput, playerKey, practiceKey } from '../lib/ui/shortcuts.ts';
  import { isApplePlatform } from '../lib/ui/ui-platform.ts';
  import { formatTime } from '../lib/domain/index.ts';
  import AreaSwitcher from './AreaSwitcher.svelte';
  import AreaTabBar from './AreaTabBar.svelte';
  import BorderedButton from './BorderedButton.svelte';
  import Icon from './Icon.svelte';
  import IconButton from './IconButton.svelte';
  import MiniBar from './MiniBar.svelte';
  import LibraryView from './library/LibraryView.svelte';
  import MetronomeScreen from './MetronomeScreen.svelte';
  import PlayerScreen from './player/PlayerScreen.svelte';
  import Practice from './player/Practice.svelte';
  import RecordingSlot from './RecordingSlot.svelte';
  import { recordingShown } from '../lib/ui/recording-texts.ts';

  let { installHint = false }: { installHint?: boolean } = $props();
  const ctx = app();
  const { c, l, platform, overlays, keyboard } = ctx;
  // #30/AK10, #157/AK1: «Record» and «Armed» where this platform records
  const recordingOffered =
    (ctx.recording !== null || ctx.practiceRecording !== null) && recordingShown(ctx.hint === 'browser', platform);
  const w = listen(c, c.player, c.metronome, c.library);

  let width = $state(innerWidth);
  const size = $derived(sizeForWidth(width));
  const m = $derived(metrics(size, platform));

  const view = $derived.by(() => {
    void w.version;
    const p = c.player;
    const running: ReadonlySet<AppArea> = new Set([
      ...(c.metronome.running ? (['metronome'] as const) : []),
      ...(p.isPlaying ? [c.trackArea] : []),
    ]);
    return {
      area: c.area,
      trackArea: c.trackArea,
      running,
      hasTrack: p.hasTrack,
      playing: p.isPlaying,
      title: c.currentTitle ?? '',
      time: `${formatTime(p.position)} / ${formatTime(p.duration)}`,
      metronomeRunning: c.metronome.running,
      bpm: c.metronome.settings.bpm,
      chosenWidth: c.library.sidebarWidth,
      hintClosed: c.library.installHintClosed,
    };
  });

  let phonePlayer = $state(false);
  let drawerOpen = $state(false);
  /** #115/AK11: grows with every ⌘K; the library focuses its search. */
  let searchRequest = $state(0);

  const setArea = (a: AppArea) => c.setArea(a);

  // #144, #148/AK1: the menu bar of the Mac app; About, Help and Keyboard Shortcuts open here
  $effect(() =>
    connectMenuBar(c.files, l, {
      about: () => void overlays.ask({ kind: 'about' }),
      help: () => void openHelp(ctx),
      shortcuts: () => void openShortcuts(ctx),
    }),
  );

  // #121: files dragged in from outside go to the playlist or folder under them
  $effect(() => {
    c.dropTargetAt = (p) => dropTargetAt(document, p);
    return () => (c.dropTargetAt = () => null);
  });

  // a message of the controller (error or result) as a dialog
  $effect(() => {
    void w.version;
    const msg = c.message;
    if (msg === null) return;
    c.clearMessage();
    void overlays.ask({ kind: 'message', text: libraryMessageText(l, msg) });
  });

  // #31: the metronome's beat display follows the audio thread while it runs
  $effect(() => {
    if (!view.metronomeRunning) return;
    const id = setInterval(() => c.metronome.sync(), 33);
    return () => clearInterval(id);
  });

  function search(): void {
    if (c.area !== 'player') setArea('player');
    drawerOpen = true;
    phonePlayer = false;
    searchRequest++;
  }

  async function newFolder(): Promise<void> {
    const name = await overlays.askName(l.t('newFolder'));
    if (name !== null) c.library.createFolder(name, { fallback: l.t('newFolder') });
  }

  function practicePlayPause(): void {
    const p = c.player;
    if (!p.hasTrack) return;
    if (p.isPlaying) p.pauseToStart();
    else c.session.playTitle();
  }

  async function deleteCurrent(): Promise<void> {
    const t = c.currentTrack;
    if (
      t !== null &&
      (await overlays.confirm(l.t('deleteNamedTitle', { name: t.title }), l.t('deleteTrackText'), l.t('delete')))
    ) {
      c.deleteTracks(new Set([t.id]));
    }
  }

  function typing(): boolean {
    const a = document.activeElement;
    return (
      a instanceof HTMLInputElement ||
      a instanceof HTMLTextAreaElement ||
      (a instanceof HTMLElement && a.isContentEditable)
    );
  }

  function keydown(e: KeyboardEvent): void {
    keyboard.keyPressed();
    if (overlays.dialogs.length > 0 || overlays.menu !== null || e.defaultPrevented) return;
    const k = keyInput(e);
    const apple = isApplePlatform(platform);
    const taken =
      appKey(k, apple, typing(), {
        search,
        open: () => void c.pickAndImport(),
        newFolder: () => void newFolder(),
        area: setArea,
        shortcuts: () => void openShortcuts(ctx),
        // #148/AK1: on the Mac app the Help menu has ⌘? (M9); the browser has no menu bar
        help: c.files.hasMenuBar ? null : () => void openHelp(ctx),
      }) ||
      (!typing() &&
        (c.area === 'player'
          ? playerKey(k, apple, {
              hasTrack: c.player.hasTrack,
              volume: c.player.volume,
              playPause: () => c.session.toggleTitle(),
              toggleMute: () => c.player.toggleMute(),
              skip: (s) => c.player.skip(s),
              setVolume: (v) => c.player.setVolume(v),
              next: () => void c.next(),
              previous: () => void c.previous(),
              toggleShuffle: () => c.toggleShuffle(),
              cycleRepeat: () => c.cycleRepeat(),
            })
          : practiceKey(k, {
              playPause: c.area === 'metronome' ? () => c.metronome.toggle() : practicePlayPause,
              changeBpm: (d) => c.metronome.changeBpm(d),
              toggleMetronome: () => c.metronome.toggle(),
              tap: () => c.metronome.tap(),
              loopStart: c.player.hasTrack ? () => c.player.setLoopStart(c.player.position) : null,
              loopEnd: c.player.hasTrack ? () => c.player.setLoopEnd(c.player.position) : null,
              speedStep: c.player.hasTrack ? (n) => c.player.adjustSpeed(n) : null,
              deleteTrack: () => void deleteCurrent(),
            })));
    if (taken) e.preventDefault();
  }

  // #129: the edge of the sidebar
  let dragged = $state<number | null>(null);
  let dragStart: [number, number] | null = null;
  const shownWidth = $derived(sidebarWidth(dragged ?? view.chosenWidth, width));
  const touch = $derived(platform === 'ios' || platform === 'android');

  function edgeDown(e: PointerEvent): void {
    // no text selection: it would start a native drag of a track row, which cancels the pointer
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStart = [shownWidth, e.clientX];
    dragged = shownWidth;
  }
  function edgeMove(e: PointerEvent): void {
    if (dragStart === null) return;
    dragged = sidebarWidth(dragStart[0] + e.clientX - dragStart[1], width);
  }
  function edgeUp(): void {
    if (dragStart === null) return;
    dragStart = null;
    const d = dragged;
    dragged = null;
    if (d !== null) void c.library.setSidebarWidth(Math.round(d));
  }
  function edgeReset(): void {
    dragged = null;
    void c.library.setSidebarWidth(null);
  }

  const miniOpen = () => setArea(c.trackArea);
</script>

<svelte:window bind:innerWidth={width} onkeydown={keydown} />

{#snippet trackMini(onopen: () => void, testid = 'miniBar:track')}
  <MiniBar
    {testid}
    icon="musicNote"
    title={view.title}
    subtitle={view.playing ? view.time : l.t('miniPaused', { time: view.time })}
    playing={view.playing}
    toggleLabel={view.playing ? l.t('pause') : view.metronomeRunning ? l.t('miniPlayTrack') : l.t('play')}
    ontoggle={() => c.session.toggleTitle()}
    {onopen}
  />
{/snippet}

{#snippet metronomeMini()}
  <MiniBar
    testid="miniBar:metronome"
    icon="metronome"
    blue
    title={l.t('miniMetronome', { bpm: view.bpm })}
    subtitle=""
    playing={view.metronomeRunning}
    toggleLabel={view.metronomeRunning ? l.t('stop') : l.t('start')}
    ontoggle={() => c.metronome.toggle()}
    onopen={() => setArea('metronome')}
  />
{/snippet}

{#snippet mini()}
  {#if view.area === 'metronome'}
    {#if view.hasTrack}{@render trackMini(miniOpen)}{/if}
  {:else if view.metronomeRunning}
    {@render metronomeMini()}
  {/if}
{/snippet}

{#snippet content(leading: (() => void) | null)}
  {#if view.area === 'player'}
    <PlayerScreen onback={leading} />
  {:else if view.area === 'practice'}
    <Practice {size} onchoose={() => setArea('player')} onback={null} />
  {:else}
    <MetronomeScreen {size} />
  {/if}
{/snippet}

<div class="home" style:--ws-target="{m.target}px">
  {#if installHint && !view.hintClosed}
    <div class="install-hint" data-testid="installHint">
      <Icon name="share" size={18} />
      <span>{l.t('installHint')}</span>
      <IconButton
        icon="close"
        label={l.t('close')}
        testid="installHintClose"
        onclick={() => void c.library.closeInstallHint()}
      />
    </div>
  {/if}

  {#if size === 'desktop'}
    <div class="layout" data-testid="layout:desktop">
      <header class="titlebar">
        <span></span>
        <AreaSwitcher area={view.area} running={view.running} onselect={setArea} />
        <span class="recording">
          {#if recordingOffered}<RecordingSlot area={view.area} />{/if}
        </span>
      </header>
      <div class="body">
        {#if view.area === 'player'}
          <aside class="sidebar" data-testid="librarySidebar" style:width="{shownWidth}px">
            <LibraryView {searchRequest} />
          </aside>
          <div
            class="edge"
            class:touch
            data-testid="sidebarEdge"
            style:left="{shownWidth - (touch ? 24 : 8) / 4}px"
            role="separator"
            aria-orientation="vertical"
            onpointerdown={edgeDown}
            onpointermove={edgeMove}
            onpointerup={edgeUp}
            onpointercancel={edgeUp}
            ondblclick={edgeReset}
          ></div>
        {/if}
        <main class="content">{@render content(null)}</main>
      </div>
      {@render mini()}
    </div>
  {:else if size === 'tablet'}
    <div class="layout" data-testid="layout:tablet">
      <header class="tablet-bar">
        <span class="start">
          <BorderedButton
            label={l.t('library')}
            icon="sidebar"
            testid="libraryToggle"
            onclick={() => (drawerOpen = true)}
          />
        </span>
        <AreaSwitcher area={view.area} running={view.running} onselect={setArea} />
        <span class="end">
          {#if recordingOffered}<RecordingSlot area={view.area} />{/if}
        </span>
      </header>
      <main class="content">{@render content(null)}</main>
      {@render mini()}
      {#if drawerOpen}
        <div class="scrim" role="presentation" onclick={() => (drawerOpen = false)}></div>
        <aside class="drawer" data-testid="libraryDrawer">
          <LibraryView {searchRequest} onselected={() => (drawerOpen = false)} />
        </aside>
      {/if}
    </div>
  {:else}
    <div class="layout" data-testid="layout:phone">
      {#if recordingOffered}
        <div class="phone-recording" data-testid="phoneRecordingBar"><RecordingSlot area={view.area} /></div>
      {/if}
      {#if view.area === 'player' && !phonePlayer}
        <main class="content"><LibraryView {searchRequest} onselected={() => (phonePlayer = true)} /></main>
        {#if view.metronomeRunning}{@render metronomeMini()}{/if}
        {#if view.hasTrack}{@render trackMini(() => (phonePlayer = true), 'openPlayer')}{/if}
      {:else}
        <main class="content">
          {@render content(view.area === 'player' || view.area === 'practice' ? () => (phonePlayer = false) : null)}
        </main>
        {@render mini()}
      {/if}
      <AreaTabBar
        area={view.area}
        running={view.running}
        onselect={(a) => {
          if (a === view.area && a === 'player') phonePlayer = false;
          setArea(a);
        }}
      />
    </div>
  {/if}
</div>

<style>
  .home {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  .layout {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .titlebar {
    height: 48px;
    flex: none;
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    padding: 0 14px;
    background: var(--ws-panel);
    border-bottom: 1px solid var(--ws-border);
  }
  .recording {
    justify-self: end;
  }
  .phone-recording {
    flex: none;
    display: flex;
    justify-content: flex-end;
    padding: var(--ws-space-s) var(--ws-space-l) 0;
  }
  .body {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .sidebar {
    flex: none;
    background: var(--ws-panel);
    border-right: 1px solid var(--ws-border);
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .edge {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 8px;
    cursor: col-resize;
    z-index: 2;
    touch-action: none;
  }
  .edge.touch {
    width: 24px;
  }
  .content {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .tablet-bar {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: var(--ws-space-m);
    padding: var(--ws-space-m) var(--ws-space-l) 0;
  }
  .tablet-bar .end {
    justify-self: end;
  }
  .scrim {
    position: absolute;
    inset: 0;
    background: rgb(0 0 0 / 0.4);
    z-index: 10;
  }
  .drawer {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 340px;
    z-index: 11;
    background: var(--ws-panel);
    display: flex;
    flex-direction: column;
    padding-top: env(safe-area-inset-top);
  }
  .install-hint {
    display: flex;
    align-items: center;
    gap: var(--ws-space-s);
    padding: 4px 4px 4px 16px;
    background: var(--ws-panel2);
    border-bottom: 1px solid var(--ws-border);
    color: var(--ws-text);
  }
  .install-hint > :global(svg) {
    color: var(--ws-amber);
  }
  .install-hint > span {
    flex: 1;
  }
</style>
