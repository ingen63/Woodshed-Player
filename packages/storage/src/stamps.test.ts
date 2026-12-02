// Ported from app/test/stamps_test.dart (same cases, same expected values). #61: rules of the stamps and the shared
// state (#36), one per test; found by mutation testing.
import { describe, expect, it } from 'vitest';
import { FormatError } from './dart.ts';
import { Hlc, HlcClock, type Json, SharedState, StampedRecord, sameJson } from './stamps.ts';
import { Random } from './testing/random.ts';

const utc = (y: number, m = 1, d = 1, h = 0, min = 0, s = 0) => new Date(Date.UTC(y, m - 1, d, h, min, s));
const map = (o: Record<string, Json>) => new Map(Object.entries(o));
const recs = (o: Record<string, StampedRecord>) => new Map(Object.entries(o));
const sorted = (s: Iterable<string>) => [...s].sort();

describe('#36/AK1 stamps', () => {
  it('the time of a stamp is UTC', () => {
    expect(new Hlc(1000, 0, 'a').time).toEqual(utc(1970, 1, 1, 0, 0, 1));
  });

  it('a stamp is neither greater nor smaller than an equal one', () => {
    const a = new Hlc(5, 1, 'a');
    const b = new Hlc(5, 1, 'a');
    expect(a.gt(b)).toBe(false);
    expect(a.lt(b)).toBe(false);
    expect(a.lt(new Hlc(5, 2, 'a'))).toBe(true);
    expect(new Hlc(5, 2, 'a').gt(a)).toBe(true);
    // ordered by time, then counter, then device
    expect(new Hlc(6, 0, 'a').gt(new Hlc(5, 9, 'z'))).toBe(true);
    expect(new Hlc(5, 0, 'b').gt(new Hlc(5, 0, 'a'))).toBe(true);
    expect(new Hlc(5, 0, 'a').compareTo(new Hlc(5, 0, 'b'))).toBe(-1);
    expect(new Hlc(4, 0, 'a').compareTo(new Hlc(5, 0, 'a'))).toBe(-1);
    expect(new Hlc(5, 0, 'a').compareTo(new Hlc(5, 1, 'a'))).toBe(-1);
    expect(a.equals(b)).toBe(true);
    expect(a.equals(null)).toBe(false);
  });

  it('parse rejects a stamp without device, counter or time', () => {
    for (const s of ['1-2-', '1--d', '-2-d', '12d', '1-2d', '']) {
      expect(() => Hlc.parse(s), s).toThrow(FormatError);
    }
    expect(Hlc.parse('1-2-d')).toEqual(new Hlc(1, 2, 'd'));
    expect(Hlc.parse('1-2-d-e')).toEqual(new Hlc(1, 2, 'd-e'));
  });

  it('parse accepts the largest time and counter, not more', () => {
    const max = `${Hlc.maxMillis}-${Hlc.maxCounter}-d`;
    expect(Hlc.parse(max)).toEqual(new Hlc(Hlc.maxMillis, Hlc.maxCounter, 'd'));
    expect(() => Hlc.parse(`${Hlc.maxMillis + 1}-0-d`)).toThrow(FormatError);
    expect(() => Hlc.parse(`0-${Hlc.maxCounter + 1}-d`)).toThrow(FormatError);
  });

  it('the clock counts up within the same millisecond', () => {
    const c = new HlcClock('d', () => utc(2026));
    const t0 = c.tick();
    expect(c.tick()).toEqual(new Hlc(t0.millis, 1, 'd'));
  });

  it('an observed stamp with a smaller counter in the same ms is ignored', () => {
    const c = new HlcClock('d', () => utc(2026));
    const t0 = c.tick();
    c.tick();
    c.tick(); // counter 2
    c.observe(new Hlc(t0.millis, 0, 'x'));
    expect(c.tick()).toEqual(new Hlc(t0.millis, 3, 'd'));
  });

  it('an observed older stamp is ignored even with a higher counter', () => {
    const c = new HlcClock('d', () => utc(2026));
    const t0 = c.tick();
    c.observe(new Hlc(t0.millis - 1, 50, 'x'));
    expect(c.tick()).toEqual(new Hlc(t0.millis, 1, 'd'));
  });

  it('an observed stamp with a higher counter in the same ms counts', () => {
    const c = new HlcClock('d', () => utc(2026));
    const t0 = c.tick();
    c.observe(new Hlc(t0.millis, 7, 'x'));
    expect(c.tick()).toEqual(new Hlc(t0.millis, 8, 'd'));
  });

  it('#173 the clock follows the wall clock and observed stamps before its first tick', () => {
    let now = utc(2026);
    const c = new HlcClock('d', () => now);
    c.observe(null);
    c.observe(new Hlc(now.getTime() + 5, 3, 'x'));
    expect(c.tick()).toEqual(new Hlc(now.getTime() + 5, 4, 'd'));
    now = new Date(now.getTime() + 10);
    expect(c.tick()).toEqual(new Hlc(now.getTime(), 0, 'd'));
    expect(new HlcClock('d').tick().millis).toBeGreaterThan(utc(2026).getTime() - 366 * 86400000);
  });
});

describe('#36/AK1 equality of JSON values', () => {
  it('numbers compare by value', () => {
    expect(sameJson(47, 47.0)).toBe(true);
    expect(sameJson(47, 48)).toBe(false);
    expect(sameJson(47, '47')).toBe(false);
  });

  it('lists compare element by element', () => {
    expect(sameJson([1, 2], [1, 2.0])).toBe(true);
    expect(sameJson([1, 2], [1, 3])).toBe(false);
    expect(sameJson([1, 2], [1, 2, 3])).toBe(false);
    expect(sameJson([1, 2, 3], [1, 2])).toBe(false);
    expect(sameJson([], [])).toBe(true);
  });

  it('maps compare key by key', () => {
    expect(sameJson({ a: 1 }, { a: 1.0 })).toBe(true);
    expect(sameJson({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameJson({ a: 1 }, { b: 1 })).toBe(false);
    expect(sameJson({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    // #173: a list is no map, and a map no list
    expect(sameJson({ 0: 1 }, [1])).toBe(false);
    expect(sameJson({ a: undefined }, { b: undefined })).toBe(false);
  });
});

describe('#36/AK2 tombstones', () => {
  it('a tombstone of exactly 90 days is kept, older ones go', () => {
    const now = utc(2026, 6, 1);
    const limit = now.getTime() - SharedState.tombstoneLifetime;
    const deletedAt = (millis: number) =>
      StampedRecord.create(map({ t: 1 }), new Hlc(0, 0, 'd')).delete(new Hlc(millis, 0, 'd'));
    const s = new SharedState({
      tracks: recs({ exact: deletedAt(limit), older: deletedAt(limit - 1) }),
      folders: recs({ exact: deletedAt(limit), older: deletedAt(limit - 1) }),
    }).purge(now);
    expect([...s.tracks.keys()]).toEqual(['exact']);
    expect([...s.folders.keys()]).toEqual(['exact']);
  });
});

describe('#98 tombstones after the 90 days', () => {
  // Example of the issue: X stamped 2026-01-01 on A and B, A deletes it on 2026-01-02, B does not sync any more; A
  // purges on 2026-04-03 (horizon 2026-01-03).
  const at = (t: Date, device: string) => new Hlc(t.getTime(), 0, device);
  const created = utc(2026, 1, 1);
  const deletedOn = utc(2026, 1, 2);
  const purgedOn = utc(2026, 4, 3);
  const x = StampedRecord.create(map({ title: 'X' }), at(created, 'a'));
  const gone = x.delete(at(deletedOn, 'a'));

  it('#98/AK2 a purged track does not come back, in both directions', () => {
    const a = new SharedState({ tracks: recs({ x: gone }) }).purge(purgedOn);
    const b = new SharedState({ tracks: recs({ x }) }).purge(purgedOn);
    expect(a.tracks.size).toBe(0);
    expect(a.purged).toEqual(at(deletedOn, 'a'));
    expect(b.purged).toBeNull(); // nothing removed on b
    for (const m of [a.merge(b), b.merge(a)]) {
      expect(m.tracks.get('x')?.alive ?? false).toBe(false);
      expect(m.purged).toEqual(at(deletedOn, 'a'));
      expect(m.toJson()).toEqual(a.merge(b).toJson());
    }
  });

  it('#98/AK2 the horizon survives saving and loading', () => {
    const a = new SharedState({ tracks: recs({ x: gone }) }).purge(purgedOn);
    const again = SharedState.fromJson(a.toJson());
    expect(again.purged).toEqual(a.purged);
    const m = again.merge(new SharedState({ tracks: recs({ x }) }));
    expect(m.tracks.get('x')?.alive).toBe(false);
    // the next purge removes what is left of it
    expect(m.purge(purgedOn).tracks.size).toBe(0);
    expect(SharedState.fromJson(SharedState.empty.toJson()).purged).toBeNull();
  });

  it('#98/AK3 a purged folder does not come back, in both directions', () => {
    const a = new SharedState({ folders: recs({ f: gone }) }).purge(purgedOn);
    const b = new SharedState({ folders: recs({ f: x }) }).purge(purgedOn);
    expect(a.folders.size).toBe(0);
    for (const m of [a.merge(b), b.merge(a)]) expect(m.folders.get('f')?.alive ?? false).toBe(false);
  });

  it('#98/AK4 importing the track again after the horizon revives it', () => {
    const a = new SharedState({ tracks: recs({ x: gone }) }).purge(purgedOn);
    const reimported = a.copyWith({
      tracks: recs({ x: StampedRecord.create(map({ title: 'X' }), at(utc(2026, 4, 4), 'a')) }),
    });
    const b = new SharedState({ tracks: recs({ x }) });
    for (const m of [reimported.merge(b), b.merge(reimported)]) expect(m.tracks.get('x')?.alive).toBe(true);
  });

  it('#98 records changed after the horizon or known to both sides stay', () => {
    const a = new SharedState({ tracks: recs({ x: gone }) }).purge(purgedOn);
    const newer = StampedRecord.create(map({ title: 'Y' }), at(utc(2026, 1, 3), 'b'));
    const b = new SharedState({ tracks: recs({ y: newer, z: x }), folders: recs({ f: newer }) });
    const both = a.copyWith({ tracks: recs({ z: x }) });
    for (const m of [both.merge(b), b.merge(both)]) {
      expect(sorted(m.tracks.keys())).toEqual(['y', 'z']);
      expect([...m.folders.keys()]).toEqual(['f']);
    }
    // a device that never purged anything loses nothing, however old
    const fresh = new SharedState({ tracks: recs({ x }) });
    expect([...fresh.merge(SharedState.empty).tracks.keys()]).toEqual(['x']);
    expect([...SharedState.empty.merge(fresh).tracks.keys()]).toEqual(['x']);
  });

  it('#98, #114 merging with horizons stays commutative, associative and idempotent', () => {
    const r = new Random(98);
    const h = () => new Hlc(r.nextInt(6), r.nextInt(2), 'abc'[r.nextInt(3)] as string);
    const one = () => {
      const values = new Map<string, Json>();
      for (const k of ['title', 'speed']) if (r.nextBool()) values.set(k, r.nextInt(3));
      // #114: the rows of a playlist, one list value; equal stamps with other rows are possible
      if (r.nextBool())
        values.set(
          'entries',
          Array.from({ length: r.nextInt(3) }, () => `t${r.nextInt(3)}`),
        );
      return new StampedRecord(
        values,
        new Map([...values.keys()].map((k) => [k, h()])),
        r.nextInt(3) === 0 ? h() : null,
      );
    };
    const pick = (ids: string[]) => new Map(ids.filter(() => r.nextBool()).map((id) => [id, one()]));
    const state = () =>
      new SharedState({
        tracks: pick(['t1', 't2', 't3']),
        folders: pick(['f1', 'f2']),
        playlists: pick(['p1', 'p2']),
        purged: r.nextBool() ? h() : null,
      });
    const same = (a: SharedState, b: SharedState) => expect(sameJson(a.toJson(), b.toJson())).toBe(true);
    for (let i = 0; i < 500; i++) {
      const s = [state(), state(), state()] as const;
      same(s[0].merge(s[1]), s[1].merge(s[0]));
      same(s[0].merge(s[1]).merge(s[2]), s[0].merge(s[1].merge(s[2])));
      const m = s[0].merge(s[1]);
      same(m.merge(m), m);
      same(m.merge(s[1]), m);
    }
  });
});

describe('#104 the purge horizon only after the first sync', () => {
  const at = (t: Date, device: string) => new Hlc(t.getTime(), 0, device);
  const purgedOn = utc(2026, 4, 3);
  const x = StampedRecord.create(map({ title: 'X' }), at(utc(2026), 'a'));
  // cloud: X deleted on 2026-01-02 and purged, horizon 2026-01-02
  const cloud = new SharedState({ tracks: recs({ x: x.delete(at(utc(2026, 1, 2), 'a')) }) }).purge(purgedOn);
  // b, never synced: Y and folder G last changed on 2025-12-01, before the horizon
  const old = at(utc(2025, 12), 'b');
  const y = StampedRecord.create(map({ title: 'Y' }), old);
  const b = new SharedState({ tracks: recs({ y }), folders: recs({ g: y }) });
  const now = at(purgedOn, 'b');

  it('#104/AK2 #104/AK3 own tracks and folders survive the first merge', () => {
    expect(b.merge(cloud).tracks.get('y')?.alive).toBe(false); // #98 alone
    const first = b.beforeFirstSync(cloud, now);
    for (const m of [first.merge(cloud), cloud.merge(first)]) {
      expect(m.tracks.get('y')?.alive).toBe(true);
      expect(m.folders.get('g')?.alive).toBe(true);
      expect(m.tracks.get('y')?.values).toEqual(y.values);
      expect(m.tracks.get('x')).toBeUndefined();
      expect(m.purged).toEqual(cloud.purged);
    }
  });

  it('#104 only records the other side does not know are stamped anew', () => {
    const later = StampedRecord.create(map({ title: 'L' }), at(purgedOn, 'b'));
    const known = StampedRecord.create(map({ title: 'K' }), old);
    const gone = y.delete(at(utc(2025, 12, 2), 'b'));
    const mine = new SharedState({ tracks: recs({ y, later, known, gone }) });
    const theirs = cloud.copyWith({ tracks: recs({ known: known.delete(at(utc(2026, 1, 5), 'a')) }) });
    const first = mine.beforeFirstSync(theirs, now);
    for (const s of first.tracks.get('y')?.stamps.values() ?? []) expect(s).toEqual(now);
    expect(first.tracks.get('later')).toBe(later);
    expect(first.tracks.get('gone')).toBe(gone);
    // deleted elsewhere while still known there: the deletion wins as before (#36)
    expect(first.tracks.get('known')).toBe(known);
    expect(first.merge(theirs).tracks.get('known')?.alive).toBe(false);
    // without a horizon nothing changes
    expect(mine.beforeFirstSync(SharedState.empty, now).toJson()).toEqual(mine.toJson());
  });

  it('#104 the own horizon of a device syncing for the first time kills nothing on the others', () => {
    // b deleted and purged W on its own; the cloud has an older track V b never saw
    const w = StampedRecord.create(map({ title: 'W' }), old);
    const own = new SharedState({ tracks: recs({ w: w.delete(at(utc(2025, 12, 5), 'b')) }) }).purge(utc(2026, 3, 10));
    expect(own.purged).not.toBeNull();
    const v = StampedRecord.create(map({ title: 'V' }), old);
    const c = new SharedState({ tracks: recs({ v: v.restamp(at(utc(2025, 11), 'a')) }) });
    expect(own.merge(c).tracks.get('v')?.alive).toBe(false); // #98 alone
    const first = own.beforeFirstSync(c, now);
    expect(first.purged).toBeNull();
    expect(first.merge(c).tracks.get('v')?.alive).toBe(true);
  });

  it('#107 lostTo: alive own records the horizon would kill; restamp keeps them', () => {
    const later = StampedRecord.create(map({ title: 'L' }), at(purgedOn, 'b'));
    const atHorizon = StampedRecord.create(map({ title: 'H' }), cloud.purged as Hlc);
    const known = StampedRecord.create(map({ title: 'K' }), old);
    const gone = y.delete(at(utc(2025, 12, 2), 'b'));
    const mine = new SharedState({
      tracks: recs({ y, later, h: atHorizon, known, gone }),
      folders: recs({ g: y, gl: later }),
    });
    const theirs = cloud.copyWith({ tracks: new Map([...cloud.tracks, ['known', known]]) });
    const lost = mine.lostTo(theirs);
    expect(sorted(lost.tracks)).toEqual(['h', 'y']);
    expect(sorted(lost.folders)).toEqual(['g']);
    // exactly what the merge would kill
    const merged = mine.merge(theirs);
    for (const [id, t] of mine.tracks) expect(merged.tracks.get(id)?.alive, id).toBe(t.alive && !lost.tracks.has(id));
    expect(mine.lostTo(SharedState.empty).tracks.size).toBe(0);
    expect(mine.lostTo(SharedState.empty).folders.size).toBe(0);
    // «Keep»: stamped anew, they survive the merge; the others stay as they are
    const kept = mine.restamp(lost.tracks, lost.folders, now);
    for (const s of kept.tracks.get('y')?.stamps.values() ?? []) expect(s).toEqual(now);
    expect(kept.tracks.get('y')?.values).toEqual(y.values);
    for (const s of kept.folders.get('g')?.stamps.values() ?? []) expect(s).toEqual(now);
    expect(kept.tracks.get('later')).toBe(later);
    expect(kept.folders.get('gl')).toBe(later);
    expect(kept.purged).toEqual(mine.purged);
    expect(kept.lostTo(theirs).tracks.size).toBe(0);
    for (const m of [kept.merge(theirs), theirs.merge(kept)]) {
      expect(m.tracks.get('y')?.alive).toBe(true);
      expect(m.folders.get('g')?.alive).toBe(true);
    }
  });
});
