// #174 (M7): the texts of the UI as ICU messages, ported from app/test/l10n_test.dart (#43). The generated files are
// up to date with the ARB files (AK2), every language has every message with the same placeholders, and the numbers
// come out in the notation of the language.
import { describe, expect, it } from 'vitest';
import { generate, messageKeys as arbKeys, placeholderNames, type Arb } from './arb.ts';
import { catalogs } from './generated/catalogs.ts';
import {
  fallbackLocale,
  formatBytes,
  formatPreset,
  messageKeys,
  resolveLocale,
  supportedLocales,
  translator,
  type MessageKey,
} from './index.ts';

interface NodeFs {
  readdirSync(dir: URL): string[];
  readFileSync(path: URL, encoding: 'utf8'): string;
}
const fs = (globalThis as unknown as { process: { getBuiltinModule(name: string): unknown } }).process.getBuiltinModule(
  'node:fs',
) as NodeFs;

const arbDir = new URL('../../../app/lib/l10n/', import.meta.url);
const generatedDir = new URL('./generated/', import.meta.url);

/** The ARB files of the Flutter app by language code. */
function readArbs(): Map<string, Arb> {
  const arbs = new Map<string, Arb>();
  for (const name of fs.readdirSync(arbDir)) {
    const m = /^app_(\w+)\.arb$/.exec(name);
    if (m !== null) arbs.set(m[1] as string, JSON.parse(fs.readFileSync(new URL(name, arbDir), 'utf8')) as Arb);
  }
  return arbs;
}

const arbs = readArbs();
const en = translator('en');
const de = translator('de');

/** Sample arguments for every placeholder of `key`: numbers where the template declares a number, else text. */
function sampleArgs(key: MessageKey): Record<string, unknown> {
  const meta = (arbs.get('en') as Arb)[`@${key}`] as { placeholders?: Record<string, { type?: string }> } | undefined;
  const args: Record<string, unknown> = {};
  for (const name of placeholderNames(catalogs['en']?.[key] ?? '')) {
    const type = meta?.placeholders?.[name]?.type;
    args[name] =
      type === 'DateTime' ? new Date(2026, 11, 2) : type === 'int' || type === 'double' || type === 'num' ? 2 : 'x';
  }
  return args;
}

describe('#174/AK2 generated files', () => {
  it('equal what tools/arb-to-json.ts writes from the ARB files (run it after a change of an ARB file)', () => {
    for (const [name, contents] of generate(arbs)) {
      expect(fs.readFileSync(new URL(name, generatedDir), 'utf8'), name).toBe(contents);
    }
  });

  it('every ARB file has a catalog and every catalog every key of the template, in its order', () => {
    expect(Object.keys(catalogs).sort()).toEqual([...arbs.keys()].sort());
    const template = arbKeys(arbs.get('en') as Arb);
    expect([...messageKeys]).toEqual(template);
    for (const [code, catalog] of Object.entries(catalogs)) expect(Object.keys(catalog), code).toEqual(template);
  });
});

describe('#43/AK1 languages', () => {
  it('English is the fallback; English and German are supported', () => {
    expect(fallbackLocale).toBe('en');
    expect(supportedLocales).toEqual(['de', 'en']);
    expect(en.locale).toBe('en');
    expect(de.t('library')).not.toBe(en.t('library'));
  });

  it('an unknown language has no messages', () => {
    expect(() => translator('fr')).toThrow(new RangeError('no messages for fr'));
  });
});

describe('#43/AK5 #174/AK2 ARB files', () => {
  const template = arbs.get('en') as Arb;

  it('every key of the template in every language, with the same placeholders, not empty', () => {
    for (const [code, arb] of arbs) {
      expect(arb['@@locale'], code).toBe(code);
      for (const key of arbKeys(template)) {
        const message = arb[key];
        expect(typeof message, `${code}: ${key}`).toBe('string');
        expect((message as string).trim(), `${code}: ${key}`).not.toBe('');
        expect(placeholderNames(message as string), `${code}: ${key}`).toEqual(
          placeholderNames(template[key] as string),
        );
      }
      expect(arbKeys(arb).sort(), `${code}: no keys beyond the template`).toEqual(arbKeys(template).sort());
    }
  });

  it('every placeholder a message uses is declared in the template, and none more', () => {
    for (const key of arbKeys(template)) {
      const meta = template[`@${key}`] as { placeholders?: Record<string, unknown> } | undefined;
      const declared = Object.keys(meta?.placeholders ?? {}).sort();
      if (declared.length > 0) expect([...placeholderNames(template[key] as string)].sort(), key).toEqual(declared);
    }
  });

  it('every message formats in every language with sample arguments, the JSON the same placeholders', () => {
    for (const code of supportedLocales) {
      const t = translator(code);
      for (const key of messageKeys) {
        expect(placeholderNames(catalogs[code]?.[key] ?? ''), `${code}: ${key}`).toEqual(
          placeholderNames(catalogs['en']?.[key] ?? ''),
        );
        const text = (t.t as (k: MessageKey, a: Record<string, unknown>) => string)(key, sampleArgs(key));
        expect(text.trim(), `${code}: ${key}`).not.toBe('');
        expect(text, `${code}: ${key}`).not.toMatch(/\{\w+\}/);
      }
    }
  });
});

describe('#43/AK3 resolveLocale', () => {
  it('takes the language of the first supported preference, else English', () => {
    expect(resolveLocale(['de-CH'])).toBe('de');
    expect(resolveLocale(['de_AT'])).toBe('de');
    expect(resolveLocale(['DE'])).toBe('de');
    expect(resolveLocale(['en-GB'])).toBe('en');
    expect(resolveLocale(['fr'])).toBe('en');
    expect(resolveLocale(['fr', 'de'])).toBe('de');
    expect(resolveLocale(['fr', 'en', 'de'])).toBe('en');
    expect(resolveLocale(null)).toBe('en');
    expect(resolveLocale(undefined)).toBe('en');
    expect(resolveLocale([])).toBe('en');
  });
});

describe('#43/AK4 numbers in the notation of the language', () => {
  it('sizes in bytes', () => {
    expect(formatBytes(1234567890, 'de')).toBe('1,2 GB');
    expect(formatBytes(1234567890, 'en')).toBe('1.2 GB');
    expect(formatBytes(512, 'en')).toBe('512 B');
    expect(formatBytes(999, 'en')).toBe('999 B');
    expect(formatBytes(1000, 'en')).toBe('1.0 KB');
    expect(formatBytes(999949, 'en')).toBe('999.9 KB');
    expect(formatBytes(999950, 'en')).toBe('1.0 MB');
    expect(formatBytes(2.5e12, 'de')).toBe('2,5 TB');
    expect(formatBytes(1.5e16, 'en')).toBe('15000.0 TB');
  });

  it('speed and presets', () => {
    expect(de.t('rate', { rate: 0.75 })).toBe('0,75×');
    expect(en.t('rate', { rate: 0.75 })).toBe('0.75×');
    expect(en.t('rate', { rate: 1 })).toBe('1.00×');
    expect(formatPreset(0.75, 'de')).toBe('0,75');
    expect(formatPreset(1, 'de')).toBe('1,0');
    expect(formatPreset(1, 'en')).toBe('1.0');
    expect(formatPreset(1.125, 'en')).toBe('1.13');
    expect(formatPreset(1500, 'en')).toBe('1500.0');
  });

  it('loop length and ramp with plural', () => {
    expect(de.t('loopLength', { seconds: 6 })).toBe('6,0 s');
    expect(en.t('loopLength', { seconds: 6 })).toBe('6.0 s');
    expect(de.t('rampSummary', { step: 5, passes: 1 })).toBe('+5 % nach 1 Durchgang');
    expect(de.t('rampSummary', { step: 5, passes: 10 })).toBe('+5 % nach 10 Durchgängen');
    expect(en.t('rampSummary', { step: 5, passes: 1 })).toBe('+5% after 1 pass');
    expect(en.t('rampSummary', { step: 5, passes: 10 })).toBe('+5% after 10 passes');
  });

  it('texts with placeholders and without', () => {
    expect(en.t('deleteNamedTitle', { name: 'X' })).toBe('Delete “X”?');
    expect(de.t('deleteNamedTitle', { name: 'X' })).toBe('«X» löschen?');
    expect(en.t('loopPass', { current: '2', total: '5' })).toBe('pass 2 of 5');
    expect(en.t('library')).toBe(catalogs['en']?.['library']);
    // the second call takes the cached format
    expect(en.t('library')).toBe(en.t('library'));
  });
});
