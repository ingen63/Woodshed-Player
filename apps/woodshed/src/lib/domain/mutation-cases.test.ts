// Ported from app/test/mutation_cases_test.dart (#11): cases found by mutation testing in the Dart logic: time format,
// tap tempo, meter label and metronome control. The test of the settings file (FileSettingsStore) follows with the
// platform layer of the app.
import { describe, expect, it } from 'vitest';
import { MetronomeController } from './metronome-controller.ts';
import { MetronomeSettings } from './metronome-settings.ts';
import { TapTempo } from './tap-tempo.ts';
import { FakeMetronome } from './testing/fakes.ts';
import { formatTime, formatTimePrecise } from './time-format.ts';

/** A clock the test moves by hand (milliseconds). */
class Clock {
  now = new Date(2026, 10, 20).getTime();
  readonly call = () => this.now;
  advance(ms: number): void {
    this.now += ms;
  }
}

describe('#11 time format', () => {
  it('not a number shows 00:00.0, like a negative time', () => {
    expect(formatTimePrecise(Number.NaN)).toBe('00:00.0');
    expect(formatTimePrecise(Number.POSITIVE_INFINITY)).toBe('00:00.0');
    expect(formatTimePrecise(-3)).toBe('00:00.0');
    expect(formatTime(Number.NaN)).toBe('00:00');
  });
});

describe('#11 tap tempo (#3)', () => {
  it('a pause of exactly 2 s keeps the measurement, more than 2 s starts anew', () => {
    const clock = new Clock();
    const tap = new TapTempo({ clock: clock.call });
    expect(tap.tap()).toBeNull();
    clock.advance(2000);
    expect(tap.tap()).toBe(30); // 60'000 / 2000 ms
    clock.advance(2001);
    expect(tap.tap()).toBeNull(); // more than 2 s: one tap again
  });

  it('the mean of the last 5 taps (4 intervals)', () => {
    const clock = new Clock();
    const tap = new TapTempo({ clock: clock.call });
    tap.tap();
    // intervals 1000, 500, 500, 500, 500 ms: the first tap drops out with the sixth, the mean of the last four
    // intervals is 500 ms = 120 BPM (with the first: 600 ms = 100 BPM)
    for (const ms of [1000, 500, 500, 500]) {
      clock.advance(ms);
      tap.tap();
    }
    clock.advance(500);
    expect(tap.tap()).toBe(120);
    // five taps 1000, 1000, 1000, 400 ms apart: mean 850 ms = 71 BPM (the last three: 800 ms = 75)
    const t2 = new TapTempo({ clock: clock.call });
    t2.tap();
    for (const ms of [1000, 1000, 1000]) {
      clock.advance(ms);
      t2.tap();
    }
    clock.advance(400);
    expect(t2.tap()).toBe(71);
  });

  it('two taps at the same moment give no tempo', () => {
    const clock = new Clock();
    const tap = new TapTempo({ clock: clock.call });
    tap.tap();
    expect(tap.tap()).toBeNull();
  });
});

describe('#11 metronome', () => {
  it('6/8 is labelled 6/8, the other meters x/4', () => {
    expect(MetronomeSettings.meterLabel(6)).toBe('6/8');
    expect(MetronomeSettings.meterLabel(4)).toBe('4/4');
    expect(MetronomeSettings.meterLabel(3)).toBe('3/4');
  });

  it('start and stop notify and report the running state', () => {
    const running: boolean[] = [];
    const c = new MetronomeController(new FakeMetronome(), { onRunningChanged: (r) => running.push(r) });
    let notifications = 0;
    c.addListener(() => notifications++);
    c.start();
    expect(notifications).toBe(1);
    expect(c.running).toBe(true);
    c.stop();
    expect(notifications).toBe(2);
    expect(running).toEqual([true, false]);
  });

  // #61: the UI shows the stored settings once they are restored
  it('restore notifies', async () => {
    const c = new MetronomeController(new FakeMetronome());
    let notifications = 0;
    c.addListener(() => notifications++);
    await c.restore();
    expect(notifications).toBe(1);
  });
});
