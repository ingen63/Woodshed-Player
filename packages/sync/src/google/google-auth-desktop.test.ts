// #54/AK1, AK5, AK11 and #161 (#177, M10): the Google sign-in on the desktop, ported from app/test/google_drive_test.dart,
// app/test/google_drive_details_test.dart, app/test/google_mac_sign_in_test.dart and
// app/test/google_windows_linux_test.dart. The system browser and the receiver on 127.0.0.1 (FakeLoopback), the sign-in
// window of macOS (FakeWindow) and Google (FakeDrive) are simulated; never a real account (AK13).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudError, CloudOffline, CloudSignInRequired } from '../cloud-provider.ts';
import {
  googleDesktopClientId,
  googleMacClientId,
  googleRedirectScheme,
  googleScope,
  pkceChallenge,
  type SystemSignIn,
} from './google-auth.ts';
import { DesktopGoogleAuth, donePage, escapeHtml, type DesktopGoogleAuthOptions } from './google-auth-desktop.ts';
import { HttpReply } from './http-transport.ts';
import { FakeDrive, FakeLoopback, FakeWindow, MemorySecretStore, browser, redirectOf } from './testing/google-fakes.ts';

afterEach(() => {
  vi.useRealTimers();
});

/** A sign-in on `drive` with a receiver in memory. */
function desktop(
  drive: FakeDrive,
  o: Partial<DesktopGoogleAuthOptions> & { loopback?: FakeLoopback } = {},
): DesktopGoogleAuth {
  return new DesktopGoogleAuth({
    transport: drive.transport(),
    secrets: new MemorySecretStore(),
    openBrowser: async () => {},
    loopback: new FakeLoopback(),
    ...o,
  });
}

/** Counts notifications of `auth`. */
function counter(auth: DesktopGoogleAuth): () => number {
  let n = 0;
  auth.addListener(() => n++);
  return () => n;
}

/** The browser: answers the sign-in page with a code. */
function answering(loopback: FakeLoopback): (url: string) => Promise<void> {
  return browser(loopback, [], { code: 'c' });
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('#54/AK1 sign-in with PKCE, only drive.file', () => {
  it('#54/AK1 desktop: system browser, PKCE S256, receiver on 127.0.0.1, refresh token in the keychain', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    const loopback = new FakeLoopback();
    const opened: URL[] = [];
    const auth = desktop(drive, {
      secrets,
      loopback,
      openBrowser: browser(loopback, opened, { wrongStateFirst: true }),
    });
    await auth.load();
    expect(auth.signedIn).toBe(false);
    expect(await auth.signIn('done')).toBe('signedIn');
    const u = opened[0] as URL;
    expect(opened).toHaveLength(1);
    const q = Object.fromEntries(u.searchParams);
    expect(u.host).toBe('accounts.google.com');
    expect(u.pathname).toBe('/o/oauth2/v2/auth');
    expect(q['scope'], 'only drive.file').toBe(googleScope);
    expect(q['response_type']).toBe('code');
    expect(q['code_challenge_method']).toBe('S256');
    expect(q['client_id']).toBe(googleDesktopClientId);
    expect(q['access_type']).toBe('offline');
    expect(q['prompt']).toBe('consent');
    expect(q['state']).toMatch(/^[0-9a-f]{32}$/);
    const redirect = new URL(q['redirect_uri'] as string);
    expect(redirect.href).toBe(`http://127.0.0.1:${loopback.servers[0]?.port}/`);
    // the verifier sent in the exchange belongs to the challenge in the browser
    const ex = drive.lastExchange as Record<string, string>;
    expect(ex['code'], 'the forged answer was ignored').toBe('code-1');
    expect(ex['grant_type']).toBe('authorization_code');
    expect(ex['client_id']).toBe(googleDesktopClientId);
    expect(await pkceChallenge(ex['code_verifier'] as string)).toBe(q['code_challenge']);
    expect(ex['redirect_uri']).toBe(q['redirect_uri']);
    expect('client_secret' in ex).toBe(false);
    // the refresh token is the only thing stored, in the keychain
    expect([...secrets.values.keys()]).toEqual([DesktopGoogleAuth.refreshKey]);
    expect(auth.signedIn).toBe(true);
    expect(await auth.token()).toMatch(/^token-/);
    // the receiver is closed again
    await expect(loopback.hit(redirect.href)).rejects.toThrow('connection refused');
    // the next start finds the sign-in in the keychain
    const again = desktop(drive, { secrets });
    await again.load();
    expect(again.signedIn).toBe(true);
  });

  it('#54/AK1 desktop: the receiver answers the right browser with the page and anything else with 404', async () => {
    const drive = new FakeDrive();
    const loopback = new FakeLoopback();
    const answers: { status: number; html: string }[] = [];
    const auth = desktop(drive, {
      loopback,
      openBrowser: async (url) => {
        const u = new URL(url);
        const r = new URL(u.searchParams.get('redirect_uri') as string);
        answers.push(await loopback.hit(`${r.href}?state=other&code=x`));
        answers.push(await loopback.hit(`${r.href}favicon.ico`));
        answers.push(await loopback.hit(`${r.href}?state=${u.searchParams.get('state')}&code=c`));
      },
    });
    expect(await auth.signIn('Done <now> & «close»')).toBe('signedIn');
    expect(answers.map((a) => a.status)).toEqual([404, 404, 200]);
    expect(answers[0]?.html).toBe('');
    expect(answers[2]?.html).toBe(donePage('Done <now> & «close»'));
    expect(answers[2]?.html).toContain('<p>Done &lt;now&gt; &amp; «close»</p>');
  });

  it('#54/AK1 desktop: the page escapes like Dart HtmlEscape', () => {
    expect(escapeHtml(`a&b<c>d"e'f/g`)).toBe('a&amp;b&lt;c&gt;d&quot;e&#39;f&#47;g');
    expect(donePage('x')).toBe(
      '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Woodshed Player</title></head>' +
        '<body style="font-family:sans-serif;margin:3em"><p>x</p></body></html>',
    );
  });

  it('#54/AK1 desktop: refused, cancelled or without drive.file stores nothing', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    const l1 = new FakeLoopback();
    const refused = desktop(drive, { secrets, loopback: l1, openBrowser: browser(l1, [], { code: null }) });
    expect(await refused.signIn()).toBe('failed');
    drive.grantedScope = 'openid';
    const l2 = new FakeLoopback();
    const narrow = desktop(drive, { secrets, loopback: l2, openBrowser: browser(l2) });
    expect(await narrow.signIn()).toBe('failed');
    const cancelled: DesktopGoogleAuth = desktop(drive, {
      secrets,
      openBrowser: async () => cancelled.cancelSignIn(),
    });
    expect(await cancelled.signIn()).toBe('failed');
    const timeout = desktop(drive, { secrets, waitForBrowserMs: 20 });
    expect(await timeout.signIn()).toBe('failed');
    expect(secrets.values.size).toBe(0);
    expect(refused.signedIn || narrow.signedIn || cancelled.signedIn || timeout.signedIn).toBe(false);
  });

  it('#54/AK1 desktop: an exchange refused by Google or without a refresh token signs nothing in', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    drive.respond = (c) =>
      c.url.pathname === '/token' ? HttpReply.json(500, { refresh_token: 'r', access_token: 'a' }) : null;
    const l1 = new FakeLoopback();
    expect(await desktop(drive, { secrets, loopback: l1, openBrowser: browser(l1) }).signIn()).toBe('failed');
    drive.respond = (c) => (c.url.pathname === '/token' ? HttpReply.json(200, { access_token: 'a' }) : null);
    const l2 = new FakeLoopback();
    expect(await desktop(drive, { secrets, loopback: l2, openBrowser: browser(l2) }).signIn()).toBe('failed');
    drive.respond = (c) => (c.url.pathname === '/token' ? HttpReply.json(200, { refresh_token: 'r' }) : null);
    const l3 = new FakeLoopback();
    const noAccess = desktop(drive, { secrets, loopback: l3, openBrowser: browser(l3) });
    expect(await noAccess.signIn(), 'CloudError: no access token').toBe('failed');
    drive.respond = (c) =>
      c.url.pathname === '/token' ? HttpReply.json(200, { refresh_token: 'r', access_token: '' }) : null;
    const l4 = new FakeLoopback();
    expect(await desktop(drive, { secrets, loopback: l4, openBrowser: browser(l4) }).signIn()).toBe('failed');
    drive.respond = null;
    drive.cut = (c) => c.url.pathname === '/token';
    const l5 = new FakeLoopback();
    expect(await desktop(drive, { secrets, loopback: l5, openBrowser: browser(l5) }).signIn(), 'offline').toBe(
      'failed',
    );
    expect(secrets.values.size).toBe(0);
    expect(noAccess.signedIn).toBe(false);
    await expect(noAccess.token()).rejects.toBeInstanceOf(CloudSignInRequired);
  });

  it('#54/AK1 desktop: without a free port on 127.0.0.1 the sign-in fails at once', async () => {
    const drive = new FakeDrive();
    const loopback = new FakeLoopback();
    loopback.refuse = true;
    let opened = 0;
    const auth = desktop(drive, { loopback, openBrowser: async () => void opened++ });
    expect(await auth.signIn()).toBe('failed');
    const none = new DesktopGoogleAuth({
      transport: drive.transport(),
      secrets: new MemorySecretStore(),
      openBrowser: async () => void opened++,
    });
    expect(await none.signIn(), 'no receiver on this platform').toBe('failed');
    expect(opened).toBe(0);
  });

  it('#54/AK1 desktop: an error of the browser ends the sign-in and closes the receiver', async () => {
    const drive = new FakeDrive();
    const loopback = new FakeLoopback();
    const auth = desktop(drive, {
      loopback,
      openBrowser: async () => {
        throw new TypeError('no browser');
      },
    });
    await expect(auth.signIn()).rejects.toThrow('no browser');
    expect(loopback.servers[0]?.closed).toBe(true);
  });

  it('#54/AK1 desktop: a client secret given at build time goes into the exchange and the renewal', async () => {
    const drive = new FakeDrive();
    const loopback = new FakeLoopback();
    const auth = desktop(drive, { loopback, openBrowser: browser(loopback), clientSecret: 'not-really-secret' });
    expect(await auth.signIn()).toBe('signedIn');
    expect(drive.lastExchange?.['client_secret']).toBe('not-really-secret');
    auth.rejected();
    await auth.token();
    const renewal = drive.calls.at(-1);
    expect(new URLSearchParams(new TextDecoder().decode(renewal?.body ?? new Uint8Array())).get('client_secret')).toBe(
      'not-really-secret',
    );
  });
});

describe('#54/AK1 desktop sign-in details', () => {
  it('#54/AK1 the token of the exchange is used, no refresh right after', async () => {
    const drive = new FakeDrive();
    const loopback = new FakeLoopback();
    const auth = desktop(drive, { loopback, openBrowser: answering(loopback) });
    const notified = counter(auth);
    expect(await auth.signIn()).toBe('signedIn');
    expect(notified()).toBe(1);
    expect(await auth.token()).toBe(`token-${drive.issued}`);
    expect(drive.log.filter((l) => l.endsWith('/token'))).toHaveLength(1);
  });

  it('#54/AK1 a second sign-in ends the first; sign-out ends a waiting one', async () => {
    const drive = new FakeDrive();
    const loopback = new FakeLoopback();
    let calls = 0;
    const auth = desktop(drive, {
      loopback,
      openBrowser: async (url) => {
        if (++calls === 2) await answering(loopback)(url);
      },
      waitForBrowserMs: 10 * 60_000,
    });
    const first = auth.signIn();
    await vi.waitFor(() => expect(calls).toBe(1));
    const second = auth.signIn();
    expect(await first).toBe('failed');
    expect(await second).toBe('signedIn');
    const third = auth.signIn();
    await vi.waitFor(() => expect(calls).toBe(3));
    await auth.signOut();
    expect(await third).toBe('failed');
  });

  it('#54/AK1 a new sign-in and the sign-out clear «sign in again»; both are notified', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    await secrets.write(DesktopGoogleAuth.refreshKey, 'revoked');
    const loopback = new FakeLoopback();
    const auth = desktop(drive, { secrets, loopback, openBrowser: answering(loopback) });
    const notified = counter(auth);
    await auth.load();
    expect(notified()).toBe(1);
    await expect(auth.token()).rejects.toBeInstanceOf(CloudSignInRequired);
    expect(auth.needsSignIn).toBe(true);
    expect(notified()).toBe(2);
    await auth.signIn();
    expect(auth.needsSignIn).toBe(false);
    await secrets.write(DesktopGoogleAuth.refreshKey, 'revoked');
    const again = desktop(drive, { secrets });
    await again.load();
    await expect(again.token()).rejects.toThrow('refresh refused: invalid_grant');
    const before = counter(again);
    await again.signOut();
    expect(again.needsSignIn).toBe(false);
    expect(before()).toBe(1);
  });

  it('#54/AK1 a keychain that refuses to read: not signed in, asked to sign in again', async () => {
    const secrets = new MemorySecretStore();
    secrets.read = async () => {
      throw new Error('prompt cancelled');
    };
    const auth = desktop(new FakeDrive(), { secrets });
    const notified = counter(auth);
    await auth.load();
    expect(auth.signedIn).toBe(false);
    expect(auth.needsSignIn).toBe(true);
    expect(notified()).toBe(1);
    const fine = desktop(new FakeDrive());
    await fine.load();
    expect(fine.needsSignIn).toBe(false);
  });
});

describe('#54/AK1 macOS: the sign-in window of the system', () => {
  it('#54/AK1 macOS: sign-in window with PKCE, never an http:// loopback URL', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    const opened: string[] = [];
    const window = new FakeWindow((u) => redirectOf(u));
    const loopback = new FakeLoopback();
    const auth = desktop(drive, {
      secrets,
      loopback,
      openBrowser: async (url) => void opened.push(url),
      systemSignIn: window,
      clientId: googleMacClientId,
      clientSecret: 'desktop-secret',
    });
    expect(await auth.signIn()).toBe('signedIn');
    expect(opened, 'the system browser is not used').toEqual([]);
    expect(loopback.servers, 'no receiver').toEqual([]);
    const url = window.opened[0] as URL;
    expect(window.opened).toHaveLength(1);
    const q = Object.fromEntries(url.searchParams);
    const scheme = googleRedirectScheme(googleMacClientId);
    expect(window.schemes).toEqual([scheme]);
    expect(url.host).toBe('accounts.google.com');
    expect(q['client_id']).toBe(googleMacClientId);
    expect(q['redirect_uri']).toBe(`${scheme}:/oauthredirect`);
    expect(q['redirect_uri']).not.toMatch(/^http/);
    expect(q['redirect_uri']).not.toContain('127.0.0.1');
    expect(q['scope'], 'only drive.file').toBe(googleScope);
    expect(q['response_type']).toBe('code');
    expect(q['code_challenge_method']).toBe('S256');
    const ex = drive.lastExchange as Record<string, string>;
    expect(ex['code']).toBe('code-1');
    expect(await pkceChallenge(ex['code_verifier'] as string)).toBe(q['code_challenge']);
    expect(ex['redirect_uri']).toBe(q['redirect_uri']);
    expect(ex['client_id']).toBe(googleMacClientId);
    expect('client_secret' in ex, 'iOS client').toBe(false);
    expect([...secrets.values.keys()]).toEqual([DesktopGoogleAuth.refreshKey]);
    expect(auth.signedIn).toBe(true);
    expect(window.cancels, 'the window closed by itself').toBe(0);
    // renewing uses the same client, again without a secret
    auth.rejected();
    expect(await auth.token()).toMatch(/^token-/);
    const renewal = new URLSearchParams(new TextDecoder().decode(drive.calls.at(-1)?.body ?? new Uint8Array()));
    expect(renewal.get('client_id')).toBe(googleMacClientId);
    expect(renewal.has('client_secret')).toBe(false);
  });

  it('#54/AK1 macOS: closed window, foreign answer or failing window store nothing', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    const signIn = (window: SystemSignIn) =>
      desktop(drive, {
        secrets,
        openBrowser: async () => {
          throw new Error('no system browser');
        },
        systemSignIn: window,
        clientId: googleMacClientId,
      }).signIn();
    const closed = new FakeWindow();
    expect(await signIn(closed)).toBe('failed');
    expect(closed.cancels).toBe(0);
    const forged = new FakeWindow((u) => redirectOf(u, { state: 'other' }));
    expect(await signIn(forged)).toBe('failed');
    expect(forged.cancels).toBe(0);
    const broken = new FakeWindow(() => {
      throw new Error('x');
    });
    expect(await signIn(broken)).toBe('failed');
    const garbage = new FakeWindow(() => 'not a url');
    expect(await signIn(garbage)).toBe('failed');
    const noCode = new FakeWindow((u) => `com.x:/oauthredirect?state=${u.searchParams.get('state')}`);
    expect(await signIn(noCode)).toBe('failed');
    expect(drive.lastExchange, 'no code was exchanged').toBeNull();
    expect(secrets.values.size).toBe(0);
  });

  it('#54/AK1 macOS: a timeout or cancelling closes the open window', async () => {
    const drive = new FakeDrive();
    const window = new FakeWindow(() => new Promise<string | null>(() => {}));
    const timeout = desktop(drive, { systemSignIn: window, waitForBrowserMs: 20 });
    expect(await timeout.signIn()).toBe('failed');
    expect(window.cancels).toBe(1);
    const cancelled = desktop(drive, { systemSignIn: window });
    const running = cancelled.signIn();
    await flush();
    cancelled.cancelSignIn();
    expect(await running).toBe('failed');
    expect(window.cancels).toBe(2);
    // a window that cannot be closed changes nothing
    const stubborn: SystemSignIn = {
      authenticate: () => new Promise<string | null>(() => {}),
      cancel: async () => {
        throw new Error('gone');
      },
    };
    const third = desktop(drive, { systemSignIn: stubborn, waitForBrowserMs: 20 });
    expect(await third.signIn()).toBe('failed');
  });

  it('#54/AK1 macOS: a window that answered is not closed again after a failed exchange', async () => {
    const drive = new FakeDrive();
    drive.cut = (c) => c.url.pathname === '/token';
    const window = new FakeWindow((u) => redirectOf(u));
    expect(await desktop(drive, { systemSignIn: window }).signIn()).toBe('failed');
    expect(window.cancels).toBe(0);
  });
});

describe('#54/AK5 an expired token is renewed silently', () => {
  it('#54/AK5 desktop: expired access token: refresh without the browser', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    await secrets.write(DesktopGoogleAuth.refreshKey, 'refresh-a');
    drive.refresh.set('refresh-a', 'x');
    let now = Date.UTC(2026, 10, 22);
    const auth = desktop(drive, {
      secrets,
      openBrowser: async () => {
        throw new Error('no browser');
      },
      now: () => now,
    });
    await auth.load();
    const t1 = await auth.token();
    expect(await auth.token(), 'still valid').toBe(t1);
    now += (3599 - 61) * 1000; // just before the margin
    expect(await auth.token()).toBe(t1);
    now += 1000; // within the margin (3599 s − 1 min)
    const t2 = await auth.token();
    expect(t2).not.toBe(t1);
    expect(drive.log.filter((c) => c.endsWith('/token'))).toHaveLength(2);
    expect(auth.needsSignIn).toBe(false);
    const form = new URLSearchParams(new TextDecoder().decode(drive.calls.at(-1)?.body ?? new Uint8Array()));
    expect(Object.fromEntries(form)).toEqual({
      client_id: googleDesktopClientId,
      grant_type: 'refresh_token',
      refresh_token: 'refresh-a',
    });
    now += 3600 * 1000 - 60_000; // exactly at the margin: renewed
    await auth.token();
    expect(drive.log.filter((c) => c.endsWith('/token'))).toHaveLength(3);
  });

  it('#54/AK5 desktop: renewals at the same time share one request; a later one asks again', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    await secrets.write(DesktopGoogleAuth.refreshKey, 'refresh-a');
    drive.refresh.set('refresh-a', 'x');
    const auth = desktop(drive, { secrets });
    await auth.load();
    const [a, b] = await Promise.all([auth.token(), auth.token()]);
    expect(a).toBe(b);
    expect(drive.log.filter((c) => c.endsWith('/token'))).toHaveLength(1);
    auth.rejected();
    expect(await auth.token()).not.toBe(a);
    expect(drive.log.filter((c) => c.endsWith('/token'))).toHaveLength(2);
  });

  it('#54/AK5 desktop: a server error of the renewal is no sign-out; a time not given is an hour', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    await secrets.write(DesktopGoogleAuth.refreshKey, 'refresh-a');
    let now = 0;
    const auth = desktop(drive, { secrets, now: () => now });
    await auth.load();
    drive.respond = () => HttpReply.json(503, {});
    await expect(auth.token()).rejects.toEqual(new CloudError('token renewal: 503'));
    expect(auth.signedIn).toBe(true);
    expect(auth.needsSignIn).toBe(false);
    drive.respond = () => HttpReply.json(200, { access_token: 'a', expires_in: '10' });
    expect(await auth.token()).toBe('a');
    now = 3600 * 1000 - 60_001;
    expect(await auth.token(), 'valid for an hour').toBe('a');
    drive.respond = () => HttpReply.json(200, { access_token: 'b', expires_in: 120 });
    now += 1;
    expect(await auth.token()).toBe('b');
    now += 59_999;
    expect(await auth.token()).toBe('b');
    drive.respond = () => HttpReply.json(401, { error: 'invalid_client' });
    now += 1;
    await expect(auth.token()).rejects.toEqual(new CloudSignInRequired('refresh refused: invalid_client'));
    expect(secrets.values.size).toBe(0);
  });

  it('#54/AK5 desktop: refresh refused: sign in again, nothing stored', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    await secrets.write(DesktopGoogleAuth.refreshKey, 'revoked');
    const auth = desktop(drive, { secrets });
    await auth.load();
    await expect(auth.token()).rejects.toBeInstanceOf(CloudSignInRequired);
    expect(auth.needsSignIn).toBe(true);
    expect(auth.signedIn).toBe(false);
    expect(secrets.values.size).toBe(0);
    const n = drive.calls.length;
    await expect(auth.token()).rejects.toEqual(new CloudSignInRequired('not signed in'));
    expect(drive.calls.length, 'no request without sign-in').toBe(n);
  });
});

describe('#54/AK11 sign-out removes the tokens', () => {
  it('#54/AK11 desktop: revoked at Google, keychain empty', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    const loopback = new FakeLoopback();
    const auth = desktop(drive, { secrets, loopback, openBrowser: browser(loopback) });
    expect(await auth.signIn()).toBe('signedIn');
    const refresh = secrets.values.get(DesktopGoogleAuth.refreshKey) as string;
    await auth.signOut();
    expect(secrets.values.size).toBe(0);
    expect(drive.refresh.has(refresh), 'revoked').toBe(false);
    const revoke = drive.calls.at(-1);
    expect(revoke?.url.href).toBe('https://oauth2.googleapis.com/revoke');
    expect(revoke?.method).toBe('POST');
    expect(auth.signedIn).toBe(false);
    await expect(auth.token()).rejects.toBeInstanceOf(CloudSignInRequired);
    const n = drive.calls.length;
    await auth.signOut();
    expect(drive.calls.length, 'nothing to revoke').toBe(n);
  });

  it('#54/AK11 sign-out without connection still removes everything here', async () => {
    const drive = new FakeDrive();
    drive.cut = () => true;
    const secrets = new MemorySecretStore();
    await secrets.write(DesktopGoogleAuth.refreshKey, 'r');
    const auth = desktop(drive, { secrets });
    await auth.load();
    await auth.signOut();
    expect(secrets.values.size).toBe(0);
    expect(auth.signedIn).toBe(false);
  });

  it('#54/AK11 a revoke that hangs ends after 10 s; a store that refuses to delete changes nothing', async () => {
    vi.useFakeTimers();
    const secrets = new MemorySecretStore();
    await secrets.write(DesktopGoogleAuth.refreshKey, 'r');
    secrets.delete = async () => {
      throw new Error('locked');
    };
    const auth = new DesktopGoogleAuth({
      transport: { send: () => new Promise(() => {}), close: () => {} },
      secrets,
      openBrowser: async () => {},
    });
    await auth.load();
    let done = false;
    const out = auth.signOut().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(9999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await out;
    expect(done).toBe(true);
    expect(auth.signedIn).toBe(false);
  });
});

describe('#161/AK2 token store of the system', () => {
  it('#161/AK2 a store that refuses to write: not signed in, nothing kept', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    secrets.write = async () => {
      throw new Error('locked');
    };
    const loopback = new FakeLoopback();
    const auth = desktop(drive, { secrets, loopback, openBrowser: browser(loopback) });
    const notified = counter(auth);
    expect(await auth.signIn()).toBe('failed');
    expect(auth.signedIn).toBe(false);
    expect(notified()).toBe(0);
    await expect(auth.token()).rejects.toBeInstanceOf(CloudOffline);
    expect(
      drive.log.filter((c) => c.endsWith('/token')),
      'the token of the exchange is dropped',
    ).toHaveLength(1);
  });
});

describe('#54/AK1 desktop sign-in: requests and defaults', () => {
  it('#54/AK1 keys, defaults and the method of every token request', async () => {
    expect(DesktopGoogleAuth.refreshKey).toBe('google.refreshToken');
    const drive = new FakeDrive();
    const loopback = new FakeLoopback();
    const auth = desktop(drive, { loopback, openBrowser: answering(loopback) });
    expect(auth.waitForBrowserMs, 'five minutes').toBe(300_000);
    expect(auth.clientId).toBe(googleDesktopClientId);
    expect(await auth.signIn()).toBe('signedIn');
    auth.rejected();
    await auth.token();
    const tokenCalls = drive.calls.filter((c) => c.url.pathname === '/token');
    expect(tokenCalls.map((c) => c.method)).toEqual(['POST', 'POST']);
  });

  it('#54/AK1 without a text the page is empty; no timer stays after the sign-in', async () => {
    vi.useFakeTimers();
    const drive = new FakeDrive();
    const loopback = new FakeLoopback();
    const pages: string[] = [];
    const auth = desktop(drive, {
      loopback,
      openBrowser: async (url) => {
        const u = new URL(url);
        const r = new URL(u.searchParams.get('redirect_uri') as string);
        pages.push((await loopback.hit(`${r.href}?state=${u.searchParams.get('state')}&code=c`)).html);
      },
    });
    expect(await auth.signIn()).toBe('signedIn');
    expect(pages).toEqual([donePage('')]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('#54/AK5 a renewal without access token is a CloudError', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    await secrets.write(DesktopGoogleAuth.refreshKey, 'r');
    const auth = desktop(drive, { secrets });
    await auth.load();
    drive.respond = () => HttpReply.json(200, { expires_in: 3600 });
    await expect(auth.token()).rejects.toEqual(new CloudError('token response without access token'));
    expect(auth.signedIn).toBe(true);
  });
});
