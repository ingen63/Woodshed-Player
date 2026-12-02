// #173: rules of the stamps and the shared state that the tests of the Flutter app leave implicit (found by mutation
// testing of the port, make mutants-ts). Each states the behaviour of the Dart code it checks.
import { describe, expect, it } from 'vitest';
import { Hlc, isFiniteJson, type Json, sameJson, SharedState, StampedRecord } from './stamps.ts';

const map = (o: Record<string, Json>) => new Map(Object.entries(o));
const h = (millis: number, device = 'a') => new Hlc(millis, 0, device);
const rec = (o: Record<string, Json>, stamp = h(1), deleted: Hlc | null = null) =>
  new StampedRecord(map(o), new Map(Object.keys(o).map((k) => [k, stamp])), deleted);

describe('#173 stamps', () => {
  it('parse names the stamp it could not read', () => {
    for (const s of ['-1-a', '1--a', '1-2-', '12', '1-2']) {
      expect(() => Hlc.parse(s), s).toThrow(`Invalid stamp: ${s}`);
    }
    expect(() => Hlc.parse('8640000000000001-0-a')).toThrow('Stamp out of range: 8640000000000001-0-a');
  });

  it('sameJson: a list is not the same as a text with the same characters', () => {
    expect(sameJson(['a', 'b'], 'ab')).toBe(false);
    expect(sameJson('ab', ['a', 'b'])).toBe(false);
  });

  it('isFiniteJson looks into lists', () => {
    expect(isFiniteJson([1, Number.POSITIVE_INFINITY])).toBe(false);
    expect(isFiniteJson([1, [2]])).toBe(true);
  });
});

describe('#173 records', () => {
  it('update without a change gives the same record', () => {
    const r = rec({ a: 1 });
    expect(r.update(map({ a: 1 }), h(2))).toBe(r);
  });

  it('equal stamps with different values: the same value either way, by the JSON of the Dart VM', () => {
    const cases: [Json, Json, Json][] = [
      // [this, other, winner]
      [[2], [2.5], [2.5]],
      [{ a: 2 }, { a: 2.5 }, { a: 2.5 }],
      [
        { b: 1, a: 1 },
        { a: 2, b: 0 },
        { a: 2, b: 0 },
      ],
      [-0, 0, 0],
      ['a', 2, 2],
      [{ a: 'x' }, { b: 'x' }, { b: 'x' }],
      [[1, 2], [12], [12]],
      [[1, 2], [1.01], [1.01]],
      [{ a: 1, b: 2 }, { a: 12 }, { a: 12 }],
    ];
    for (const [x, y, winner] of cases) {
      const one = rec({ k: x })
        .merge(rec({ k: y }))
        .values.get('k');
      const two = rec({ k: y })
        .merge(rec({ k: x }))
        .values.get('k');
      expect(Object.is(one, winner) || JSON.stringify(one) === JSON.stringify(winner), JSON.stringify([x, y])).toBe(
        true,
      );
      expect(Object.is(two, winner) || JSON.stringify(two) === JSON.stringify(winner), JSON.stringify([y, x])).toBe(
        true,
      );
    }
  });

  it('equal stamps and equal values: this side is kept (also its order of keys)', () => {
    const r = rec({ k: { a: 1, b: 2 } }).merge(rec({ k: { b: 2, a: 1 } }));
    expect(JSON.stringify(r.values.get('k'))).toBe('{"a":1,"b":2}');
  });

  it('fromJson: a field needs a stamp, maps and texts where they belong', () => {
    expect(() => StampedRecord.fromJson({ values: { x: 1 }, stamps: {} })).toThrow('Field without stamp');
    expect(StampedRecord.fromJson({ values: null, stamps: null }).values.size).toBe(0);
    expect(() => StampedRecord.fromJson({ values: 'x', stamps: {} })).toThrow(new TypeError('not a map'));
    expect(() => StampedRecord.fromJson({ values: {}, stamps: { x: 5 } })).toThrow(new TypeError('not a string'));
    expect(() => SharedState.fromJson({ formatVersion: 2, tracks: { t: 5 } })).toThrow(new TypeError('not a map'));
  });
});

describe('#173 shared state', () => {
  it('a record without any stamp is not lost to a purge horizon', () => {
    const mine = new SharedState({ tracks: new Map([['t', StampedRecord.empty]]) });
    const remote = new SharedState({ purged: h(5) });
    expect(mine.lostTo(remote).tracks.size).toBe(0);
  });

  it('stampedByOthers: any stamp, deletion or horizon of another device', () => {
    const own = new SharedState({
      tracks: new Map([['t', rec({ a: 1 }, h(1), h(2))]]),
      settings: rec({ s: 1 }),
      purged: h(1),
    });
    expect(own.stampedByOthers('a')).toBe(false);
    expect(own.stampedByOthers('b')).toBe(true);
    expect(new SharedState().stampedByOthers('a')).toBe(false);
    const cases = [
      new SharedState({ purged: h(1, 'b') }),
      new SharedState({ tracks: new Map([['t', rec({ a: 1 }, h(1), h(2, 'b'))]]) }),
      new SharedState({ folders: new Map([['f', rec({ a: 1 }, h(1, 'b'))]]) }),
      new SharedState({ playlists: new Map([['p', rec({ a: 1 }, h(1, 'b'))]]) }),
      new SharedState({ settings: rec({ s: 1 }, h(1, 'b')) }),
    ];
    for (const [i, s] of cases.entries()) expect(s.stampedByOthers('a'), String(i)).toBe(true);
  });
});
