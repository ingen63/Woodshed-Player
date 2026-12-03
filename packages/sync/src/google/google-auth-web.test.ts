// #54/AK1, AK5, AK11 (#177, M10): the Google sign-in in the browser, ported from app/test/google_drive_test.dart. The
// page navigation and IndexedDB are ports (navigate, MemorySecretStore); Google is FakeDrive, never a real account.
import { Random } from '@woodshed/test-kit/random';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudOffline, CloudSignInRequired } from '../cloud-provider.ts';
import { googleScope, googleWebClientId } from './google-auth.ts';
import { WebGoogleAuth, redirectUriOf, type WebGoogleAuthOptions } from './google-auth-web.ts';
import { FakeDrive, MemorySecretStore } from './testing/google-fakes.ts';

afterEach(() => {
  vi.useRealTimers();
});

function web(o: Partial<WebGoogleAuthOptions> & { store: MemorySecretStore }): WebGoogleAuth {
  return new WebGoogleAuth({
    transport: new FakeDrive().transport(),
    redirectUri: 'https://example.test/',
    navigate: () => {},
    playing: () => false,
    ...o,
  });
}

const noRedirect = (): void => {
  throw new Error('no redirect');
};

describe('#54/AK1 sign-in with PKCE, only drive.file', () => {
  it('#54/AK1 web: redirect with response_type=token, token in the store (IndexedDB)', async () => {
    const drive = new FakeDrive();
    const store = new MemorySecretStore();
    const went: URL[] = [];
    const redirect = 'https://example.test/app/';
    const auth = web({
      transport: drive.transport(),
      store,
      redirectUri: redirect,
      navigate: (u) => void went.push(new URL(u)),
      random: new Random(1),
      now: () => 1234,
    });
    let notified = 0;
    auth.addListener(() => notified++);
    await auth.load();
    expect(notified).toBe(1);
    expect(auth.signedIn).toBe(false);
    expect(await auth.signIn()).toBe('redirected');
    expect(went).toHaveLength(1);
    const u = went[0] as URL;
    const q = Object.fromEntries(u.searchParams);
    expect(u.origin + u.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(q).toEqual({
      client_id: googleWebClientId,
      redirect_uri: redirect,
      response_type: 'token',
      scope: googleScope,
      state: q['state'],
      include_granted_scopes: 'true',
    });
    expect(JSON.parse((await store.read(WebGoogleAuth.pendingKey)) as string)).toEqual({
      state: q['state'],
      silent: false,
      t: 1234,
    });
    // back from Google: a new page reads the fragment
    const back = web({
      transport: drive.transport(),
      store,
      redirectUri: redirect,
      navigate: noRedirect,
      now: () => 1000,
      fragment: `state=${q['state']}&access_token=token-1&expires_in=3599&scope=${encodeURIComponent(googleScope)}`,
    });
    await back.load();
    expect(back.signedIn).toBe(true);
    expect(back.needsSignIn).toBe(false);
    expect(await back.token()).toBe('token-1');
    expect(JSON.parse((await store.read(WebGoogleAuth.tokenKey)) as string)).toEqual({
      accessToken: 'token-1',
      expiresAt: 1000 + 3599 * 1000,
    });
    expect(await store.read(WebGoogleAuth.signedInKey)).toBe('true');
    expect(await store.read(WebGoogleAuth.pendingKey)).toBeNull();
  });

  it('#54/AK1 web: an answer with another state is ignored', async () => {
    const store = new MemorySecretStore();
    const auth = web({ store, fragment: 'state=forged&access_token=evil&expires_in=3599' });
    await auth.load();
    expect(auth.signedIn).toBe(false);
    expect(store.values.size).toBe(0);
    // a damaged pending entry, or one without state, is not ours either
    for (const pending of ['{', '{"silent":true}', '5']) {
      await store.write(WebGoogleAuth.pendingKey, pending);
      const other = web({ store, fragment: 'access_token=evil&expires_in=3599' });
      await other.load();
      expect(other.signedIn, pending).toBe(false);
      expect(other.needsSignIn, pending).toBe(false);
      expect(store.values.size, pending).toBe(0);
    }
  });

  it('#54/AK1 web: an answer without access token or without drive.file signs nothing in', async () => {
    const store = new MemorySecretStore();
    for (const fragment of [
      'state=s1&error=access_denied&access_token=t',
      'state=s1',
      'state=s1&access_token=t&scope=openid',
    ]) {
      await store.write(WebGoogleAuth.pendingKey, JSON.stringify({ state: 's1', silent: false, t: 0 }));
      const auth = web({ store, fragment });
      await auth.load();
      expect(auth.signedIn, fragment).toBe(false);
      expect(auth.needsSignIn, `${fragment}: not silent, no hint`).toBe(false);
      expect([...store.values.keys()], fragment).toEqual([]);
    }
  });

  it('#54/AK1 web: a lifetime that is no number is an hour', async () => {
    const store = new MemorySecretStore();
    for (const [expiresIn, seconds] of [
      ['x', 3600],
      ['', 3600],
      ['12', 12],
    ] as const) {
      await store.write(WebGoogleAuth.pendingKey, JSON.stringify({ state: 's', silent: false, t: 0 }));
      const auth = web({ store, now: () => 0, fragment: `state=s&access_token=t&expires_in=${expiresIn}` });
      await auth.load();
      expect(JSON.parse((await store.read(WebGoogleAuth.tokenKey)) as string), expiresIn).toEqual({
        accessToken: 't',
        expiresAt: seconds * 1000,
      });
    }
    await store.write(WebGoogleAuth.pendingKey, JSON.stringify({ state: 's', silent: false, t: 0 }));
    const auth = web({ store, now: () => 0, fragment: 'state=s&access_token=t' });
    await auth.load();
    expect(JSON.parse((await store.read(WebGoogleAuth.tokenKey)) as string).expiresAt).toBe(3600 * 1000);
  });

  it('#54/AK1 web: the redirect address is the app page without file, query and fragment', () => {
    expect(redirectUriOf('https://example.test', '/Woodshed-Player/app/')).toBe(
      'https://example.test/Woodshed-Player/app/',
    );
    expect(redirectUriOf('https://example.test', '/app/index.html')).toBe('https://example.test/app/');
    expect(redirectUriOf('https://example.test', 'index.html')).toBe('https://example.test');
    expect(WebGoogleAuth.isAnswer('access_token=a&state=b')).toBe(true);
    expect(WebGoogleAuth.isAnswer('error=access_denied')).toBe(true);
    expect(WebGoogleAuth.isAnswer('/')).toBe(false);
    expect(WebGoogleAuth.isAnswer('')).toBe(false);
  });
});

describe('#54/AK5 an expired token is renewed silently', () => {
  it('#54/AK5 web: expired while something plays: no redirect, the sync waits', async () => {
    const store = new MemorySecretStore();
    const went: string[] = [];
    let playing = true;
    let now = Date.UTC(2026, 10, 22, 10);
    await store.write(WebGoogleAuth.signedInKey, 'true');
    await store.write(WebGoogleAuth.tokenKey, JSON.stringify({ accessToken: 'old', expiresAt: now + 30 * 60_000 }));
    const auth = web({
      store,
      navigate: (u) => void went.push(u),
      playing: () => playing,
      now: () => now,
    });
    await auth.load();
    expect(await auth.token()).toBe('old');
    now += 29 * 60_000 - 1;
    expect(await auth.token(), 'just before the margin').toBe('old');
    now += 1;
    const waiting = auth.token();
    await expect(waiting).rejects.toBeInstanceOf(CloudOffline);
    await expect(waiting).rejects.not.toBeInstanceOf(CloudSignInRequired);
    await expect(waiting).rejects.toEqual(new CloudOffline('renewal waits for playback'));
    expect(went, 'never during playback').toEqual([]);
    playing = false;
    await expect(auth.token()).rejects.toEqual(new CloudOffline('renewing the sign-in'));
    expect(went).toHaveLength(1);
    const u = new URL(went[0] as string);
    expect(u.searchParams.get('prompt')).toBe('none');
    expect(u.searchParams.get('scope')).toBe(googleScope);
    expect(JSON.parse((await store.read(WebGoogleAuth.pendingKey)) as string)).toMatchObject({ silent: true });
  });

  it('#54/AK5 web: silent renewal refused: ask to sign in, no further redirects', async () => {
    const store = new MemorySecretStore();
    await store.write(WebGoogleAuth.signedInKey, 'true');
    await store.write(WebGoogleAuth.pendingKey, JSON.stringify({ state: 's1', silent: true, t: 0 }));
    const went: string[] = [];
    const auth = web({ store, navigate: (u) => void went.push(u), fragment: 'state=s1&error=interaction_required' });
    await auth.load();
    expect(auth.needsSignIn).toBe(true);
    expect(await store.read(WebGoogleAuth.needsKey)).toBe('true');
    await expect(auth.token()).rejects.toEqual(new CloudSignInRequired('renewal refused'));
    expect(went).toEqual([]);
    // the next start still knows it
    const later = web({ store, navigate: (u) => void went.push(u) });
    await later.load();
    expect(later.needsSignIn).toBe(true);
    // an interactive sign-in clears it
    await auth.signIn();
    const q = new URL(went[0] as string).searchParams;
    expect(q.has('prompt')).toBe(false);
    const back = web({
      store,
      navigate: (u) => void went.push(u),
      fragment: `state=${q.get('state')}&access_token=new&expires_in=3599`,
    });
    await back.load();
    expect(back.needsSignIn).toBe(false);
    expect(await store.read(WebGoogleAuth.needsKey)).toBeNull();
    expect(await back.token()).toBe('new');
  });

  it('#54/AK5 web: Google refuses the token: dropped from the store', async () => {
    const store = new MemorySecretStore();
    await store.write(WebGoogleAuth.tokenKey, 'damaged');
    const auth = web({ store });
    await auth.load();
    expect(await store.read(WebGoogleAuth.tokenKey), 'damaged entry dropped').toBeNull();
    await expect(auth.token()).rejects.toEqual(new CloudSignInRequired('not signed in'));
    await store.write(WebGoogleAuth.tokenKey, '{"accessToken":"a","expiresAt":0}');
    auth.rejected();
    await new Promise((r) => setTimeout(r, 0));
    expect(await store.read(WebGoogleAuth.tokenKey)).toBeNull();
  });

  it('#54/AK5 web: a stored token of the wrong shape is dropped; a refused one is renewed', async () => {
    for (const t of [
      '{"accessToken":5,"expiresAt":0}',
      '{"accessToken":"a","expiresAt":"0"}',
      '{"accessToken":"a"}',
      'null',
    ]) {
      const store = new MemorySecretStore();
      await store.write(WebGoogleAuth.tokenKey, t);
      await web({ store }).load();
      expect(await store.read(WebGoogleAuth.tokenKey), t).toBeNull();
    }
    const store = new MemorySecretStore();
    await store.write(WebGoogleAuth.signedInKey, 'true');
    await store.write(WebGoogleAuth.tokenKey, JSON.stringify({ accessToken: 'a', expiresAt: 10_000_000 }));
    const went: string[] = [];
    const auth = web({ store, now: () => 0, navigate: (u) => void went.push(u) });
    await auth.load();
    expect(await auth.token()).toBe('a');
    auth.rejected();
    await expect(auth.token()).rejects.toEqual(new CloudOffline('renewing the sign-in'));
    expect(went).toHaveLength(1);
  });
});

describe('#54/AK11 sign-out removes the tokens', () => {
  it('#54/AK11 web: the stored token goes, the revoke is sent without CORS', async () => {
    const drive = new FakeDrive();
    const store = new MemorySecretStore();
    await store.write(WebGoogleAuth.signedInKey, 'true');
    await store.write(WebGoogleAuth.needsKey, 'true');
    await store.write(WebGoogleAuth.pendingKey, '{}');
    await store.write(
      WebGoogleAuth.tokenKey,
      JSON.stringify({ accessToken: 'token-1', expiresAt: Date.now() + 3_600_000 }),
    );
    const auth = web({ transport: drive.transport(), store });
    await auth.load();
    let notified = 0;
    auth.addListener(() => notified++);
    await auth.signOut();
    expect(notified).toBe(1);
    expect(store.values.size).toBe(0);
    expect(auth.signedIn).toBe(false);
    expect(auth.needsSignIn).toBe(false);
    expect(drive.calls).toHaveLength(1);
    const revoke = drive.calls[0];
    expect(revoke?.url.href).toBe('https://oauth2.googleapis.com/revoke?token=token-1');
    expect(revoke?.method).toBe('POST');
    expect(revoke?.opaque).toBe(true);
    expect(drive.valid.has('token-1')).toBe(false);
    await expect(auth.token()).rejects.toBeInstanceOf(CloudSignInRequired);
    await auth.signOut();
    expect(drive.calls, 'no token: nothing to revoke').toHaveLength(1);
  });

  it('#54/AK11 web: a revoke offline or hanging does not hold the sign-out', async () => {
    const drive = new FakeDrive();
    drive.cut = () => true;
    const store = new MemorySecretStore();
    await store.write(WebGoogleAuth.signedInKey, 'true');
    await store.write(WebGoogleAuth.tokenKey, JSON.stringify({ accessToken: 't', expiresAt: 1 }));
    const offline = web({ transport: drive.transport(), store });
    await offline.load();
    await offline.signOut();
    expect(offline.signedIn).toBe(false);
    vi.useFakeTimers();
    await store.write(WebGoogleAuth.tokenKey, JSON.stringify({ accessToken: 't', expiresAt: 1 }));
    const hanging = web({ transport: { send: () => new Promise(() => {}), close: () => {} }, store });
    await hanging.load();
    let done = false;
    const out = hanging.signOut().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(9999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await out;
    expect(done).toBe(true);
  });
});

describe('#54/AK1 web sign-in: stored keys', () => {
  it('#54/AK1 the keys in IndexedDB; nothing known before loading', () => {
    expect([
      WebGoogleAuth.tokenKey,
      WebGoogleAuth.pendingKey,
      WebGoogleAuth.signedInKey,
      WebGoogleAuth.needsKey,
    ]).toEqual(['google.token', 'google.pending', 'google.signedIn', 'google.needsSignIn']);
    const auth = web({ store: new MemorySecretStore() });
    expect(auth.signedIn).toBe(false);
    expect(auth.needsSignIn).toBe(false);
  });

  it('#54/AK1 a start without an answer keeps the pending sign-in and deletes nothing', async () => {
    const store = new MemorySecretStore();
    await store.write(WebGoogleAuth.pendingKey, '{"state":"s"}');
    const deleted = vi.spyOn(store, 'delete');
    await web({ store, fragment: '/library' }).load();
    expect(await store.read(WebGoogleAuth.pendingKey)).toBe('{"state":"s"}');
    expect(deleted).not.toHaveBeenCalled();
  });
});
