<!-- #175: the dialogs and the menu a view opened through Overlays (showDialog, MenuAnchor). -->
<script lang="ts">
  import { app } from '../lib/ui/app-context.ts';
  import { heldNamesText } from '../lib/ui/messages.ts';
  import { heldDialogs, type MenuEntry, type OpenDialog } from '../lib/ui/overlays.svelte.ts';
  import AboutDialog from './AboutDialog.svelte';
  import ExportProgress from './ExportProgress.svelte';
  import HelpPage from './HelpPage.svelte';
  import ShortcutsDialog from './ShortcutsDialog.svelte';
  import Icon from './Icon.svelte';
  import SyncFolders from './SyncFolders.svelte';
  import SyncRestore from './SyncRestore.svelte';
  import SyncSettings from './SyncSettings.svelte';
  import TrimView from './TrimView.svelte';

  const { overlays, l } = app();
  let open = $state<string | null>(null);
  let text = $state('');
  let artist = $state('');

  function first(d: OpenDialog): void {
    if (d.spec.kind === 'name') text = d.spec.initial;
    if (d.spec.kind === 'editTrack') {
      text = d.spec.track.title;
      artist = d.spec.track.artist ?? '';
    }
  }

  const top = $derived(overlays.dialogs.at(-1) ?? null);
  let shown: OpenDialog | null = null;
  $effect(() => {
    if (top !== shown) {
      shown = top;
      if (top !== null) first(top);
    }
  });

  function choose(e: MenuEntry): void {
    if (e === 'divider' || e.disabled === true || e.children !== undefined) return;
    overlays.closeMenu();
    open = null;
    e.onSelect?.();
  }

  function focus(node: HTMLInputElement): void {
    node.focus();
    node.select();
  }

  function keydown(e: KeyboardEvent): void {
    if (e.key !== 'Escape') return;
    if (overlays.menu !== null) {
      overlays.closeMenu();
      open = null;
    } else if (top !== null) {
      if (!heldDialogs.has(top.spec.kind)) top.close(null);
    } else return;
    e.stopPropagation();
    e.preventDefault();
  }

  /** The menu inside the window: moved left or up where it would leave it. */
  function place(node: HTMLElement, at: { x: number; y: number }): void {
    const r = node.getBoundingClientRect();
    node.style.left = `${String(Math.max(4, Math.min(at.x, innerWidth - r.width - 4)))}px`;
    node.style.top = `${String(Math.max(4, Math.min(at.y, innerHeight - r.height - 4)))}px`;
  }
</script>

<svelte:window onkeydowncapture={keydown} />

{#snippet entries(items: readonly MenuEntry[], depth: number)}
  {#each items as e, i (i)}
    {#if e === 'divider'}
      <hr />
    {:else}
      <div class="item-wrap">
        <button
          class="item"
          role={e.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
          aria-checked={e.checked === undefined ? undefined : e.checked}
          data-testid={e.id}
          disabled={e.disabled === true}
          onclick={() =>
            e.children !== undefined
              ? (open = open === `${depth}:${String(i)}` ? null : `${depth}:${String(i)}`)
              : choose(e)}
        >
          <span class="lead">
            {#if e.checked === true}<Icon name="checkCircle" size={14} />{:else if e.icon !== undefined}<Icon
                name={e.icon}
                size={16}
              />{/if}
          </span>
          <span class="text">
            <span>{e.label}</span>
            {#if e.hint !== undefined}<small data-testid="{e.id}:hint">{e.hint}</small>{/if}
          </span>
          {#if e.children !== undefined}<Icon name="chevronRight" size={12} />{/if}
        </button>
        {#if e.children !== undefined && open === `${depth}:${String(i)}`}
          <div class="submenu" role="menu">{@render entries(e.children, depth + 1)}</div>
        {/if}
      </div>
    {/if}
  {/each}
{/snippet}

{#if overlays.menu !== null}
  {@const m = overlays.menu}
  <div
    class="scrim clear"
    role="presentation"
    onclick={() => {
      overlays.closeMenu();
      open = null;
    }}
    oncontextmenu={(e) => {
      e.preventDefault();
      overlays.closeMenu();
      open = null;
    }}
  ></div>
  <div class="menu" role="menu" data-testid="menu" use:place={{ x: m.x, y: m.y }}>
    {@render entries(m.items, 0)}
  </div>
{/if}

{#each overlays.dialogs as dlg (dlg)}
  {@const d = dlg.spec}
  {#if d.kind === 'help'}
    <HelpPage topics={d.topics} close={() => dlg.close(true)} />
  {:else}
    <div
      class="scrim"
      role="presentation"
      onclick={() => {
        if (!heldDialogs.has(d.kind)) dlg.close(null);
      }}
    ></div>
    <div
      class="dialog"
      class:wide={d.kind === 'trim' || d.kind === 'shortcuts'}
      role="dialog"
      aria-modal="true"
      data-testid="dialog:{d.kind}"
    >
      {#if d.kind === 'message'}
        <p data-testid="message">{d.text}</p>
        <div class="actions"><button class="text-button" onclick={() => dlg.close(true)}>{l.t('ok')}</button></div>
      {:else if d.kind === 'confirm'}
        <h2>{d.title}</h2>
        <p>{d.text}</p>
        <div class="actions">
          <button class="text-button" onclick={() => dlg.close(null)}>{l.t('cancel')}</button>
          <button class="text-button danger" data-testid="confirm" onclick={() => dlg.close(true)}>{d.action}</button>
        </div>
      {:else if d.kind === 'held'}
        <h2>{l.t('heldTitle')}</h2>
        <p>{l.t('heldText', { count: d.names.length })}</p>
        <p data-testid="heldNames">{heldNamesText(l, d.names)}</p>
        <p>{l.t('heldExplain')}</p>
        <div class="actions">
          <button class="text-button" data-testid="heldLater" onclick={() => dlg.close(null)}>
            {l.t('heldLater')}
          </button>
          <button class="text-button" data-testid="heldRemove" onclick={() => dlg.close(false)}>
            {l.t('heldRemove')}
          </button>
          <button class="text-button" data-testid="heldKeep" onclick={() => dlg.close(true)}>{l.t('heldKeep')}</button>
        </div>
      {:else if d.kind === 'name'}
        <h2>{d.title}</h2>
        <form
          onsubmit={(e) => {
            e.preventDefault();
            dlg.close(text);
          }}
        >
          <input data-testid="nameField" bind:value={text} placeholder={l.t('nameHint')} use:focus />
          <div class="actions">
            <button type="button" class="text-button" onclick={() => dlg.close(null)}>{l.t('cancel')}</button>
            <button type="submit" class="text-button" data-testid="nameOk">{l.t('ok')}</button>
          </div>
        </form>
      {:else if d.kind === 'editTrack'}
        <h2>{l.t('editTrackTitle')}</h2>
        <form
          onsubmit={(e) => {
            e.preventDefault();
            if (text.trim() !== '') dlg.close({ title: text, artist });
          }}
        >
          <label>{l.t('titleLabel')}<input data-testid="titleField" bind:value={text} use:focus /></label>
          <label>{l.t('artistLabel')}<input data-testid="artistField" bind:value={artist} /></label>
          <div class="actions">
            <button type="button" class="text-button" data-testid="editCancel" onclick={() => dlg.close(null)}>
              {l.t('cancel')}
            </button>
            <button type="submit" class="text-button" data-testid="editSave" disabled={text.trim() === ''}>
              {l.t('save')}
            </button>
          </div>
        </form>
      {:else if d.kind === 'trim'}
        <TrimView trackId={d.trackId} close={() => dlg.close(true)} />
      {:else if d.kind === 'exportProgress'}
        <ExportProgress titles={d.titles} state={d.state} cancel={d.cancel} />
      {:else if d.kind === 'exportResult'}
        <h2>{l.t('exportResultTitle')}</h2>
        {#each d.lines as line, i (i)}<p data-testid={i === 0 ? 'exportSummary' : 'exportFailed'}>{line}</p>{/each}
        <div class="actions"><button class="text-button" onclick={() => dlg.close(true)}>{l.t('ok')}</button></div>
      {:else if d.kind === 'syncSettings'}
        <SyncSettings close={() => dlg.close(true)} />
      {:else if d.kind === 'syncRestore'}
        <SyncRestore close={(b) => dlg.close(b)} />
      {:else if d.kind === 'syncFolders'}
        <SyncFolders close={() => dlg.close(true)} />
      {:else if d.kind === 'shortcuts'}
        <ShortcutsDialog close={() => dlg.close(true)} />
      {:else if d.kind === 'about'}
        <AboutDialog close={() => dlg.close(true)} />
      {/if}
    </div>
  {/if}
{/each}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 50;
    background: rgb(0 0 0 / 0.45);
  }
  .scrim.clear {
    background: transparent;
  }
  .dialog {
    position: fixed;
    z-index: 51;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    width: min(420px, calc(100vw - 32px));
    max-height: calc(100vh - 32px);
    overflow: auto;
    padding: 24px;
    border-radius: 16px;
    background: var(--ws-panel);
    border: 1px solid var(--ws-border);
    box-shadow: 0 12px 40px var(--ws-shadow);
  }
  .dialog.wide {
    width: min(608px, calc(100vw - 32px));
  }
  h2 {
    margin: 0 0 12px;
    font-size: 20px;
    font-weight: 600;
  }
  p {
    margin: 0 0 8px;
    white-space: pre-line;
  }
  form,
  label {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  label {
    font-size: 12px;
    color: var(--ws-muted);
    margin-bottom: 8px;
  }
  input {
    padding: 8px 10px;
    border-radius: 6px;
    border: 1px solid var(--ws-border);
    background: var(--ws-bg);
    font-size: 15px;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 12px;
  }
  .text-button {
    border: none;
    background: transparent;
    color: var(--ws-amber);
    font-weight: 600;
    padding: 8px 12px;
    border-radius: 6px;
  }
  .text-button.danger {
    color: var(--ws-record);
  }
  .menu,
  .submenu {
    min-width: 200px;
    padding: 6px 0;
    border-radius: 8px;
    background: var(--ws-panel);
    border: 1px solid var(--ws-border);
    box-shadow: 0 8px 24px var(--ws-shadow);
  }
  .menu {
    position: fixed;
    z-index: 52;
    max-height: calc(100vh - 8px);
    overflow: auto;
  }
  .submenu {
    margin: 2px 8px 4px 24px;
    box-shadow: none;
  }
  .item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: var(--ws-target);
    padding: 4px 12px;
    border: none;
    background: transparent;
    text-align: left;
  }
  .item:hover:not(:disabled) {
    background: var(--ws-panel2);
  }
  .lead {
    width: 16px;
    color: var(--ws-amber);
  }
  .text {
    flex: 1;
    display: flex;
    flex-direction: column;
  }
  small {
    font-size: 11px;
    color: var(--ws-muted);
  }
  hr {
    border: none;
    border-top: 1px solid var(--ws-border);
    margin: 4px 0;
  }
</style>
