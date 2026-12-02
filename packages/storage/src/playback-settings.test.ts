// #173: the playback settings of a track (#16, #29) as app/lib/library/playback_settings.dart; rules the tests of the
// Flutter app leave implicit (found by mutation testing of the port, make mutants-ts).
import { describe, expect, it } from 'vitest';
import { PlaybackSettings } from './playback-settings.ts';

describe('#173 PlaybackSettings', () => {
  it('defaults and the steps of the ramp', () => {
    const d = new PlaybackSettings();
    expect([d.speedEnabled, d.speed, d.loopEnabled, d.rampEnabled]).toEqual([false, 1, false, false]);
    expect(PlaybackSettings.rampSteps).toEqual([1, 2, 5, 10, 20]);
  });

  it('effective rate and speed in percent', () => {
    expect(new PlaybackSettings({ speed: 0.5 }).effectiveRate).toBe(1);
    expect(new PlaybackSettings({ speed: 0.5, speedEnabled: true }).effectiveRate).toBe(0.5);
    expect(new PlaybackSettings({ speed: 0.755 }).speedPercent).toBe(76);
    expect(new PlaybackSettings({ speed: 1.25 }).speedPercent).toBe(125);
  });

  it('copyWith takes only a step of the list', () => {
    const s = new PlaybackSettings({ rampStep: 2 });
    expect(s.copyWith({ rampStep: 10 }).rampStep).toBe(10);
    expect(s.copyWith({ rampStep: 3 }).rampStep).toBe(2);
    expect(s.copyWith({}).rampStep).toBe(2);
    expect(s.copyWith({ rampStep: null }).rampStep).toBe(2);
  });

  it('fromJson reads the ramp, wrong types fall back', () => {
    const r = PlaybackSettings.fromJson({
      rampEnabled: true,
      rampStart: 70.4,
      rampTarget: 120,
      rampStep: 10,
      rampPasses: 3,
    });
    expect([r.rampEnabled, r.rampStart, r.rampTarget, r.rampStep, r.rampPasses]).toEqual([true, 70, 120, 10, 3]);
    const d = PlaybackSettings.fromJson({ rampEnabled: 'x', rampStart: 'x' });
    expect([d.speedEnabled, d.loopEnabled, d.rampEnabled, d.rampStart]).toEqual([false, false, false, 60]);
  });

  it('toJson writes the ramp only where it differs from the default', () => {
    expect(new PlaybackSettings().toJson()).toEqual({
      loopEnabled: false,
      loopEnd: 0,
      loopStart: 0,
      speed: 1,
      speedEnabled: false,
    });
    const r = new PlaybackSettings({ rampEnabled: true, rampStart: 70, rampTarget: 120, rampStep: 10, rampPasses: 3 });
    expect(r.toJson()).toEqual({
      loopEnabled: false,
      loopEnd: 0,
      loopStart: 0,
      rampEnabled: true,
      rampPasses: 3,
      rampStart: 70,
      rampStep: 10,
      rampTarget: 120,
      speed: 1,
      speedEnabled: false,
    });
    expect(PlaybackSettings.fromJson(r.toJson()).equals(r)).toBe(true);
  });

  it('equals compares every field, and only settings', () => {
    const base = new PlaybackSettings();
    expect(base.equals(new PlaybackSettings())).toBe(true);
    expect(base.equals({ ...base })).toBe(false);
    const changes = [
      { speedEnabled: true },
      { speed: 0.5 },
      { loopEnabled: true },
      { loopStart: 1 },
      { loopEnd: 1 },
      { rampEnabled: true },
      { rampStart: 70 },
      { rampTarget: 120 },
      { rampStep: 10 },
      { rampPasses: 3 },
    ];
    for (const c of changes) expect(base.equals(new PlaybackSettings(c)), JSON.stringify(c)).toBe(false);
  });

  it('toString as in Dart', () => {
    expect(new PlaybackSettings({ loopStart: 1.5, loopEnd: 2 }).toString()).toBe(
      'PlaybackSettings(speed: false/1.0, loop: false/1.5–2.0, ramp: false/60–100 +5/10)',
    );
  });
});
