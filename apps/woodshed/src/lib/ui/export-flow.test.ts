// #141 (#175): «Export as MP3 …» of the views (export_dialog.dart), as app/test/export_view_test.dart checks it: the
// menu item, the folder, the progress with «Cancel» and the result. The exporter is a fake (the real one comes in M9).
import { translator } from '@woodshed/i18n';
import type { Track } from '@woodshed/storage';
import { describe, expect, it } from 'vitest';
import { eventually, loadedApp, src, type TestApp } from '../app/testing/test-app.ts';
import type { ExportProgress, ExportResult, TrackExporter } from '../app/track-export.ts';
import type { ValueNotifier } from '../app/value-notifier.ts';
import {
  type ExportDialogs,
  type ExportState,
  exportFraction,
  exportMenuItem,
  exportProblemText,
  exportProgressText,
  exportResultLines,
  exportTracks,
} from './export-flow.ts';
import type { MenuItem } from './overlays.svelte.ts';

const en = translator('en');
const de = translator('de');

/** Exports every track at once unless `gate` is given; then it reports half of the first and waits. */
class FakeExporter implements TrackExporter {
  calls: { titles: string[]; folder: string }[] = [];
  gate: Promise<void> | null = null;
  result: (tracks: readonly Track[], cancelled: boolean) => ExportResult = (tracks, cancelled) => ({
    exported: cancelled ? [] : tracks.map((t) => `${t.title}.mp3`),
    failures: [],
    cancelled,
  });

  async run(
    tracks: readonly Track[],
    folder: string,
    o: { cancel: Promise<void>; progress: ExportProgress },
  ): Promise<ExportResult> {
    this.calls.push({ titles: tracks.map((t) => t.title), folder });
    o.progress(0, tracks.length, 0.5);
    let cancelled = false;
    if (this.gate !== null) {
      await Promise.race([this.gate, o.cancel.then(() => (cancelled = true))]);
    }
    return this.result(tracks, cancelled);
  }
}

class Dialogs implements ExportDialogs {
  log: string[] = [];
  state: ValueNotifier<ExportState> | null = null;
  cancel: (() => void) | null = null;
  progress(titles: readonly string[], state: ValueNotifier<ExportState>, cancel: () => void): () => void {
    this.log.push(`progress ${titles.join(',')}`);
    this.state = state;
    this.cancel = cancel;
    return () => this.log.push('closed');
  }
  result(lines: readonly string[]): Promise<unknown> {
    this.log.push(`result ${lines.join(' | ')}`);
    return Promise.resolve(true);
  }
}

async function withTracks(exporter: TrackExporter | undefined, ...names: string[]): Promise<TestApp> {
  const a = await loadedApp(exporter === undefined ? {} : { exporter });
  const f = a.controller.importFiles(names.map((n) => src(n)));
  await eventually(() => {
    a.finishLoads(10);
    return a.player.hasTrack;
  }, 'loaded');
  await f;
  return a;
}

const ids = (a: TestApp, ...titles: string[]): string[] =>
  titles.map((t) => (a.library.tracks.find((x) => x.title === t) as Track).id);

describe('#141 export of the views', () => {
  it('#141 without an exporter (all but the Mac) there is no menu item and nothing runs', async () => {
    const a = await withTracks(undefined, 'a.mp3');
    const d = new Dialogs();
    expect(exportMenuItem(a.controller, en, d, ids(a, 'a'))).toBeNull();
    expect(await exportTracks(a.controller, en, d, ids(a, 'a'))).toBeNull();
    expect(a.files.folderPrompts).toEqual([]);
  });

  it('#141/AK4 one track: the folder, then the export and the result; `done` after it', async () => {
    const x = new FakeExporter();
    const a = await withTracks(x, 'a.mp3');
    a.files.nextFolder = '/out';
    const d = new Dialogs();
    let done = 0;
    const item = exportMenuItem(a.controller, en, d, ids(a, 'a'), () => done++) as MenuItem;
    expect(item).toMatchObject({ id: 'exportTracks', label: en.t('exportEllipsis'), icon: 'share' });
    item.onSelect?.();
    await eventually(() => done === 1, 'done');
    expect(a.files.folderPrompts).toEqual([en.t('exportHere')]);
    expect(x.calls).toEqual([{ titles: ['a'], folder: '/out' }]);
    expect(d.log).toEqual(['progress a', 'closed', `result ${en.t('exportDone', { count: 1 })}`]);
  });

  it('#141/AK4 several tracks in the order given; tracks no longer there are left out', async () => {
    const x = new FakeExporter();
    const a = await withTracks(x, 'a.mp3', 'b.mp3', 'c.mp3');
    a.files.nextFolder = '/out';
    const r = await exportTracks(a.controller, en, new Dialogs(), [...ids(a, 'c', 'a'), 'gone']);
    expect(x.calls[0]?.titles).toEqual(['c', 'a']);
    expect(r?.exported).toEqual(['c.mp3', 'a.mp3']);
    expect(await exportTracks(a.controller, en, new Dialogs(), ['gone'])).toBeNull();
  });

  it('#141 cancelling the folder dialog exports nothing', async () => {
    const x = new FakeExporter();
    const a = await withTracks(x, 'a.mp3');
    a.files.nextFolder = null;
    const d = new Dialogs();
    expect(await exportTracks(a.controller, en, d, ids(a, 'a'))).toBeNull();
    expect(x.calls).toEqual([]);
    expect(d.log).toEqual([]);
  });

  it('#141/AK12 progress while encoding, «Cancel» stops', async () => {
    const x = new FakeExporter();
    x.gate = new Promise(() => undefined);
    const a = await withTracks(x, 'a.mp3', 'b.mp3');
    a.files.nextFolder = '/out';
    const d = new Dialogs();
    const running = exportTracks(a.controller, de, d, ids(a, 'a', 'b'));
    await eventually(() => d.state !== null, 'progress');
    expect(d.state?.value).toEqual([0, 0.5]);
    expect(exportProgressText(de, ['a', 'b'], d.state?.value ?? [0, 0])).toBe(
      de.t('exportProgress', { index: 1, total: 2, title: 'a' }),
    );
    d.cancel?.();
    const r = await running;
    expect(r?.cancelled).toBe(true);
    expect(d.log.slice(1)).toEqual(['closed', `result ${de.t('exportCancelled', { count: 0 })}`]);
  });

  it('#141/AK13 #141/AK16 a failing track is named with the reason', async () => {
    const x = new FakeExporter();
    const a = await withTracks(x, 'a.mp3', 'b.mp3');
    const [ta, tb] = ['a', 'b'].map((t) => a.library.tracks.find((y) => y.title === t) as Track) as [Track, Track];
    x.result = () => ({ exported: ['b.mp3'], failures: [{ track: ta, problem: 'encoderMissing' }], cancelled: false });
    a.files.nextFolder = '/out';
    const d = new Dialogs();
    await exportTracks(a.controller, en, d, [ta.id, tb.id]);
    expect(d.log.at(-1)).toBe(
      `result ${en.t('exportDone', { count: 1 })} | ${en.t('exportFailedEncoder', { title: 'a' })}`,
    );
  });

  it('#141/AK13 every reason has its own text', async () => {
    const a = await withTracks(undefined, 'a.mp3');
    const track = a.library.tracks[0] as Track;
    const problems = ['notLoaded', 'format', 'encoderMissing', 'write', 'failed'] as const;
    for (const l of [en, de]) {
      expect(problems.map((problem) => exportProblemText(l, { track, problem }))).toEqual([
        l.t('exportFailedNotLoaded', { title: 'a' }),
        l.t('exportFailedFormat', { title: 'a' }),
        l.t('exportFailedEncoder', { title: 'a' }),
        l.t('exportFailedWrite', { title: 'a' }),
        l.t('exportFailed', { title: 'a' }),
      ]);
    }
    expect(exportResultLines(en, { exported: ['x', 'y'], failures: [], cancelled: true })).toEqual([
      en.t('exportCancelled', { count: 2 }),
    ]);
  });

  it('#141/AK12 the line and the bar of the progress stay within the tracks', () => {
    const titles = ['a', 'b', 'c', 'd'];
    expect(exportFraction(titles, [0, 0])).toBe(0);
    expect(exportFraction(titles, [1, 0.5])).toBe(0.375);
    expect(exportFraction(titles, [3, 2])).toBe(1);
    expect(exportFraction(titles, [0, -1])).toBe(0);
    expect(exportFraction(titles, [9, 0])).toBe(1);
    expect(exportProgressText(en, titles, [9, 0])).toBe(en.t('exportProgress', { index: 4, total: 4, title: 'd' }));
    expect(exportProgressText(en, titles, [-2, 0])).toBe(en.t('exportProgress', { index: 1, total: 4, title: 'a' }));
  });
});
