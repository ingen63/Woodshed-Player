// #184: the demo «studio» lists its tracks in the same order however fast the imports run.
import { describe, expect, it } from 'vitest';
import { demoApp, increasingClock, studio, studioTracks } from './demo-app.ts';

describe('increasingClock', () => {
  it('#184/AK1 strictly increasing even when the real clock stands still', () => {
    const clock = increasingClock(() => 1000);
    expect([clock(), clock(), clock()].map((d) => d.getTime())).toEqual([1000, 1001, 1002]);
  });

  it('#184/AK1 follows the real clock when it is ahead', () => {
    let t = 1000;
    const clock = increasingClock(() => t);
    expect(clock().getTime()).toBe(1000);
    t = 5000;
    expect(clock().getTime()).toBe(5000);
    t = 4000; // a clock set back does not reorder what was added
    expect(clock().getTime()).toBe(5001);
  });
});

describe('studio', () => {
  for (const [name, now] of [
    ['one millisecond for all imports', () => 1000],
    ['the real clock', Date.now],
  ] as const) {
    it(`#184/AK1 the newest track first, «Walzer Nr. 2» next to «Etüde in A-Moll» (${name})`, async () => {
      const d = await demoApp({ now });
      await studio(d);
      const titles = d.library.listedTracks.map((t) => t.title);
      expect(titles).toEqual(studioTracks.map(([title]) => title).reverse());
      expect(Math.abs(titles.indexOf('Walzer Nr. 2') - titles.indexOf('Etüde in A-Moll'))).toBe(1);
    });
  }
});
