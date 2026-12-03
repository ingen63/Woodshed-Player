<!-- #175 (#141/AK12): the progress of the export (_ExportProgress of export_dialog.dart): the track being exported,
     a bar over all tracks and «Cancel». -->
<script lang="ts">
  import { untrack } from 'svelte';
  import type { ValueNotifier } from '../lib/app/value-notifier.ts';
  import { app } from '../lib/ui/app-context.ts';
  import { type ExportState, exportFraction, exportProgressText } from '../lib/ui/export-flow.ts';
  import { listen } from '../lib/ui/listen.svelte.ts';

  let { titles, state, cancel }: { titles: readonly string[]; state: ValueNotifier<ExportState>; cancel: () => void } =
    $props();
  const { l } = app();
  // the dialog keeps the notifier it was opened with
  const w = listen(untrack(() => state));
  const now = $derived.by(() => {
    void w.version;
    return state.value;
  });
</script>

<div class="progress" data-testid="exportProgress">
  <h2>{l.t('exportTitle', { count: titles.length })}</h2>
  <p>{exportProgressText(l, titles, now)}</p>
  <div class="bar"><span style:width="{exportFraction(titles, now) * 100}%"></span></div>
  <div class="actions">
    <button class="text-button" data-testid="exportCancel" onclick={cancel}>{l.t('cancel')}</button>
  </div>
</div>

<style>
  h2 {
    margin: 0 0 12px;
    font-size: 20px;
    font-weight: 600;
  }
  p {
    margin: 0 0 12px;
  }
  .bar {
    height: 4px;
    border-radius: 2px;
    background: var(--ws-border);
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--ws-amber);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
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
</style>
