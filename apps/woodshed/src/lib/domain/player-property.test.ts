// Ported from app/test/property/player_property_test.dart (#10/AK1): random tests of loop bounds and time format.
// - Loop bounds are valid after every change: inside the file (0 ≤ start, end ≤ duration) and, in a title of at least
//   1 s, end ≥ start + 1 s; the core gets exactly the active loop. A title shorter than 1 s has no loop.
// - parse(format(x)) == x for times in whole seconds and in tenths.
import { PlaybackSettings } from '@woodshed/storage';
import { property } from '@woodshed/test-kit/property';
import type { Random } from '@woodshed/test-kit/random';
import { describe, expect, it } from 'vitest';
import { PlayerService } from './player-service.ts';
import { FakeCore, FakeTimer } from './testing/fakes.ts';
import { formatTime, formatTimeField, formatTimePrecise, parseTime } from './time-format.ts';

/** Times around and beyond the title: negative, inside, at the edges, after the end. */
function randomTime(r: Random, duration: number): number {
  switch (r.nextInt(6)) {
    case 0:
      return -r.nextInt(100) / 10;
    case 1:
      return 0;
    case 2:
      return duration;
    case 3:
      return duration + r.nextInt(100) / 10;
    case 4:
      return duration - r.nextInt(20) / 10;
    default:
      return r.next() * duration;
  }
}

const randomStored = (r: Random, duration: number) =>
  new PlaybackSettings({
    speedEnabled: r.nextBool(),
    speed: r.nextInt(25) / 10,
    loopEnabled: r.nextBool(),
    loopStart: r.nextBool() ? 0 : randomTime(r, duration),
    loopEnd: r.nextBool() ? 0 : randomTime(r, duration),
  });

function checkLoop(s: PlayerService, core: FakeCore, after: string): void {
  const eps = 1e-9;
  const st = s.settings;
  const d = s.duration;
  // in a title shorter than 1 s there is no loop; both bounds only stay inside the file
  expect(
    st.loopStart >= 0 && st.loopStart <= d && st.loopEnd >= 0 && st.loopEnd <= d,
    `loop ${st.loopStart}–${st.loopEnd} outside 0–${d} after ${after}`,
  ).toBe(true);
  if (d >= PlayerService.minLoopSeconds) {
    expect(
      st.loopEnd - st.loopStart >= PlayerService.minLoopSeconds - eps,
      `loop ${st.loopStart}–${st.loopEnd} shorter than 1 s after ${after}`,
    ).toBe(true);
  }
  const active = s.activeLoop;
  expect(core.loop, `core loop after ${after}`).toEqual(active);
  if (active !== null) {
    expect(active[1] - active[0]).toBeGreaterThanOrEqual(1 - eps);
    expect(st.loopEnabled).toBe(true);
  } else {
    expect(!st.loopEnabled || d < PlayerService.minLoopSeconds, `loop on, but none in the core after ${after}`).toBe(
      true,
    );
  }
}

/** A service with fake core and timers. */
function service(): [PlayerService, FakeCore, FakeTimer[]] {
  const core = new FakeCore();
  const timers: FakeTimer[] = [];
  const s = new PlayerService(core, {
    timerFactory: (d, f) => {
      const t = new FakeTimer(d, f);
      timers.push(t);
      return t;
    },
  });
  return [s, core, timers];
}

describe('#10/AK1 loop bounds', () => {
  property('loop bounds are valid after every change', async (r) => {
    const [s, core, timers] = service();
    const kind = r.nextInt(4);
    const duration =
      kind === 0
        ? r.nextInt(10) / 10 + 0.1 // shorter than 1 s
        : kind === 1
          ? 1.0 + r.nextInt(5) / 10
          : 2 + r.next() * 600;
    const loaded = s.load('a.mp3', { trackId: 'a', settings: randomStored(r, duration) });
    core.finishLoad(duration);
    for (const t of timers.filter((x) => x.active)) t.onTick(t);
    expect(await loaded).toBe(true);
    checkLoop(s, core, `load of ${s.settings.toString()}`);
    for (let i = 0, n = 5 + r.nextInt(30); i < n; i++) {
      const t = randomTime(r, duration);
      const ops = [
        () => s.setLoopStart(t),
        () => s.setLoopEnd(t),
        () => s.setLoopEnabled(r.nextBool()),
        () => s.setSpeed(r.nextInt(30) / 10),
        () => s.adjustSpeed(r.nextInt(7) - 3),
        () => s.setRamp({ enabled: r.nextBool(), start: r.nextInt(250) }),
        () =>
          s.updateSettings((x) =>
            x.copyWith({
              loopStart: randomTime(r, duration),
              loopEnd: randomTime(r, duration),
              loopEnabled: r.nextBool(),
            }),
          ),
      ];
      const op = ops[r.nextInt(ops.length)]!;
      const before = s.settings;
      op();
      checkLoop(s, core, `step ${i} from ${before.toString()}`);
    }
    s.dispose();
  });
});

describe('#10/AK1 loop bounds of stored settings', () => {
  async function loaded(duration: number, st: PlaybackSettings): Promise<PlayerService> {
    const [s, core, timers] = service();
    const f = s.load('a.mp3', { trackId: 'a', settings: st });
    core.finishLoad(duration);
    for (const t of [...timers]) t.onTick(t);
    await f;
    return s;
  }

  it('a loop end beyond the duration keeps 1 s: start moves back', async () => {
    // #10 regression (found bug 11): the loop stayed on without reaching the core. Loop 10–11 s from another device,
    // here the file is 10.5 s long: end 10.5, start 10.5 − 1 = 9.5.
    const s = await loaded(10.5, new PlaybackSettings({ loopEnabled: true, loopStart: 10, loopEnd: 11 }));
    expect([s.settings.loopStart, s.settings.loopEnd]).toEqual([9.5, 10.5]);
    expect(s.activeLoop).toEqual([9.5, 10.5]);
  });

  it('a stored loop shorter than 1 s gets its end at start + 1 s', async () => {
    // 3.0–3.4 s in a 60 s title: end = 3.0 + 1 = 4.0
    const s = await loaded(60, new PlaybackSettings({ loopEnabled: true, loopStart: 3, loopEnd: 3.4 }));
    expect(s.activeLoop).toEqual([3, 4]);
  });
});

describe('#10/AK1 time format', () => {
  property('parse(format(x)) == x for times', (r) => {
    // whole seconds up to 100 h: mm:ss and h:mm:ss
    const whole = r.nextInt(360000);
    expect(parseTime(formatTime(whole)), formatTime(whole)).toBe(whole);
    // tenths: 01:23.4
    const tenths = r.nextInt(3600000) / 10;
    const p = parseTime(formatTimePrecise(tenths));
    expect(p, formatTimePrecise(tenths)).not.toBeNull();
    expect(Math.abs(p! - tenths) < 1e-6, `${tenths} → ${p}`).toBe(true);
    // the time field picks either form and still reads back
    const f = parseTime(formatTimeField(tenths));
    expect(Math.abs(f! - tenths) < 1e-6, formatTimeField(tenths)).toBe(true);
    // and a formatted text comes back unchanged
    expect(formatTime(parseTime(formatTime(whole))!)).toBe(formatTime(whole));
    // any time: format drops the fraction, parse(format(x)) == floor(x)
    const any = r.next() * 360000;
    expect(parseTime(formatTime(any))).toBe(Math.floor(any));
  });
});
