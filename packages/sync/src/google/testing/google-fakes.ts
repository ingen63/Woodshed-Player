// #54/AK13 (#177, M10): a simulated Google Drive and Google token endpoint for tests, as app/test/google_fakes.dart. It
// answers the requests the app sends (files.list with the queries of the provider, folder creation, multipart, media
// and resumable uploads, alt=media, delete, about, token, revoke) like Google does, in memory. Never a real account.
// Also the ports of the platform in memory: token store, sign-in window and the receiver on 127.0.0.1.
import { CloudOffline } from '../../cloud-provider.ts';
import { GoogleAuth, googleScope, type SecretStore, type SignInResult, type SystemSignIn } from '../google-auth.ts';
import type { LoopbackReceiver, LoopbackRequest, LoopbackServer } from '../google-auth-desktop.ts';
import { HttpReply, type HttpCall, type HttpTransport } from '../http-transport.ts';

export const folderType = 'application/vnd.google-apps.folder';

const utf8 = new TextEncoder();
const utf8Decoder = new TextDecoder();

export class DriveFile {
  bytes: Uint8Array = new Uint8Array(0);
  version = 1;

  constructor(
    readonly id: string,
    public name: string,
    readonly parent: string,
    readonly created: number,
    readonly folder = false,
  ) {}
}

export class UploadSession {
  readonly received: number[] = [];

  constructor(
    readonly target: string | null, // file ID for an update, null for a new file
    readonly name: string | null,
    readonly parent: string | null,
    readonly total: number,
  ) {}
}

/** The form fields of a request body. */
export function formOf(body: Uint8Array | null): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(utf8Decoder.decode(body ?? new Uint8Array(0))));
}

/** One Drive account, shared by all devices of a test. */
export class FakeDrive {
  readonly files = new Map<string, DriveFile>();
  readonly sessions = new Map<string, UploadSession>();
  #next = 0;
  #clock = 0;

  /** Access tokens Google accepts. */
  readonly valid = new Set<string>(['token-1']);

  /** Refresh token → access token handed out on refresh; missing: refused. */
  readonly refresh = new Map<string, string>();
  issued = 1;

  /** Every request. */
  readonly calls: HttpCall[] = [];

  /** Throws CloudOffline instead of answering the call for which this returns true. */
  cut: ((c: HttpCall) => boolean) | null = null;

  /** Answers instead of Drive where it returns a reply (server errors in tests). */
  respond: ((c: HttpCall) => HttpReply | null) | null = null;

  /** A session keeps at most this many bytes of a block (simulates a partly received block). */
  keepAtMost: number | null = null;

  limit = 15000000000;

  /** The form of the last code exchange. */
  lastExchange: Record<string, string> | null = null;
  grantedScope = googleScope;

  /** Sessions whose upload is complete. */
  readonly finished = new Map<string, DriveFile>();

  #id(): string {
    return `id${++this.#next}`;
  }

  /** Path of a file from the folder below the root (`WoodshedPlayer/devices/a.json`). */
  pathOf(f: DriveFile): string {
    const parts = [f.name];
    let p = this.files.get(f.parent);
    while (p !== undefined) {
      parts.unshift(p.name);
      p = this.files.get(p.parent);
    }
    return parts.join('/');
  }

  /** Paths of every file (not folder), e.g. `WoodshedPlayer/format.json`. */
  get paths(): Set<string> {
    return new Set([...this.files.values()].filter((f) => !f.folder).map((f) => this.pathOf(f)));
  }

  get roots(): DriveFile[] {
    return [...this.files.values()].filter((f) => f.folder && f.parent === 'root' && f.name === 'WoodshedPlayer');
  }

  named(name: string): DriveFile[] {
    return [...this.files.values()].filter((f) => f.name === name);
  }

  addFolder(name: string, parent: string): DriveFile {
    const f = new DriveFile(this.#id(), name, parent, ++this.#clock, true);
    this.files.set(f.id, f);
    return f;
  }

  addFile(name: string, parent: string, bytes: Uint8Array | number[]): DriveFile {
    const f = new DriveFile(this.#id(), name, parent, ++this.#clock);
    f.bytes = Uint8Array.from(bytes);
    this.files.set(f.id, f);
    return f;
  }

  /** A transport for one device. */
  transport(): DriveTransport {
    return new DriveTransport(this);
  }

  answer(c: HttpCall): HttpReply {
    this.calls.push(c);
    if (this.cut?.(c) === true) throw new CloudOffline('cut');
    const r = this.respond?.(c) ?? null;
    if (r !== null) return r;
    const u = c.url;
    if (u.host === 'oauth2.googleapis.com') return this.#oauth(c);
    const auth = c.headers['Authorization'] ?? '';
    if (!auth.startsWith('Bearer ') || !this.valid.has(auth.slice(7))) {
      return HttpReply.json(401, { error: { code: 401, message: 'Invalid Credentials' } });
    }
    const path = u.pathname;
    const uploadId = u.searchParams.get('upload_id');
    if (uploadId !== null) return this.#chunk(c, uploadId);
    if (path === '/drive/v3/about') {
      const used = [...this.files.values()].reduce((s, f) => s + f.bytes.length, 0);
      return HttpReply.json(200, { storageQuota: { limit: `${this.limit}`, usage: `${used}` } });
    }
    if (path === '/drive/v3/files' && c.method === 'GET') return this.#list(u);
    if (path === '/drive/v3/files' && c.method === 'POST') {
      const j = JSON.parse(utf8Decoder.decode(c.body ?? new Uint8Array())) as { name: string; parents?: string[] };
      const f = this.addFolder(j.name, j.parents?.[0] ?? 'root');
      return HttpReply.json(200, { id: f.id });
    }
    if (path.startsWith('/drive/v3/files/')) {
      const f = this.files.get(path.slice('/drive/v3/files/'.length));
      if (f === undefined) return HttpReply.json(404, { error: { code: 404 } });
      if (c.method === 'DELETE') {
        this.files.delete(f.id);
        return new HttpReply(204);
      }
      return new HttpReply(200, { body: f.bytes });
    }
    if (path === '/upload/drive/v3/files' || path.startsWith('/upload/drive/v3/files/')) return this.#upload(c);
    return HttpReply.json(400, { error: 'unknown request' });
  }

  #oauth(c: HttpCall): HttpReply {
    if (c.url.pathname === '/revoke') {
      const t = c.url.searchParams.get('token') ?? formOf(c.body)['token'] ?? '';
      this.refresh.delete(t);
      this.valid.delete(t);
      return new HttpReply(200);
    }
    const f = formOf(c.body);
    if (f['grant_type'] === 'refresh_token') {
      if (!this.refresh.has(f['refresh_token'] ?? '')) return HttpReply.json(400, { error: 'invalid_grant' });
      const t = `token-${++this.issued}`;
      this.valid.add(t);
      return HttpReply.json(200, { access_token: t, expires_in: 3599, scope: googleScope, token_type: 'Bearer' });
    }
    if (f['grant_type'] === 'authorization_code') {
      this.lastExchange = f;
      const t = `token-${++this.issued}`;
      this.valid.add(t);
      this.refresh.set(`refresh-${this.issued}`, t);
      return HttpReply.json(200, {
        access_token: t,
        expires_in: 3599,
        refresh_token: `refresh-${this.issued}`,
        scope: this.grantedScope,
        token_type: 'Bearer',
      });
    }
    return HttpReply.json(400, { error: 'unsupported_grant_type' });
  }

  #list(u: URL): HttpReply {
    const q = u.searchParams.get('q') ?? '';
    const byName = /name = '([^']*)'/.exec(q)?.[1] ?? null;
    const parent = /'([^']*)' in parents/.exec(q)?.[1];
    const folderOnly = q.includes(`mimeType = '${folderType}'`);
    const all = [...this.files.values()]
      .filter((f) => f.parent === parent && (byName === null || f.name === byName) && (!folderOnly || f.folder))
      .sort((a, b) => a.created - b.created);
    const size = Number(u.searchParams.get('pageSize') ?? '100');
    const from = Number(u.searchParams.get('pageToken') ?? '0');
    const page = all.slice(from, from + size);
    return HttpReply.json(200, {
      ...(from + size < all.length ? { nextPageToken: `${from + size}` } : {}),
      files: page.map((f) => ({
        id: f.id,
        name: f.name,
        mimeType: f.folder ? folderType : 'application/octet-stream',
        ...(f.folder ? {} : { size: `${f.bytes.length}` }),
        version: `${f.version}`,
      })),
    });
  }

  #upload(c: HttpCall): HttpReply {
    const type = c.url.searchParams.get('uploadType');
    const segments = c.url.pathname.split('/').filter((s) => s !== '');
    const id = segments.length > 4 ? (segments.at(-1) as string) : null;
    if (type === 'resumable') {
      // like Drive: POST creates, PATCH updates the file with the ID
      if (c.method !== (id === null ? 'POST' : 'PATCH')) return HttpReply.json(404, { error: 'method' });
      const meta = JSON.parse(utf8Decoder.decode(c.body ?? new Uint8Array())) as { name?: string; parents?: string[] };
      if (id !== null && !this.files.has(id)) return HttpReply.json(404, { error: { code: 404 } });
      const s = `${++this.#next}`;
      this.sessions.set(
        s,
        new UploadSession(
          id,
          meta.name ?? null,
          meta.parents?.[0] ?? null,
          Number(c.headers['X-Upload-Content-Length']),
        ),
      );
      return new HttpReply(200, {
        headers: {
          Location: `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=${s}`,
        },
      });
    }
    if (type === 'media') {
      if (c.method !== 'PATCH') return HttpReply.json(404, { error: 'method' });
      const f = id === null ? undefined : this.files.get(id);
      if (f === undefined) return HttpReply.json(404, { error: { code: 404 } });
      f.bytes = Uint8Array.from(c.body ?? []);
      f.version += 1;
      return HttpReply.json(200, { id: f.id, version: `${f.version}` });
    }
    if (type === 'multipart') {
      const boundary = /boundary=(\S+)/.exec(c.headers['Content-Type'] ?? '')?.[1] ?? '';
      const [meta, data] = parseMultipart(c.body ?? new Uint8Array(), boundary);
      const f = this.addFile(meta['name'] as string, (meta['parents'] as string[])[0] as string, data);
      return HttpReply.json(200, { id: f.id, version: `${f.version}` });
    }
    return HttpReply.json(400, { error: 'uploadType' });
  }

  #chunk(c: HttpCall, id: string): HttpReply {
    const done = this.finished.get(id);
    // a finished session answers with the file (also to a status query)
    if (done !== undefined) return HttpReply.json(200, { id: done.id, version: `${done.version}` });
    const s = this.sessions.get(id);
    if (s === undefined) return HttpReply.json(404, { error: { code: 404 } });
    const range = c.headers['Content-Range'] ?? '';
    const status = (): HttpReply => {
      const n = s.received.length;
      return new HttpReply(308, { headers: n > 0 ? { Range: `bytes=0-${n - 1}` } : {} });
    };
    if (range.startsWith('bytes */')) return s.received.length === s.total ? this.#finish(id, s) : status();
    const m = /bytes (\d+)-(\d+)\/(\d+)/.exec(range);
    const start = Number(m?.[1]);
    if (start !== s.received.length) return HttpReply.json(400, { error: `wrong offset ${start}` });
    let body = c.body ?? new Uint8Array();
    if (this.keepAtMost !== null && body.length > this.keepAtMost) body = body.subarray(0, this.keepAtMost);
    for (const b of body) s.received.push(b);
    return s.received.length === s.total ? this.#finish(id, s) : status();
  }

  #finish(id: string, s: UploadSession): HttpReply {
    this.sessions.delete(id);
    const bytes = Uint8Array.from(s.received);
    let f: DriveFile;
    if (s.target !== null) {
      f = this.files.get(s.target) as DriveFile;
      f.bytes = bytes;
      f.version += 1;
    } else {
      f = this.addFile(s.name as string, s.parent as string, bytes);
    }
    this.finished.set(id, f);
    return HttpReply.json(200, { id: f.id, version: `${f.version}` });
  }

  /** Every request: «METHOD host/path», for checks. */
  get log(): string[] {
    return this.calls.map((c) => `${c.method} ${c.url.host}${c.url.pathname}`);
  }
}

const latin1 = (b: Uint8Array): string => Array.from(b, (x) => String.fromCharCode(x)).join('');
const fromLatin1 = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));

export function parseMultipart(body: Uint8Array, boundary: string): [Record<string, unknown>, Uint8Array] {
  const parts = latin1(body).split(`--${boundary}`);
  const p1 = parts[1] as string;
  const p2 = parts[2] as string;
  const meta = p1.slice(p1.indexOf('\r\n\r\n') + 4).trim();
  const raw = p2.slice(p2.indexOf('\r\n\r\n') + 4);
  const data = fromLatin1(raw.slice(0, raw.length - 2));
  return [JSON.parse(utf8Decoder.decode(fromLatin1(meta))) as Record<string, unknown>, data];
}

export class DriveTransport implements HttpTransport {
  closed = false;

  constructor(readonly drive: FakeDrive) {}

  async send(call: HttpCall): Promise<HttpReply> {
    if (this.closed) throw new CloudOffline('closed');
    return this.drive.answer(call);
  }

  close(): void {
    this.closed = true;
  }
}

/** Sign-in that always has a token (tests of the provider alone). */
export class FixedAuth extends GoogleAuth {
  rejections = 0;

  constructor(public value = 'token-1') {
    super();
  }

  async load(): Promise<void> {}
  get signedIn(): boolean {
    return true;
  }
  get needsSignIn(): boolean {
    return false;
  }
  async token(): Promise<string> {
    return this.value;
  }
  rejected(): void {
    this.rejections++;
  }
  async signIn(): Promise<SignInResult> {
    return 'signedIn';
  }
  async signOut(): Promise<void> {}
}

/** In memory, for tests (MemorySecretStore of secret_store.dart). */
export class MemorySecretStore implements SecretStore {
  readonly values = new Map<string, string>();

  async read(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }
  async write(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }
  async delete(key: string): Promise<void> {
    this.values.delete(key);
  }
}

/** What the browser got from the receiver. */
export interface LoopbackAnswer {
  readonly status: number;
  readonly html: string;
}

/** A receiver on 127.0.0.1 in memory: `hit` is the browser following Google's redirect. */
export class FakeLoopbackServer implements LoopbackServer {
  closed = false;
  readonly #queue: LoopbackRequest[] = [];
  #waiters: ((r: LoopbackRequest | null) => void)[] = [];

  constructor(readonly port: number) {}

  async next(): Promise<LoopbackRequest | null> {
    const queued = this.#queue.shift();
    if (queued !== undefined) return queued;
    if (this.closed) return null;
    return new Promise((resolve) => this.#waiters.push(resolve));
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const w of this.#waiters) w(null);
    this.#waiters = [];
  }

  /** The browser requests `target`; refused like a closed port once the receiver is closed. */
  hit(target: string): Promise<LoopbackAnswer> {
    if (this.closed) return Promise.reject(new Error('connection refused'));
    return new Promise((resolve) => {
      const req: LoopbackRequest = { target, respond: async (status, html) => resolve({ status, html }) };
      const w = this.#waiters.shift();
      if (w === undefined) this.#queue.push(req);
      else w(req);
    });
  }
}

export class FakeLoopback implements LoopbackReceiver {
  readonly servers: FakeLoopbackServer[] = [];
  /** No port can be opened. */
  refuse = false;

  async start(): Promise<LoopbackServer> {
    if (this.refuse) throw new Error('no free port');
    const s = new FakeLoopbackServer(49152 + this.servers.length);
    this.servers.push(s);
    return s;
  }

  /** The browser: follows a redirect to `url` on 127.0.0.1. */
  hit(url: string): Promise<LoopbackAnswer> {
    const u = new URL(url);
    const s = this.servers.find((x) => x.port === Number(u.port));
    if (s === undefined) return Promise.reject(new Error('connection refused'));
    return s.hit(`${u.pathname}${u.search}`);
  }
}

/** Simulates the browser: follows the sign-in page's redirect to the receiver with `code` (no code: access_denied). */
export function browser(
  loopback: FakeLoopback,
  opened: URL[] = [],
  o: { code?: string | null; wrongStateFirst?: boolean } = {},
): (url: string) => Promise<void> {
  return async (url) => {
    const u = new URL(url);
    opened.push(u);
    const redirect = u.searchParams.get('redirect_uri') as string;
    const hit = (q: Record<string, string>) => {
      const r = new URL(redirect);
      for (const [k, v] of Object.entries(q)) r.searchParams.set(k, v);
      return loopback.hit(r.href);
    };
    if (o.wrongStateFirst === true) await hit({ code: 'forged', state: 'other' });
    const code = o.code === undefined ? 'code-1' : o.code;
    await hit({
      state: u.searchParams.get('state') as string,
      ...(code === null ? { error: 'access_denied' } : { code }),
    });
  };
}

/** The sign-in window: records what it opens and answers like Google with `answer`. */
export class FakeWindow implements SystemSignIn {
  readonly opened: URL[] = [];
  readonly schemes: string[] = [];
  cancels = 0;

  /** Builds the redirect from the opened URL; absent: the user closed the window. */
  constructor(readonly answer?: (url: URL) => string | null | Promise<string | null>) {}

  async authenticate(url: string, callbackScheme: string): Promise<string | null> {
    const u = new URL(url);
    this.opened.push(u);
    this.schemes.push(callbackScheme);
    return this.answer === undefined ? null : await this.answer(u);
  }

  async cancel(): Promise<void> {
    this.cancels++;
  }
}

/** Google's redirect to the custom scheme with `code` and the state of the request. */
export function redirectOf(url: URL, o: { code?: string; state?: string } = {}): string {
  const r = new URL(url.searchParams.get('redirect_uri') as string);
  r.searchParams.set('state', o.state ?? (url.searchParams.get('state') as string));
  r.searchParams.set('code', o.code ?? 'code-1');
  return r.href;
}

/** `n` bytes of a pattern (no real audio). */
export function big(n: number, seed = 7): Uint8Array {
  return Uint8Array.from({ length: n }, (_, i) => (i * seed) % 251);
}

export const bytesOf = (s: string): Uint8Array => utf8.encode(s);
