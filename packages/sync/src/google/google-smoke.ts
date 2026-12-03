// #161 (#179): smoke test of the Google sign-in in the built desktop app (WP_SMOKE=google, tools/smoke_app.sh), as
// app/lib/sync/providers/google_smoke.dart, for Windows and Linux in CI, where no real Google account can sign in. The
// real DesktopGoogleAuth, the real receiver on 127.0.0.1 and the real token store of the system (Credential Manager,
// Secret Service) run against a simulated Google: the «browser» after the consent calls the app's receiver with code
// and state, as Google's redirect does, and the token and revoke endpoints answer in the app itself (no network at
// all). The flow: sign in, the token is in the store, a second start finds it and renews the access token, sign out,
// the token is gone and revoked. The entry is under its own key (`smokeKeyPrefix`), so a sign-in of the user is never
// touched.
import { googleDesktopClientId, googleRevokeUrl, googleScope, googleTokenUrl, pkceChallenge } from './google-auth.ts';
import type { SecretStore } from './google-auth.ts';
import { DesktopGoogleAuth, type LoopbackReceiver } from './google-auth-desktop.ts';
import { type HttpCall, HttpReply, type HttpTransport } from './http-transport.ts';

/** The smoke test keeps its token under this prefix, never under the key of a real sign-in. */
export const smokeKeyPrefix = 'smoke.';

/** Every key of `inner` with `prefix` in front. */
export class PrefixedSecretStore implements SecretStore {
  constructor(
    readonly inner: SecretStore,
    readonly prefix: string,
  ) {}

  read(key: string): Promise<string | null> {
    return this.inner.read(`${this.prefix}${key}`);
  }

  write(key: string, value: string): Promise<void> {
    return this.inner.write(`${this.prefix}${key}`, value);
  }

  delete(key: string): Promise<void> {
    return this.inner.delete(`${this.prefix}${key}`);
  }
}

/** Sends a GET to a URL on 127.0.0.1 as the browser does after the consent; resolves with the status of the answer. */
export type LoopbackGet = (url: string) => Promise<number>;

/** Google's authorization page and token endpoint, simulated. */
export class FakeGoogle implements HttpTransport {
  static readonly firstAccess = 'smoke-access-1';
  static readonly renewedAccess = 'smoke-access-2';

  readonly refreshToken: string;
  readonly #code: string;
  readonly #get: LoopbackGet;
  #challenge: string | null = null;
  #redirect: string | null = null;
  /** The token revoked on sign-out. */
  revoked: string | null = null;
  /** Why the simulated Google refused, for the report. */
  problem: string | null = null;

  constructor(get: LoopbackGet, random: () => number = Math.random) {
    this.#get = get;
    const n = (): number => Math.floor(random() * 2 ** 30);
    this.refreshToken = `smoke-refresh-${String(n())}`;
    this.#code = `smoke-code-${String(n())}`;
  }

  /** The browser after the consent: checks the authorization request and calls the app's receiver with code and state,
   *  as Google's redirect does; a request not as for the desktop client gets Google's error answer instead, so the
   *  sign-in ends at once. */
  async consent(url: string): Promise<void> {
    const q = new URL(url).searchParams;
    let redirect: URL;
    try {
      // Stryker disable next-line StringLiteral: no other text is a URL either; every one ends in the same refusal
      redirect = new URL(q.get('redirect_uri') ?? '');
    } catch {
      this.problem = 'redirect not to 127.0.0.1';
      return;
    }
    if (redirect.hostname !== '127.0.0.1') {
      this.problem = 'redirect not to 127.0.0.1';
      return;
    }
    const ok =
      q.get('client_id') === googleDesktopClientId &&
      q.get('code_challenge_method') === 'S256' &&
      q.get('response_type') === 'code';
    if (ok) {
      this.#challenge = q.get('code_challenge');
      this.#redirect = redirect.href;
    } else {
      this.problem = 'authorization request not as for the desktop client';
    }
    const back = new URL(redirect.href);
    back.search = new URLSearchParams(
      ok
        ? { code: this.#code, state: q.get('state') ?? '' }
        : { error: 'invalid_request', state: q.get('state') ?? '' },
    ).toString();
    const status = await this.#get(back.href);
    if (status !== 200) this.problem ??= `receiver answered ${String(status)}`;
  }

  async send(call: HttpCall): Promise<HttpReply> {
    const f = Object.fromEntries(new URLSearchParams(new TextDecoder().decode(call.body ?? new Uint8Array())));
    if (call.url.href === googleTokenUrl) return this.#token(f);
    if (call.url.href === googleRevokeUrl) {
      this.revoked = f['token'] ?? null;
      return HttpReply.json(200, {});
    }
    throw new Error(`smoke test: no call to ${call.url.href}`);
  }

  close(): void {}

  async #token(f: Record<string, string>): Promise<HttpReply> {
    if (f['client_id'] !== googleDesktopClientId) {
      this.problem = 'token request with another client';
      return HttpReply.json(401, { error: 'invalid_client' });
    }
    if (f['grant_type'] === 'refresh_token') {
      return f['refresh_token'] === this.refreshToken
        ? HttpReply.json(200, { access_token: FakeGoogle.renewedAccess, expires_in: 3600 })
        : HttpReply.json(400, { error: 'invalid_grant' });
    }
    const verifier = f['code_verifier'];
    if (
      f['grant_type'] !== 'authorization_code' ||
      f['code'] !== this.#code ||
      f['redirect_uri'] !== this.#redirect ||
      // Stryker disable next-line ConditionalExpression: without a verifier the challenge of «undefined» does not match either
      verifier === undefined ||
      (await pkceChallenge(verifier)) !== this.#challenge
    ) {
      this.problem = 'code exchange without matching code, redirect or PKCE';
      return HttpReply.json(400, { error: 'invalid_grant' });
    }
    return HttpReply.json(200, {
      access_token: FakeGoogle.firstAccess,
      expires_in: 3600,
      refresh_token: this.refreshToken,
      scope: googleScope,
    });
  }
}

/** Runs the flow against `secrets` (the token store of the system) with the receiver `loopback` on 127.0.0.1; `get`
 *  is the «browser». Null when every step worked, otherwise the step that failed. */
export async function smokeGoogleSignIn(
  secrets: SecretStore,
  loopback: LoopbackReceiver,
  get: LoopbackGet,
  o: { google?: FakeGoogle; waitForBrowserMs?: number } = {},
): Promise<string | null> {
  const store = new PrefixedSecretStore(secrets, smokeKeyPrefix);
  const google = o.google ?? new FakeGoogle(get);
  try {
    const auth = new DesktopGoogleAuth({
      transport: google,
      secrets: store,
      loopback,
      openBrowser: (url) => google.consent(url),
      waitForBrowserMs: o.waitForBrowserMs ?? 30_000,
    });
    if ((await auth.signIn('ok')) !== 'signedIn') {
      return `sign-in failed${google.problem === null ? '' : `: ${google.problem}`}`;
    }
    const stored = await store.read(DesktopGoogleAuth.refreshKey);
    if (stored !== google.refreshToken) return 'refresh token not in the token store';
    // the next start of the app: the sign-in comes from the token store, the access token is renewed
    const again = new DesktopGoogleAuth({ transport: google, secrets: store, openBrowser: async () => {} });
    await again.load();
    if (!again.signedIn) return 'stored sign-in not found';
    if ((await again.token()) !== FakeGoogle.renewedAccess) return 'renewal failed';
    await again.signOut();
    if ((await store.read(DesktopGoogleAuth.refreshKey)) !== null) {
      return 'refresh token still in the token store after signing out';
    }
    if (google.revoked !== stored) return 'token not revoked';
    return null;
  } catch (e) {
    return `exception: ${String(e)}`;
  }
}
