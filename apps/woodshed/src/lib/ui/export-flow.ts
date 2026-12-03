// #141 (#175): «Export as MP3 …» for one or several tracks (export_dialog.dart): the target folder, a dialog with
// progress and «Cancel» while it runs, then the result with every track that failed.
import type { Translator } from '@woodshed/i18n';
import type { Track } from '@woodshed/storage';
import type { AppController } from '../app/app-controller.ts';
import type { ExportFailure, ExportResult } from '../app/track-export.ts';
import { ValueNotifier } from '../app/value-notifier.ts';
import type { MenuEntry } from './overlays.svelte.ts';

/** Track `index` (from 0) and the share of it done. */
export type ExportState = readonly [index: number, fraction: number];

/** The dialogs of the export. */
export interface ExportDialogs {
  /** Shows the progress until the returned function closes it. */
  progress(titles: readonly string[], state: ValueNotifier<ExportState>, cancel: () => void): () => void;
  /** Shows the result and waits until it is closed. */
  result(lines: readonly string[]): Promise<unknown>;
}

/** #141/AK13: why `f` failed, with its title. */
export function exportProblemText(l: Translator, f: ExportFailure): string {
  const title = f.track.title;
  switch (f.problem) {
    case 'notLoaded':
      return l.t('exportFailedNotLoaded', { title });
    case 'format':
      return l.t('exportFailedFormat', { title });
    case 'encoderMissing':
      return l.t('exportFailedEncoder', { title });
    case 'write':
      return l.t('exportFailedWrite', { title });
    case 'failed':
      return l.t('exportFailed', { title });
  }
}

/** The line of the progress dialog: «2 of 3: Title». */
export function exportProgressText(l: Translator, titles: readonly string[], s: ExportState): string {
  const index = Math.min(Math.max(s[0], 0), titles.length - 1);
  return l.t('exportProgress', { index: index + 1, total: titles.length, title: titles[index] ?? '' });
}

/** The bar of the progress dialog, 0–1 over all tracks. */
export function exportFraction(titles: readonly string[], s: ExportState): number {
  const f = (s[0] + Math.min(Math.max(s[1], 0), 1)) / titles.length;
  return Math.min(Math.max(f, 0), 1);
}

/** The lines of the result: how many were exported (or that it was cancelled), then every failure. */
export function exportResultLines(l: Translator, r: ExportResult): string[] {
  const count = r.exported.length;
  return [
    r.cancelled ? l.t('exportCancelled', { count }) : l.t('exportDone', { count }),
    ...r.failures.map((f) => exportProblemText(l, f)),
  ];
}

/** #141/AK4: asks for the folder, exports `ids` in the order given and shows the result. */
export async function exportTracks(
  c: AppController,
  l: Translator,
  dialogs: ExportDialogs,
  ids: readonly string[],
): Promise<ExportResult | null> {
  const exporter = c.exporter;
  const tracks = ids.map((id) => c.library.track(id)).filter((t): t is Track => t !== null);
  if (exporter === null || tracks.length === 0) return null;
  const folder = await c.files.pickFolder(l.t('exportHere'));
  if (folder === null) return null;
  const state = new ValueNotifier<ExportState>([0, 0]);
  let cancel = (): void => undefined;
  const cancelled = new Promise<void>((resolve) => (cancel = resolve));
  const close = dialogs.progress(
    tracks.map((t) => t.title),
    state,
    () => cancel(),
  );
  const result = await exporter.run(tracks, folder, {
    cancel: cancelled,
    progress: (i, _total, f) => (state.value = [i, f]),
  });
  close();
  await dialogs.result(exportResultLines(l, result));
  return result;
}

/** The menu item; null where the export is not offered (not on the Mac). `done`: after the export. */
export function exportMenuItem(
  c: AppController,
  l: Translator,
  dialogs: ExportDialogs,
  ids: readonly string[],
  done?: () => void,
): MenuEntry | null {
  if (c.exporter === null) return null;
  return {
    id: 'exportTracks',
    label: l.t('exportEllipsis'),
    icon: 'share',
    onSelect: () =>
      void exportTracks(c, l, dialogs, ids).then(() => {
        done?.();
      }),
  };
}
