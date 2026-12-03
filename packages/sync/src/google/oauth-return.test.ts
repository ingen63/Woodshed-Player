// #131 (#177, M10): the answer of the sign-in by redirect is taken from the page address at start, before anything
// replaces the address; ported from app/test/oauth_return_test.dart.
import { describe, expect, it } from 'vitest';
import { isOAuthAnswer, takeOAuthAnswer, takeStartAnswer, type PageAddress } from './oauth-return.ts';

describe('#131 oauth return', () => {
  it('#131/AK2 an answer is returned without «#» and removed from the address', () => {
    let removed = 0;
    expect(takeOAuthAnswer('#state=s1&access_token=t&expires_in=3599', () => removed++)).toBe(
      'state=s1&access_token=t&expires_in=3599',
    );
    expect(removed).toBe(1);
    expect(takeOAuthAnswer('error=access_denied&state=s1', () => removed++)).toBe('error=access_denied&state=s1');
    expect(removed).toBe(2);
  });

  it('#131 no answer: empty, the address stays', () => {
    for (const hash of ['', '#', '#/', '#/library', '#mystate=x', '#xaccess_token=y', '#/#state=x']) {
      expect(
        takeOAuthAnswer(hash, () => {
          throw new Error(`address changed: ${hash}`);
        }),
        hash,
      ).toBe('');
    }
    expect(isOAuthAnswer('a=1&access_token=t')).toBe(true);
    expect(isOAuthAnswer('a=1&error=x')).toBe(true);
    expect(isOAuthAnswer('state=x')).toBe(true);
    expect(isOAuthAnswer('access_token')).toBe(false);
  });

  it('#131/AK2 at start: the page address keeps path and query, the token leaves the history', () => {
    const replaced: string[] = [];
    const page = (hash: string): PageAddress => ({
      hash,
      pathname: '/app/',
      search: '?x=1',
      replaceAddress: (url) => replaced.push(url),
    });
    expect(takeStartAnswer(page('#state=s&access_token=t'))).toBe('state=s&access_token=t');
    expect(replaced).toEqual(['/app/?x=1']);
    expect(takeStartAnswer(page('#/library'))).toBe('');
    expect(replaced).toHaveLength(1);
  });
});
