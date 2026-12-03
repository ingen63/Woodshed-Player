// #54/AK1 (#177, M10): the helpers of the Google sign-in, ported from app/test/google_drive_test.dart (PKCE helpers),
// app/test/google_mac_sign_in_test.dart (URL scheme) and app/test/google_windows_linux_test.dart (desktop client).
import { Random } from '@woodshed/test-kit/random';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GoogleAuth,
  googleDesktopClientId,
  googleDesktopSecret,
  googleMacClientId,
  googleRedirectScheme,
  googleScope,
  googleWebClientId,
  grantsDrive,
  pkceChallenge,
  pkceVerifier,
  randomState,
  secureRandom,
  withQuery,
  withTimeout,
} from './google-auth.ts';
import { FixedAuth } from './testing/google-fakes.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('#54/AK1 sign-in with PKCE, only drive.file', () => {
  it('#54/AK1 PKCE helpers: verifier of 64 unreserved characters, RFC 7636 example', async () => {
    const v = pkceVerifier(new Random(1));
    expect(v).toMatch(/^[A-Za-z0-9\-._~]{64}$/);
    expect(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
    expect(randomState(new Random(2))).toMatch(/^[0-9a-f]{32}$/);
    expect(grantsDrive(`openid ${googleScope}`)).toBe(true);
    expect(grantsDrive('openid')).toBe(false);
    expect(grantsDrive(null)).toBe(true);
    expect(grantsDrive(undefined)).toBe(true);
    expect(grantsDrive(`${googleScope}x`)).toBe(false);
  });

  it('#54/AK1 PKCE: every character can come up, the challenge is base64url without padding', async () => {
    let i = 0;
    const counting = { nextInt: (max: number) => i++ % max };
    const all = pkceVerifier(counting);
    expect(all).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-.');
    expect(pkceVerifier(counting)).toMatch(/^_~/);
    // these verifiers have «+», «/» and «=» in plain base64
    const challenges = await Promise.all(Array.from({ length: 40 }, (_, n) => pkceChallenge(`v${n}`)));
    for (const c of challenges) {
      expect(c).toMatch(/^[A-Za-z0-9_-]{43}$/);
    }
    expect(challenges.some((c) => c.includes('-'))).toBe(true);
    expect(challenges.some((c) => c.includes('_'))).toBe(true);
    expect(randomState({ nextInt: () => 10 })).toBe('0a'.repeat(16));
    expect(randomState({ nextInt: (max) => max - 1 })).toBe('ff'.repeat(16));
  });

  it('#54/AK1 secure random numbers stay below the bound', () => {
    vi.spyOn(crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(a: T): T => {
      (a as unknown as Uint32Array)[0] = 4294967295;
      return a;
    });
    expect(secureRandom.nextInt(256)).toBe(255);
    expect(pkceVerifier()).toBe('D'.repeat(64)); // 4294967295 % 66 = 3
    expect(randomState()).toBe('ff'.repeat(16));
  });

  it('#54/AK1 macOS: the reversed client ID is the URL scheme', () => {
    expect(googleRedirectScheme('123-abc.apps.googleusercontent.com')).toBe('com.googleusercontent.apps.123-abc');
    expect(googleRedirectScheme('123-abc')).toBe('com.googleusercontent.apps.123-abc');
    expect(googleMacClientId).toMatch(/\.apps\.googleusercontent\.com$/);
    expect(googleMacClientId).not.toBe(googleDesktopClientId);
  });

  it('#161/AK1 the desktop client is the one of the issue and has no secret in the repository', () => {
    expect(googleDesktopClientId).toBe('1006497985345-53qpph7kj3k35ataaj4tqav631o3eih9.apps.googleusercontent.com');
    expect(googleMacClientId).toBe('1006497985345-91ndhendoi8ighd516f33g1veprm6el7.apps.googleusercontent.com');
    expect(googleWebClientId).toBe('1006497985345-me94u7thnv7bupkmcq7370q2v4qu3v4c.apps.googleusercontent.com');
    expect(googleDesktopSecret).toBe('');
    expect(googleScope).toBe('https://www.googleapis.com/auth/drive.file');
  });

  it('#54/AK1 a URL gets its query parameters; a timeout ends a promise that hangs', async () => {
    expect(withQuery('https://x.test/a?b=1', { c: 'd e', b: '2' })).toBe('https://x.test/a?b=2&c=d+e');
    expect(await withTimeout(Promise.resolve(5), 10)).toBe(5);
    vi.useFakeTimers();
    const hanging = withTimeout(new Promise<number>(() => {}), 1000);
    const caught = hanging.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(999);
    let done = false;
    void caught.then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await caught).toEqual(new Error('timeout'));
    expect(vi.getTimerCount()).toBe(0);
    await withTimeout(Promise.resolve(1), 1000);
    expect(vi.getTimerCount(), 'the timer ends with the promise').toBe(0);
  });

  it('#54/AK1 a sign-in without a waiting browser can be cancelled', () => {
    const auth: GoogleAuth = new FixedAuth();
    expect(() => auth.cancelSignIn()).not.toThrow();
  });
});
