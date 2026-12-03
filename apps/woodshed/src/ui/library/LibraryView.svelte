<!-- #175: the library (library_view.dart): header with import, sort and more; search (⌘K, #115/AK11); selection of
     several tracks (#122); the section «Library» with folders (#123, #146), the playlists (#114); sync and storage
     lines. -->
<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity';
  import { formatBytes } from '@woodshed/i18n';
  import { sameDropTarget, type FileDropTarget } from '@woodshed/platform';
  import { Appearance, TrackSortOrder, type Track } from '@woodshed/storage';
  import { shortcutLabel } from '@woodshed/ui-kit';
  import { TrackSelection } from '../../lib/app/track-selection.ts';
  import { app } from '../../lib/ui/app-context.ts';
  import { openHelp, openShortcuts } from '../../lib/ui/help-open.ts';
  import { listen } from '../../lib/ui/listen.svelte.ts';
  import {
    acceptsOnFolder,
    acceptsOnPlaceholder,
    acceptsOnPlaylist,
    acceptsOnTrack,
    type DragData,
    dropOnFolder,
    dropOnPlaceholder,
    dropOnPlaylist,
    dropOnTrack,
  } from '../../lib/ui/library-drop.ts';
  import {
    deleteSelected,
    entryMenu,
    folderActions,
    type MenuDeps,
    playlistActions,
    trackMenu,
    tracksMenu,
  } from '../../lib/ui/library-menus.ts';
  import { libraryRows, searchTracks, trackOrder } from '../../lib/ui/library-rows.ts';
  import { appearanceLabel, emptyLibraryHint, sortOrderLabel, storageLabel } from '../../lib/ui/messages.ts';
  import type { MenuEntry } from '../../lib/ui/overlays.svelte.ts';
  import { accountStatusText } from '../../lib/ui/sync-settings.ts';
  import { isTouchPlatform } from '../../lib/ui/ui-platform.ts';
  import Icon from '../Icon.svelte';
  import IconButton from '../IconButton.svelte';
  import SectionHeader from './SectionHeader.svelte';
  import TrackRow from './TrackRow.svelte';
  import DropZone from './DropZone.svelte';

  let { searchRequest = 0, onselected = null }: { searchRequest?: number; onselected?: (() => void) | null } = $props();

  const ctx = app();
  const { c, l, platform, overlays, keyboard, hint, cacheControls, artworkUrl } = ctx;
  const lib = c.library;
  const touch = isTouchPlatform(platform);
  const selection = new TrackSelection();
  const w = listen(c, lib, c.player, c.fileDropHover, selection, c.cloud);

  const deps: MenuDeps = {
    c,
    l,
    touch,
    cacheControls,
    ask: {
      name: (title, initial = '') => overlays.askName(title, initial),
      confirm: (title, text, action) => overlays.confirm(title, text, action),
      editTrack: (track) => overlays.ask({ kind: 'editTrack', track }),
      trim: (trackId) => overlays.ask({ kind: 'trim', trackId }),
      export: {
        progress: (titles, state, cancel) => overlays.show({ kind: 'exportProgress', titles, state, cancel }),
        result: (lines) => overlays.ask({ kind: 'exportResult', lines }),
      },
    },
  };

  let query = $state('');
  const openPlaylists = new SvelteSet<string>();
  let searchField = $state<HTMLInputElement | null>(null);
  let root = $state<HTMLElement | null>(null);

  // #115/AK11: ⌘K of the window focuses the search
  $effect(() => {
    if (searchRequest > 0) searchField?.focus();
  });

  // tracks deleted here or elsewhere leave the selection
  $effect(() => {
    void w.version;
    selection.retain((id) => lib.track(id) !== null);
  });

  const v = $derived.by(() => {
    void w.version;
    const q = query.trim();
    const { shown, order } = trackOrder(lib, q);
    return {
      q,
      shown,
      picked: selection.isEmpty ? [] : selection.inOrder(order),
      rows: q === '' ? libraryRows(lib, openPlaylists) : [],
      found: q === '' ? [] : searchTracks(lib, q),
      empty: lib.tracks.length === 0 && lib.folders.length === 0 && lib.playlists.length === 0,
      importing: lib.isImporting,
      selecting: !selection.isEmpty || selection.mode,
      selectionMode: selection.mode,
      selected: selection.length,
      held: lib.heldNames,
      storage: lib.storage,
      cacheLimit: lib.cacheLimit,
      playing: c.player.trackId,
      queue: c.queue,
      hover: c.fileDropHover.value,
      sync: accountStatusText(l, c.cloud),
    };
  });

  const hovered = (t: FileDropTarget) => sameDropTarget(v.hover, t);
  const artwork = (t: Track) => artworkUrl(lib.artworkPath(t));

  /** #122/AK1: ⌘/Ctrl-click toggles, ⇧-click a range; a plain click plays and ends the selection; AK2: in the
   *  selection mode a tap toggles. */
  function tap(t: Track, e: MouseEvent): void {
    if (selection.mode) selection.toggle(t.id);
    else if (e.shiftKey) {
      selection.extend(t.id, v.shown);
      root?.focus();
    } else if (e.metaKey || e.ctrlKey) {
      selection.toggle(t.id);
      root?.focus();
    } else {
      selection.click(t.id);
      void c.selectInFolder(t);
      onselected?.();
    }
  }

  function startSelection(id: string): void {
    selection.start(id);
    root?.focus();
  }

  /** #122/AK6: Escape ends the selection; AK8: Delete or Backspace deletes the selected tracks (not while typing). */
  function keydown(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey) return;
    if (e.key === 'Escape' && v.selecting) {
      selection.clear();
      e.preventDefault();
      e.stopPropagation();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && !selection.isEmpty && e.target === root) {
      e.preventDefault();
      e.stopPropagation();
      void deleteSelected(deps, v.picked).then((done) => {
        if (done) selection.clear();
      });
    }
  }

  function rowMenu(t: Track): MenuEntry[] {
    const several = selection.contains(t.id) && selection.length > 1;
    return several
      ? tracksMenu(deps, v.picked, () => selection.clear())
      : trackMenu(deps, t, { selecting: selection.mode, startSelection: () => startSelection(t.id) });
  }

  function dragOf(t: Track): DragData {
    return selection.contains(t.id) && selection.length > 1
      ? { kind: 'tracks', ids: v.picked }
      : { kind: 'tracks', ids: [t.id] };
  }

  function togglePlaylist(id: string): void {
    if (!openPlaylists.delete(id)) openPlaylists.add(id);
  }

  function shared(id: string, next: string): void {
    if (!openPlaylists.has(id)) return;
    openPlaylists.delete(id);
    openPlaylists.add(next);
  }

  function at(e: MouseEvent): [number, number] {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return [r.left, r.bottom];
  }

  function sortMenu(e: MouseEvent): void {
    overlays.openMenu(
      TrackSortOrder.values.map((o) => ({
        id: `sort-${o}`,
        label: sortOrderLabel(l, o),
        checked: lib.sortOrder === o,
        onSelect: () => (lib.sortOrder = o),
      })),
      ...at(e),
    );
  }

  function moreMenu(e: MouseEvent): void {
    overlays.openMenu(
      [
        {
          id: 'newFolder',
          label: l.t('newFolderShortcut', { shortcut: shortcutLabel(platform, 'N', { command: true, shift: true }) }),
          onSelect: () =>
            void overlays.askName(l.t('newFolder')).then((name) => {
              if (name !== null) lib.createFolder(name, { fallback: l.t('newFolder') });
            }),
        },
        'divider',
        { id: 'appearanceHeading', label: l.t('appearance'), disabled: true },
        ...Appearance.values.map((a) => ({
          id: `appearance-${a}`,
          label: appearanceLabel(l, a),
          checked: lib.appearance === a,
          onSelect: () => (lib.appearance = a),
        })),
        'divider',
        // #148/AK2: help always, the shortcuts with a keyboard (the rule of the badges)
        { id: 'helpButton', label: l.t('menuHelp'), onSelect: () => void openHelp(ctx) },
        ...(keyboard.available
          ? [{ id: 'shortcutsButton', label: l.t('helpShortcutsTitle'), onSelect: () => void openShortcuts(ctx) }]
          : []),
        { id: 'aboutButton', label: l.t('aboutApp'), onSelect: () => void overlays.ask({ kind: 'about' }) },
      ],
      ...at(e),
    );
  }

  /** #39/AK3: the cache limit of the browser as choices. */
  function cacheMenu(e: MouseEvent): void {
    const choices = [...new Set([500e6, 1e9, 2e9, 5e9, 10e9, 20e9, lib.cacheLimit])].sort((a, b) => a - b);
    overlays.openMenu(
      [
        { label: l.t('cacheLimitTitle'), hint: l.t('cacheLimitHint'), disabled: true },
        ...choices.map((n) => ({
          id: `cacheLimit:${String(n)}`,
          label: formatBytes(n, l.locale),
          checked: lib.cacheLimit === n,
          onSelect: () => void lib.setCacheLimit(n),
        })),
      ],
      e.clientX,
      e.clientY,
    );
  }

  // #107: «Later» or closing leaves them held, and the hint stays
  async function held(): Promise<void> {
    if (v.held.length === 0) return;
    const keep = await overlays.askHeld(v.held);
    if (keep === true) await lib.keepHeld();
    else if (keep === false) await lib.removeHeld();
  }
</script>

{#snippet trackRow(t: Track, depth: number, target: FileDropTarget | null)}
  <TrackRow
    track={t}
    testid="track:{t.title}"
    artwork={artwork(t)}
    selected={v.playing === t.id}
    marked={selection.contains(t.id)}
    checked={v.selectionMode ? selection.contains(t.id) : null}
    onlyElsewhere={!lib.hasFile(t.id)}
    {depth}
    drag={dragOf(t)}
    accepts={(d) => acceptsOnTrack(d, t.id)}
    ondrop={(d) => dropOnTrack(lib, d, t.id)}
    {target}
    onclick={(e) => tap(t, e)}
    onlongpress={touch ? () => startSelection(t.id) : null}
    menu={() => rowMenu(t)}
  />
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Escape and Delete of the selection, #122/AK6, AK8) -->
<div class="library" bind:this={root} tabindex="-1" role="region" aria-label={l.t('library')} onkeydown={keydown}>
  <div class="head">
    <h1 data-testid="libraryTitle" class="ws-ellipsis">{l.t('library')}</h1>
    <IconButton
      icon="add"
      label={l.t('addMp3Shortcut', { shortcut: shortcutLabel(platform, 'O', { command: true }) })}
      testid="addFiles"
      onclick={() => void c.pickAndImport()}
    />
    <IconButton icon="sort" label={l.t('sort')} testid="sortMenu" onclick={sortMenu} />
    <IconButton icon="ellipsis" label={l.t('libraryMore')} testid="libraryMoreMenu" onclick={moreMenu} />
  </div>

  {#if !v.empty}
    <div class="search">
      <Icon name="search" size={16} />
      <input
        data-testid="librarySearch"
        bind:this={searchField}
        bind:value={query}
        placeholder={keyboard.available
          ? `${l.t('searchLibrary')}  ${shortcutLabel(platform, 'K', { command: true })}`
          : l.t('searchLibrary')}
        onkeydown={(e) => {
          if (e.key !== 'Escape') return;
          query = '';
          searchField?.blur();
          e.stopPropagation();
        }}
      />
      {#if query !== ''}
        <IconButton
          icon="close"
          size={14}
          compact
          label={l.t('close')}
          testid="librarySearchClear"
          onclick={() => (query = '')}
        />
      {/if}
    </div>
  {/if}
  {#if v.importing}<div class="progress" role="progressbar"></div>{/if}
  {#if v.selecting}
    <div class="selection" data-testid="selectionBar">
      <span class="ws-number" data-testid="selectionCount">{l.t('selectionCount', { count: v.selected })}</span>
      {#if v.selected > 0}
        <IconButton
          icon="ellipsis"
          compact
          size={16}
          label={l.t('selectionActions')}
          testid="selectionMenu"
          onclick={(e) =>
            overlays.openMenu(
              tracksMenu(deps, v.picked, () => selection.clear()),
              ...at(e),
            )}
        />
      {/if}
      <button class="text-button" data-testid="selectionDone" onclick={() => selection.clear()}>
        {l.t('selectionDone')}
      </button>
    </div>
  {/if}
  <hr />
  {#if v.held.length > 0}
    <div class="held" data-testid="heldHint">
      <span><Icon name="warning" size={18} /></span>
      <span>{l.t('heldHint', { count: v.held.length })}</span>
      <button class="text-button" data-testid="heldDecide" onclick={() => void held()}>{l.t('heldDecide')}</button>
    </div>
  {/if}

  <div
    class="list"
    data-testid={v.q === '' ? 'libraryList' : 'searchResults'}
    role="presentation"
    onclick={(e) => {
      if (e.target === e.currentTarget) selection.clear();
    }}
  >
    {#if v.empty}
      <div class="empty">
        <Icon name="musicNoteList" size={40} />
        <h2>{l.t('noTracks')}</h2>
        <p>{emptyLibraryHint(l, hint)}</p>
        <button class="filled" data-testid="addFirst" onclick={() => void c.pickAndImport()}>{l.t('addMp3')}</button>
      </div>
    {:else if v.q !== ''}
      {#if v.found.length === 0}
        <p class="placeholder">{l.t('noSearchResults')}</p>
      {/if}
      {#each v.found as t (t.id)}{@render trackRow(t, 0, null)}{/each}
    {:else}
      {#each v.rows as r, i (r.kind === 'track' ? `t:${r.track.id}` : r.kind === 'folder' ? `f:${r.folder.id}` : r.kind === 'playlist' ? `p:${r.playlist.id}` : r.kind === 'entry' ? `e:${r.playlist.id}:${String(r.index)}` : `${r.kind}:${String(i)}`)}
        {#if r.kind === 'library'}
          <SectionHeader
            label={l.t('library')}
            icon="musicNote"
            testid="section:library"
            expanded={r.open}
            ontoggle={() => void lib.setLibraryOpen(!r.open)}
            target={{ kind: 'folder', folderId: null }}
            fileHover={hovered({ kind: 'folder', folderId: null })}
          >
            {#snippet trailing()}<span class="ws-number count">{r.count}</span>{/snippet}
          </SectionHeader>
        {:else if r.kind === 'noFolder'}
          <SectionHeader
            label={l.t('noFolder')}
            icon="tray"
            testid="section:none"
            accepts={(d) => acceptsOnFolder(lib, d, null)}
            ondrop={(d) => dropOnFolder(lib, d, null)}
            target={{ kind: 'folder', folderId: null }}
            fileHover={hovered({ kind: 'folder', folderId: null })}
          />
        {:else if r.kind === 'track'}
          {@render trackRow(r.track, r.depth, r.target)}
        {:else if r.kind === 'folder'}
          {@const f = r.folder}
          <SectionHeader
            label={f.name}
            icon="folder"
            testid="folder:{f.name}"
            expanded={r.open}
            ontoggle={() => void lib.setFolderClosed(f.id, r.open)}
            depth={r.depth}
            drag={{ kind: 'folder', id: f.id }}
            accepts={(d) => acceptsOnFolder(lib, d, f.id)}
            ondrop={(d) => dropOnFolder(lib, d, f.id)}
            target={{ kind: 'folder', folderId: f.id }}
            fileHover={hovered({ kind: 'folder', folderId: f.id })}
            menu={() => folderActions(deps, f)}
          />
        {:else if r.kind === 'placeholder'}
          <DropZone
            accepts={acceptsOnPlaceholder}
            ondrop={(d) => dropOnPlaceholder(lib, d, r.into)}
            target={r.target}
            fileHover={hovered(r.target)}
          >
            <p class="placeholder">{l.t(r.text)}</p>
          </DropZone>
        {:else if r.kind === 'playlists'}
          <div class="playlists">
            <span class="ws-label">{l.t('playlists')}</span>
            <IconButton
              icon="add"
              compact
              size={16}
              label={l.t('newPlaylist')}
              testid="newPlaylist"
              onclick={() =>
                void overlays.askName(l.t('newPlaylist')).then((name) => {
                  if (name !== null) lib.createPlaylist(name, { fallback: l.t('newPlaylist') });
                })}
            />
          </div>
        {:else if r.kind === 'playlist'}
          {@const p = r.playlist}
          {@const target = { kind: 'playlist', playlistId: p.id, at: null } as const}
          <SectionHeader
            label={p.name}
            icon="musicNoteList"
            testid="playlist:{p.name}"
            expanded={r.open}
            ontoggle={() => togglePlaylist(p.id)}
            accepts={(d) => acceptsOnPlaylist(d, p.id, null)}
            ondrop={(d) => dropOnPlaylist(lib, d, p.id, null)}
            {target}
            fileHover={hovered(target)}
            menu={() => playlistActions(deps, p, r.tracks.length, (next) => shared(p.id, next))}
            menuLabel={l.t('playlistActions')}
          >
            {#snippet trailing()}
              <span
                class="where"
                data-testid="{p.shared ? 'shared' : 'local'}:{p.name}"
                title={p.shared ? l.t('playlistOnAllDevices') : l.t('playlistOnThisDevice')}
              >
                <Icon
                  name={p.shared ? 'cloud' : touch ? 'phone' : 'laptop'}
                  size={14}
                  label={p.shared ? l.t('playlistOnAllDevices') : l.t('playlistOnThisDevice')}
                />
              </span>
              <span class="ws-number count">{r.tracks.length}</span>
              <IconButton
                icon="play"
                compact
                size={16}
                label={l.t('playPlaylist')}
                testid="playPlaylist:{p.name}"
                disabled={r.tracks.length === 0}
                onclick={(e) => {
                  e.stopPropagation();
                  void c.playPlaylist(p.id);
                }}
              />
            {/snippet}
          </SectionHeader>
        {:else if r.kind === 'entry'}
          {@const p = r.playlist}
          {@const t = r.track}
          {@const index = r.index}
          {@const target = { kind: 'playlist', playlistId: p.id, at: index } as const}
          <TrackRow
            track={t}
            testid="entry:{p.name}:{index}"
            artwork={artwork(t)}
            selected={v.queue?.playlistId === p.id && v.queue.index === index && v.playing === t.id}
            onlyElsewhere={!lib.hasFile(t.id)}
            depth={1}
            drag={{ kind: 'entry', playlistId: p.id, index, trackId: t.id }}
            accepts={(d) => acceptsOnPlaylist(d, p.id, index)}
            ondrop={(d) => dropOnPlaylist(lib, d, p.id, index)}
            {target}
            fileHover={hovered(target)}
            onclick={() => {
              void c.playPlaylist(p.id, { index, play: false });
              onselected?.();
            }}
            menu={() => entryMenu(deps, p, index, t)}
          />
        {/if}
      {/each}
    {/if}
  </div>

  <button class="line sync" data-testid="syncButton" onclick={() => void overlays.ask({ kind: 'syncSettings' })}>
    <Icon name="cloud" size={16} />
    <span class="ws-ellipsis">{l.t('syncLine', { status: v.sync })}</span>
  </button>
  {#if v.storage !== null}
    <button class="line" data-testid="storageLine" disabled={!cacheControls} onclick={cacheMenu}>
      <span class="ws-ellipsis">
        {[
          storageLabel(l, v.storage),
          ...(cacheControls ? [l.t('storageCacheLimit', { size: formatBytes(v.cacheLimit, l.locale) })] : []),
        ].join(' · ')}
      </span>
    </button>
  {/if}
</div>

<style>
  .library {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    outline: none;
  }
  .head {
    display: flex;
    align-items: center;
    padding: 8px 4px 8px 16px;
  }
  h1 {
    flex: 1;
    margin: 0;
    font-size: 22px;
    font-weight: 700;
  }
  .search {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0 12px 8px;
    padding: 0 6px 0 10px;
    border: 1px solid var(--ws-border);
    border-radius: 6px;
    color: var(--ws-muted);
  }
  .search:focus-within {
    border-color: var(--ws-amber);
  }
  .search input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    padding: 8px 0;
    color: var(--ws-text);
  }
  .progress {
    height: 2px;
    background: linear-gradient(90deg, var(--ws-amber) 30%, transparent 30%);
    background-size: 200% 100%;
    animation: slide 1s linear infinite;
  }
  @keyframes slide {
    to {
      background-position: -200% 0;
    }
  }
  .selection {
    display: flex;
    align-items: center;
    padding: 2px 4px 2px 16px;
    background: var(--ws-amber-soft);
  }
  .selection .ws-number {
    flex: 1;
    font-size: 13px;
    font-weight: 500;
  }
  hr {
    margin: 0;
    border: none;
    border-top: 1px solid var(--ws-border);
  }
  .held {
    display: flex;
    align-items: flex-start;
    flex-wrap: wrap;
    gap: var(--ws-space-s);
    padding: 8px 8px 0 16px;
    background: var(--ws-panel2);
    color: var(--ws-text);
  }
  .held > span:first-child {
    color: var(--ws-amber);
  }
  .held > span:nth-child(2) {
    flex: 1;
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding-bottom: 24px;
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    padding: 24px;
    color: var(--ws-muted);
  }
  .empty h2 {
    margin: 10px 0 6px;
    font-size: 16px;
    font-weight: 500;
    color: var(--ws-text);
  }
  .empty p {
    margin: 0 0 12px;
  }
  .filled {
    border: none;
    border-radius: 20px;
    padding: 10px 24px;
    background: var(--ws-amber);
    color: var(--ws-on-amber);
    font-weight: 600;
  }
  .placeholder {
    margin: 0;
    padding: 8px 16px 8px 44px;
    font-size: 13px;
    color: var(--ws-muted);
  }
  .playlists {
    display: flex;
    align-items: center;
    padding: 14px 4px 0 16px;
  }
  .playlists .ws-label {
    flex: 1;
  }
  .count {
    font-size: 12px;
    color: var(--ws-muted);
    margin-right: 6px;
  }
  .where {
    color: var(--ws-muted);
    margin-right: 6px;
  }
  .text-button {
    border: none;
    background: transparent;
    color: var(--ws-amber);
    font-weight: 600;
    padding: 6px 10px;
  }
  .line {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: var(--ws-target);
    padding: 6px 16px;
    border: none;
    border-top: 1px solid var(--ws-border);
    background: transparent;
    color: var(--ws-muted);
    font-size: 11px;
    text-align: left;
  }
  .line:disabled {
    min-height: 0;
    cursor: default;
  }
</style>
