// #174/AK1: keys and placeholders are typed; an unknown key or a missing argument does not compile (checked by tsc in
// `make lint-ts`, the lines with @ts-expect-error would fail there if they compiled).
import { describe, expect, it } from 'vitest';
import { translator, type ArgsOf, type MessageArgs } from './index.ts';

describe('#174/AK1 typed keys', () => {
  it('rejects unknown keys and missing or wrong arguments at compile time', () => {
    const en = translator('en');
    const typed = (): void => {
      // @ts-expect-error unknown key
      en.t('noSuchKey');
      // @ts-expect-error missing argument
      en.t('deleteNamedTitle');
      // @ts-expect-error missing placeholder
      en.t('rampSummary', { step: 5 });
      // @ts-expect-error a number where the template declares text
      en.t('deleteNamedTitle', { name: 1 });
      // @ts-expect-error a message without placeholders takes no arguments
      en.t('library', {});
    };
    expect(typed).toBeTypeOf('function');
    const none: ArgsOf<'library'> = [];
    const one: MessageArgs['rampSummary'] = { step: 5, passes: 2 };
    expect(none).toEqual([]);
    expect(en.t('rampSummary', one)).toBe('+5% after 2 passes');
  });
});
