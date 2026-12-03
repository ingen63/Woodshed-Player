// #172: the Tauri side of the platform against a stand-in of the commands of the app (src/platform.rs: binary answers
// with a «found» byte, the name of a write in the header x-name). The commands themselves are tested with cargo test
// (src/files.rs, src/secrets.rs: fixtures, keychain).
import { describe, expect, it, vi } from 'vitest';
import { parseBuildInfo } from '../build-info.ts';
import type { FileDragEvent, MenuCommand, Platform } from '../types.ts';
import { fileStoreSuite } from '../testing/file-store-suite.ts';
import { parseFound, tauriIpc, tauriListen, type Ipc, type InvokeArgs, type Listen } from './ipc.ts';
import { TauriFileStore } from './tauri-file-store.ts';
import { audioPaths, AUDIO_EXTENSIONS, DRAG_EVENTS, MENU_EVENT, TauriPlatform } from './tauri-platform.ts';
import { TauriSecretStore } from './tauri-secret-store.ts';
import { TauriExportFolder } from './tauri-export-folder.ts';
import { CLI_EVENTS, TauriCommandConnections } from './tauri-command-connections.ts';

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
  /** #176: the window commands fail (no window). */
  windowFails = false;
  /** #113/AK4: the answer of macOS about the microphone, or a failed command. */
  microphone: boolean | Error = true;

  async invoke(cmd: string, args?: InvokeArgs, headers?: Record<string, string>): Promise<unknown> {
    this.calls.push([cmd, args, headers]);
    const a = (args ?? {}) as Record<string, string>;
    switch (cmd) {
      case 'microphone_access':
        if (this.microphone instanceof Error) throw this.microphone;
        return this.microphone;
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
      case 'plugin:window|set_title':
      case 'plugin:window|set_theme':
      case 'set_app_menu':
        if (this.windowFails) throw new Error('no window');
        return null;
      case 'open_url':
        if (!a['url']?.startsWith('https://')) throw 'not an https link';
        return null;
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

  it('#113/AK4 the microphone as macOS answers; a failed question leaves it to the core', async () => {
    const app = new FakeApp();
    const p = new TauriPlatform(app, build);
    app.microphone = false;
    expect(await p.microphoneAccess()).toBe(false);
    app.microphone = new Error('no command');
    expect(await p.microphoneAccess()).toBe(true);
    expect(app.calls.filter(([c]) => c === 'microphone_access')).toHaveLength(2);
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

/** The events of the app: handlers by event, subscriptions answered at once or held until `answer`. */
class FakeEvents {
  readonly handlers = new Map<string, ((payload: unknown) => void)[]>();
  stopped = 0;
  hold = false;
  readonly held: (() => void)[] = [];
  readonly listen: Listen = (event, handler) => {
    const subscribe = (): (() => void) => {
      const list = this.handlers.get(event) ?? [];
      list.push(handler);
      this.handlers.set(event, list);
      return () => {
        this.stopped++;
        const l = this.handlers.get(event) ?? [];
        l.splice(l.indexOf(handler), 1);
      };
    };
    if (!this.hold) return Promise.resolve(subscribe());
    return new Promise((resolve) => this.held.push(() => resolve(subscribe())));
  };
  emit(event: string, payload: unknown): void {
    for (const h of [...(this.handlers.get(event) ?? [])]) h(payload);
  }
  count(event: string): number {
    return this.handlers.get(event)?.length ?? 0;
  }
  answer(): void {
    for (const a of this.held.splice(0)) a();
  }
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('#176 the window of the desktop app', () => {
  const build = parseBuildInfo('v1', '2026-12-02', 'abc');

  it('title and appearance go to the window «main»; «system» follows the system', () => {
    const app = new FakeApp();
    const p = new TauriPlatform(app, build);
    p.showWindowTitle('Woodshed Player 2.0.0');
    p.showWindowAppearance('light');
    p.showWindowAppearance('dark');
    p.showWindowAppearance('system');
    expect(app.calls).toEqual([
      ['plugin:window|set_title', { label: 'main', value: 'Woodshed Player 2.0.0' }, undefined],
      ['plugin:window|set_theme', { label: 'main', value: 'light' }, undefined],
      ['plugin:window|set_theme', { label: 'main', value: 'dark' }, undefined],
      ['plugin:window|set_theme', { label: 'main', value: null }, undefined],
    ]);
  });

  it('a failing window command does not disturb the app', async () => {
    const app = new FakeApp();
    app.windowFails = true;
    const p = new TauriPlatform(app, build, { mac: true });
    expect(() => {
      p.showWindowTitle('x');
      p.showWindowAppearance('dark');
      p.localizeMenuBar({ quit: 'Quit' });
    }).not.toThrow();
    await tick();
    expect(app.calls.length).toBe(3);
  });

  it('#50/AK6 links go to the app, which opens only https', async () => {
    const app = new FakeApp();
    const p = new TauriPlatform(app, build);
    await p.openUrl('https://example.org/a');
    expect(app.calls).toEqual([['open_url', { url: 'https://example.org/a' }, undefined]]);
    await expect(p.openUrl('file:///etc/passwd')).rejects.toBe('not an https link');
  });

  it('#144/AK1 only macOS has the menu bar; it gets the titles of the UI language', () => {
    const mac = new FakeApp();
    const p = new TauriPlatform(mac, build, { mac: true });
    expect(p.hasMenuBar).toBe(true);
    p.localizeMenuBar({ quit: 'Beenden' });
    expect(mac.calls).toEqual([['set_app_menu', { titles: { quit: 'Beenden' } }, undefined]]);
    const other = new FakeApp();
    const w = new TauriPlatform(other, build, { mac: false });
    expect(w.hasMenuBar).toBe(false);
    w.localizeMenuBar({ quit: 'Beenden' });
    expect(other.calls).toEqual([]);
  });
});

describe('#144 the items of the app in the menu bar', () => {
  const build = parseBuildInfo(null, null, null);

  it('About, Help and Keyboard Shortcuts reach the handler; other payloads not', async () => {
    const events = new FakeEvents();
    const p = new TauriPlatform(new FakeApp(), build, { mac: true, listen: events.listen });
    const got: MenuCommand[] = [];
    p.onMenuCommand((c) => got.push(c));
    await tick();
    expect(MENU_EVENT).toBe('menu-command');
    for (const c of ['about', 'help', 'shortcuts', 'quit', 7, null]) events.emit(MENU_EVENT, c);
    expect(got).toEqual(['about', 'help', 'shortcuts']);
  });

  it('a new handler replaces the old one; null stops', async () => {
    const events = new FakeEvents();
    const p = new TauriPlatform(new FakeApp(), build, { mac: true, listen: events.listen });
    const first: MenuCommand[] = [];
    const second: MenuCommand[] = [];
    p.onMenuCommand((c) => first.push(c));
    await tick();
    p.onMenuCommand((c) => second.push(c));
    await tick();
    events.emit(MENU_EVENT, 'about');
    expect([first, second]).toEqual([[], ['about']]);
    expect(events.count(MENU_EVENT)).toBe(1);
    p.onMenuCommand(null);
    expect(events.count(MENU_EVENT)).toBe(0);
  });

  it('a subscription that comes back after its handler was replaced stops at once', async () => {
    const events = new FakeEvents();
    events.hold = true;
    const p = new TauriPlatform(new FakeApp(), build, { mac: true, listen: events.listen });
    const got: MenuCommand[] = [];
    p.onMenuCommand((c) => got.push(c));
    p.onMenuCommand(null);
    events.answer();
    await tick();
    events.emit(MENU_EVENT, 'about');
    expect(got).toEqual([]);
    expect(events.count(MENU_EVENT)).toBe(0);
  });

  it('without events nothing is heard', () => {
    const p = new TauriPlatform(new FakeApp(), build, { mac: true });
    expect(() => p.onMenuCommand(() => undefined)).not.toThrow();
  });
});

describe('#22, #121 files dragged over the window', () => {
  const build = parseBuildInfo(null, null, null);

  async function dragging(ratio = 2): Promise<{ events: FakeEvents; got: FileDragEvent[]; p: TauriPlatform }> {
    const events = new FakeEvents();
    const p = new TauriPlatform(new FakeApp(), build, { listen: events.listen, pixelRatio: () => ratio });
    const got: FileDragEvent[] = [];
    p.onFileDrag((e) => got.push(e));
    await tick();
    return { events, got, p };
  }

  it('audio files: over in CSS pixels, then the drop with the audio files only', async () => {
    const { events, got } = await dragging();
    events.emit(DRAG_EVENTS.enter, { paths: ['/m/a.mp3', '/m/notes.txt'], position: { x: 200, y: 100 } });
    events.emit(DRAG_EVENTS.over, { position: { x: 220, y: 120 } });
    events.emit(DRAG_EVENTS.drop, { paths: ['/m/a.mp3', '/m/notes.txt'], position: { x: 220, y: 120 } });
    expect(got).toEqual([
      { kind: 'over', position: { x: 100, y: 50 } },
      { kind: 'over', position: { x: 110, y: 60 } },
      { kind: 'drop', paths: ['/m/a.mp3'], position: { x: 110, y: 60 } },
    ]);
  });

  it('a drag without audio files is not reported; its drop ends as a leave', async () => {
    const { events, got } = await dragging();
    events.emit(DRAG_EVENTS.enter, { paths: ['/m/notes.txt'], position: { x: 1, y: 1 } });
    events.emit(DRAG_EVENTS.over, { position: { x: 2, y: 2 } });
    events.emit(DRAG_EVENTS.drop, { paths: ['/m/notes.txt'], position: { x: 2, y: 2 } });
    expect(got).toEqual([{ kind: 'leave' }]);
  });

  it('after a drop or a leave the next drag starts without audio', async () => {
    const { events, got } = await dragging(1);
    events.emit(DRAG_EVENTS.enter, { paths: ['/m/a.wav'], position: { x: 1, y: 1 } });
    events.emit(DRAG_EVENTS.leave, null);
    events.emit(DRAG_EVENTS.over, { position: { x: 3, y: 3 } });
    events.emit(DRAG_EVENTS.enter, { paths: ['/m/a.wav'], position: { x: 1, y: 1 } });
    events.emit(DRAG_EVENTS.drop, { paths: ['/m/a.wav'], position: null });
    events.emit(DRAG_EVENTS.over, { position: { x: 4, y: 4 } });
    expect(got).toEqual([
      { kind: 'over', position: { x: 1, y: 1 } },
      { kind: 'leave' },
      { kind: 'over', position: { x: 1, y: 1 } },
      { kind: 'drop', paths: ['/m/a.wav'], position: null },
    ]);
  });

  it('a drag over the window before its enter is not reported; a null payload drops as a leave', async () => {
    const { events, got } = await dragging(1);
    events.emit(DRAG_EVENTS.over, { position: { x: 1, y: 1 } });
    events.emit(DRAG_EVENTS.drop, null);
    expect(got).toEqual([{ kind: 'leave' }]);
  });

  it('a drag subscription that comes back after its handler was replaced stops at once', async () => {
    const events = new FakeEvents();
    events.hold = true;
    const p = new TauriPlatform(new FakeApp(), build, { listen: events.listen, pixelRatio: () => 1 });
    const got: FileDragEvent[] = [];
    p.onFileDrag((e) => got.push(e));
    p.onFileDrag(null);
    events.answer();
    await tick();
    events.emit(DRAG_EVENTS.leave, null);
    expect(got).toEqual([]);
    for (const e of Object.values(DRAG_EVENTS)) expect(events.count(e)).toBe(0);
  });

  it('payloads without a position or paths', async () => {
    const { events, got } = await dragging(1);
    events.emit(DRAG_EVENTS.enter, { paths: ['/m/a.wav'] });
    events.emit(DRAG_EVENTS.over, { position: { x: '1', y: 2 } });
    events.emit(DRAG_EVENTS.over, { position: { x: 1, y: '2' } });
    events.emit(DRAG_EVENTS.over, null);
    events.emit(DRAG_EVENTS.drop, { paths: 'a.mp3', position: { x: 1, y: 2 } });
    events.emit(DRAG_EVENTS.enter, { paths: ['/m/a.wav', 3] });
    events.emit(DRAG_EVENTS.drop, { paths: ['/m/a.wav', 3], position: { x: 1, y: 2 } });
    expect(got).toEqual([{ kind: 'leave' }, { kind: 'drop', paths: ['/m/a.wav'], position: { x: 1, y: 2 } }]);
  });

  it('the four events of Tauri; null stops them; without events nothing', async () => {
    expect(DRAG_EVENTS).toEqual({
      enter: 'tauri://drag-enter',
      over: 'tauri://drag-over',
      drop: 'tauri://drag-drop',
      leave: 'tauri://drag-leave',
    });
    const { events, p } = await dragging();
    for (const e of Object.values(DRAG_EVENTS)) expect(events.count(e)).toBe(1);
    p.onFileDrag(null);
    for (const e of Object.values(DRAG_EVENTS)) expect(events.count(e)).toBe(0);
    expect(events.stopped).toBe(4);
    const without = new TauriPlatform(new FakeApp(), build);
    expect(() => without.onFileDrag(() => undefined)).not.toThrow();
  });

  it('without a pixel ratio Tauri positions are taken as they are', async () => {
    const events = new FakeEvents();
    const p = new TauriPlatform(new FakeApp(), build, { listen: events.listen });
    const got: FileDragEvent[] = [];
    p.onFileDrag((e) => got.push(e));
    await tick();
    events.emit(DRAG_EVENTS.enter, { paths: ['/m/a.mp3'], position: { x: 8, y: 6 } });
    expect(got).toEqual([{ kind: 'over', position: { x: 8, y: 6 } }]);
  });

  it('audio files by extension, as the dialog of the app', () => {
    expect(AUDIO_EXTENSIONS).toEqual(['mp3', 'm4a', 'aac', 'wav', 'aif', 'aiff', 'flac', 'caf']);
    expect(
      audioPaths([
        '/a/b.MP3',
        'C:\\Music\\c.flac',
        'C:\\Mu.sic\\readme',
        '/x.y/notes.txt',
        '/x.mp3/song',
        '/a/.mp3',
        'plain.wav',
        '/a/b.caf',
      ]),
    ).toEqual(['/a/b.MP3', 'C:\\Music\\c.flac', 'plain.wav', '/a/b.caf']);
  });
});

describe('#176 the events of Tauri', () => {
  it('tauriListen hears the payload of the event', async () => {
    vi.resetModules();
    const unlisten = vi.fn();
    const listen = vi.fn(async (_e: string, h: (e: { payload: unknown }) => void) => {
      h({ payload: 'about' });
      return unlisten;
    });
    vi.doMock('@tauri-apps/api/event', () => ({ listen }));
    const got: unknown[] = [];
    const stop = await (await import('./ipc.ts')).tauriListen()('menu-command', (p) => got.push(p));
    expect(got).toEqual(['about']);
    expect(listen.mock.calls[0]?.[0]).toBe('menu-command');
    stop();
    expect(unlisten).toHaveBeenCalledTimes(1);
    vi.doUnmock('@tauri-apps/api/event');
    expect(typeof tauriListen()).toBe('function');
  });
});

describe('#141 the folder of an export', () => {
  /** The commands of src-tauri/src/export.rs over a map of files. */
  class FakeExport implements Ipc {
    readonly files = new Map<string, Uint8Array>();
    readonly calls: [string, unknown, unknown][] = [];
    async invoke(cmd: string, args?: InvokeArgs, headers?: Record<string, string>): Promise<unknown> {
      this.calls.push([cmd, args, headers]);
      const a = (args ?? {}) as Record<string, string>;
      switch (cmd) {
        case 'export_list':
          if (a['folder'] !== '/out') throw 'not a folder picked for the export';
          return [...this.files.keys()].map((p) => p.slice('/out/'.length));
        case 'export_read': {
          const b = this.files.get(a['path'] as string);
          if (b === undefined) throw 'missing';
          return b.slice().buffer;
        }
        case 'export_write':
          this.files.set(
            decodeURIComponent((headers as Record<string, string>)['x-path'] as string),
            (args as Uint8Array).slice(),
          );
          return null;
        case 'export_remove':
          this.files.delete(a['path'] as string);
          return null;
      }
      throw new Error(`unknown command ${cmd}`);
    }
  }

  it('lists, writes, reads and removes through the app; names with any characters in the header', async () => {
    const ipc = new FakeExport();
    const f = new TauriExportFolder(ipc, true);
    expect(f.caseInsensitive).toBe(true);
    expect(new TauriExportFolder(ipc, false).caseInsensitive).toBe(false);
    await f.write('/out/Übung – 1.mp3', new Uint8Array([1, 2]));
    expect(ipc.calls.at(-1)?.[2]).toEqual({ 'x-path': '%2Fout%2F%C3%9Cbung%20%E2%80%93%201.mp3' });
    expect(await f.list('/out')).toEqual(['Übung – 1.mp3']);
    expect(await f.read('/out/Übung – 1.mp3')).toEqual(new Uint8Array([1, 2]));
    await f.remove('/out/Übung – 1.mp3');
    expect(await f.list('/out')).toEqual([]);
    await expect(f.list('/elsewhere')).rejects.toBe('not a folder picked for the export');
    await expect(f.read('/out/x')).rejects.toBe('missing');
    expect(ipc.calls.find((c) => c[0] === 'export_remove')?.[1]).toEqual({ path: '/out/Übung – 1.mp3' });
  });
});

describe('#140 the connections of the command line', () => {
  class FakeCli implements Ipc {
    readonly calls: [string, unknown][] = [];
    listening: unknown = true;
    fail = false;
    async invoke(cmd: string, args?: InvokeArgs): Promise<unknown> {
      this.calls.push([cmd, args]);
      if (this.fail) throw new Error('gone');
      return cmd === 'cli_listen' ? this.listening : null;
    }
  }

  it('hears the events before the app listens, then passes open, lines and the end on', async () => {
    expect(CLI_EVENTS).toEqual({ open: 'cli-open', line: 'cli-line', closed: 'cli-closed' });
    const events = new FakeEvents();
    const ipc = new FakeCli();
    let heardBeforeListen = -1;
    const listen: Listen = (e, h) => {
      const r = events.listen(e, h);
      heardBeforeListen = ipc.calls.length;
      return r;
    };
    const seen: string[] = [];
    const c = new TauriCommandConnections(ipc, listen);
    expect(
      await c.listen({
        open: (id) => seen.push(`open ${String(id)}`),
        line: (id, text) => seen.push(`line ${String(id)} ${text}`),
        closed: (id) => seen.push(`closed ${String(id)}`),
      }),
    ).toBe(true);
    expect(heardBeforeListen).toBe(0);
    expect(ipc.calls).toEqual([['cli_listen', undefined]]);
    events.emit(CLI_EVENTS.open, 3);
    events.emit(CLI_EVENTS.open, '4');
    events.emit(CLI_EVENTS.line, { id: 3, text: '{"version":1}' });
    events.emit(CLI_EVENTS.line, { id: '3', text: 'x' });
    events.emit(CLI_EVENTS.line, { id: 3, text: 4 });
    events.emit(CLI_EVENTS.line, null);
    events.emit(CLI_EVENTS.closed, 3);
    events.emit(CLI_EVENTS.closed, null);
    expect(seen).toEqual(['open 3', 'line 3 {"version":1}', 'closed 3']);
    await c.write(3, 'exit 0');
    await c.close(3);
    expect(ipc.calls.slice(1)).toEqual([
      ['cli_write', { id: 3, text: 'exit 0' }],
      ['cli_close', { id: 3 }],
    ]);
  });

  it('no socket, or an app without the command line: not listening; a program gone is no error', async () => {
    const events = new FakeEvents();
    const quiet = { open: () => undefined, line: () => undefined, closed: () => undefined };
    const ipc = new FakeCli();
    ipc.listening = false;
    expect(await new TauriCommandConnections(ipc, events.listen).listen(quiet)).toBe(false);
    ipc.listening = 'yes';
    expect(await new TauriCommandConnections(ipc, events.listen).listen(quiet)).toBe(false);
    ipc.fail = true;
    const c = new TauriCommandConnections(ipc, events.listen);
    expect(await c.listen(quiet)).toBe(false);
    await expect(c.write(1, 'x')).resolves.toBeUndefined();
    await expect(c.close(1)).resolves.toBeUndefined();
  });
});
