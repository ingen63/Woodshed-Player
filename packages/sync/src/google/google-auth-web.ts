// #177 (M10): Google sign-in in the browser, as app/lib/sync/providers/google_auth_web.dart (#54/AK1, AK5): a full-page
// redirect with `response_type=token` (about 1 h, no refresh token, because Google wants the client secret for the code
// exchange of a web client). The token stays in IndexedDB of this origin (the injected SecretStore). Renewal is a
// redirect with `prompt=none`, never while something plays: the sync waits until playback ends (next sync or start).
// If the silent renewal is refused, the app asks to sign in again and redirects no more on its own.
import type { RandomSource } from '@woodshed/storage';
import { CloudOffline, CloudSignInRequired } from '../cloud-provider.ts';
import {
  GoogleAuth,
  googleAuthUrl,
  googleRevokeUrl,
  googleScope,
  googleWebClientId,
  grantsDrive,
  intOr,
  randomState,
  revokeTimeoutMs,
  tokenMarginMs,
  withQuery,
  withTimeout,
  type SecretStore,
  type SignInResult,
} from './google-auth.ts';
import { HttpCall, type HttpTransport } from './http-transport.ts';
import { isOAuthAnswer } from './oauth-return.ts';

export interface WebGoogleAuthOptions {
  readonly transport: HttpTransport;
  /** IndexedDB of this origin (database «woodshed-sync», object store «kv», as idb_secret_store.dart). */
  readonly store: SecretStore;
  /** The address Google sends the browser back to (the app's page, registered at Google; `redirectUriOf`). */
  readonly redirectUri: string;
  /** Leaves the page for `url` (`location.assign`). */
  readonly navigate: (url: string) => void;
  /** Something plays: no redirect now (AK5). */
  readonly playing: () => boolean;
  /** The fragment of the page address at start (without «#»): Google's answer after a redirect (`takeStartAnswer`). */
  readonly fragment?: string | undefined;
  readonly clientId?: string;
  /** Now in milliseconds since the epoch. */
  readonly now?: () => number;
  /** Source of the state (tests); secure by default. */
  readonly random?: RandomSource;
}

/** The sign-in this page started before it left for Google. */
interface Pending {
  readonly state?: unknown;
  readonly silent?: unknown;
}

export class WebGoogleAuth extends GoogleAuth {
  static readonly tokenKey = 'google.token';
  static readonly pendingKey = 'google.pending';
  static readonly signedInKey = 'google.signedIn';
  static readonly needsKey = 'google.needsSignIn';

  readonly transport: HttpTransport;
  readonly store: SecretStore;
  readonly redirectUri: string;
  readonly navigate: (url: string) => void;
  readonly playing: () => boolean;
  readonly fragment: string;
  readonly clientId: string;
  readonly #now: () => number;
  readonly random: RandomSource | undefined;

  /** The access token and when it lapses (milliseconds since the epoch). */
  #access: { readonly token: string; readonly expires: number } | null = null;
  #signedIn = false;
  #needsSignIn = false;

  constructor(o: WebGoogleAuthOptions) {
    super();
    this.transport = o.transport;
    this.store = o.store;
    this.redirectUri = o.redirectUri;
    this.navigate = o.navigate;
    this.playing = o.playing;
    this.fragment = o.fragment ?? '';
    this.clientId = o.clientId ?? googleWebClientId;
    this.#now = o.now ?? Date.now;
    this.random = o.random;
  }

  get signedIn(): boolean {
    return this.#signedIn;
  }

  get needsSignIn(): boolean {
    return this.#needsSignIn;
  }

  /** The fragment is an answer of Google (token or error). */
  static isAnswer(fragment: string): boolean {
    return isOAuthAnswer(fragment);
  }

  async load(): Promise<void> {
    this.#signedIn = (await this.store.read(WebGoogleAuth.signedInKey)) === 'true';
    this.#needsSignIn = (await this.store.read(WebGoogleAuth.needsKey)) === 'true';
    if (WebGoogleAuth.isAnswer(this.fragment)) await this.#takeAnswer(this.fragment);
    const t = await this.store.read(WebGoogleAuth.tokenKey);
    if (t !== null) await this.#readToken(t);
    this.notifyListeners();
  }

  /** The stored token; a damaged entry is dropped. */
  async #readToken(t: string): Promise<void> {
    try {
      const j = JSON.parse(t) as { accessToken?: unknown; expiresAt?: unknown };
      if (typeof j.accessToken !== 'string' || !Number.isInteger(j.expiresAt)) throw new TypeError(t);
      this.#access = { token: j.accessToken, expires: j.expiresAt as number };
    } catch {
      await this.store.delete(WebGoogleAuth.tokenKey);
    }
  }

  async #takeAnswer(fragment: string): Promise<void> {
    const p = new URLSearchParams(fragment);
    const pendingText = await this.store.read(WebGoogleAuth.pendingKey);
    await this.store.delete(WebGoogleAuth.pendingKey);
    let pending: Pending | null = null;
    try {
      pending = JSON.parse(pendingText ?? 'null') as Pending | null;
    } catch {
      // damaged: not ours
    }
    if (pending === null || pending.state !== p.get('state')) return; // not ours
    const silent = pending.silent === true;
    const access = p.get('access_token');
    if (p.get('error') !== null || access === null || !grantsDrive(p.get('scope'))) {
      if (silent) {
        // AK5: renewal refused (e.g. interaction_required): ask the user, no further redirects
        this.#needsSignIn = true;
        await this.store.write(WebGoogleAuth.needsKey, 'true');
      }
      return;
    }
    const seconds = intOr(p.get('expires_in'), 3600);
    const expires = this.#now() + seconds * 1000;
    await this.store.write(WebGoogleAuth.tokenKey, JSON.stringify({ accessToken: access, expiresAt: expires }));
    await this.store.write(WebGoogleAuth.signedInKey, 'true');
    await this.store.delete(WebGoogleAuth.needsKey);
    this.#signedIn = true;
    this.#needsSignIn = false;
  }

  async token(): Promise<string> {
    if (!this.#signedIn) throw new CloudSignInRequired('not signed in');
    const a = this.#access;
    if (a !== null && this.#now() + tokenMarginMs < a.expires) return a.token;
    if (this.#needsSignIn) throw new CloudSignInRequired('renewal refused');
    // AK5: the redirect would interrupt playback; the sync waits and tries again later
    if (this.playing()) throw new CloudOffline('renewal waits for playback');
    await this.#redirect(true);
    throw new CloudOffline('renewing the sign-in');
  }

  async #redirect(silent: boolean): Promise<void> {
    const state = randomState(this.random);
    await this.store.write(WebGoogleAuth.pendingKey, JSON.stringify({ state, silent, t: this.#now() }));
    this.navigate(
      withQuery(googleAuthUrl, {
        client_id: this.clientId,
        redirect_uri: this.redirectUri,
        response_type: 'token',
        scope: googleScope,
        state,
        include_granted_scopes: 'true',
        ...(silent ? { prompt: 'none' } : {}),
      }),
    );
  }

  rejected(): void {
    this.#access = null;
    void this.store.delete(WebGoogleAuth.tokenKey);
  }

  async signIn(): Promise<SignInResult> {
    await this.#redirect(false);
    return 'redirected';
  }

  async signOut(): Promise<void> {
    const access = this.#access?.token ?? null;
    this.#access = null;
    this.#signedIn = false;
    this.#needsSignIn = false;
    for (const k of [
      WebGoogleAuth.tokenKey,
      WebGoogleAuth.pendingKey,
      WebGoogleAuth.signedInKey,
      WebGoogleAuth.needsKey,
    ]) {
      await this.store.delete(k);
    }
    this.notifyListeners();
    if (access !== null) {
      try {
        // the revoke endpoint sends no CORS headers; an opaque answer is enough
        await withTimeout(
          this.transport.send(new HttpCall('POST', withQuery(googleRevokeUrl, { token: access }), { opaque: true })),
          revokeTimeoutMs,
        );
      } catch {
        // offline: the token lapses within the hour
      }
    }
  }
}

/** The app's page without file name, query and fragment (must be registered at Google exactly so). */
export function redirectUriOf(origin: string, path: string): string {
  const dir = path.endsWith('/') ? path : path.slice(0, path.lastIndexOf('/') + 1);
  return `${origin}${dir}`;
}
