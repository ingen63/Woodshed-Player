// #177 (M10): the answer of a sign-in by redirect, as app/lib/sync/oauth_return.dart and oauth_return_web.dart (#131).
// It comes back in the fragment of the page address; the start of the app takes it before anything replaces the
// address and hands it on to the Google module (WebGoogleAuth, `fragment`). The page itself is an injected port.

/** The fragment (without «#») is an answer of the provider (token or error). */
export function isOAuthAnswer(fragment: string): boolean {
  return /(^|&)(state|error|access_token)=/.test(fragment);
}

/** Takes the provider's answer out of `hash` (the page address's fragment, with or without «#»): returns it without
 *  «#» and calls `removeFromAddress`, so no token stays in the address or the history; '' if `hash` is no answer (the
 *  address stays as it is). */
export function takeOAuthAnswer(hash: string, removeFromAddress: () => void): string {
  const fragment = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!isOAuthAnswer(fragment)) return '';
  removeFromAddress();
  return fragment;
}

/** The address of the page (in the browser `window.location` and `window.history`). */
export interface PageAddress {
  /** The fragment with «#», '' if there is none (`location.hash`). */
  readonly hash: string;
  /** `location.pathname`. */
  readonly pathname: string;
  /** The query with «?», '' if there is none (`location.search`). */
  readonly search: string;
  /** Replaces the entry in the history with `url` without loading it (`history.replaceState(null, '', url)`). */
  replaceAddress(url: string): void;
}

/** Called at start, before anything else reads the address: the answer in the fragment (without «#»), '' if there is
 *  none. The entry in the history is replaced, so the token is neither in the address nor in the history. */
export function takeStartAnswer(page: PageAddress): string {
  return takeOAuthAnswer(page.hash, () => page.replaceAddress(`${page.pathname}${page.search}`));
}
