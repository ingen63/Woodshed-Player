// #177 (M10): Google Drive as storage of the sync, as app/lib/sync/providers/google_drive_provider.dart (#54, M3 in
// docs/KONZEPT-SYNC.md). With the right `drive.file` the app sees only what it created itself. The first device creates
// the folder `WoodshedPlayer` in My Drive; further devices with the same account find it by its name (AK2). Paths of
// the layout from #53 (`format.json`, `devices/…`, `backup/<id>/…`, `audio/…`) are real subfolders; the provider maps
// them to file IDs and remembers them. Drive allows two files of the same name in one folder: the second one (by
// creation time) is listed as `<name> (1).<ext>`, which the engine takes for a conflict copy (#53/AK6). Large files go
// up in blocks through a resumable session that continues after an abort (AK4).
import type { RandomSource } from '@woodshed/storage';
import {
  CloudError,
  CloudSignInRequired,
  type CloudEntry,
  type CloudFile,
  type CloudProvider,
  type CloudQuota,
  type PutOptions,
} from '../cloud-provider.ts';
import { intOr, secureRandom, withQuery, type GoogleAuth } from './google-auth.ts';
import { HttpCall, type HttpReply, type HttpTransport } from './http-transport.ts';

const folderType = 'application/vnd.google-apps.folder';
const api = 'https://www.googleapis.com/drive/v3/';
const upload = 'https://www.googleapis.com/upload/drive/v3/';
const kib = 1024;

/** A file or folder of Drive as the provider knows it. */
interface Item {
  readonly id: string;
  readonly version: string;
  readonly size: number;
  readonly folder?: boolean;
}

/** An upload session that was cut off: continued on the next put of the same file. */
interface Session {
  readonly uri: string;
  readonly length: number;
}

export interface GoogleDriveProviderOptions {
  readonly transport: HttpTransport;
  readonly auth: GoogleAuth;
  /** Name of the app's folder in My Drive. */
  readonly rootName?: string;
  /** Files larger than this go up in blocks (AK4). */
  readonly resumableAbove?: number;
  /** Size of one block; a multiple of 256 KiB. */
  readonly chunkSize?: number;
  /** Source of the multipart boundary; secure by default. */
  readonly random?: RandomSource;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export class GoogleDriveProvider implements CloudProvider {
  readonly transport: HttpTransport;
  readonly auth: GoogleAuth;
  readonly rootName: string;
  readonly resumableAbove: number;
  readonly chunkSize: number;
  readonly #random: RandomSource;

  #root: string | null = null;
  #finding: Promise<string | null> | null = null;

  /** Folder path (`''` = the app's folder, `devices`, `backup/<id>`) → ID. */
  readonly #folders = new Map<string, string>();

  /** File path → item, from the last listing of its folder. */
  readonly #files = new Map<string, Item>();
  readonly #sessions = new Map<string, Session>();
  #closed = false;

  /** Bytes sent in upload blocks (tests of AK4). */
  sentBytes = 0;

  constructor(o: GoogleDriveProviderOptions) {
    this.transport = o.transport;
    this.auth = o.auth;
    this.rootName = o.rootName ?? 'WoodshedPlayer';
    this.resumableAbove = o.resumableAbove ?? 5 * kib * kib;
    this.chunkSize = o.chunkSize ?? 8 * kib * kib;
    this.#random = o.random ?? secureRandom;
    if (this.chunkSize % (256 * kib) !== 0) throw new RangeError('Drive wants 256 KiB multiples');
  }

  /** Ends all traffic (sign-out, #54/AK11): every further call throws without a request. */
  close(): void {
    this.#closed = true;
    this.transport.close();
  }

  // ---- requests ----

  async #send(build: () => HttpCall): Promise<HttpReply> {
    if (this.#closed) throw new CloudSignInRequired('signed out');
    for (let attempt = 0; ; attempt++) {
      const call = build();
      call.headers['Authorization'] = `Bearer ${await this.auth.token()}`;
      const reply = await this.transport.send(call);
      if (reply.status !== 401) return reply;
      this.auth.rejected();
      if (attempt > 0) throw new CloudSignInRequired('token refused');
    }
  }

  static #fail(what: string, r: HttpReply): never {
    const e = r.json['error'];
    let reason: unknown = null;
    if (typeof e === 'object' && e !== null && !Array.isArray(e)) {
      const err = e as Record<string, unknown>;
      const list = err['errors'];
      const first: unknown = Array.isArray(list) ? list[0] : undefined;
      reason =
        typeof first === 'object' && first !== null && !Array.isArray(first)
          ? (first as Record<string, unknown>)['reason']
          : err['message'];
    }
    throw new CloudError(`${what}: ${r.status}${reason == null ? '' : ` ${String(reason)}`}`);
  }

  static #quote(s: string): string {
    return `'${s.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
  }

  // ---- folders and IDs ----

  /** ID of the app's folder; created only if `create` (the first write, AK2). */
  async #rootId(create: boolean): Promise<string | null> {
    if (this.#root !== null) return this.#root;
    const found = await (this.#finding ??= this.#findRoot().finally(() => (this.#finding = null)));
    if (found !== null || !create) return found;
    const made = await this.#send(() =>
      HttpCall.json('POST', `${api}files?fields=id`, { name: this.rootName, mimeType: folderType }),
    );
    if (!made.ok) GoogleDriveProvider.#fail('create folder', made);
    // two devices may create it at the same moment: the oldest one wins, the own empty one goes
    const oldest = await this.#findRoot();
    const mine = made.json['id'] as string;
    if (oldest !== null && oldest !== mine) {
      await this.#send(() => new HttpCall('DELETE', `${api}files/${mine}`));
      return (this.#root = oldest);
    }
    return (this.#root = mine);
  }

  async #findRoot(): Promise<string | null> {
    const q =
      `name = ${GoogleDriveProvider.#quote(this.rootName)} and mimeType = ${GoogleDriveProvider.#quote(folderType)} ` +
      "and 'root' in parents and trashed = false";
    const r = await this.#send(
      () =>
        new HttpCall(
          'GET',
          withQuery(`${api}files`, {
            q,
            spaces: 'drive',
            orderBy: 'createdTime',
            fields: 'files(id)',
            pageSize: '10',
          }),
        ),
    );
    if (!r.ok) GoogleDriveProvider.#fail('find folder', r);
    const files = r.json['files'];
    const first = Array.isArray(files) ? (files[0] as Record<string, unknown> | undefined) : undefined;
    const id = (first?.['id'] as string | undefined) ?? null;
    this.#root = id;
    return id;
  }

  /** ID of the folder at `path`; missing folders are created only if `create`. */
  async #folder(path: string, create: boolean): Promise<string | null> {
    if (path === '') return this.#rootId(create);
    const known = this.#folders.get(path);
    if (known !== undefined) return known;
    const parentPath = GoogleDriveProvider.#dir(path);
    const parent = await this.#folder(parentPath, create);
    if (parent === null) return null;
    await this.#children(parentPath, parent);
    const listed = this.#folders.get(path);
    if (listed !== undefined) return listed;
    if (!create) return null;
    const made = await this.#send(() =>
      HttpCall.json('POST', `${api}files?fields=id`, {
        name: path.slice(path.lastIndexOf('/') + 1),
        mimeType: folderType,
        parents: [parent],
      }),
    );
    if (!made.ok) GoogleDriveProvider.#fail('create folder', made);
    const id = made.json['id'] as string;
    this.#folders.set(path, id);
    return id;
  }

  /** Lists the folder `path` (ID `id`) and refreshes what the provider knows of it. Returns the items by their path; a
   *  name found twice gets « (n)» before its extension. */
  async #children(path: string, id: string): Promise<Map<string, Item>> {
    const items = new Map<string, Item>();
    let page: string | null = null;
    do {
      const token = page;
      const r = await this.#send(
        () =>
          new HttpCall(
            'GET',
            withQuery(`${api}files`, {
              q: `${GoogleDriveProvider.#quote(id)} in parents and trashed = false`,
              spaces: 'drive',
              orderBy: 'createdTime',
              fields: 'nextPageToken,files(id,name,mimeType,size,version,createdTime)',
              pageSize: '1000',
              ...(token === null ? {} : { pageToken: token }),
            }),
          ),
      );
      if (!r.ok) GoogleDriveProvider.#fail('list', r);
      const files = r.json['files'];
      if (Array.isArray(files))
        for (const f of files as Record<string, unknown>[]) {
          const name = (f['name'] as string | undefined) ?? '';
          if (name === '' || name.includes('/')) continue;
          let full = path === '' ? name : `${path}/${name}`;
          for (let n = 1; items.has(full); n++) full = GoogleDriveProvider.#numbered(path, name, n);
          items.set(full, {
            id: f['id'] as string,
            version: String(f['version'] ?? ''),
            size: intOr(f['size'], 0),
            folder: f['mimeType'] === folderType,
          });
        }
      page = (r.json['nextPageToken'] as string | undefined) ?? null;
    } while (page !== null);
    const prefix = path === '' ? '' : `${path}/`;
    const direct = (p: string): boolean => p.startsWith(prefix) && !p.slice(prefix.length).includes('/');
    for (const p of [...this.#files.keys()]) if (direct(p)) this.#files.delete(p);
    for (const p of [...this.#folders.keys()]) if (direct(p)) this.#folders.delete(p);
    for (const [p, item] of items) {
      if (item.folder) this.#folders.set(p, item.id);
      else this.#files.set(p, item);
    }
    return items;
  }

  /** `devices/a.json` found a second time: `devices/a (1).json`. */
  static #numbered(path: string, name: string, n: number): string {
    const dot = name.lastIndexOf('.');
    const numbered = dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
    return path === '' ? numbered : `${path}/${numbered}`;
  }

  static #dir(name: string): string {
    return name.split('/').slice(0, -1).join('/');
  }

  /** The item of file `name`, listing its folder if it is not known yet. Null if it is missing. */
  async #file(name: string): Promise<Item | null> {
    const known = this.#files.get(name);
    if (known !== undefined) return known;
    const dir = GoogleDriveProvider.#dir(name);
    const folder = await this.#folder(dir, false);
    if (folder === null) return null;
    await this.#children(dir, folder);
    return this.#files.get(name) ?? null;
  }

  // ---- CloudProvider ----

  async list(prefix: string): Promise<CloudEntry[]> {
    const dir = GoogleDriveProvider.#dir(prefix);
    const id = await this.#folder(dir, false);
    if (id === null) return [];
    const out: CloudEntry[] = [];
    const walk = async (path: string, folderId: string): Promise<void> => {
      const items = await this.#children(path, folderId);
      for (const [p, item] of items) {
        if (item.folder) {
          // the walk starts at the folder of `prefix`: a folder below it is walked only if it can hold a match
          if (`${p}/`.startsWith(prefix)) await walk(p, item.id);
        } else if (p.startsWith(prefix)) {
          out.push({ name: p, version: item.version, size: item.size });
        }
      }
    };
    await walk(dir, id);
    return out;
  }

  async get(name: string): Promise<CloudFile | null> {
    const first = await this.#read(name);
    // removed by another device: look again
    return first === 'gone' ? this.#read(name).then((again) => (again === 'gone' ? null : again)) : first;
  }

  /** The file at the item known for `name`; 'gone' if that one was removed (it is forgotten then). */
  async #read(name: string): Promise<CloudFile | null | 'gone'> {
    const item = await this.#file(name);
    if (item === null) return null;
    const r = await this.#send(() => new HttpCall('GET', withQuery(`${api}files/${item.id}`, { alt: 'media' })));
    if (r.status === 404) {
      this.#files.delete(name);
      return 'gone';
    }
    if (!r.ok) GoogleDriveProvider.#fail(`read ${name}`, r);
    return { bytes: r.body, version: item.version };
  }

  async put(name: string, bytes: Uint8Array, options: PutOptions = {}): Promise<string> {
    // #53: the engine writes unconditionally; Drive's versions are not used for conditions
    if (options.ifVersion != null || options.ifAbsent === true) {
      throw new Error('Unsupported operation: no conditional writes');
    }
    const dir = GoogleDriveProvider.#dir(name);
    const folder = (await this.#folder(dir, true)) as string;
    const existing = await this.#file(name);
    const base = name.slice(name.lastIndexOf('/') + 1);
    let done: Record<string, unknown>;
    if (bytes.length > this.resumableAbove) {
      done = await this.#resumable(name, base, folder, existing, bytes);
    } else if (existing !== null) {
      const r = await this.#send(
        () =>
          new HttpCall(
            'PATCH',
            withQuery(`${upload}files/${existing.id}`, { uploadType: 'media', fields: 'id,version' }),
            { headers: { 'Content-Type': 'application/octet-stream' }, body: bytes },
          ),
      );
      if (r.status === 404) {
        this.#files.delete(name);
        return this.put(name, bytes);
      }
      if (!r.ok) GoogleDriveProvider.#fail(`write ${name}`, r);
      done = r.json;
    } else {
      const boundary = `wp${this.#random.nextInt(2 ** 32).toString(16)}`;
      const r = await this.#send(
        () =>
          new HttpCall('POST', withQuery(`${upload}files`, { uploadType: 'multipart', fields: 'id,version' }), {
            headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
            body: GoogleDriveProvider.#multipart(boundary, { name: base, parents: [folder] }, bytes),
          }),
      );
      if (!r.ok) GoogleDriveProvider.#fail(`write ${name}`, r);
      done = r.json;
    }
    const item: Item = {
      id: (done['id'] as string | undefined) ?? existing?.id ?? '',
      version: String(done['version'] ?? ''),
      size: bytes.length,
    };
    this.#files.set(name, item);
    return item.version;
  }

  static #multipart(boundary: string, meta: Record<string, unknown>, bytes: Uint8Array): Uint8Array {
    const utf8 = new TextEncoder();
    return concat([
      utf8.encode(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
          `${JSON.stringify(meta)}\r\n` +
          `--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,
      ),
      bytes,
      utf8.encode(`\r\n--${boundary}--\r\n`),
    ]);
  }

  /** AK4: upload in blocks through a resumable session. A cut-off session is asked how much it has and continued from
   *  there; an expired one is started again. */
  async #resumable(
    name: string,
    base: string,
    folder: string,
    existing: Item | null,
    bytes: Uint8Array,
  ): Promise<Record<string, unknown>> {
    const total = bytes.length;
    let session = this.#sessions.get(name) ?? null;
    if (session !== null && session.length !== total) session = null;
    let offset = 0;
    if (session !== null) {
      const uri = session.uri;
      const r = await this.#send(() => new HttpCall('PUT', uri, { headers: { 'Content-Range': `bytes */${total}` } }));
      if (r.ok) {
        this.#sessions.delete(name);
        return r.json;
      }
      if (r.status === 308) {
        offset = GoogleDriveProvider.#received(r);
      } else {
        session = null; // expired (404/410) or refused: start again
      }
    }
    if (session === null) {
      const start = await this.#send(() =>
        HttpCall.json(
          existing === null ? 'POST' : 'PATCH',
          withQuery(existing === null ? `${upload}files` : `${upload}files/${existing.id}`, {
            uploadType: 'resumable',
            fields: 'id,version',
          }),
          existing === null ? { name: base, parents: [folder] } : {},
          {
            'X-Upload-Content-Type': 'application/octet-stream',
            'X-Upload-Content-Length': `${total}`,
          },
        ),
      );
      const location = start.headers['location'];
      if (!start.ok || location === undefined) GoogleDriveProvider.#fail(`start upload of ${name}`, start);
      session = { uri: location, length: total };
      this.#sessions.set(name, session);
      offset = 0;
    }
    const uri = session.uri;
    for (;;) {
      const end = Math.min(offset + this.chunkSize, total);
      const from = offset;
      const r = await this.#send(
        () =>
          new HttpCall('PUT', uri, {
            headers: {
              'Content-Range': `bytes ${from}-${end - 1}/${total}`,
              'Content-Type': 'application/octet-stream',
            },
            body: bytes.subarray(from, end),
          }),
      );
      this.sentBytes += end - from;
      if (r.ok) {
        this.#sessions.delete(name);
        return r.json;
      }
      if (r.status !== 308) {
        // an expired session (404, 410) answers so again to the next status query and is started anew
        GoogleDriveProvider.#fail(`upload of ${name}`, r);
      }
      offset = GoogleDriveProvider.#received(r);
    }
  }

  /** Bytes the session holds, from `Range: bytes=0-<last>` (none without the header). */
  static #received(r: HttpReply): number {
    const m = /bytes=0-(\d+)/.exec(String(r.headers['range']));
    return m === null ? 0 : Number(m[1]) + 1;
  }

  async delete(name: string): Promise<void> {
    const item = await this.#file(name);
    if (item === null) return;
    const r = await this.#send(() => new HttpCall('DELETE', `${api}files/${item.id}`));
    this.#files.delete(name);
    if (!r.ok && r.status !== 404) GoogleDriveProvider.#fail(`delete ${name}`, r);
  }

  async quota(): Promise<CloudQuota> {
    const r = await this.#send(() => new HttpCall('GET', withQuery(`${api}about`, { fields: 'storageQuota' })));
    if (!r.ok) GoogleDriveProvider.#fail('quota', r);
    const q = (r.json['storageQuota'] ?? {}) as Record<string, unknown>;
    const total = intOr(q['limit'], -1);
    return { used: intOr(q['usage'], 0), total: total < 0 ? null : total };
  }
}
