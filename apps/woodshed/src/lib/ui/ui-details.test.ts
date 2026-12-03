// #175: details of the view logic that the tests per feature leave open: waveform bars in a later window, the trim
// range at its limits, the platform from the user agent, bold values in messages and the export dialogs.
import { translator } from '@woodshed/i18n';
import { describe, expect, it } from 'vitest';
import { eventually, loadedApp, src } from '../app/testing/test-app.ts';
import type { TrackExporter } from '../app/track-export.ts';
import type { ValueNotifier } from '../app/value-notifier.ts';
import { type ExportState, exportMenuItem, exportProgressText, exportTracks } from './export-flow.ts';
import { boldMark, timePattern, withBold } from './messages.ts';
import type { MenuItem } from './overlays.svelte.ts';
import { waveBars } from './timeline.ts';
import { fullRange, typed, validRange } from './trim-range.ts';
import { platformKind } from './ui-platform.ts';

const en = translator('en');

describe('#28 the bars of a waveform in a later window', () => {
  it('the middle of each bar lies within the window; the loop includes its start, not its end', () => {
    const wave = { min: new Float32Array(10), max: new Float32Array(10) };
    // window 10–20: the middles lie at 10.5, 11.5, …, 19.5
    const inLoop = waveBars(wave, [10, 20], [11.5, 13.5], 100, 20).map((b) => b.inLoop);
    expect(inLoop).toEqual([false, true, true, false, false, false, false, false, false, false]);
  });
});

describe('#116 the trim range at its limits', () => {
  it('less than 1 s between start and end is not valid, wherever it lies', () => {
    expect(validRange({ ...fullRange(30), start: 20, end: 20.5 })).toBe(false);
    expect(validRange({ ...fullRange(30), start: 20, end: 21 })).toBe(true);
  });

  it('#116/AK3 the end may be typed as the length of the track', () => {
    const r = typed(fullRange(30), '00:30.0', 'end', 30);
    expect(r).toEqual({ start: 0, end: 30, startInvalid: false, endInvalid: false });
    expect(typed(fullRange(30), '00:30.1', 'end', 30).endInvalid).toBe(true);
  });
});

describe('#175 the platform', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
  it('a fixed platform wins over the user agent', () => {
    for (const k of ['mac', 'windows', 'linux', 'ios', 'android'] as const) {
      expect(platformKind(k === 'mac' ? 'Android' : mac, 0, k)).toBe(k);
    }
    expect(platformKind(mac, 0, 'unknown')).toBe('mac');
  });

  it('a Mac with one touch point is a Mac; iPadOS reports several', () => {
    expect(platformKind(mac, 1)).toBe('mac');
    expect(platformKind(mac, 5)).toBe('ios');
  });
});

describe('#175 messages', () => {
  it('the pattern of a time field is mm:ss in every language', () => {
    expect(timePattern).toBe('mm:ss');
  });

  it('a bold value at the very beginning', () => {
    expect(withBold(`${boldMark} of 10`, '7')).toEqual(['', '7', ' of 10']);
  });
});

describe('#141 the export dialogs', () => {
  it('the progress line of no track has no title', () => {
    expect(exportProgressText(en, [], [0, 0])).toBe(en.t('exportProgress', { index: 0, total: 0, title: '' }));
  });

  it('the progress starts at the first track, nothing done', async () => {
    let first: ExportState | null = null;
    const exporter: TrackExporter = {
      run: () => Promise.resolve({ exported: [], failures: [], cancelled: false }),
    };
    const a = await loadedApp({ exporter });
    const f = a.controller.importFiles([src('a.mp3')]);
    await eventually(() => {
      a.finishLoads(10);
      return a.player.hasTrack;
    }, 'loaded');
    await f;
    a.files.nextFolder = '/out';
    await exportTracks(
      a.controller,
      en,
      {
        progress: (_titles, state: ValueNotifier<ExportState>) => {
          first = state.value;
          return () => undefined;
        },
        result: () => Promise.resolve(true),
      },
      a.library.tracks.map((t) => t.id),
    );
    expect(first).toEqual([0, 0]);
  });

  it('the menu item works without a callback after the export', async () => {
    const a = await loadedApp({ exporter: { run: () => Promise.reject(new Error('not run')) } });
    a.files.nextFolder = null;
    const item = exportMenuItem(
      a.controller,
      en,
      { progress: () => () => undefined, result: () => Promise.resolve(true) },
      [],
    ) as MenuItem;
    // a failure after the export would be an unhandled rejection, which fails the test run
    item.onSelect?.();
    await new Promise((r) => setTimeout(r, 10));
    expect(item.id).toBe('exportTracks');
  });
});
