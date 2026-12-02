// #173: rules of the Dart core library that the port relies on and that the tests of the Flutter app leave implicit
// (found by mutation testing of the port, make mutants-ts). Each states the behaviour of Dart it checks.
import { describe, expect, it } from 'vitest';
import {
  asBoolOrNull,
  asNumOrNull,
  asString,
  compareNum,
  dateFromSwift,
  encodeJson,
  FormatError,
  parseDartInt,
  toIso8601Local,
  toIso8601Utc,
  tryParseDartDate,
  utcMicros,
} from './dart.ts';

describe('#173 casts and int.parse', () => {
  it('a value of another type throws, null passes', () => {
    expect(() => asString(1)).toThrow(new TypeError('not a String'));
    expect(() => asBoolOrNull('true')).toThrow(new TypeError('not a bool'));
    expect(() => asNumOrNull('1')).toThrow(new TypeError('not a num'));
    expect([asBoolOrNull(null), asNumOrNull(undefined), asBoolOrNull(false), asNumOrNull(0)]).toEqual([
      null,
      null,
      false,
      0,
    ]);
  });

  it('int.parse names the text it could not read', () => {
    expect(() => parseDartInt('x1')).toThrow(new FormatError('Invalid number: x1'));
  });
});

describe('#173 DateTime', () => {
  it('utcMicros adds the microseconds', () => {
    expect(utcMicros(1970, 1, 1, 0, 0, 0, 0, 5)).toBe(5);
    expect(utcMicros(1970, 1, 1, 0, 0, 0, 2, 5)).toBe(2005);
  });

  it('toIso8601String of a UTC time: four digits, or six with a sign beyond', () => {
    const iso = (y: number) => toIso8601Utc(utcMicros(y)).slice(0, -20);
    expect([iso(0), iso(-1), iso(9999), iso(-9999), iso(10000), iso(-10000)]).toEqual([
      '0000',
      '-0001',
      '9999',
      '-9999',
      '+010000',
      '-010000',
    ]);
    expect(toIso8601Utc(utcMicros(2026, 11, 19, 8, 5, 3, 7))).toBe('2026-11-19T08:05:03.007Z');
    expect(toIso8601Utc(utcMicros(2026, 11, 19, 8, 5, 3, 7, 9))).toBe('2026-11-19T08:05:03.007009Z');
  });

  it('toIso8601String of a local time: no zone mark, the same year format', () => {
    expect(toIso8601Local(new Date(2026, 10, 19, 8, 5, 3, 7))).toBe('2026-11-19T08:05:03.007');
    const year = (y: number) => {
      const d = new Date(2000, 0, 1);
      d.setFullYear(y);
      return toIso8601Local(d).slice(0, -19);
    };
    expect([year(0), year(-1), year(9999), year(-9999), year(10000), year(-10000)]).toEqual([
      '0000',
      '-0001',
      '9999',
      '-9999',
      '+010000',
      '-010000',
    ]);
  });

  it('DateTime.tryParse: the formats of Dart, UTC with a zone and local without', () => {
    const utc = utcMicros(2026, 1, 2, 3, 4, 5, 123, 456);
    for (const s of [
      '2026-01-02T03:04:05.123456Z',
      '20260102T030405.123456Z',
      '2026-01-02 03:04:05,123456z',
      '2026-01-02T03:04:05.123456789 Z',
      '+002026-01-02T03:04:05.123456Z',
      '2026-01-02T04:34:05.123456+0130',
      '2026-01-02T04:34:05.123456+01:30',
      '2026-01-02T01:34:05.123456 -01:30',
      '2026-01-02T02:04:05.123456-01',
    ]) {
      expect(tryParseDartDate(s), s).toBe(utc);
    }
    expect(tryParseDartDate('2026-01-02T03:04Z')).toBe(utcMicros(2026, 1, 2, 3, 4));
    expect(tryParseDartDate('2026-01-02T03Z')).toBe(utcMicros(2026, 1, 2, 3));
    expect(tryParseDartDate('2026-01-02T05:34+02:30')).toBe(utcMicros(2026, 1, 2, 3, 4));
    expect(tryParseDartDate('2026-01-02T03:04:05.5Z')).toBe(utcMicros(2026, 1, 2, 3, 4, 5, 500));
    expect(tryParseDartDate('-0001-01-02T00:00Z')).toBe(utcMicros(-1, 1, 2));
    const local = new Date(2026, 0, 2, 3, 4, 5, 123).getTime() * 1000 + 456;
    expect(tryParseDartDate('2026-01-02T03:04:05.123456')).toBe(local);
    expect(tryParseDartDate('20260102')).toBe(new Date(2026, 0, 2).getTime() * 1000);
    for (const s of ['x2026-01-02', '2026-01-02x', 'x', '2026-01-02T03:04:05.Z', '2026-1-02']) {
      expect(tryParseDartDate(s), s).toBeNull();
    }
  });

  it('DateTime.tryParse: null beyond the range of a DateTime (±8.64e15 ms)', () => {
    expect(tryParseDartDate('275760-09-13T00:00:00Z')).toBe(8.64e18);
    // the microseconds beyond the last millisecond; 999 µs round to the next double (1024 µs) at this size
    expect(tryParseDartDate('275760-09-13T00:00:00.000999Z')).toBeNull();
    expect(tryParseDartDate('275760-09-13T00:00:00.002Z')).toBeNull();
    expect(tryParseDartDate('999999-01-01T00:00Z')).toBeNull();
  });

  it('a date of the Swift app beyond the range throws', () => {
    expect(dateFromSwift(8639021692800)).toBe(8.64e18);
    expect(() => dateFromSwift(8639021692801)).toThrow(new RangeError('date out of range: 8639021692801'));
    expect(() => dateFromSwift(Number.NaN)).toThrow(RangeError);
  });
});

describe('#173 compareTo and jsonEncode', () => {
  it('num.compareTo: -0.0 before 0.0, NaN after every other number', () => {
    expect([compareNum(1, 2), compareNum(2, 1), compareNum(5, 5)]).toEqual([-1, 1, 0]);
    expect([compareNum(-0, 0), compareNum(0, -0), compareNum(-0, -0), compareNum(0, 0)]).toEqual([-1, 1, 0, 0]);
    expect([compareNum(1, Number.NaN), compareNum(Number.NaN, 1), compareNum(Number.NaN, Number.NaN)]).toEqual([
      -1, 1, 0,
    ]);
  });

  it('jsonEncode cannot write a number that is not finite', () => {
    expect(() => encodeJson({ x: Number.POSITIVE_INFINITY })).toThrow(
      new TypeError('Converting object to an encodable object failed: Infinity'),
    );
    expect(() => encodeJson([Number.NaN])).toThrow(TypeError);
    expect(encodeJson({ x: [1, 'a'] }, '  ')).toBe('{\n  "x": [\n    1,\n    "a"\n  ]\n}');
  });
});
