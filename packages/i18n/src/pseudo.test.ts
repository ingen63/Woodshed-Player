// #174/AK3, #13/AK7: the pseudo language of the UI tests, ported from app/test/pseudo_l10n_test.dart.
import { describe, expect, it } from 'vitest';
import { placeholderNames } from './arb.ts';
import { catalogs } from './generated/catalogs.ts';
import { messageKeys, pseudo, pseudoEnd, pseudoGrowth, pseudoStart, translator } from './index.ts';

describe('#174/AK3 #13/AK7 pseudo language', () => {
  it('accents every letter, lengthens by 40 % and marks start and end', () => {
    expect(pseudoStart).toBe('⟦');
    expect(pseudoEnd).toBe('⟧');
    expect(pseudoGrowth).toBe(0.4);
    expect(pseudo('Library')).toBe('⟦Ļîƀŕáŕý···⟧');
    expect(pseudo('OK')).toBe('⟦ÖĶ·⟧');
    expect(pseudo('')).toBe('⟦⟧');
    expect(pseudo('abcdefghijklmnopqrstuvwxyz')).toBe('⟦áƀçðéƒĝĥîĵķļɱñöþǫŕšţûṽŵẋýž···········⟧');
    expect(pseudo('ABCDEFGHIJKLMNOPQRSTUVWXYZ')).toBe('⟦ÅƁÇÐÉƑĜĤÎĴĶĻṀÑÖÞǪŔŠŢÛṼŴẊÝŽ···········⟧');
    expect(pseudo('1 2!')).toBe('⟦1 2!··⟧');
  });

  it('has every message: the English text, through pseudo', () => {
    const en = translator('en');
    const p = translator('pseudo');
    expect(p.locale).toBe('pseudo');
    expect(p.t('library')).toBe(pseudo(en.t('library')));
    expect(p.t('deleteNamedTitle', { name: 'X' })).toBe(pseudo(en.t('deleteNamedTitle', { name: 'X' })));
    expect(p.t('loopPass', { current: '2', total: '5' })).toBe(pseudo('pass 2 of 5'));
    for (const key of messageKeys) {
      const args = Object.fromEntries([...placeholderNames(catalogs['en']?.[key] ?? '')].map((n) => [n, 2]));
      const text = (p.t as (k: string, a: Record<string, unknown>) => string)(key, args);
      expect(text.startsWith(pseudoStart) && text.endsWith(pseudoEnd), key).toBe(true);
    }
  });
});
