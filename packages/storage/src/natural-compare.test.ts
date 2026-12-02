// Ported from app/test/library_test.dart (same cases, same expected values).
import { describe, expect, it } from 'vitest';
import { NaturalKey, compareText, naturalCompare, sortedNaturally } from './natural-compare.ts';

describe('naturalCompare', () => {
  it('naturalCompare', () => {
    expect(naturalCompare('a2', 'a10')).toBeLessThan(0);
    expect(naturalCompare('Öl', 'Ofen')).toBeGreaterThan(0); // «ol» after «ofen»
    expect(naturalCompare('abc', 'ABD')).toBeLessThan(0);
    expect(naturalCompare('Straße', 'Strasse')).not.toBe(0);
  });

  it('#59 sortedNaturally (one key per item) sorts like naturalCompare', () => {
    // a seeded generator instead of Random(59) of Dart: the property is the same
    let seed = 59;
    const next = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    const pieces = ['a', 'B', 'ä', 'Ö', 'o', ' ', '2', '10', '007', 'ß', 'ss', 'Æ', 'z'];
    const texts = Array.from({ length: 300 }, () =>
      Array.from({ length: 1 + next(5) }, () => pieces[next(pieces.length)]).join(''),
    );
    expect(sortedNaturally(texts, (t) => t)).toEqual([...texts].sort(naturalCompare));
  });

  it('numbers by value, then by length; text in code units; equal by the rules by the original text', () => {
    expect(naturalCompare('Track 2', 'Track 10')).toBe(-1);
    expect(naturalCompare('Track 10', 'Track 2')).toBe(1);
    expect(naturalCompare('a7', 'a007')).toBe(-1); // same value: the shorter first
    expect(naturalCompare('a007', 'a7')).toBe(1);
    expect(naturalCompare('a', 'a1')).toBe(-1); // fewer parts first
    expect(naturalCompare('a1', 'a')).toBe(1);
    expect(naturalCompare('Abc', 'abc')).toBe(-1); // equal by the rules: original text
    expect(naturalCompare('abc', 'abc')).toBe(0);
    expect(naturalCompare('ä', 'b')).toBe(-1);
    expect(naturalCompare('æ', 'af')).toBe(-1);
    expect(naturalCompare('', 'a')).toBe(-1);
    expect(naturalCompare('1', 'a')).toBe(-1);
    // longer than a Dart int: compared as text
    expect(naturalCompare('99999999999999999999', '100000000000000000000')).toBe(1);
    expect(naturalCompare('9223372036854775807', '9223372036854775806')).toBe(1);
    expect(new NaturalKey('x').text).toBe('x');
    expect([compareText('a', 'b'), compareText('b', 'a'), compareText('a', 'a')]).toEqual([-1, 1, 0]);
  });
});

// #173: rules the cases above leave implicit (found by mutation testing of the port, make mutants-ts).
describe('#173 naturalCompare rules', () => {
  it('each folded letter sorts as its base letters', () => {
    const folds: [string, string][] = [
      ['ä', 'a'],
      ['à', 'a'],
      ['á', 'a'],
      ['â', 'a'],
      ['ã', 'a'],
      ['å', 'a'],
      ['æ', 'ae'],
      ['ç', 'c'],
      ['è', 'e'],
      ['é', 'e'],
      ['ê', 'e'],
      ['ë', 'e'],
      ['ì', 'i'],
      ['í', 'i'],
      ['î', 'i'],
      ['ï', 'i'],
      ['ñ', 'n'],
      ['ö', 'o'],
      ['ò', 'o'],
      ['ó', 'o'],
      ['ô', 'o'],
      ['õ', 'o'],
      ['ø', 'o'],
      ['œ', 'oe'],
      ['ü', 'u'],
      ['ù', 'u'],
      ['ú', 'u'],
      ['û', 'u'],
      ['ý', 'y'],
      ['ÿ', 'y'],
      ['ß', 'ss'],
    ];
    for (const [letter, base] of folds) {
      expect(naturalCompare(`${letter}b`, `${base}c`), letter).toBe(-1);
      expect(naturalCompare(`${letter}b`, `${base}a`), letter).toBe(1);
    }
  });

  it('text and numbers: a number part against a text part compares as text', () => {
    expect(naturalCompare('1', ' a')).toBe(1);
    expect(naturalCompare('a', '1')).toBe(1);
    expect(naturalCompare('', '1')).toBe(-1);
    expect(naturalCompare('a!', 'a1')).toBe(1);
    expect(naturalCompare('3a', '2b')).toBe(1);
  });

  it('numbers up to the largest int of Dart by value, longer ones as text', () => {
    expect(naturalCompare('9223372036854775807', '99')).toBe(1);
    expect(naturalCompare('9223372036854775808', '99')).toBe(-1);
  });

  it('fewer parts first, before the original text decides', () => {
    expect(naturalCompare('a', 'A1')).toBe(-1);
  });
});
