// Ported from app/test/play_queue_test.dart: #115/AK8–AK10, the order of a list being played: repeat, «Next»,
// «Previous» and shuffle. No player. The seeded Random gives other sequences than Dart's; the properties are the same.
import { Random } from '@woodshed/test-kit/random';
import { describe, expect, it } from 'vitest';
import { PlayQueue, followingRepeat } from './play-queue.ts';

const P = (i: number, order?: number[]) => PlayQueue.playlist('p', i, order === undefined ? {} : { order });
const F = (id: string | null, i: number) => PlayQueue.folder(id, i);

/** The rows a list of `length` plays from `q` until it ends (at most `limit` rows). */
function playAll(q: PlayQueue, length: number, r: Random, limit = 50): number[] {
  const rows = [q.index];
  let n: PlayQueue | null = q;
  while (rows.length < limit) {
    n = n!.next(length, { random: r });
    if (n === null) break;
    rows.push(n.index);
  }
  return rows;
}

/** `PlayQueue ==` of Dart. */
function same(a: PlayQueue | null, b: PlayQueue | null): void {
  expect(a === null ? null : a.toString()).toBe(b === null ? null : b.toString());
  if (a !== null) expect(a.equals(b)).toBe(true);
}

describe('#115/AK8 repeat', () => {
  it('a tap goes off → list → track → off', () => {
    expect(followingRepeat('off')).toBe('list');
    expect(followingRepeat('list')).toBe('track');
    expect(followingRepeat('track')).toBe('off');
  });

  it('off: the list ends after its last row', () => {
    same(P(1).next(3), P(2));
    expect(P(2).next(3)).toBeNull();
    expect(F('f', 2).next(3)).toBeNull();
  });

  it('list: after the last row the first follows', () => {
    same(P(2).next(3, { repeat: 'list' }), P(0));
    same(F(null, 0).next(3, { repeat: 'list' }), F(null, 1));
  });

  it('track: the same row again at its end, «Next» by hand moves on', () => {
    const q = P(1);
    expect(q.next(3, { repeat: 'track' })).toBe(q);
    same(q.next(3, { repeat: 'track', manual: true }), P(2));
    same(P(2).next(3, { repeat: 'track', manual: true }), P(0));
  });

  it('a row outside a list that got shorter ends it', () => {
    expect(P(3).next(3, { repeat: 'list' })).toBeNull();
    expect(P(3).previous(3, { repeat: 'list' })).toBeNull();
  });
});

describe('#115/AK9 next and previous', () => {
  it('a folder goes on with its next row; previous goes back one row', () => {
    const q = F('f', 1);
    same(q.next(3, { manual: true }), F('f', 2));
    same(q.previous(3), F('f', 0));
  });

  it('before the first row: nothing, or the last row if the list repeats', () => {
    expect(P(0).previous(3)).toBeNull();
    same(P(0).previous(3, { repeat: 'list' }), P(2));
    same(P(0).previous(3, { repeat: 'track' }), P(2));
  });

  it('a folder and a playlist are different lists', () => {
    expect(PlayQueue.playlist('x', 0).equals(PlayQueue.folder('x', 0))).toBe(false);
    expect(PlayQueue.folder('x', 0).equals(PlayQueue.playlist('x', 0))).toBe(false);
    expect(PlayQueue.playlist('x', 0).isPlaylist).toBe(true);
    expect(PlayQueue.folder('x', 0).isPlaylist).toBe(false);
    same(PlayQueue.folder('x', 0).at(2), PlayQueue.folder('x', 2));
    same(PlayQueue.playlist('x', 0).at(2), PlayQueue.playlist('x', 2));
  });
});

describe('#115/AK10 shuffle', () => {
  it('each row once per pass, starting with the row playing', () => {
    for (let seed = 0; seed < 20; seed++) {
      const r = new Random(seed);
      const q = P(3).shuffle(6, r);
      expect(q.order[0]).toBe(3);
      expect(q.shuffled).toBe(true);
      const rows = playAll(q, 6, r);
      expect(rows, `seed ${seed}`).toHaveLength(6);
      expect(new Set(rows), `seed ${seed}`).toEqual(new Set([0, 1, 2, 3, 4, 5]));
    }
  });

  it('a row past the end of the list is not part of the order', () => {
    const q = P(3).shuffle(3, new Random(1));
    expect(new Set(q.order)).toEqual(new Set([0, 1, 2]));
    expect(q.order).toHaveLength(3);
  });

  it('the order is random', () => {
    const orders = new Set<string>();
    for (let seed = 0; seed < 20; seed++) orders.add(P(0).shuffle(6, new Random(seed)).order.join());
    expect(orders.size).toBeGreaterThan(5);
  });

  it('repeat list: a new pass, again each row once, not starting with the row just played', () => {
    for (let seed = 0; seed < 30; seed++) {
      const r = new Random(seed);
      let q = P(0).shuffle(4, r);
      for (let i = 0; i < 3; i++) q = q.next(4, { random: r })!;
      const last = q.index;
      const pass: number[] = [];
      for (let i = 0; i < 4; i++) {
        q = q.next(4, { repeat: 'list', random: r })!;
        pass.push(q.index);
      }
      expect(new Set(pass), `seed ${seed}`).toEqual(new Set([0, 1, 2, 3]));
      expect(pass[0], `seed ${seed}`).not.toBe(last);
    }
  });

  it('a list of one row repeats that row', () => {
    const r = new Random(1);
    const q = P(0).shuffle(1, r);
    expect(q.next(1, { random: r })).toBeNull();
    expect(q.next(1, { repeat: 'list', random: r })?.index).toBe(0);
  });

  it('previous goes back in the shuffled order', () => {
    const r = new Random(4);
    const q = P(2).shuffle(5, r);
    const n = q.next(5, { random: r })!;
    same(n.previous(5, { random: r }), q);
    expect(q.previous(5, { random: r })).toBeNull();
    same(q.previous(5, { repeat: 'list', random: r }), q.at(q.order.at(-1)!, { order: q.order }));
  });

  it('a list that changed gets a new pass with the row playing', () => {
    const r = new Random(2);
    const q = P(1).shuffle(3, r);
    const rows = playAll(q, 5, r);
    expect(new Set(rows)).toEqual(new Set([0, 1, 2, 3, 4]));
    const back = q.previous(5, { random: r });
    expect(back).toBeNull(); // the new pass starts with row 1
  });

  it('shuffle off: the list goes on in its own order', () => {
    const q = P(1).shuffle(4, new Random(3)).unshuffle();
    expect(q.shuffled).toBe(false);
    same(q, P(1));
    same(q.next(4), P(2));
  });

  it('equal queues are equal; the order counts', () => {
    const a = P(1, [1, 0]);
    const b = P(1, [1, 0]);
    expect(a.equals(b)).toBe(true);
    expect(a.equals(P(1, [1, 2, 0]))).toBe(false);
    expect(a.equals(P(1, [0, 1]))).toBe(false);
    expect(a.equals(P(0, [1, 0]))).toBe(false);
    expect(a.equals(PlayQueue.playlist('q', 1, { order: [1, 0] }))).toBe(false);
    expect(F('f', 0).equals(F('g', 0))).toBe(false);
    expect(a.equals('PlayQueue(p, 1, [1, 0])')).toBe(false);
    expect(a.toString()).toContain('[1, 0]');
    expect(a.toString()).toBe('PlayQueue(p, 1, [1, 0])');
    expect(F('f', 0).toString()).toBe('PlayQueue.folder(f, 0)');
    expect(F(null, 2).toString()).toBe('PlayQueue.folder(null, 2)');
    expect(PlayQueue.folder('f', 0, { order: [0, 1] }).toString()).toBe('PlayQueue.folder(f, 0, [0, 1])');
  });
});

describe('#173 the port keeps the rules of Dart', () => {
  it('without a random source the order is still each row once', () => {
    const q = P(0).shuffle(5, { nextInt: (max) => max - 1 });
    const rows = [q.index];
    let n: PlayQueue | null = q;
    while ((n = n.next(5)) !== null) rows.push(n.index);
    expect(new Set(rows)).toEqual(new Set([0, 1, 2, 3, 4]));
    expect(rows).toHaveLength(5);
    // a changed list without a random source: a new pass with this row first
    const moved = q.next(6, { manual: true });
    expect(moved).not.toBeNull();
    expect(moved!.order).toHaveLength(6);
    expect(q.previous(6)).toBeNull();
    for (let i = 0; i < 20; i++) {
      const again = P(3)
        .shuffle(4, { nextInt: () => 0 })
        .next(4, { repeat: 'list' });
      expect(again).not.toBeNull();
    }
  });

  it('shuffles with the swaps of List.shuffle', () => {
    // nextInt(max) = max − 1 swaps nothing; 0 swaps the first with the last of each shrinking range
    expect(P(0).shuffle(4, { nextInt: (max) => max - 1 }).order).toEqual([0, 1, 2, 3]);
    expect(P(0).shuffle(4, { nextInt: () => 0 }).order).toEqual([0, 2, 3, 1]);
    const asked: number[] = [];
    P(9).shuffle(4, { nextInt: (max) => (asked.push(max), 0) });
    expect(asked).toEqual([4, 3, 2]);
  });

  it('a new pass moves the row just played away from the front, to a random later place', () => {
    // last row 1, 3 rows: the pass would start with 1; it goes to place 1 + nextInt(2)
    for (const [pick, expected] of [
      [0, [0, 1, 2]],
      [1, [0, 2, 1]],
    ] as const) {
      const answers = [2, 0, pick]; // shuffle of [0, 1, 2] to [1, 0, 2], then the new place of 1
      let k = 0;
      const random = { nextInt: (max: number) => Math.min(answers[k++] ?? 0, max - 1) };
      const q = PlayQueue.playlist('p', 1, { order: [2, 0, 1] });
      const next = q.next(3, { repeat: 'list', random });
      expect(next?.order).toEqual(expected);
      expect(next?.index).toBe(expected[0]);
    }
  });
});
