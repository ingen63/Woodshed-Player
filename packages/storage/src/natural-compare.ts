// #172 → #173 (docs/UMBAUPLAN-TAURI.md, M6): natural sorting as app/lib/library/natural_compare.dart, like
// `localizedStandardCompare` of the Swift app: without upper/lower case, umlauts next to their base letter, numbers by
// their value («Track 2» before «Track 10»).

const FOLD: Readonly<Record<string, string>> = {
  ä: 'a',
  à: 'a',
  á: 'a',
  â: 'a',
  ã: 'a',
  å: 'a',
  æ: 'ae',
  ç: 'c',
  è: 'e',
  é: 'e',
  ê: 'e',
  ë: 'e',
  ì: 'i',
  í: 'i',
  î: 'i',
  ï: 'i',
  ñ: 'n',
  ö: 'o',
  ò: 'o',
  ó: 'o',
  ô: 'o',
  õ: 'o',
  ø: 'o',
  œ: 'oe',
  ü: 'u',
  ù: 'u',
  ú: 'u',
  û: 'u',
  ý: 'y',
  ÿ: 'y',
  ß: 'ss',
};

/** Lower case with the letters folded, code unit by code unit as `split('')` in Dart. */
function fold(s: string): string {
  let out = '';
  for (const ch of s.toLowerCase().split('')) out += FOLD[ch] ?? ch;
  return out;
}

/** Largest value of a Dart int: longer numbers fail `int.tryParse` there and compare as text. */
const MAX_INT = 2n ** 63n - 1n;

function number(part: string): bigint | null {
  // Stryker disable next-line Regex: a part is all digits or has none (the split below), so either anchor suffices
  if (!/^\d+$/.test(part)) return null;
  const n = BigInt(part);
  return n <= MAX_INT ? n : null;
}

/** Order of two strings by UTF-16 code units, as `String.compareTo` in Dart. */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Sort key of `naturalCompare`, computed once per text (#59). */
export class NaturalKey {
  readonly text: string;
  readonly #parts: string[];
  readonly #numbers: (bigint | null)[];

  constructor(text: string) {
    this.text = text;
    this.#parts = fold(text).match(/\d+|\D+/g) ?? [];
    this.#numbers = this.#parts.map(number);
  }

  compareTo(o: NaturalKey): number {
    const pa = this.#parts;
    const pb = o.#parts;
    // Stryker disable next-line ConditionalExpression,LogicalOperator,EqualityOperator: a part past the end is
    // undefined, which compares as equal to any part, so the length after the loop decides as before
    for (let i = 0; i < pa.length && i < pb.length; i++) {
      const x = pa[i] as string;
      const y = pb[i] as string;
      const nx = this.#numbers[i] ?? null;
      const ny = o.#numbers[i] ?? null;
      const c =
        nx !== null && ny !== null
          ? nx !== ny
            ? // Stryker disable next-line EqualityOperator: the numbers differ here
              nx < ny
              ? -1
              : 1
            : Math.sign(x.length - y.length)
          : compareText(x, y);
      if (c !== 0) return c;
    }
    if (pa.length !== pb.length) return Math.sign(pa.length - pb.length);
    return compareText(this.text, o.text); // equal by the rules: stable by the original text
  }
}

export function naturalCompare(a: string, b: string): number {
  return new NaturalKey(a).compareTo(new NaturalKey(b));
}

/** Sorts `items` by `naturalCompare` of `text`, with one key per item. */
export function sortedNaturally<T>(items: Iterable<T>, text: (item: T) => string): T[] {
  const keyed = [...items].map((i) => [new NaturalKey(text(i)), i] as const);
  keyed.sort((a, b) => a[0].compareTo(b[0]));
  return keyed.map((k) => k[1]);
}
