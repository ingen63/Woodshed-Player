// #174/AK1: the conversion of ARB messages into ICU and the generated types of keys and placeholders.
import { IntlMessageFormat } from 'intl-messageformat';
import { describe, expect, it } from 'vitest';
import {
  catalogsSource,
  convert,
  declaredPlaceholders,
  generate,
  keysSource,
  messageKeys,
  placeholderNames,
  toIcu,
  tsType,
  type Arb,
} from './arb.ts';

const format = (icu: string, locale: string, args?: Record<string, unknown>) =>
  String(new IntlMessageFormat(icu, locale, undefined, { ignoreTag: true }).format(args));

const template: Arb = {
  '@@locale': 'en',
  plain: 'Library',
  named: 'Delete “{name}”?',
  '@named': { placeholders: { name: { type: 'String' } } },
  count: '{n, plural, =1{1 track} other{{n} tracks}} in {folder}',
  '@count': { description: 'x', placeholders: { n: { type: 'int' } } },
  rate: '{rate}×',
  '@rate': {
    placeholders: {
      rate: { type: 'double', format: 'decimalPatternDigits', optionalParameters: { decimalDigits: 2 } },
    },
  },
  built: 'Built on {date}',
  '@built': { placeholders: { date: { type: 'DateTime', format: 'yMd' } } },
  rateHz: '{min} to {max} kHz',
  '@rateHz': { placeholders: { min: { type: 'int', format: 'decimalPattern' }, max: { type: 'num' } } },
};

describe('#174/AK1 ARB to ICU', () => {
  it('the keys are the messages, without @ entries', () => {
    expect(messageKeys(template)).toEqual(['plain', 'named', 'count', 'rate', 'built', 'rateHz']);
  });

  it('placeholders, also in plural and select, not the texts of the cases', () => {
    expect(placeholderNames('{n, plural, =1{one} other{{n} of {total}}}')).toEqual(new Set(['n', 'total']));
    expect(placeholderNames('{key, select, title{Title} other{x}}')).toEqual(new Set(['key']));
    expect(placeholderNames('no {placeholders here')).toEqual(new Set());
  });

  it('declared placeholders; none without an @ entry or without placeholders', () => {
    expect(Object.keys(declaredPlaceholders(template, 'rateHz'))).toEqual(['min', 'max']);
    expect(declaredPlaceholders(template, 'plain')).toEqual({});
    expect(declaredPlaceholders({ a: 'x', '@a': { description: 'y' } }, 'a')).toEqual({});
    expect(declaredPlaceholders({ a: 'x', '@a': 'y' }, 'a')).toEqual({});
    expect(declaredPlaceholders({ a: 'x', '@a': null }, 'a')).toEqual({});
    expect(declaredPlaceholders({ a: 'x', '@a': { placeholders: null } }, 'a')).toEqual({});
  });

  it('apostrophes stay text, as in gen-l10n; # is refused', () => {
    const icu = toIcu("the browser's file picker, '{x}'", {});
    expect(icu).toBe("the browser''s file picker, ''{x}''");
    expect(format(icu, 'en', { x: 'X' })).toBe("the browser's file picker, 'X'");
    expect(() => toIcu('{n, plural, other{# x}}', {})).toThrow(
      '«#» has no ICU form that gen-l10n shares: {n, plural, other{# x}}',
    );
  });

  it('formats become number and date arguments in the notation of the language', () => {
    const c = convert(template, template);
    expect(c['rate']).toBe('{rate, number, ::.00}×');
    expect(format(c['rate'] as string, 'de', { rate: 0.75 })).toBe('0,75×');
    expect(format(c['rate'] as string, 'en', { rate: 1 })).toBe('1.00×');
    expect(c['built']).toBe('Built on {date, date, ::yMd}');
    const day = new Date(2026, 11, 2);
    expect(format(c['built'] as string, 'en', { date: day })).toBe('Built on 12/2/2026');
    expect(format(c['built'] as string, 'de', { date: day })).toBe('Built on 2.12.2026');
    expect(c['rateHz']).toBe('{min, number} to {max} kHz');
    expect(format(c['rateHz'] as string, 'de', { min: 44100, max: 48000 })).toBe('44.100 to 48000 kHz');
    expect(toIcu('{s} s', { s: { type: 'double', format: 'decimalPatternDigits' } })).toBe('{s, number, ::.} s');
    expect(toIcu('{s} {s}', { s: { type: 'int', format: 'decimalPattern' } })).toBe('{s, number} {s, number}');
  });

  it('an unknown format is an error, not a silent change', () => {
    expect(() => toIcu('{d}', { d: { type: 'DateTime', format: 'Hm' } })).toThrow(/d: no ICU form for DateTime/);
    expect(() => toIcu('{d}', { d: { format: 'x' } })).toThrow('placeholder d: no ICU form for ? with format x');
    expect(() => toIcu('{d}', { d: { type: 'int', format: 'compact' } })).toThrow(/int with format compact/);
  });

  it('other languages follow the template; a missing message is an error', () => {
    const de = { '@@locale': 'de', plain: 'Bibliothek', named: '«{name}» löschen?' };
    expect(convert({ '@@locale': 'en', plain: 'Library', named: 'x' }, de)).toEqual({
      plain: 'Bibliothek',
      named: '«{name}» löschen?',
    });
    expect(() => convert(template, de)).toThrow('de: «count» is missing');
  });

  it('TypeScript types of the placeholders', () => {
    expect(['int', 'double', 'num', 'DateTime', 'String', undefined].map((t) => tsType({ type: t as string }))).toEqual(
      ['number', 'number', 'number', 'Date', 'string', 'string'],
    );
    expect(tsType(undefined)).toBe('string');
  });

  it('keys.ts lists the keys and the arguments of each message', () => {
    const src = keysSource(template);
    expect(src).toMatch(
      /^\/\/ Generated by tools\/arb-to-json\.ts from app\/lib\/l10n\/\*\.arb \(#174\); do not edit\.\n/,
    );
    expect(src).toContain("export const messageKeys = [\n  'plain',\n  'named',\n");
    expect(src).toContain("  'rateHz',\n] as const;\n\nexport type MessageKey = (typeof messageKeys)[number];\n");
    expect(src).toContain('/** The arguments of each message; `undefined`: none. */\nexport interface MessageArgs {\n');
    expect(src).toContain('  plain: undefined;\n');
    expect(src).toContain('  named: { name: string };\n');
    expect(src).toContain('  count: { folder: string; n: number };\n');
    expect(src).toContain('  built: { date: Date };\n');
    expect(src).toContain('  rateHz: { max: number; min: number };\n}\n');
  });

  it('catalogs.ts imports one JSON file per language', () => {
    expect(catalogsSource(['en', 'de'])).toBe(
      '// Generated by tools/arb-to-json.ts from app/lib/l10n/*.arb (#174); do not edit.\n' +
        "import de from './de.json';\nimport en from './en.json';\n\n" +
        '/** The messages of every language as ICU, by language code. */\n' +
        'export const catalogs: Readonly<Record<string, Readonly<Record<string, string>>>> = { de, en };\n',
    );
  });

  it('generate writes the files of every language; the template and matching locales are required', () => {
    const de: Arb = { ...template, '@@locale': 'de', plain: 'Bibliothek' };
    const files = generate(
      new Map([
        ['en', template],
        ['de', de],
      ]),
    );
    expect([...files.keys()].sort()).toEqual(['catalogs.ts', 'de.json', 'en.json', 'keys.ts']);
    expect(JSON.parse(files.get('de.json') as string)['plain']).toBe('Bibliothek');
    expect(files.get('en.json')).toMatch(/^\{\n {2}"plain": "Library",\n[^]*\}\n$/);
    expect(() => generate(new Map([['de', de]]))).toThrow('app_en.arb is missing');
    expect(() =>
      generate(
        new Map([
          ['en', template],
          ['fr', de],
        ]),
      ),
    ).toThrow('app_fr.arb: @@locale is de');
  });
});
