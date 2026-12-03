// #177 (M10): HTTP for the cloud providers, as app/lib/sync/providers/http_transport.dart (#54, #58): the only place of
// the sync that talks to a server. One small interface; `FetchTransport` sends through an injected `fetch` (the one of
// the browser or of the WebView of Tauri), tests answer with simulated responses and never reach an account.
import { CloudOffline } from '../cloud-provider.ts';

const utf8 = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8');

/** One request. */
export class HttpCall {
  readonly method: string;
  readonly url: URL;
  readonly headers: Record<string, string>;
  readonly body: Uint8Array | null;
  /** The answer is not needed (e.g. revoking a token): in the browser it is sent without CORS and the reply has
   *  status 0. */
  readonly opaque: boolean;

  constructor(
    method: string,
    url: URL | string,
    options: { headers?: Record<string, string>; body?: Uint8Array | null; opaque?: boolean } = {},
  ) {
    this.method = method;
    this.url = new URL(url);
    this.headers = { ...options.headers };
    this.body = options.body ?? null;
    this.opaque = options.opaque ?? false;
  }

  /** A request with a form body (`application/x-www-form-urlencoded`). */
  static form(method: string, url: URL | string, fields: Record<string, string>): HttpCall {
    return new HttpCall(method, url, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: utf8.encode(new URLSearchParams(fields).toString()),
    });
  }

  /** A request with a JSON body. */
  static json(method: string, url: URL | string, json: unknown, headers: Record<string, string> = {}): HttpCall {
    return new HttpCall(method, url, {
      headers: { 'Content-Type': 'application/json; charset=UTF-8', ...headers },
      body: utf8.encode(JSON.stringify(json)),
    });
  }

  toString(): string {
    return `${this.method} ${this.url.href}`;
  }
}

/** One response; header names in lower case. */
export class HttpReply {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly body: Uint8Array;

  constructor(status: number, options: { headers?: Record<string, string>; body?: Uint8Array } = {}) {
    this.status = status;
    this.headers = Object.fromEntries(Object.entries(options.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    this.body = options.body ?? new Uint8Array(0);
  }

  /** A JSON response (for tests and simulated servers). */
  static json(status: number, json: unknown, headers: Record<string, string> = {}): HttpReply {
    return new HttpReply(status, {
      headers: { 'content-type': 'application/json', ...headers },
      body: utf8.encode(JSON.stringify(json)),
    });
  }

  get ok(): boolean {
    return this.status >= 200 && this.status < 300;
  }

  get text(): string {
    return utf8Decoder.decode(this.body);
  }

  /** The body as JSON object; empty if it is none. */
  get json(): Record<string, unknown> {
    try {
      const j: unknown = JSON.parse(this.text);
      if (typeof j === 'object' && j !== null && !Array.isArray(j)) return j as Record<string, unknown>;
    } catch {
      // not JSON
    }
    return {};
  }
}

/** Sends requests. A missing connection (no network, host not reachable, timeout, connection cut off) throws
 *  `CloudOffline`; every answer of the server, errors included, comes back as `HttpReply`. */
export interface HttpTransport {
  send(call: HttpCall): Promise<HttpReply>;
  /** Ends every request still running and refuses new ones (sign-out, #54/AK11). */
  close(): void;
}

/** The `fetch` of the platform (browser, WebView, Node). */
export type FetchFunction = (input: string, init: RequestInit) => Promise<Response>;

export interface FetchTransportOptions {
  /** Default: the global `fetch`. */
  readonly fetch?: FetchFunction;
  /** Longest wait for a response in milliseconds (desktop: 60 s as in http_transport_io.dart); none if absent. */
  readonly timeoutMs?: number;
}

/** HTTP through `fetch`, as http_transport_web.dart (and in place of http_transport_io.dart). Connection problems
 *  (fetch throws) become CloudOffline. */
export class FetchTransport implements HttpTransport {
  readonly #fetch: FetchFunction;
  readonly #timeoutMs: number | undefined;
  #closed = false;
  #abort = new AbortController();

  constructor(options: FetchTransportOptions = {}) {
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init));
    this.#timeoutMs = options.timeoutMs;
  }

  async send(call: HttpCall): Promise<HttpReply> {
    if (this.#closed) throw new CloudOffline('signed out');
    const signals = [this.#abort.signal];
    if (this.#timeoutMs !== undefined) signals.push(AbortSignal.timeout(this.#timeoutMs));
    try {
      const res = await this.#fetch(call.url.href, {
        method: call.method,
        headers: call.headers,
        ...(call.body === null ? {} : { body: call.body as Uint8Array<ArrayBuffer> }),
        mode: call.opaque ? 'no-cors' : 'cors',
        redirect: 'follow',
        signal: AbortSignal.any(signals),
      });
      const body = new Uint8Array(await res.arrayBuffer());
      const headers: Record<string, string> = {};
      res.headers.forEach((value, name) => (headers[name] = value));
      return new HttpReply(res.status, { headers, body });
    } catch (e) {
      throw new CloudOffline(String(e));
    }
  }

  close(): void {
    this.#closed = true;
    this.#abort.abort();
    this.#abort = new AbortController();
  }
}
