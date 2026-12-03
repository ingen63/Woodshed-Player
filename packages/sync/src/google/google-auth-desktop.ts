// #177 (M10): Google sign-in on the desktop, as app/lib/sync/providers/google_auth_desktop.dart (#54/AK1, AK5, #161):
// OAuth with PKCE. On macOS in the sign-in window of the system (SystemSignIn), the answer comes through the reversed
// client ID as URL scheme. Elsewhere (Windows, Linux) in the system browser, a receiver on 127.0.0.1 with a free port
// takes the answer (LoopbackReceiver, implemented natively). The refresh token goes into the token store of the system
// and lasts until the user signs out. Access tokens (about 1 h) stay in memory and are renewed silently.
import type { RandomSource } from '@woodshed/storage';
import { CloudError, CloudOffline, CloudSignInRequired } from '../cloud-provider.ts';
import {
  GoogleAuth,
  googleAuthUrl,
  googleDesktopClientId,
  googleDesktopSecret,
  googleRedirectScheme,
  googleRevokeUrl,
  googleScope,
  googleTokenUrl,
  grantsDrive,
  pkceChallenge,
  pkceVerifier,
  randomState,
  revokeTimeoutMs,
  tokenMarginMs,
  withQuery,
  withTimeout,
  type SecretStore,
  type SignInResult,
  type SystemSignIn,
} from './google-auth.ts';
import { HttpCall, type HttpTransport } from './http-transport.ts';

/** One request the browser sent to the receiver on 127.0.0.1. */
export interface LoopbackRequest {
  /** The request target: path and query (`/?state=…&code=…`). */
  readonly target: string;
  /** Answers the request with `status` and an HTML page (`text/html; charset=utf-8`) and ends it. */
  respond(status: number, html: string): Promise<void>;
}

/** A receiver listening on 127.0.0.1. */
export interface LoopbackServer {
  /** The port it listens on (chosen freely by the system). */
  readonly port: number;
  /** The next request; null once the receiver is closed. */
  next(): Promise<LoopbackRequest | null>;
  /** Stops listening and drops open connections (also one a browser keeps alive); `next` then gives null. */
  close(): Promise<void>;
}

/** What dart:io's `HttpServer.bind(InternetAddress.loopbackIPv4, 0)` does: listen on a free port of 127.0.0.1. Throws
 *  if no port can be opened. */
export interface LoopbackReceiver {
  start(): Promise<LoopbackServer>;
}

export interface DesktopGoogleAuthOptions {
  readonly transport: HttpTransport;
  readonly secrets: SecretStore;
  /** Opens the sign-in page in the system browser. */
  readonly openBrowser: (url: string) => Promise<void>;
  /** The receiver on 127.0.0.1 for the answer in the system browser (Windows, Linux). */
  readonly loopback?: LoopbackReceiver | undefined;
  /** The sign-in window of the system (macOS). If set, the sign-in runs there and `openBrowser` and the receiver on
   *  127.0.0.1 are not used; Safari with «HTTPS-Only» refuses an http:// redirect. */
  readonly systemSignIn?: SystemSignIn | undefined;
  readonly clientId?: string;
  readonly clientSecret?: string | undefined;
  /** How long the sign-in waits for the browser, in milliseconds. */
  readonly waitForBrowserMs?: number;
  /** Now in milliseconds since the epoch. */
  readonly now?: () => number;
  /** Source of PKCE verifier and state (tests); secure by default. */
  readonly random?: RandomSource;
}

/** The answer the sign-in waits for; only the first delivery counts. */
interface Waiting {
  readonly promise: Promise<URL | null>;
  readonly deliver: (url: URL | null) => void;
}

function waitingAnswer(): Waiting {
  let deliver: (url: URL | null) => void = () => {};
  const promise = new Promise<URL | null>((resolve) => (deliver = resolve));
  return { promise, deliver };
}

const htmlEscapes: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '/': '&#47;',
};

/** Dart's `HtmlEscape()`: `& < > " ' /` as entities. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"'/]/g, (c) => htmlEscapes[c] as string);
}

/** The page the browser shows after the answer reached the receiver. */
export function donePage(text: string): string {
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8">' +
    '<title>Woodshed Player</title></head>' +
    '<body style="font-family:sans-serif;margin:3em">' +
    `<p>${escapeHtml(text)}</p></body></html>`
  );
}

export class DesktopGoogleAuth extends GoogleAuth {
  static readonly refreshKey = 'google.refreshToken';

  readonly transport: HttpTransport;
  readonly secrets: SecretStore;
  readonly openBrowser: (url: string) => Promise<void>;
  readonly loopback: LoopbackReceiver | undefined;
  readonly systemSignIn: SystemSignIn | undefined;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly waitForBrowserMs: number;
  readonly #now: () => number;
  readonly random: RandomSource | undefined;

  #refresh: string | null = null;
  /** The access token and when it lapses (milliseconds since the epoch). */
  #access: { readonly token: string; readonly expires: number } | null = null;
  #needsSignIn = false;
  #renewing: Promise<string> | null = null;
  #waiting: Waiting | null = null;

  constructor(o: DesktopGoogleAuthOptions) {
    super();
    this.transport = o.transport;
    this.secrets = o.secrets;
    this.openBrowser = o.openBrowser;
    this.loopback = o.loopback;
    this.systemSignIn = o.systemSignIn;
    this.clientId = o.clientId ?? googleDesktopClientId;
    this.clientSecret = o.clientSecret ?? googleDesktopSecret;
    this.waitForBrowserMs = o.waitForBrowserMs ?? 5 * 60_000;
    this.#now = o.now ?? Date.now;
    this.random = o.random;
  }

  /** The secret sent to Google: none with the sign-in window, the client of type «iOS» has none. */
  get #secret(): Record<string, string> {
    const secret = this.systemSignIn === undefined ? this.clientSecret : '';
    return secret === '' ? {} : { client_secret: secret };
  }

  get signedIn(): boolean {
    return this.#refresh !== null;
  }

  get needsSignIn(): boolean {
    return this.#needsSignIn;
  }

  async load(): Promise<void> {
    try {
      this.#refresh = await this.secrets.read(DesktopGoogleAuth.refreshKey);
    } catch {
      // The keychain refused: its password prompt was cancelled or denied (an ad-hoc signed build is a new app to the
      // keychain). The stored sign-in is lost for this run; the user signs in again (hint, never during playback).
      this.#refresh = null;
      this.#needsSignIn = true;
    }
    this.notifyListeners();
  }

  token(): Promise<string> {
    const a = this.#access;
    if (a !== null && this.#now() + tokenMarginMs < a.expires) return Promise.resolve(a.token);
    return (this.#renewing ??= this.#renew().finally(() => (this.#renewing = null)));
  }

  async #renew(): Promise<string> {
    const refresh = this.#refresh;
    if (refresh === null) throw new CloudSignInRequired('not signed in');
    const reply = await this.transport.send(
      HttpCall.form('POST', googleTokenUrl, {
        client_id: this.clientId,
        ...this.#secret,
        grant_type: 'refresh_token',
        refresh_token: refresh,
      }),
    );
    if (reply.status === 400 || reply.status === 401) {
      // invalid_grant: revoked, expired or the password changed. The user must sign in again (AK5).
      await this.#forget();
      this.#needsSignIn = true;
      this.notifyListeners();
      throw new CloudSignInRequired(`refresh refused: ${String(reply.json['error'])}`);
    }
    if (!reply.ok) throw new CloudError(`token renewal: ${reply.status}`);
    return this.#take(reply.json);
  }

  #take(j: Record<string, unknown>): string {
    const access = j['access_token'];
    if (typeof access !== 'string' || access === '') {
      throw new CloudError('token response without access token');
    }
    const seconds = Number.isInteger(j['expires_in']) ? (j['expires_in'] as number) : 3600;
    this.#access = { token: access, expires: this.#now() + seconds * 1000 };
    return access;
  }

  rejected(): void {
    this.#access = null;
  }

  async signIn(doneText = ''): Promise<SignInResult> {
    this.cancelSignIn();
    const verifier = pkceVerifier(this.random);
    const state = randomState(this.random);
    const system = this.systemSignIn;
    const scheme = googleRedirectScheme(this.clientId);
    const waiting = waitingAnswer();
    let server: LoopbackServer | null = null;
    let redirect: string;
    if (system !== undefined) {
      // macOS: the sign-in window of the system, the answer comes through the custom scheme (AK1)
      redirect = `${scheme}:/oauthredirect`;
    } else {
      try {
        server = await (this.loopback as LoopbackReceiver).start();
      } catch {
        // no receiver on this platform, or no free port
        return 'failed';
      }
      redirect = `http://127.0.0.1:${server.port}/`;
      void DesktopGoogleAuth.#serve(server, state, doneText, waiting);
    }
    this.#waiting = waiting;
    let windowOpen = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const url = withQuery(googleAuthUrl, {
        client_id: this.clientId,
        redirect_uri: redirect,
        response_type: 'code',
        scope: googleScope,
        code_challenge: await pkceChallenge(verifier),
        code_challenge_method: 'S256',
        state,
        access_type: 'offline',
        prompt: 'consent',
      });
      if (system !== undefined) {
        // a closed window, a foreign answer or a failure of the window: no sign-in
        windowOpen = true;
        void DesktopGoogleAuth.#windowAnswer(system, url, scheme, state).then((uri) => {
          windowOpen = false;
          waiting.deliver(uri);
        });
      } else {
        await this.openBrowser(url);
      }
      const answer = await Promise.race([
        waiting.promise,
        new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), this.waitForBrowserMs))),
      ]);
      if (answer === null) return 'failed';
      const code = answer.searchParams.get('code');
      if (code === null) return 'failed';
      const reply = await this.transport.send(
        HttpCall.form('POST', googleTokenUrl, {
          client_id: this.clientId,
          ...this.#secret,
          code,
          code_verifier: verifier,
          grant_type: 'authorization_code',
          redirect_uri: redirect,
        }),
      );
      const j = reply.json;
      const refresh = j['refresh_token'];
      if (!reply.ok || typeof refresh !== 'string' || !grantsDrive(j['scope'] as string | undefined)) {
        return 'failed';
      }
      this.#take(j);
      try {
        await this.secrets.write(DesktopGoogleAuth.refreshKey, refresh);
      } catch {
        // #161: the token store refused (keyring locked or no Secret Service on Linux): not signed in
        this.#access = null;
        return 'failed';
      }
      this.#refresh = refresh;
      this.#needsSignIn = false;
      this.notifyListeners();
      return 'signedIn';
    } catch (e) {
      if (e instanceof CloudOffline || e instanceof CloudError) return 'failed';
      throw e;
    } finally {
      clearTimeout(timer);
      await server?.close();
      // a failure of closing the window changes nothing
      if (windowOpen) await (system as SystemSignIn).cancel().catch(() => {});
    }
  }

  /** The redirect of the sign-in window if it carries our state; null if the window was closed or failed. */
  static async #windowAnswer(system: SystemSignIn, url: string, scheme: string, state: string): Promise<URL | null> {
    try {
      // null (the window was closed) is no URL either
      const uri = new URL((await system.authenticate(url, scheme)) as string);
      return uri.searchParams.get('state') === state ? uri : null;
    } catch {
      return null;
    }
  }

  /** Answers every request to the receiver: the one with our state gets the page and is the answer, any other 404. */
  static async #serve(server: LoopbackServer, state: string, doneText: string, waiting: Waiting): Promise<void> {
    try {
      for (let req = await server.next(); req !== null; req = await server.next()) {
        const uri = new URL(req.target, 'http://127.0.0.1');
        const mine = uri.searchParams.get('state') === state;
        await req.respond(mine ? 200 : 404, mine ? donePage(doneText) : '');
        if (mine) waiting.deliver(uri);
      }
    } catch {
      // a broken connection of the browser: the sign-in waits on or times out
    }
  }

  override cancelSignIn(): void {
    this.#waiting?.deliver(null);
  }

  async signOut(): Promise<void> {
    this.cancelSignIn();
    const refresh = this.#refresh;
    await this.#forget();
    this.#needsSignIn = false;
    this.notifyListeners();
    if (refresh !== null) {
      try {
        await withTimeout(
          this.transport.send(HttpCall.form('POST', googleRevokeUrl, { token: refresh })),
          revokeTimeoutMs,
        );
      } catch {
        // offline: the token stays valid at Google until the user removes the app in the account
      }
    }
  }

  async #forget(): Promise<void> {
    this.#refresh = null;
    this.#access = null;
    try {
      await this.secrets.delete(DesktopGoogleAuth.refreshKey);
    } catch {
      // nothing stored, or the store refused
    }
  }
}
