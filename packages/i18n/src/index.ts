// #174 (docs/UMBAUPLAN-TAURI.md, M7): the texts of the UI as ICU messages (intl-messageformat), the same as the
// Flutter app's (#43). Keys and placeholders are typed (BP12): an unknown key or a missing argument does not compile.
// English is the default and fallback language; another language needs only another ARB file (and the generated
// JSON), no change in the code.
import { IntlMessageFormat } from 'intl-messageformat';
import { catalogs } from './generated/catalogs.ts';
import type { MessageArgs, MessageKey } from './generated/keys.ts';
import { pseudo } from './pseudo.ts';

export { messageKeys, type MessageArgs, type MessageKey } from './generated/keys.ts';
export { formatBytes, formatPreset } from './format.ts';
export { pseudo, pseudoEnd, pseudoGrowth, pseudoStart } from './pseudo.ts';

export const packageName = '@woodshed/i18n';

/** The default and fallback language. */
export const fallbackLocale = 'en';

/** Language codes there are messages for, sorted (as tools/arb-to-json.ts writes them). */
export const supportedLocales: readonly string[] = Object.keys(catalogs);

/** #43/AK3: the first preferred language there are messages for (by language code: `de-CH` → `de`); English if there
 *  is none. As `resolveLocale` of app/lib/main.dart. */
export function resolveLocale(preferred: readonly string[] | null | undefined): string {
  const languages = preferred?.map((p) => (p.split(/[-_]/)[0] as string).toLowerCase());
  return languages?.find((l) => supportedLocales.includes(l)) ?? fallbackLocale;
}

/** The arguments `t` takes for `K`: none, or an object with every placeholder. */
export type ArgsOf<K extends MessageKey> = MessageArgs[K] extends undefined ? [] : [args: MessageArgs[K]];

export interface Translator {
  /** The language code, or `pseudo` (#13/AK7). */
  readonly locale: string;
  t<K extends MessageKey>(key: K, ...args: ArgsOf<K>): string;
}

/** The texts of `locale` (a supported language code), or with `pseudo` the pseudo language of the UI tests: English,
 *  marked and lengthened (#13/AK7). */
export function translator(locale: string): Translator {
  if (locale === 'pseudo') {
    const en = translator(fallbackLocale);
    return { locale, t: (key, ...args) => pseudo(en.t(key, ...args)) };
  }
  const catalog = catalogs[locale];
  if (catalog === undefined) throw new RangeError(`no messages for ${locale}`);
  const cache = new Map<string, IntlMessageFormat>();
  return {
    locale,
    t(key, ...args) {
      let f = cache.get(key);
      // Stryker disable next-line ConditionalExpression: the cache only saves parsing the message again; the text is the same
      if (f === undefined) {
        // tags like <ctrl> in the help texts are text, not markup
        f = new IntlMessageFormat(catalog[key] as string, locale, undefined, { ignoreTag: true });
        // Stryker disable next-line all: the cache only saves parsing the message again; the text is the same
        cache.set(key, f);
      }
      return String(f.format(args[0] as Record<string, unknown> | undefined));
    },
  };
}
