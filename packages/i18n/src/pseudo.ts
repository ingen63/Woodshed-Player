// #13/AK7: the pseudo language of the UI tests, as app/integration_test/pseudo.dart. Every text of the app is marked
// and lengthened, so a test sees at once which text is cut off or overflows. Not a language for users.

/** Start and end marks of a pseudo text; a text without the end mark on screen was cut off. */
export const pseudoStart = '⟦';
export const pseudoEnd = '⟧';

/** Share by which a text grows (translations are often 30–40 % longer than English). */
export const pseudoGrowth = 0.4;

const accents: Readonly<Record<string, string>> = {
  a: 'á',
  b: 'ƀ',
  c: 'ç',
  d: 'ð',
  e: 'é',
  f: 'ƒ',
  g: 'ĝ',
  h: 'ĥ',
  i: 'î',
  j: 'ĵ',
  k: 'ķ',
  l: 'ļ',
  m: 'ɱ',
  n: 'ñ',
  o: 'ö',
  p: 'þ',
  q: 'ǫ',
  r: 'ŕ',
  s: 'š',
  t: 'ţ',
  u: 'û',
  v: 'ṽ',
  w: 'ŵ',
  x: 'ẋ',
  y: 'ý',
  z: 'ž',
  A: 'Å',
  B: 'Ɓ',
  C: 'Ç',
  D: 'Ð',
  E: 'É',
  F: 'Ƒ',
  G: 'Ĝ',
  H: 'Ĥ',
  I: 'Î',
  J: 'Ĵ',
  K: 'Ķ',
  L: 'Ļ',
  M: 'Ṁ',
  N: 'Ñ',
  O: 'Ö',
  P: 'Þ',
  Q: 'Ǫ',
  R: 'Ŕ',
  S: 'Š',
  T: 'Ţ',
  U: 'Û',
  V: 'Ṽ',
  W: 'Ŵ',
  X: 'Ẋ',
  Y: 'Ý',
  Z: 'Ž',
};

/** `text` with accented letters, lengthened by `pseudoGrowth` and between the marks. The length counts UTF-16 code
 *  units, as Dart's `String.length`. */
export function pseudo(text: string): string {
  const accented = text
    .split('')
    .map((c) => accents[c] ?? c)
    .join('');
  return `${pseudoStart}${accented}${'·'.repeat(Math.ceil(text.length * pseudoGrowth))}${pseudoEnd}`;
}
