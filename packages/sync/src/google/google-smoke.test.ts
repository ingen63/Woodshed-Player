// #161 (#179): the flow of the smoke test of the Google sign-in (google-smoke.ts) with a receiver and a token store in
// memory, as app/test/google_windows_linux_test.dart; the built app runs it with the receiver on 127.0.0.1 and the token
// store of the system in tools/smoke_app.sh (mode google, CI on Windows and Linux). No network.
import { describe, expect, it } from 'vitest';
import { googleDesktopClientId, googleRevokeUrl, googleScope, googleTokenUrl, pkceChallenge } from './google-auth.ts';
import { DesktopGoogleAuth } from './google-auth-desktop.ts';
import { HttpCall, HttpReply } from './http-transport.ts';
import { FakeGoogle, PrefixedSecretStore, smokeGoogleSignIn, smokeKeyPrefix } from './google-smoke.ts';
import { FakeLoopback, MemorySecretStore } from './testing/google-fakes.ts';

/** The «browser» on the receiver in memory: the status of its answer. */
const browserOf = (loopback: FakeLoopback) => async (url: string) => (await loopback.hit(url)).status;

describe('#161 smoke test of the Google sign-in', () => {
  it('#161/AK1 #161/AK2 #161/AK3 signs in, keeps the token under its own key, renews it, signs out and revokes', async () => {
    const secrets = new MemorySecretStore();
    secrets.values.set(DesktopGoogleAuth.refreshKey, 'the sign-in of the user');
    const loopback = new FakeLoopback();
    const google = new FakeGoogle(browserOf(loopback), () => 0.5);
    expect(await smokeGoogleSignIn(secrets, loopback, browserOf(loopback), { google })).toBeNull();
    expect(google.problem).toBeNull();
    expect(google.revoked).toBe(google.refreshToken);
    // the sign-in of the user stays untouched, the smoke entry is gone
    expect([...secrets.values]).toEqual([[DesktopGoogleAuth.refreshKey, 'the sign-in of the user']]);
    expect(loopback.servers.every((s) => s.closed)).toBe(true);
  });

  it('PrefixedSecretStore puts its prefix in front of every key', async () => {
    const inner = new MemorySecretStore();
    const store = new PrefixedSecretStore(inner, smokeKeyPrefix);
    await store.write('a', '1');
    expect(inner.values.get('smoke.a')).toBe('1');
    expect(await store.read('a')).toBe('1');
    await store.delete('a');
    expect(inner.values.size).toBe(0);
  });

  it('names a refused sign-in with the reason of the simulated Google', async () => {
    const loopback = new FakeLoopback();
    // the receiver is closed: the «browser» gets no answer
    const refused = await smokeGoogleSignIn(new MemorySecretStore(), loopback, () => Promise.resolve(500), {
      waitForBrowserMs: 20,
    });
    expect(refused).toBe('sign-in failed: receiver answered 500');
    const none = new FakeLoopback();
    none.refuse = true;
    expect(await smokeGoogleSignIn(new MemorySecretStore(), none, browserOf(none))).toBe('sign-in failed');
  });

  it('names a token store that keeps nothing', async () => {
    const loopback = new FakeLoopback();
    const forgetful = new MemorySecretStore();
    forgetful.write = () => Promise.resolve();
    expect(await smokeGoogleSignIn(forgetful, loopback, browserOf(loopback))).toBe(
      'refresh token not in the token store',
    );
  });

  it('the simulated Google checks client, redirect, code and PKCE', async () => {
    const google = new FakeGoogle(() => Promise.resolve(200));
    await google.consent('https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=http%3A%2F%2Flocalhost%3A1%2F');
    expect(google.problem).toBe('redirect not to 127.0.0.1');
    const other = new FakeGoogle(() => Promise.resolve(200));
    await other.consent(
      'https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=http%3A%2F%2F127.0.0.1%3A1%2F&client_id=x&state=s',
    );
    expect(other.problem).toBe('authorization request not as for the desktop client');
    const token = await other.send(
      HttpCall.form('POST', 'https://oauth2.googleapis.com/token', { client_id: 'x', grant_type: 'refresh_token' }),
    );
    expect(token.status).toBe(401);
    await expect(other.send(new HttpCall('GET', 'https://www.googleapis.com/drive/v3/files'))).rejects.toThrow(
      'smoke test: no call to',
    );
  });
});

/** The authorization request of the desktop client to the receiver `redirect`, with `drop` left out. */
function authUrl(redirect: string, drop?: string): string {
  const q: Record<string, string> = {
    client_id: googleDesktopClientId,
    redirect_uri: redirect,
    response_type: 'code',
    code_challenge: 'CHALLENGE',
    code_challenge_method: 'S256',
    state: 's',
  };
  if (drop !== undefined) delete q[drop];
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams(q).toString()}`;
}

describe('#161 the simulated Google', () => {
  it('makes its tokens from the random source', () => {
    const google = new FakeGoogle(
      () => Promise.resolve(200),
      () => 0.5,
    );
    expect(google.refreshToken).toBe('smoke-refresh-536870912');
  });

  it('answers the receiver with code and state, or with Google’s error', async () => {
    const got: string[] = [];
    const get = (url: string) => {
      got.push(url);
      return Promise.resolve(200);
    };
    const google = new FakeGoogle(get, () => 0.25);
    await google.consent(authUrl('http://127.0.0.1:5000/'));
    expect(google.problem).toBeNull();
    expect(got).toEqual(['http://127.0.0.1:5000/?code=smoke-code-268435456&state=s']);
    for (const missing of ['client_id', 'code_challenge_method', 'response_type']) {
      const g = new FakeGoogle(get);
      got.length = 0;
      await g.consent(authUrl('http://127.0.0.1:5000/', missing));
      expect(g.problem, missing).toBe('authorization request not as for the desktop client');
      expect(got, missing).toEqual(['http://127.0.0.1:5000/?error=invalid_request&state=s']);
    }
    const stateless = new FakeGoogle(get);
    got.length = 0;
    await stateless.consent(authUrl('http://127.0.0.1:5000/', 'state'));
    expect(got[0]).toMatch(/^http:\/\/127\.0\.0\.1:5000\/\?code=smoke-code-\d+&state=$/);
    got.length = 0;
    await new FakeGoogle(get).consent(authUrl('http://127.0.0.1:5000/', 'state').replace('client_id', 'client'));
    expect(got).toEqual(['http://127.0.0.1:5000/?error=invalid_request&state=']);
    const bad = new FakeGoogle(get);
    await bad.consent('https://accounts.google.com/o/oauth2/v2/auth?state=s');
    expect(bad.problem).toBe('redirect not to 127.0.0.1');
  });

  it('exchanges the code only with client, grant, code, redirect and PKCE verifier', async () => {
    const verifier = 'v'.repeat(43);
    const challenge = await pkceChallenge(verifier);
    const google = new FakeGoogle(
      () => Promise.resolve(200),
      () => 0.25,
    );
    await google.consent(authUrl('http://127.0.0.1:5000/').replace('CHALLENGE', challenge));
    const good = {
      client_id: googleDesktopClientId,
      grant_type: 'authorization_code',
      code: 'smoke-code-268435456',
      redirect_uri: 'http://127.0.0.1:5000/',
      code_verifier: verifier,
    };
    const token = (f: Record<string, string>) => google.send(HttpCall.form('POST', googleTokenUrl, f));
    const ok = await token(good);
    expect(ok.status).toBe(200);
    expect(ok.json).toEqual({
      access_token: FakeGoogle.firstAccess,
      expires_in: 3600,
      refresh_token: google.refreshToken,
      scope: googleScope,
    });
    const wrong: [string, Record<string, string>][] = [
      ['grant', { ...good, grant_type: 'password' }],
      ['code', { ...good, code: 'other' }],
      ['redirect', { ...good, redirect_uri: 'http://127.0.0.1:5001/' }],
      ['verifier', { ...good, code_verifier: 'w'.repeat(43) }],
    ];
    const noVerifier: Record<string, string> = { ...good };
    delete noVerifier['code_verifier'];
    wrong.push(['no verifier', noVerifier]);
    for (const [what, f] of wrong) {
      google.problem = null;
      const r = await token(f);
      expect(r.status, what).toBe(400);
      expect(r.json, what).toEqual({ error: 'invalid_grant' });
      expect(google.problem, what).toBe('code exchange without matching code, redirect or PKCE');
    }
    const client = await token({ ...good, client_id: 'x' });
    expect([client.status, client.json, google.problem]).toEqual([
      401,
      { error: 'invalid_client' },
      'token request with another client',
    ]);
    const renew = (refresh: string) =>
      token({ client_id: googleDesktopClientId, grant_type: 'refresh_token', refresh_token: refresh });
    expect((await renew(google.refreshToken)).json).toEqual({
      access_token: FakeGoogle.renewedAccess,
      expires_in: 3600,
    });
    const refused = await renew('other');
    expect([refused.status, refused.json]).toEqual([400, { error: 'invalid_grant' }]);
  });
});

/** A token store in memory whose steps can fail. */
class OddStore extends MemorySecretStore {
  reads = 0;
  constructor(readonly odd: { forgetAfterRead?: number; keepOnDelete?: boolean; throwOnRead?: boolean } = {}) {
    super();
  }
  override async read(key: string): Promise<string | null> {
    this.reads++;
    if (this.odd.throwOnRead === true) throw new Error('store locked');
    if (this.odd.forgetAfterRead !== undefined && this.reads > this.odd.forgetAfterRead) return null;
    return super.read(key);
  }
  override async delete(key: string): Promise<void> {
    if (this.odd.keepOnDelete !== true) await super.delete(key);
  }
}

describe('#161 smoke test of the Google sign-in names each failing step', () => {
  const run = (store: MemorySecretStore, google?: (get: (url: string) => Promise<number>) => FakeGoogle) => {
    const loopback = new FakeLoopback();
    const get = browserOf(loopback);
    return smokeGoogleSignIn(store, loopback, get, google === undefined ? {} : { google: google(get) });
  };

  it('the receiver shows «ok» in the browser', async () => {
    const loopback = new FakeLoopback();
    const pages: string[] = [];
    const get = async (url: string) => {
      const a = await loopback.hit(url);
      pages.push(a.html);
      return a.status;
    };
    expect(await smokeGoogleSignIn(new MemorySecretStore(), loopback, get)).toBeNull();
    expect(pages).toHaveLength(1);
    expect(pages[0]).toContain('<p>ok</p>');
  });

  it('a stored sign-in the next start does not find', async () => {
    expect(await run(new OddStore({ forgetAfterRead: 1 }))).toBe('stored sign-in not found');
  });

  it('a renewal with another access token', async () => {
    class OtherAccess extends FakeGoogle {
      override async send(call: HttpCall): Promise<HttpReply> {
        const body = new TextDecoder().decode(call.body ?? new Uint8Array());
        return body.includes('grant_type=refresh_token')
          ? HttpReply.json(200, { access_token: 'other', expires_in: 3600 })
          : super.send(call);
      }
    }
    expect(await run(new MemorySecretStore(), (get) => new OtherAccess(get))).toBe('renewal failed');
  });

  it('a token store that keeps the token after signing out', async () => {
    expect(await run(new OddStore({ keepOnDelete: true }))).toBe(
      'refresh token still in the token store after signing out',
    );
  });

  it('a sign-out that does not revoke', async () => {
    class NoRevoke extends FakeGoogle {
      override async send(call: HttpCall): Promise<HttpReply> {
        return call.url.href === googleRevokeUrl ? HttpReply.json(200, {}) : super.send(call);
      }
    }
    expect(await run(new MemorySecretStore(), (get) => new NoRevoke(get))).toBe('token not revoked');
  });

  it('an exception on the way', async () => {
    expect(await run(new OddStore({ throwOnRead: true }))).toBe('exception: Error: store locked');
  });
});
