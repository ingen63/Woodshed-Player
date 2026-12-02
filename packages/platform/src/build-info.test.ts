// #50/AK6: ported from app/test/window_title_test.dart and about_test.dart (same cases, same expected values).
import { describe, expect, it } from 'vitest';
import { APP_NAME, parseBuildInfo, windowTitle } from './build-info.ts';

describe('#50/AK6 window title', () => {
  it('has version, build date and commit', () => {
    const b = parseBuildInfo('v1.0.1', '2026-12-02', '68a619b');
    expect(b.commit).toBe('68a619b');
    expect(windowTitle(b, '1.0.1')).toBe('Woodshed Player 1.0.1 · 2026-12-02 · 68a619b');
  });

  it('keeps the «+» of a build with uncommitted changes', () => {
    const b = parseBuildInfo('', '2026-01-05', ' 68a619b+ ');
    expect(windowTitle(b, '1.0.1')).toBe('Woodshed Player 1.0.1 · 2026-01-05 · 68a619b+');
  });

  it('leaves out unknown values with their separator', () => {
    expect(parseBuildInfo('', '', '').commit).toBeNull();
    expect(windowTitle(parseBuildInfo('', '', ''), '1.0.1')).toBe('Woodshed Player 1.0.1');
    expect(windowTitle(parseBuildInfo('', '', 'abc1234'), '1.0.1')).toBe('Woodshed Player 1.0.1 · abc1234');
    expect(windowTitle(parseBuildInfo('', '2026-12-02'), '1.0.1')).toBe('Woodshed Player 1.0.1 · 2026-12-02');
    expect(windowTitle(parseBuildInfo(), '')).toBe('Woodshed Player');
    expect(APP_NAME).toBe('Woodshed Player');
  });
});

describe('#50/AK6 build info', () => {
  it('empty values mean unknown', () => {
    const none = parseBuildInfo('', '');
    expect(none.tag).toBeNull();
    expect(none.date).toBeNull();
    const some = parseBuildInfo('v1.2.0', '2026-11-19');
    expect(some.tag).toBe('v1.2.0');
    expect(some.date).toBe('2026-11-19');
  });

  it('takes the day of a date with time, nothing that is no day', () => {
    expect(parseBuildInfo(null, ' 2026-11-19T10:00:00Z ').date).toBe('2026-11-19');
    expect(parseBuildInfo(null, '2026-11-19 10:00').date).toBe('2026-11-19');
    expect(parseBuildInfo(null, '2026-02-30').date).toBeNull();
    expect(parseBuildInfo(null, '2026-13-01').date).toBeNull();
    expect(parseBuildInfo(null, '2026-11-190').date).toBeNull();
    expect(parseBuildInfo(null, 'x2026-11-19').date).toBeNull();
    expect(parseBuildInfo(null, '19.11.2026').date).toBeNull();
    expect(parseBuildInfo('v1', null).date).toBeNull();
    expect(parseBuildInfo('v1', '2026-04-31').date).toBeNull();
    expect(parseBuildInfo('v1', '2026-04-00').date).toBeNull();
    expect(parseBuildInfo('v1', '2026-12-31').date).toBe('2026-12-31');
    expect(parseBuildInfo(undefined, undefined, undefined)).toEqual({ tag: null, date: null, commit: null });
  });
});
