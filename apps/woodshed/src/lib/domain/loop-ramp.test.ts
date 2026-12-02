// Ported from app/test/loop_ramp_test.dart (#29): ramp of the track speed after loop passes. The display (#29/AK8,
// rampStatus and the card) follows with the UI (M8).
import { PlaybackSettings } from '@woodshed/storage';
import { describe, expect, it } from 'vitest';
import { LoopRamp } from './loop-ramp.ts';

const at = (percent: number, o: { target?: number; step?: number; passes?: number } = {}) =>
  new PlaybackSettings({
    speedEnabled: true,
    speed: percent / 100,
    rampEnabled: true,
    rampStart: 60,
    rampTarget: o.target ?? 100,
    rampStep: o.step ?? 5,
    rampPasses: o.passes ?? 10,
  });

describe('#29/AK1 settings', () => {
  it('default 60 %, 100 %, 5 %, 10 passes, off', () => {
    const s = new PlaybackSettings();
    expect(s.rampEnabled).toBe(false);
    expect(s.rampStart).toBe(60);
    expect(s.rampTarget).toBe(100);
    expect(s.rampStep).toBe(5);
    expect(s.rampPasses).toBe(10);
  });

  it('values are clamped', () => {
    const s = new PlaybackSettings().copyWith({ rampStart: 1, rampTarget: 500, rampStep: 7, rampPasses: 0 });
    expect(s.rampStart).toBe(PlaybackSettings.minRampPercent);
    expect(s.rampTarget).toBe(PlaybackSettings.maxRampPercent);
    expect(s.rampStep).toBe(5); // an invalid step: stays
    expect(s.rampPasses).toBe(1);
  });
});

describe('#29/AK3 change of step', () => {
  it('after 10 passes one step higher, counter at 0 again', () => {
    const r = new LoopRamp();
    expect(r.addPasses(9, at(60))).toBeNull();
    expect(r.passes).toBe(9);
    expect(r.addPasses(1, at(60))).toBe(0.65);
    expect(r.passes).toBe(0);
  });

  it('several passes at once: the rest counts on the new step', () => {
    const r = new LoopRamp();
    expect(r.addPasses(13, at(60))).toBe(0.65);
    expect(r.passes).toBe(3);
  });

  it('step and passes per step apply', () => {
    const r = new LoopRamp();
    expect(r.addPasses(2, at(70, { step: 10, passes: 3 }))).toBeNull();
    expect(r.addPasses(1, at(70, { step: 10, passes: 3 }))).toBe(0.8);
  });
});

describe('#29/AK4 target step', () => {
  it('a step beyond the target ends at the target', () => {
    const r = new LoopRamp();
    expect(r.addPasses(10, at(98))).toBe(1.0);
  });

  it('at the target the speed stays, the counter goes on', () => {
    const r = new LoopRamp();
    expect(r.addPasses(25, at(100))).toBeNull();
    expect(r.passes).toBe(25);
    expect(LoopRamp.atTarget(at(100))).toBe(true);
    expect(LoopRamp.atTarget(at(99))).toBe(false);
    expect(LoopRamp.atTarget(at(101))).toBe(true);
  });

  it('a whole run 60 → 100 % in 8 steps', () => {
    const r = new LoopRamp();
    let s = at(60);
    const seen: number[] = [];
    for (let i = 0; i < 100; i++) {
      const next = r.addPasses(1, s);
      if (next !== null) {
        s = s.copyWith({ speed: next });
        seen.push(s.speedPercent);
      }
    }
    expect(seen).toEqual([65, 70, 75, 80, 85, 90, 95, 100]);
    expect(r.passes).toBe(100 - 80);
  });
});

it('#29/AK5 reset sets the counter to 0', () => {
  const r = new LoopRamp();
  r.addPasses(7, at(60));
  r.reset();
  expect(r.passes).toBe(0);
});

describe('#29/AK7 storing', () => {
  it('JSON there and back', () => {
    const s = new PlaybackSettings().copyWith({
      rampEnabled: true,
      rampStart: 50,
      rampTarget: 90,
      rampStep: 10,
      rampPasses: 4,
    });
    expect(PlaybackSettings.fromJson(s.toJson()).equals(s)).toBe(true);
  });

  it('without a ramp the JSON stays as before', () => {
    expect(Object.keys(new PlaybackSettings().toJson())).toEqual([
      'loopEnabled',
      'loopEnd',
      'loopStart',
      'speed',
      'speedEnabled',
    ]);
    expect(PlaybackSettings.fromJson({ speed: 0.8 }).equals(new PlaybackSettings({ speed: 0.8 }))).toBe(true);
  });
});
