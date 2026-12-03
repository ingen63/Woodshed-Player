// #54/AK2–AK5, AK11 (#177, M10): the GoogleDriveProvider with the layout of #53, ported from
// app/test/google_drive_test.dart and app/test/google_drive_details_test.dart. Every request goes to the simulated Drive
// of testing/google-fakes.ts (AK13), never to a real account.
import { describe, expect, it } from 'vitest';
import { CloudError, CloudOffline, CloudSignInRequired } from '../cloud-provider.ts';
import { CloudSync } from '../sync-engine.ts';
import { DesktopGoogleAuth } from './google-auth-desktop.ts';
import { GoogleDriveProvider } from './google-drive-provider.ts';
import { HttpReply, type HttpCall } from './http-transport.ts';
import type { GoogleAuth } from './google-auth.ts';
import {
  DriveFile,
  DriveTransport,
  FakeDrive,
  FixedAuth,
  MemorySecretStore,
  big,
  bytesOf as bytes,
} from './testing/google-fakes.ts';

const kib = 1024;

function provider(drive: FakeDrive, o: { auth?: GoogleAuth; resumableAbove?: number } = {}): GoogleDriveProvider {
  return new GoogleDriveProvider({
    transport: drive.transport(),
    auth: o.auth ?? new FixedAuth(),
    resumableAbove: o.resumableAbove ?? 100 * kib,
    chunkSize: 256 * kib,
  });
}

/** A provider with the default sizes. */
const plain = (drive: FakeDrive, auth: GoogleAuth = new FixedAuth()) =>
  new GoogleDriveProvider({ transport: drive.transport(), auth });

/** Another device creates the folder right after this one did. */
class Racing extends DriveTransport {
  other: DriveFile | null = null;

  override async send(call: HttpCall): Promise<HttpReply> {
    const r = await super.send(call);
    if (call.method === 'POST' && call.url.pathname === '/drive/v3/files' && this.other === null) {
      this.other = new DriveFile('other', 'WoodshedPlayer', 'root', 0, true);
      this.drive.files.set(this.other.id, this.other);
    }
    return r;
  }
}

/** Every answer is an error with `status`. */
class Failing extends DriveTransport {
  constructor(
    drive: FakeDrive,
    readonly status: number,
  ) {
    super(drive);
  }
  override async send(): Promise<HttpReply> {
    return HttpReply.json(this.status, { error: { code: this.status, errors: [{ reason: 'rateLimitExceeded' }] } });
  }
}

class CountingAuth extends FixedAuth {
  asked = 0;
  override async token(): Promise<string> {
    this.asked++;
    return super.token();
  }
}

const isRootSearch = (c: HttpCall) => c.url.searchParams.get('q')?.includes("'root' in parents") ?? false;

describe('#54/AK2 the folder WoodshedPlayer', () => {
  it('#54/AK2 the first write creates it, reading creates nothing, a second device finds it', async () => {
    const drive = new FakeDrive();
    const a = plain(drive);
    expect(await a.list('devices/')).toEqual([]);
    expect(await a.get('format.json')).toBeNull();
    expect(drive.roots).toEqual([]);
    await a.put('format.json', bytes('{}'));
    expect(drive.roots).toHaveLength(1);
    const b = plain(drive);
    await b.put('devices/b.json', bytes('b'));
    expect(drive.roots, 'no second folder').toHaveLength(1);
    expect(drive.paths).toEqual(new Set(['WoodshedPlayer/format.json', 'WoodshedPlayer/devices/b.json']));
    const created = drive.calls.find((c) => c.method === 'POST' && c.url.pathname === '/drive/v3/files');
    expect(created?.url.searchParams.get('fields')).toBe('id');
    expect(JSON.parse(new TextDecoder().decode(created?.body ?? new Uint8Array()))).toEqual({
      name: 'WoodshedPlayer',
      mimeType: 'application/vnd.google-apps.folder',
    });
  });

  it('#54/AK2 created at the same moment: the oldest folder wins, the own empty one goes', async () => {
    const drive = new FakeDrive();
    const racing = new Racing(drive);
    const p = new GoogleDriveProvider({ transport: racing, auth: new FixedAuth() });
    await p.put('format.json', bytes('{}'));
    expect(drive.roots.map((r) => r.id)).toEqual([racing.other?.id]);
    expect(drive.paths).toEqual(new Set(['WoodshedPlayer/format.json']));
    const n = drive.calls.length;
    await p.put('a.json', bytes('a'));
    expect(drive.calls.filter(isRootSearch).length, 'the winner is remembered').toBe(
      drive.calls.slice(0, n).filter(isRootSearch).length,
    );
  });

  it('#54/AK2 the own folder stays when the search right after creating finds none', async () => {
    const drive = new FakeDrive();
    let searches = 0;
    drive.respond = (c) => (isRootSearch(c) && ++searches === 2 ? HttpReply.json(200, { files: [] }) : null);
    const p = plain(drive);
    await p.put('format.json', bytes('{}'));
    expect(drive.roots).toHaveLength(1);
    expect(drive.paths).toEqual(new Set(['WoodshedPlayer/format.json']));
    expect(drive.calls.filter((c) => c.method === 'DELETE')).toEqual([]);
  });

  it('#54/AK2 a folder of the same name elsewhere or in the bin is not taken', async () => {
    const drive = new FakeDrive();
    const elsewhere = drive.addFolder('Music', 'root');
    drive.addFolder('WoodshedPlayer', elsewhere.id);
    const p = plain(drive);
    await p.put('format.json', bytes('{}'));
    expect(drive.roots).toHaveLength(1);
    const q = drive.calls[0]?.url.searchParams;
    expect(q?.get('q')).toBe(
      "name = 'WoodshedPlayer' and mimeType = 'application/vnd.google-apps.folder' and 'root' in parents and trashed = false",
    );
    expect(Object.fromEntries(q ?? [])).toMatchObject({
      spaces: 'drive',
      orderBy: 'createdTime',
      fields: 'files(id)',
      pageSize: '10',
    });
  });

  it('#54/AK2 names are quoted in the queries', async () => {
    const drive = new FakeDrive();
    const p = new GoogleDriveProvider({ transport: drive.transport(), auth: new FixedAuth(), rootName: "it's \\ x" });
    await p.list('a/');
    expect(drive.calls[0]?.url.searchParams.get('q')).toContain("name = 'it\\'s \\\\ x' and");
  });

  it('#54/AK2 errors while finding or creating a folder are CloudErrors', async () => {
    const drive = new FakeDrive();
    drive.respond = (c) => (isRootSearch(c) ? HttpReply.json(500, {}) : null);
    await expect(plain(drive).list('a/')).rejects.toEqual(new CloudError('find folder: 500'));
    drive.respond = (c) => (c.method === 'POST' ? HttpReply.json(403, {}) : null);
    await expect(plain(drive).put('a.json', bytes('a'))).rejects.toEqual(new CloudError('create folder: 403'));
    drive.respond = null;
    await plain(drive).put('a.json', bytes('a'));
    drive.respond = (c) =>
      c.method === 'POST' && c.url.pathname === '/drive/v3/files' ? HttpReply.json(403, {}) : null;
    await expect(plain(drive).put('sub/a.json', bytes('a'))).rejects.toEqual(new CloudError('create folder: 403'));
  });

  it('#54/AK2 two calls at once search the root once', async () => {
    const drive = new FakeDrive();
    await plain(drive).put('a/x.json', bytes('x'));
    const p = plain(drive);
    const from = drive.calls.length;
    await Promise.all([p.list('a/'), p.list('b/')]);
    expect(drive.calls.slice(from).filter(isRootSearch)).toHaveLength(1);
  });
});

describe('#54/AK3 list, get, put, delete and quota with the layout of #53', () => {
  it('#54/AK3 list by prefix, nested folders, paging; get of a missing file is null', async () => {
    const drive = new FakeDrive();
    const p = plain(drive);
    await p.put('audio/abc.mp3', bytes('x'));
    await p.put('audio/abd.mp3', bytes('yy'));
    await p.put('backup/dev/state-1.json', bytes('1'));
    expect(new Set((await p.list('audio/ab')).map((e) => e.name))).toEqual(new Set(['audio/abc.mp3', 'audio/abd.mp3']));
    const abc = await p.list('audio/abc');
    expect(abc).toEqual([{ name: 'audio/abc.mp3', version: '1', size: 1 }]);
    expect((await p.list('backup/')).map((e) => e.name)).toEqual(['backup/dev/state-1.json']);
    expect((await p.list('backup/d')).map((e) => e.name)).toEqual(['backup/dev/state-1.json']);
    expect(await p.list('backup/x')).toEqual([]);
    expect(await p.list('')).toHaveLength(3);
    expect(await p.list('nothing/')).toEqual([]);
    expect(await p.get('audio/zzz.mp3')).toBeNull();
    expect(await p.get('nothing/a.json')).toBeNull();
    expect((await p.get('audio/abd.mp3'))?.bytes).toEqual(bytes('yy'));
    // more files than one page
    const audio = drive.named('audio')[0] as DriveFile;
    for (let i = 0; i < 1005; i++) drive.addFile(`f${i}.json`, audio.id, [i % 256]);
    expect(await p.list('audio/')).toHaveLength(1007);
    const pages = drive.calls.filter(
      (c) => c.url.searchParams.get('q') === `'${audio.id}' in parents and trashed = false`,
    );
    expect(pages.at(-1)?.url.searchParams.get('pageToken')).toBe('1000');
    expect(Object.fromEntries(pages.at(-2)?.url.searchParams ?? [])).toEqual({
      q: `'${audio.id}' in parents and trashed = false`,
      spaces: 'drive',
      orderBy: 'createdTime',
      fields: 'nextPageToken,files(id,name,mimeType,size,version,createdTime)',
      pageSize: '1000',
    });
  });

  it('#54/AK3 a second file of the same name shows as a conflict copy', async () => {
    const drive = new FakeDrive();
    const p = plain(drive);
    await p.put('devices/0123456789abcdef.json', bytes('first'));
    const devices = drive.named('devices')[0] as DriveFile;
    drive.addFile('0123456789abcdef.json', devices.id, bytes('second'));
    drive.addFile('0123456789abcdef.json', devices.id, bytes('third'));
    drive.addFile('README', devices.id, bytes('r'));
    drive.addFile('README', devices.id, bytes('r2'));
    expect((await p.list('devices/')).map((e) => e.name)).toEqual([
      'devices/0123456789abcdef.json',
      'devices/0123456789abcdef (1).json',
      'devices/0123456789abcdef (2).json',
      'devices/README',
      'devices/README (1)',
    ]);
    expect(CloudSync.parseDeviceName('devices/0123456789abcdef (1).json')?.copy).toBe(true);
    expect((await p.get('devices/0123456789abcdef (1).json'))?.bytes).toEqual(bytes('second'));
    await p.delete('devices/0123456789abcdef (2).json');
    expect(drive.named('0123456789abcdef.json')).toHaveLength(2);
    // in the app's folder itself too
    drive.addFile('format.json', drive.roots[0]?.id as string, bytes('a'));
    drive.addFile('format.json', drive.roots[0]?.id as string, bytes('b'));
    expect((await p.list('format')).map((e) => e.name)).toEqual(['format.json', 'format (1).json']);
  });

  it('#54/AK3 overwrite keeps the file ID; delete of a missing file is no error; quota', async () => {
    const drive = new FakeDrive();
    drive.limit = 1000;
    const p = plain(drive);
    const v1 = await p.put('format.json', bytes('1'));
    const v2 = await p.put('format.json', bytes('22'));
    expect(v1).toBe('1');
    expect(v2).toBe('2');
    expect(drive.named('format.json')).toHaveLength(1);
    expect(await p.get('format.json')).toEqual({ bytes: bytes('22'), version: '2' });
    await p.delete('format.json');
    await p.delete('format.json');
    await p.delete('none/x.json');
    expect(drive.paths.size).toBe(0);
    await p.put('a.json', bytes('12345'));
    expect(await p.quota()).toEqual({ used: 5, total: 1000 });
    const about = drive.calls.at(-1);
    expect(about?.url.href).toBe('https://www.googleapis.com/drive/v3/about?fields=storageQuota');
  });

  it('#54/AK3 quota without a limit or without an answer', async () => {
    const drive = new FakeDrive();
    drive.respond = () => HttpReply.json(200, { storageQuota: { usage: '7' } });
    expect(await plain(drive).quota()).toEqual({ used: 7, total: null });
    drive.respond = () => HttpReply.json(200, {});
    expect(await plain(drive).quota()).toEqual({ used: 0, total: null });
    drive.respond = () => HttpReply.json(500, {});
    await expect(plain(drive).quota()).rejects.toEqual(new CloudError('quota: 500'));
  });

  it('#54/AK3 a file removed or replaced by another device in the meantime', async () => {
    const drive = new FakeDrive();
    const p = plain(drive);
    await p.put('devices/x.json', bytes('a'));
    const f = drive.named('x.json')[0] as DriveFile;
    drive.files.delete(f.id);
    expect(await p.get('devices/x.json')).toBeNull();
    await p.put('devices/y.json', bytes('b'));
    const y = drive.named('y.json')[0] as DriveFile;
    drive.files.delete(y.id);
    const again = drive.addFile('y.json', y.parent, bytes('c'));
    expect((await p.get('devices/y.json'))?.bytes).toEqual(bytes('c'));
    drive.files.delete(again.id);
    await p.put('devices/y.json', bytes('d'));
    expect(drive.paths.has('WoodshedPlayer/devices/y.json')).toBe(true);
    expect((await p.get('devices/y.json'))?.bytes).toEqual(bytes('d'));
  });

  it('#54/AK3 conditional writes are refused (#53: the engine never writes conditionally)', async () => {
    const drive = new FakeDrive();
    const p = plain(drive);
    await expect(p.put('a', bytes('x'), { ifAbsent: true })).rejects.toThrow('no conditional writes');
    await expect(p.put('a', bytes('x'), { ifVersion: '1' })).rejects.toThrow('no conditional writes');
    expect(drive.calls).toEqual([]);
    await p.put('a', bytes('x'), { ifVersion: null, ifAbsent: false });
    expect(drive.paths).toEqual(new Set(['WoodshedPlayer/a']));
  });

  it('#54/AK3 server errors become CloudError with the reason, no connection CloudOffline', async () => {
    const drive = new FakeDrive();
    const p = new GoogleDriveProvider({ transport: new Failing(drive, 403), auth: new FixedAuth() });
    await expect(p.list('devices/')).rejects.toEqual(new CloudError('find folder: 403 rateLimitExceeded'));
    drive.cut = () => true;
    await expect(plain(drive).list('devices/')).rejects.toBeInstanceOf(CloudOffline);
  });

  it('#54/AK3 errors of reading, writing and listing name the file', async () => {
    const drive = new FakeDrive();
    const p = plain(drive);
    await p.put('d/a.json', bytes('a'));
    drive.respond = (c) => (c.url.searchParams.get('alt') === 'media' ? HttpReply.json(500, { error: 'x' }) : null);
    await expect(p.get('d/a.json')).rejects.toEqual(new CloudError('read d/a.json: 500'));
    drive.respond = (c) => (c.url.searchParams.get('uploadType') === 'media' ? HttpReply.json(500, {}) : null);
    await expect(p.put('d/a.json', bytes('b'))).rejects.toEqual(new CloudError('write d/a.json: 500'));
    drive.respond = (c) => (c.url.searchParams.get('uploadType') === 'multipart' ? HttpReply.json(500, {}) : null);
    await expect(p.put('d/b.json', bytes('b'))).rejects.toEqual(new CloudError('write d/b.json: 500'));
    drive.respond = (c) => (c.url.searchParams.has('pageSize') ? HttpReply.json(500, {}) : null);
    await expect(plain(drive).list('d/')).rejects.toEqual(new CloudError('find folder: 500'));
    drive.respond = (c) => (c.url.searchParams.get('pageSize') === '1000' ? HttpReply.json(500, {}) : null);
    await expect(p.list('d/')).rejects.toEqual(new CloudError('list: 500'));
  });

  it('#54/AK3 a small file goes as multipart with its name and folder', async () => {
    const drive = new FakeDrive();
    const p = new GoogleDriveProvider({
      transport: drive.transport(),
      auth: new FixedAuth(),
      random: { nextInt: () => 0xbeef },
    });
    await p.put('devices/a.json', bytes('ä'));
    const call = drive.calls.find((c) => c.url.searchParams.get('uploadType') === 'multipart') as HttpCall;
    expect(call.method).toBe('POST');
    expect(call.url.href).toBe(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id%2Cversion',
    );
    expect(call.headers['Content-Type']).toBe('multipart/related; boundary=wpbeef');
    const devices = drive.named('devices')[0] as DriveFile;
    expect(new TextDecoder().decode(call.body as Uint8Array)).toBe(
      '--wpbeef\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
        `{"name":"a.json","parents":["${devices.id}"]}\r\n` +
        '--wpbeef\r\nContent-Type: application/octet-stream\r\n\r\nä\r\n--wpbeef--\r\n',
    );
    await p.put('devices/a.json', bytes('b'));
    const patch = drive.calls.at(-1) as HttpCall;
    expect(patch.method).toBe('PATCH');
    expect(patch.url.href).toBe(
      `https://www.googleapis.com/upload/drive/v3/files/${drive.named('a.json')[0]?.id}?uploadType=media&fields=id%2Cversion`,
    );
    expect(patch.headers['Content-Type']).toBe('application/octet-stream');
    expect(patch.headers['Authorization']).toBe('Bearer token-1');
  });

  it('#54/AK3 an answer without ID or version keeps the known ID', async () => {
    const drive = new FakeDrive();
    const p = plain(drive);
    await p.put('a.json', bytes('a'));
    const id = drive.named('a.json')[0]?.id;
    drive.respond = (c) => (c.url.searchParams.get('uploadType') === 'media' ? HttpReply.json(200, {}) : null);
    expect(await p.put('a.json', bytes('b')), 'no version').toBe('');
    drive.respond = null;
    expect((await p.get('a.json'))?.bytes, 'still the same file').toEqual(bytes('a'));
    expect(drive.calls.at(-1)?.url.pathname).toBe(`/drive/v3/files/${id}`);
    drive.respond = (c) => (c.url.searchParams.get('uploadType') === 'multipart' ? HttpReply.json(200, {}) : null);
    expect(await p.put('b.json', bytes('b'))).toBe('');
    drive.respond = null;
    expect(
      (await p.list('b')).map((e) => e.name),
      'not created, a new listing knows',
    ).toEqual([]);
  });
});

describe('#54/AK3 the provider remembers IDs and never uses a stale one', () => {
  it('#54/AK3 a known file costs one request; the root is searched once', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    await p.put('devices/a.json', bytes('a'));
    let n = drive.calls.length;
    expect((await p.get('devices/a.json'))?.bytes).toEqual(bytes('a'));
    expect(drive.calls.length - n, 'media only').toBe(1);
    const fresh = provider(drive);
    const from = drive.calls.length;
    await fresh.list('devices/');
    await fresh.list('audio/');
    await p.list('devices/');
    expect(drive.calls.slice(from).filter(isRootSearch)).toHaveLength(1);
    // deleted: the next get lists the folder once instead of asking for the old ID
    n = drive.calls.length;
    await p.put('devices/a.json', bytes('b'));
    expect(drive.calls.length - n, 'write a known file: one request').toBe(1);
    n = drive.calls.length;
    await p.delete('devices/a.json');
    expect(drive.calls.length - n, 'delete a known file: one request').toBe(1);
    n = drive.calls.length;
    expect(await p.get('devices/a.json')).toBeNull();
    expect(drive.calls.length - n).toBe(1);
  });

  it('#54/AK3 a listing forgets files and folders that are gone', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    await p.put('devices/a.json', bytes('a'));
    await p.put('audio/x.mp3', bytes('x'));
    await p.put('audio/sub/y.mp3', bytes('y'));
    const file = drive.named('a.json')[0] as DriveFile;
    const audio = drive.named('audio')[0] as DriveFile;
    drive.files.delete(file.id);
    drive.files.delete(audio.id); // removed in Drive by another device or by hand
    await p.list('devices/');
    await p.list('');
    const n = drive.calls.length;
    expect(await p.get('devices/a.json')).toBeNull();
    expect(drive.calls.length - n, 'no request for the old ID').toBe(1);
    await p.put('audio/y.mp3', bytes('y'));
    expect(drive.paths.has('WoodshedPlayer/audio/y.mp3')).toBe(true);
    // a listing of a folder keeps what it knows of the folders below
    await p.list('audio/');
    const m = drive.calls.length;
    await p.put('audio/z.mp3', bytes('z'));
    expect(drive.calls.length - m, 'the folder is known: the file is listed and written').toBe(2);
  });

  it('#54/AK3 a listing keeps what is known of other folders and of deeper ones', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    await p.put('backup/dev/state-1.json', bytes('1'));
    await p.put('backup/a.json', bytes('a'));
    await p.put('devices/x.json', bytes('x'));
    await p.list('backup/a');
    await p.list('devices/x');
    const n = drive.calls.length;
    expect((await p.get('backup/dev/state-1.json'))?.bytes).toEqual(bytes('1'));
    expect((await p.get('devices/x.json'))?.bytes).toEqual(bytes('x'));
    expect(drive.calls.length - n, 'media only').toBe(2);
  });

  it('#54/AK3 a new device reads a file of a folder it never listed', async () => {
    const drive = new FakeDrive();
    await provider(drive).put('devices/a.json', bytes('a'));
    const fresh = provider(drive);
    expect((await fresh.get('devices/a.json'))?.bytes).toEqual(bytes('a'));
    expect(drive.roots).toHaveLength(1);
  });

  it('#54/AK3 reading creates no folder', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    await p.put('format.json', bytes('1'));
    expect(await p.get('nothing/a.json')).toBeNull();
    expect(await p.get('nothing/deeper/a.json')).toBeNull();
    expect(await p.list('nothing/')).toEqual([]);
    await p.delete('nothing/a.json');
    expect(drive.named('nothing')).toEqual([]);
  });

  it('#54/AK3 names with «/» or empty are left out; a hidden name gets its number at the end', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    await p.put('devices/x.json', bytes('x'));
    const devices = drive.named('devices')[0] as DriveFile;
    drive.addFile('a/b.json', devices.id, bytes('1'));
    drive.addFile('', devices.id, bytes('2'));
    drive.addFile('.hidden', devices.id, bytes('3'));
    drive.addFile('.hidden', devices.id, bytes('4'));
    expect((await p.list('devices/')).map((e) => e.name)).toEqual([
      'devices/x.json',
      'devices/.hidden',
      'devices/.hidden (1)',
    ]);
  });

  it('#54/AK3 entries without name, size or version', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    await p.put('d/x.json', bytes('x'));
    drive.respond = (c) =>
      c.url.searchParams.get('pageSize') === '1000'
        ? HttpReply.json(200, {
            files: [{ id: 'n1' }, { id: 'n2', name: 'a.json' }, { id: 'n3', name: 'b.json', size: 'x', version: 4 }],
          })
        : null;
    expect(await p.list('d/')).toEqual([
      { name: 'd/a.json', version: '', size: 0 },
      { name: 'd/b.json', version: '4', size: 0 },
    ]);
    drive.respond = (c) => (c.url.searchParams.get('pageSize') === '1000' ? HttpReply.json(200, {}) : null);
    expect(await p.list('d/')).toEqual([]);
  });

  it('#54/AK3 a file already gone when deleting is no error', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    await p.put('devices/a.json', bytes('a'));
    for (const f of drive.named('a.json')) drive.files.delete(f.id);
    await p.delete('devices/a.json');
    drive.respond = (c) => (c.method === 'DELETE' ? HttpReply.json(500, { error: { message: 'backend' } }) : null);
    await p.put('devices/b.json', bytes('b'));
    await expect(p.delete('devices/b.json')).rejects.toEqual(new CloudError('delete devices/b.json: 500 backend'));
    drive.respond = null;
    expect(drive.paths.has('WoodshedPlayer/devices/b.json')).toBe(true);
    const n = drive.calls.length;
    await p.delete('devices/b.json');
    expect(drive.calls.length - n, 'listed again, then deleted').toBe(2);
    expect(drive.paths.has('WoodshedPlayer/devices/b.json')).toBe(false);
  });

  it('#54/AK3 an error without details names its message', async () => {
    const drive = new FakeDrive();
    drive.respond = () => HttpReply.json(400, { error: { errors: [], message: 'bad request' } });
    await expect(provider(drive).list('devices/')).rejects.toEqual(new CloudError('find folder: 400 bad request'));
    drive.respond = () => HttpReply.json(400, { error: { errors: ['x'], message: 'm' } });
    await expect(provider(drive).list('devices/')).rejects.toEqual(new CloudError('find folder: 400 m'));
    drive.respond = () => HttpReply.json(400, { error: { errors: [[]], message: 'm' } });
    await expect(provider(drive).list('devices/')).rejects.toEqual(new CloudError('find folder: 400 m'));
    drive.respond = () => HttpReply.json(400, { error: { errors: [{}] } });
    await expect(provider(drive).list('devices/')).rejects.toEqual(new CloudError('find folder: 400'));
    drive.respond = () => HttpReply.json(400, { error: [{ message: 'm' }] });
    await expect(provider(drive).list('devices/')).rejects.toEqual(new CloudError('find folder: 400'));
    drive.respond = () => HttpReply.json(400, { error: null });
    await expect(provider(drive).list('devices/')).rejects.toEqual(new CloudError('find folder: 400'));
  });

  it('#54/AK3 blocks must be multiples of 256 KiB', () => {
    expect(
      () => new GoogleDriveProvider({ transport: new FakeDrive().transport(), auth: new FixedAuth(), chunkSize: 1000 }),
    ).toThrow(RangeError);
    const p = new GoogleDriveProvider({ transport: new FakeDrive().transport(), auth: new FixedAuth() });
    expect(p.chunkSize).toBe(8 * kib * kib);
    expect(p.resumableAbove).toBe(5 * kib * kib);
    expect(p.rootName).toBe('WoodshedPlayer');
  });
});

describe('#54/AK4 large files in blocks, continued after an abort', () => {
  it('#54/AK4 blocks of 256 KiB; after an abort the session goes on where it stopped', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    const data = big(700 * kib);
    let blocks = 0;
    drive.cut = (c) => c.url.searchParams.has('upload_id') && c.body !== null && ++blocks === 2;
    await expect(p.put('audio/big.mp3', data)).rejects.toBeInstanceOf(CloudOffline);
    expect(drive.paths.size).toBe(0);
    drive.cut = null;
    const sent = p.sentBytes;
    await p.put('audio/big.mp3', data);
    // only the rest went again: the first block was not sent twice
    expect(p.sentBytes - sent).toBe(700 * kib - 256 * kib);
    const ranges = drive.calls.map((c) => c.headers['Content-Range']).filter((r) => r !== undefined);
    expect(ranges).toEqual([
      `bytes 0-${256 * kib - 1}/${700 * kib}`,
      `bytes ${256 * kib}-${512 * kib - 1}/${700 * kib}`,
      `bytes */${700 * kib}`,
      `bytes ${256 * kib}-${512 * kib - 1}/${700 * kib}`,
      `bytes ${512 * kib}-${700 * kib - 1}/${700 * kib}`,
    ]);
    expect((await p.get('audio/big.mp3'))?.bytes).toEqual(data);
    expect(drive.named('big.mp3')).toHaveLength(1);
    const start = drive.calls.find((c) => c.url.searchParams.get('uploadType') === 'resumable') as HttpCall;
    expect(start.method).toBe('POST');
    expect(start.url.href).toBe(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id%2Cversion',
    );
    expect(start.headers['X-Upload-Content-Type']).toBe('application/octet-stream');
    expect(start.headers['X-Upload-Content-Length']).toBe(`${700 * kib}`);
    const block = drive.calls.find((c) => c.url.searchParams.has('upload_id') && c.body !== null) as HttpCall;
    expect(block.method).toBe('PUT');
    expect(block.headers['Content-Type']).toBe('application/octet-stream');
    expect(block.headers['Authorization']).toBe('Bearer token-1');
  });

  it('#54/AK4 a block received only in part is sent again from the reported range', async () => {
    const drive = new FakeDrive();
    drive.keepAtMost = 100 * kib;
    const p = provider(drive);
    const data = big(300 * kib);
    await p.put('audio/part.mp3', data);
    expect((await p.get('audio/part.mp3'))?.bytes).toEqual(data);
  });

  it('#54/AK4 a status query without Range starts from the beginning', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    const data = big(300 * kib);
    drive.cut = (c) => c.url.searchParams.has('upload_id') && c.body !== null;
    await expect(p.put('audio/a.mp3', data)).rejects.toBeInstanceOf(CloudOffline);
    drive.cut = null;
    const sent = p.sentBytes;
    await p.put('audio/a.mp3', data);
    expect(p.sentBytes - sent, 'the whole file').toBe(300 * kib);
    expect((await p.get('audio/a.mp3'))?.bytes).toEqual(data);
  });

  it('#54/AK4 an expired session starts again; an existing large file is updated in place', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    const data = big(600 * kib);
    let n = 0;
    drive.cut = (c) => c.url.searchParams.has('upload_id') && ++n === 2;
    await expect(p.put('audio/x.mp3', data)).rejects.toBeInstanceOf(CloudOffline);
    drive.cut = null;
    drive.sessions.clear(); // Google forgot the session
    await p.put('audio/x.mp3', data);
    expect((await p.get('audio/x.mp3'))?.bytes).toEqual(data);
    // the same name again (update): no second file
    const other = big(500 * kib);
    other[0] = 9;
    await p.put('audio/x.mp3', other);
    expect(drive.named('x.mp3')).toHaveLength(1);
    expect((await p.get('audio/x.mp3'))?.bytes).toEqual(other);
    const update = drive.calls
      .filter((c) => c.url.searchParams.get('uploadType') === 'resumable' && !c.url.searchParams.has('upload_id'))
      .at(-1) as HttpCall;
    expect(update.method).toBe('PATCH');
    expect(update.url.pathname).toBe(`/upload/drive/v3/files/${drive.named('x.mp3')[0]?.id}`);
    expect(JSON.parse(new TextDecoder().decode(update.body as Uint8Array))).toEqual({});
    // a session whose upload finished but whose answer got lost is not sent again
    const last = big(300 * kib);
    drive.cut = (c) => {
      if (!c.url.searchParams.has('upload_id') || c.body === null) return false;
      if (c.headers['Content-Range']?.startsWith(`bytes ${256 * kib}`) === true) {
        drive.cut = null;
        drive.answer(c); // the server takes the block, the answer is lost
        return true;
      }
      return false;
    };
    await expect(p.put('audio/y.mp3', last)).rejects.toBeInstanceOf(CloudOffline);
    const before = p.sentBytes;
    await p.put('audio/y.mp3', last);
    expect(p.sentBytes).toBe(before);
    expect((await p.get('audio/y.mp3'))?.bytes).toEqual(last);
  });

  it('#54/AK4 small files go in one request', async () => {
    const drive = new FakeDrive();
    const p = plain(drive);
    await p.put('audio/s.mp3', bytes('small'));
    expect(drive.calls.filter((c) => c.url.searchParams.get('uploadType') === 'multipart')).toHaveLength(1);
    expect(p.sentBytes).toBe(0);
  });
});

describe('#54/AK4 upload sessions', () => {
  it('#54/AK4 exactly at the limit one request, above it in blocks', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    await p.put('audio/a.mp3', big(100 * kib));
    expect(p.sentBytes).toBe(0);
    await p.put('audio/b.mp3', big(100 * kib + 1));
    expect(p.sentBytes).toBe(100 * kib + 1);
  });

  it('#54/AK4 a finished session is never used for the next file of that name', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    // the answer of the last block is lost: the status query finishes it
    let lose = true;
    drive.cut = (c) => {
      if (
        lose &&
        c.url.searchParams.has('upload_id') &&
        c.headers['Content-Range']?.startsWith(`bytes ${256 * kib}`) === true
      ) {
        lose = false;
        drive.answer(c);
        return true;
      }
      return false;
    };
    await expect(p.put('audio/a.mp3', big(300 * kib))).rejects.toBeInstanceOf(CloudOffline);
    await p.put('audio/a.mp3', big(300 * kib));
    // the same name and size with other contents goes up anew, once by status query, once after blocks
    const other = big(300 * kib, 11);
    await p.put('audio/a.mp3', other);
    expect((await p.get('audio/a.mp3'))?.bytes).toEqual(other);
    const third = big(300 * kib, 13);
    await p.put('audio/a.mp3', third);
    expect((await p.get('audio/a.mp3'))?.bytes).toEqual(third);
    expect(drive.named('a.mp3')).toHaveLength(1);
  });

  it('#54/AK4 a session of another size is not continued', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    drive.cut = (c) => c.url.searchParams.has('upload_id') && c.body !== null;
    await expect(p.put('audio/a.mp3', big(300 * kib))).rejects.toBeInstanceOf(CloudOffline);
    drive.cut = null;
    const data = big(400 * kib);
    await p.put('audio/a.mp3', data);
    expect(drive.calls.filter((c) => c.headers['Content-Range']?.includes('*') === true)).toEqual([]);
    expect((await p.get('audio/a.mp3'))?.bytes).toEqual(data);
  });

  it('#54/AK4 a server error in a block keeps the session: the next try goes on', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    let blocks = 0;
    drive.respond = (c) =>
      c.url.searchParams.has('upload_id') && c.body !== null && ++blocks === 2
        ? HttpReply.json(503, { error: 'busy' })
        : null;
    const data = big(600 * kib);
    await expect(p.put('audio/a.mp3', data)).rejects.toEqual(new CloudError('upload of audio/a.mp3: 503'));
    const sent = p.sentBytes;
    await p.put('audio/a.mp3', data);
    expect(p.sentBytes - sent).toBe(600 * kib - 256 * kib);
    expect((await p.get('audio/a.mp3'))?.bytes).toEqual(data);
  });

  it('#54/AK4 an expired session in the middle starts again on the next try', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    let blocks = 0;
    drive.respond = (c) => {
      if (c.url.searchParams.has('upload_id') && c.body !== null && ++blocks === 2) {
        drive.sessions.clear();
        return HttpReply.json(404, { error: 'gone' });
      }
      return null;
    };
    const data = big(600 * kib);
    await expect(p.put('audio/a.mp3', data)).rejects.toBeInstanceOf(CloudError);
    await p.put('audio/a.mp3', data);
    expect((await p.get('audio/a.mp3'))?.bytes).toEqual(data);
  });

  it('#54/AK4 a session that cannot start is a CloudError', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    drive.respond = (c) => (c.url.searchParams.get('uploadType') === 'resumable' ? new HttpReply(200) : null);
    await expect(p.put('audio/a.mp3', big(200 * kib))).rejects.toEqual(
      new CloudError('start upload of audio/a.mp3: 200'),
    );
    drive.respond = (c) =>
      c.url.searchParams.get('uploadType') === 'resumable'
        ? new HttpReply(500, { headers: { Location: 'https://x.test/' } })
        : null;
    await expect(p.put('audio/a.mp3', big(200 * kib))).rejects.toEqual(
      new CloudError('start upload of audio/a.mp3: 500'),
    );
  });
});

describe('#54/AK5 a refused token', () => {
  it('#54/AK5 desktop: Google refuses the token (401): renewed and the request repeated once', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    await secrets.write(DesktopGoogleAuth.refreshKey, 'refresh-a');
    drive.refresh.set('refresh-a', 'x');
    const auth = new DesktopGoogleAuth({ transport: drive.transport(), secrets, openBrowser: async () => {} });
    await auth.load();
    const p = plain(drive, auth);
    await p.put('format.json', bytes('1'));
    drive.valid.clear(); // all access tokens revoked at Google
    await p.put('format.json', bytes('2'));
    expect((await p.get('format.json'))?.bytes).toEqual(bytes('2'));
  });

  it('#54/AK5 a token refused twice asks to sign in', async () => {
    const drive = new FakeDrive();
    const auth = new FixedAuth('stale');
    const p = plain(drive, auth);
    await expect(p.list('x/')).rejects.toEqual(new CloudSignInRequired('token refused'));
    expect(auth.rejections).toBe(2);
    expect(drive.calls).toHaveLength(2);
  });

  it('#54/AK5 desktop: refresh refused: no further requests', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    await secrets.write(DesktopGoogleAuth.refreshKey, 'revoked');
    const auth = new DesktopGoogleAuth({ transport: drive.transport(), secrets, openBrowser: async () => {} });
    await auth.load();
    const p = plain(drive, auth);
    await expect(p.list('devices/')).rejects.toBeInstanceOf(CloudSignInRequired);
    expect(auth.needsSignIn).toBe(true);
    const n = drive.calls.length;
    await expect(p.list('devices/')).rejects.toBeInstanceOf(CloudSignInRequired);
    expect(drive.calls.length, 'no request without sign-in').toBe(n);
  });
});

describe('#54/AK11 a closed provider sends nothing', () => {
  it('#54/AK11 no token is asked for and no request goes out', async () => {
    const drive = new FakeDrive();
    const auth = new CountingAuth();
    const transport = drive.transport();
    const p = new GoogleDriveProvider({ transport, auth });
    await p.put('a.json', bytes('a'));
    const asked = auth.asked;
    const n = drive.calls.length;
    p.close();
    expect(transport.closed).toBe(true);
    await expect(p.list('')).rejects.toEqual(new CloudSignInRequired('signed out'));
    expect(auth.asked).toBe(asked);
    expect(drive.calls).toHaveLength(n);
  });

  it('#54/AK11 a cut-off upload is not continued after closing', async () => {
    const drive = new FakeDrive();
    const transport = drive.transport();
    const p = new GoogleDriveProvider({
      transport,
      auth: new FixedAuth(),
      resumableAbove: 100 * kib,
      chunkSize: 256 * kib,
    });
    drive.cut = (c) => c.url.searchParams.has('upload_id') && c.body !== null;
    await expect(p.put('audio/a.mp3', big(300 * kib))).rejects.toBeInstanceOf(CloudOffline);
    drive.cut = null;
    p.close();
    await expect(p.put('audio/a.mp3', big(300 * kib))).rejects.toBeInstanceOf(CloudSignInRequired);
  });
});

describe('#54/AK3 requests of the provider in detail', () => {
  it('#54/AK3 the first write into a new folder: no request too many; a second device creates no folder', async () => {
    const drive = new FakeDrive();
    await plain(drive).put('sub/a.json', bytes('a'));
    // find root, create it, find it again, list it, create «sub», list «sub», multipart
    expect(drive.calls).toHaveLength(7);
    const n = drive.calls.length;
    await plain(drive).put('sub/b.json', bytes('b'));
    const later = drive.calls.slice(n);
    expect(later.filter((c) => c.method === 'POST' && c.url.pathname === '/drive/v3/files')).toEqual([]);
    expect(later.filter((c) => c.method === 'DELETE')).toEqual([]);
  });

  it('#54/AK3 a listing walks only folders that can hold a match', async () => {
    const drive = new FakeDrive();
    const p = plain(drive);
    await p.put('audio/a.mp3', bytes('a'));
    await p.put('backup/x.json', bytes('x'));
    const n = drive.calls.length;
    expect((await p.list('aud')).map((e) => e.name)).toEqual(['audio/a.mp3']);
    expect(drive.calls.length - n, 'the root and «audio»').toBe(2);
  });

  it('#54/AK3 reading uses GET, a file gone twice is null after two tries', async () => {
    const drive = new FakeDrive();
    const p = plain(drive);
    await p.put('a.json', bytes('a'));
    await p.get('a.json');
    expect(drive.calls.at(-1)?.method).toBe('GET');
    expect(drive.calls.at(-1)?.url.href).toBe(
      `https://www.googleapis.com/drive/v3/files/${drive.named('a.json')[0]?.id}?alt=media`,
    );
    drive.respond = (c) => (c.url.searchParams.get('alt') === 'media' ? HttpReply.json(404, {}) : null);
    expect(await p.get('a.json')).toBeNull();
    expect(drive.calls.filter((c) => c.url.searchParams.get('alt') === 'media')).toHaveLength(3);
    await p.quota();
    expect(drive.calls.at(-1)?.method).toBe('GET');
  });

  it('#54/AK3 a file written without an ID in the answer is asked for under an empty ID', async () => {
    const drive = new FakeDrive();
    const p = plain(drive);
    drive.respond = (c) =>
      c.url.searchParams.get('uploadType') === 'multipart' ? HttpReply.json(200, { version: '1' }) : null;
    await p.put('b.json', bytes('b'));
    drive.respond = null;
    await p.get('b.json');
    expect(drive.calls.find((c) => c.url.searchParams.get('alt') === 'media')?.url.pathname).toBe('/drive/v3/files/');
  });

  it('#54/AK3 a quota of 0 is 0; an error list with a null entry names the message', async () => {
    const drive = new FakeDrive();
    drive.respond = () => HttpReply.json(200, { storageQuota: { usage: '1', limit: '0' } });
    expect(await plain(drive).quota()).toEqual({ used: 1, total: 0 });
    drive.respond = () => HttpReply.json(400, { error: { errors: [null], message: 'm' } });
    await expect(plain(drive).list('a/')).rejects.toEqual(new CloudError('find folder: 400 m'));
    expect(
      () => new GoogleDriveProvider({ transport: drive.transport(), auth: new FixedAuth(), chunkSize: 1 }),
    ).toThrow('Drive wants 256 KiB multiples');
  });

  it('#54/AK4 a large new file lands in its folder; the status query is a PUT', async () => {
    const drive = new FakeDrive();
    const p = provider(drive);
    drive.cut = (c) => c.url.searchParams.has('upload_id') && c.body !== null;
    await expect(p.put('audio/big.mp3', big(300 * kib))).rejects.toBeInstanceOf(CloudOffline);
    drive.cut = null;
    await p.put('audio/big.mp3', big(300 * kib));
    expect(drive.paths).toEqual(new Set(['WoodshedPlayer/audio/big.mp3']));
    const status = drive.calls.find((c) => c.headers['Content-Range']?.includes('*') === true);
    expect(status?.method).toBe('PUT');
    expect(status?.body).toBeNull();
  });
});
