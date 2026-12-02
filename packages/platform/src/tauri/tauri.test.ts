// #172: the Tauri side of the platform against a stand-in of the commands of the app (src/platform.rs: binary answers
// with a «found» byte, the name of a write in the header x-name). The commands themselves are tested with cargo test
// (src/files.rs, src/secrets.rs: fixtures, keychain).
import { describe, expect, it, vi } from 'vitest';
import { parseBuildInfo } from '../build-info.ts';
import type { Platform } from '../types.ts';
import { fileStoreSuite } from '../testing/file-store-suite.ts';
import { parseFound, tauriIpc, type Ipc, type InvokeArgs } from './ipc.ts';
import { TauriFileStore } from './tauri-file-store.ts';
import { TauriPlatform } from './tauri-platform.ts';
import { TauriSecretStore } from './tauri-secret-store.ts';

const found = (bytes: Uint8Array | null | undefined) => {
  const out = new Uint8Array((bytes?.length ?? 0) + 1);
  if (bytes) {
    out[0] = 1;
    out.set(bytes, 1);
  }
  return out.buffer;
};

/** The commands of the app over a map of files, a map of secrets and a list of picked files. */
class FakeApp implements Ipc {
  readonly files = new Map<string, Uint8Array>();
  readonly secrets = new Map<string, string>();
  readonly picked = new Map<string, Uint8Array>();
  readonly calls: [string, unknown, unknown][] = [];
  dirs: [string, string, string] = ['/data/WoodshedPlayer', '/data', '/data/Recordings'];
  secretsAvailable: boolean | Error = true;

  async invoke(cmd: string, args?: InvokeArgs, headers?: Record<string, string>): Promise<unknown> {
    this.calls.push([cmd, args, headers]);
    const a = (args ?? {}) as Record<string, string>;
    switch (cmd) {
      case 'files_dirs':
        return this.dirs;
      case 'files_read':
        return found(this.files.get(a['name'] as string));
      case 'files_write':
        this.files.set(
          decodeURIComponent((headers as Record<string, string>)['x-name'] as string),
          (args as Uint8Array).slice(),
        );
        return null;
      case 'files_exists':
        return this.files.has(a['name'] as string);
      case 'files_delete':
        this.files.delete(a['name'] as string);
        return null;
      case 'files_rename': {
        const bytes = this.files.get(a['from'] as string);
        if (!bytes) throw 'No such file or directory';
        this.files.delete(a['from'] as string);
        this.files.set(a['to'] as string, bytes);
        return null;
      }
      case 'files_size':
        return this.files.get(a['name'] as string)?.length ?? null;
      case 'files_storage_info':
        return { used: [...this.files.values()].reduce((n, b) => n + b.length, 0) };
      case 'secret_available':
        if (this.secretsAvailable instanceof Error) throw this.secretsAvailable;
        return this.secretsAvailable;
      case 'secret_read':
        return this.secrets.get(a['key'] as string) ?? null;
      case 'secret_write':
        this.secrets.set(a['key'] as string, a['value'] as string);
        return null;
      case 'secret_delete':
        this.secrets.delete(a['key'] as string);
        return null;
      case 'pick_audio_files':
        return [...this.picked.keys()];
      case 'read_picked':
        if (!this.picked.has(a['path'] as string)) throw 'not picked';
        return found(this.picked.get(a['path'] as string));
      case 'pick_folder':
        return a['prompt'] === 'Export' ? '/Users/x/Music' : null;
    }
    throw new Error(`unknown command ${cmd}`);
  }
}

fileStoreSuite('Tauri', async () => TauriFileStore.open(new FakeApp()));

describe('#172 Tauri file store', () => {
  it('sends names with any characters in the header, encoded', async () => {
    const app = new FakeApp();
    const store = await TauriFileStore.open(app);
    await store.write('Recordings/Übung 1.m4a', new Uint8Array([1]));
    expect(app.calls.at(-1)?.[2]).toEqual({ 'x-name': 'Recordings%2F%C3%9Cbung%201.m4a' });
    expect(app.files.has('Recordings/Übung 1.m4a')).toBe(true);
  });

  it('paths on the device for the audio core, with the separator of the system', async () => {
    const store = await TauriFileStore.open(new FakeApp());
    expect(store.base).toBe('/data/WoodshedPlayer');
    expect(store.locate('Tracks/a.wav')).toBe('/data/WoodshedPlayer/Tracks/a.wav');
    expect(store.localPath('library.json')).toBe('/data/WoodshedPlayer/library.json');
    const windows = new FakeApp();
    windows.dirs = ['C:\\Users\\x\\AppData\\Local\\WoodshedPlayer', 'C:\\Users\\x\\AppData\\Local', ''];
    const plain = new FakeApp();
    plain.dirs = ['data', '', ''];
    expect((await TauriFileStore.open(plain)).locate('Tracks/a.wav')).toBe('data/Tracks/a.wav');
    expect((await TauriFileStore.open(windows)).locate('Tracks/a.wav')).toBe(
      'C:\\Users\\x\\AppData\\Local\\WoodshedPlayer\\Tracks\\a.wav',
    );
  });

  it('storage used by the library folder; no persistence to ask for', async () => {
    const app = new FakeApp();
    const store = await TauriFileStore.open(app);
    await store.write('a', new Uint8Array(5));
    expect(await store.storageInfo()).toEqual({ used: 5 });
    expect(await store.requestPersistence()).toBeNull();
  });
});

describe('#172/AK3 Tauri secret store', () => {
  it('reads, writes and deletes through the commands', async () => {
    const app = new FakeApp();
    app.secrets.set('google.refreshToken', 'from-flutter');
    const store = new TauriSecretStore(app);
    expect(await store.read('google.refreshToken')).toBe('from-flutter');
    expect(await store.read('google.pending')).toBeNull();
    await store.write('google.pending', 'p');
    expect(app.secrets.get('google.pending')).toBe('p');
    await store.delete('google.pending');
    expect(app.secrets.has('google.pending')).toBe(false);
  });

  it('#161/AK2 available only where the store answers', async () => {
    const app = new FakeApp();
    const store = new TauriSecretStore(app);
    expect(await store.available()).toBe(true);
    app.secretsAvailable = false;
    expect(await store.available()).toBe(false);
    app.secretsAvailable = new Error('no command');
    expect(await store.available()).toBe(false);
  });
});

describe('#172 Tauri platform', () => {
  const build = parseBuildInfo('v1', '2026-12-02', 'abc');

  it('picks files and reads only picked ones', async () => {
    const app = new FakeApp();
    app.picked.set('/Users/x/a.mp3', new Uint8Array([9]));
    const p = new TauriPlatform(app, build);
    expect(await p.pickAudioFiles()).toEqual(['/Users/x/a.mp3']);
    expect(await p.readPicked('/Users/x/a.mp3')).toEqual(new Uint8Array([9]));
    await expect(p.readPicked('/etc/passwd')).rejects.toBe('not picked');
    expect(await p.pickFolder('Export')).toBe('/Users/x/Music');
    expect(await p.pickFolder('Cancel')).toBeNull();
  });

  it('folders of the Flutter app', async () => {
    const p = new TauriPlatform(new FakeApp(), build);
    expect(await p.supportDir()).toBe('/data');
    expect(await p.recordingsDir()).toBe('/data/Recordings');
  });

  it('what follows in M9 does nothing yet', async () => {
    const p: Platform = new TauriPlatform(new FakeApp(), build);
    expect(p.hasMenuBar).toBe(false);
    expect(await p.microphoneAccess()).toBe(true);
    expect(await p.commandSocket()).toBeNull();
    expect(await p.buildInfo()).toBe(build);
    expect(() => {
      p.keepAwake(true);
      p.onFileDrag(null);
      p.showWindowTitle('x');
      p.localizeMenuBar({});
      p.showWindowAppearance('light');
    }).not.toThrow();
    await expect(p.openUrl('https://example.org')).resolves.toBeUndefined();
  });
});

describe('#172 IPC', () => {
  it('the «found» byte of binary answers', () => {
    expect(parseFound(new Uint8Array([0]).buffer)).toBeNull();
    expect(parseFound(new Uint8Array([1, 7, 8]).buffer)).toEqual(new Uint8Array([7, 8]));
    expect(parseFound(new Uint8Array([1]).buffer)).toEqual(new Uint8Array());
    expect(parseFound(new Uint8Array([]).buffer)).toBeNull();
  });

  it('the real IPC calls the commands of the app', async () => {
    expect(typeof tauriIpc().invoke).toBe('function');
    vi.resetModules();
    const invoke = vi.fn(async () => 'done');
    vi.doMock('@tauri-apps/api/core', () => ({ invoke }));
    const ipc = (await import('./ipc.ts')).tauriIpc();
    expect(await ipc.invoke('files_exists', { name: 'a' })).toBe('done');
    await ipc.invoke('files_write', new Uint8Array([1]), { 'x-name': 'a' });
    expect(invoke.mock.calls).toEqual([
      ['files_exists', { name: 'a' }, undefined],
      ['files_write', new Uint8Array([1]), { headers: { 'x-name': 'a' } }],
    ]);
    vi.doUnmock('@tauri-apps/api/core');
  });
});
