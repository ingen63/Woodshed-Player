// #177 (M10): sign-in at Google for the Drive sync, as app/lib/sync/providers/google_auth.dart (#54/AK1, AK5). Only
// the right `drive.file` is asked for: the app sees only the files it created itself. macOS: OAuth with PKCE in the
// sign-in window of the system, answer through a custom URL scheme; other desktops: system browser and a receiver on
// 127.0.0.1 (google-auth-desktop.ts). Browser: redirect with `response_type=token` (Google wants the client secret for
// the code exchange of a web client), token in IndexedDB, renewed by a redirect with `prompt=none`
// (google-auth-web.ts). The platform parts (token store, sign-in window, receiver, page) are injected ports.
import { ChangeNotifier, parseDartInt, type RandomSource } from '@woodshed/storage';

export const googleScope = 'https://www.googleapis.com/auth/drive.file';
export const googleAuthUrl = 'https://accounts.google.com/o/oauth2/v2/auth';
export const googleTokenUrl = 'https://oauth2.googleapis.com/token';
export const googleRevokeUrl = 'https://oauth2.googleapis.com/revoke';

/** OAuth clients of the Google Cloud project (public IDs, no secret). */
export const googleWebClientId = '1006497985345-me94u7thnv7bupkmcq7370q2v4qu3v4c.apps.googleusercontent.com';
export const googleDesktopClientId = '1006497985345-53qpph7kj3k35ataaj4tqav631o3eih9.apps.googleusercontent.com';

/** The client of type «iOS» for the macOS app (bundle ID ch.woodshed-player-app.desktop), without a secret. Its
 *  sign-in runs in the sign-in window of the system and comes back through the reversed client ID as URL scheme
 *  (`googleRedirectScheme`). */
export const googleMacClientId = '1006497985345-91ndhendoi8ighd516f33g1veprm6el7.apps.googleusercontent.com';

/** The URL scheme Google redirects to for a client of type «iOS»: the client ID reversed,
 *  `com.googleusercontent.apps.<id>`. */
export function googleRedirectScheme(clientId: string): string {
  const suffix = '.apps.googleusercontent.com';
  const id = clientId.endsWith(suffix) ? clientId.slice(0, -suffix.length) : clientId;
  return `com.googleusercontent.apps.${id}`;
}

/** Google may want the «secret» of the desktop client in the code exchange although an installed app cannot keep it
 *  secret. It is not in the repository; a build passes it as option `clientSecret` of DesktopGoogleAuth (Flutter:
 *  `--dart-define=WP_GOOGLE_DESKTOP_SECRET=…`). Empty: none is sent. */
export const googleDesktopSecret = '';

/** A token is treated as expired a minute early, so no request starts with a token about to lapse. */
export const tokenMarginMs = 60_000;

/** How long a revoke at sign-out may take before it is given up. */
export const revokeTimeoutMs = 10_000;

/** Where the sign-in of a cloud provider is kept (app/lib/sync/secret_store.dart): the keychain on the desktop,
 *  IndexedDB in the browser. Never in library.json or device.json, so the tokens never go into the sync. The same
 *  shape as `SecretStore` of @woodshed/platform. */
export interface SecretStore {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  /** Removes the entry if there is one. */
  delete(key: string): Promise<void>;
}

/** The sign-in window of the system (app/lib/sync/system_sign_in.dart): on macOS ASWebAuthenticationSession. The
 *  answer of the provider comes back through a custom URL scheme, never through http://127.0.0.1: Safari with
 *  «HTTPS-Only» refuses that. */
export interface SystemSignIn {
  /** Opens `url` in the sign-in window and waits for the redirect to `callbackScheme`. The full redirect URL, or
   *  null if the user closed the window. */
  authenticate(url: string, callbackScheme: string): Promise<string | null>;
  /** Closes a sign-in window that is still open. */
  cancel(): Promise<void>;
}

export type SignInResult =
  | 'signedIn'
  /** The browser left for Google; the app comes back signed in (web). */
  | 'redirected'
  /** Cancelled, refused or no answer in time. */
  | 'failed';

export abstract class GoogleAuth extends ChangeNotifier {
  /** Reads what is stored (keychain, IndexedDB); in the browser it also takes the answer of a redirect. */
  abstract load(): Promise<void>;

  /** Signed in: a token or refresh token is stored. */
  abstract get signedIn(): boolean;

  /** The silent renewal failed (#54/AK5): the user must sign in again. */
  abstract get needsSignIn(): boolean;

  /** A valid access token; renews it if needed. Throws `CloudSignInRequired` if there is no sign-in, `CloudOffline`
   *  without connection or while the renewal has to wait. */
  abstract token(): Promise<string>;

  /** Google refused the token (401): it is dropped, the next `token` renews it. */
  abstract rejected(): void;

  /** Interactive sign-in. `doneText` is shown in the browser at the end (desktop). */
  abstract signIn(doneText?: string): Promise<SignInResult>;

  /** Stops a sign-in waiting for the browser. */
  cancelSignIn(): void {}

  /** Revokes the tokens at Google (if reachable) and removes them here (#54/AK11). */
  abstract signOut(): Promise<void>;
}

/** Random numbers of the platform (Web Crypto, in Node as in the browser). */
export const secureRandom: RandomSource = {
  nextInt: (max) => (crypto.getRandomValues(new Uint32Array(1))[0] as number) % max,
};

const unreserved = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';

/** PKCE (RFC 7636): a random verifier of 64 unreserved characters. */
export function pkceVerifier(random: RandomSource = secureRandom): string {
  return Array.from({ length: 64 }, () => unreserved[random.nextInt(unreserved.length)]).join('');
}

/** The S256 challenge of `verifier`: base64url of its SHA-256, without padding. */
export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  return btoa(String.fromCharCode(...digest))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

/** Random state against forged redirects. */
export function randomState(random: RandomSource = secureRandom): string {
  return Array.from({ length: 16 }, () => random.nextInt(256).toString(16).padStart(2, '0')).join('');
}

/** Whether the granted `scope` (space separated) contains `drive.file`. */
export function grantsDrive(scope: string | null | undefined): boolean {
  return scope == null || scope.split(' ').includes(googleScope);
}

/** `int.tryParse('$v') ?? fallback` of Dart: a whole number written in `v`, otherwise `fallback`. */
export function intOr(v: unknown, fallback: number): number {
  try {
    return parseDartInt(String(v));
  } catch {
    return fallback;
  }
}

/** A URL with query parameters (Dart's `Uri.replace(queryParameters: …)`). */
export function withQuery(base: string, params: Record<string, string>): string {
  const u = new URL(base);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.href;
}

/** `promise`, or a rejection after `ms` (Dart's `Future.timeout`). */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}
