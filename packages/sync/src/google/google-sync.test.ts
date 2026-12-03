// #54 (#177, M10): the Google part of the sync together: GoogleBackend with sign-in, provider and engine, the desktop
// and the browser module, and the sync of devices over the simulated Drive. Ported from app/test/google_drive_test.dart,
// app/test/google_drive_details_test.dart and app/test/google_mac_sign_in_test.dart; never a real account (AK13).
import { SharedState, type Library, type Track } from '@woodshed/storage';
import { Random } from '@woodshed/test-kit/random';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { CloudAccount, NoSync } from '../cloud-account.ts';
import { CloudError, CloudOffline } from '../cloud-provider.ts';
import { CloudSync } from '../sync-engine.ts';
import { MemoryFileStore, bytes, clock, open, resetClock, sources } from '../testing/harness.ts';
import {
  GoogleAuth,
  googleDesktopClientId,
  googleDesktopSecret,
  googleMacClientId,
  googleWebClientId,
  type SignInResult,
} from './google-auth.ts';
import { DesktopGoogleAuth } from './google-auth-desktop.ts';
import { WebGoogleAuth } from './google-auth-web.ts';
import { GoogleDriveProvider } from './google-drive-provider.ts';
import { GoogleBackend, openDesktopGoogle, openWebGoogle } from './google-sync.ts';
import { FakeDrive, FakeLoopback, FakeWindow, FixedAuth, MemorySecretStore, browser } from './testing/google-fakes.ts';

beforeEach(() => resetClock(new Date(Date.UTC(2026, 10, 1))));
afterEach(() => vi.restoreAllMocks());

/** A device with its own library, syncing over the simulated Drive. */
class Device {
  readonly store = new MemoryFileStore();
  readonly library: Library;
  readonly provider: GoogleDriveProvider;
  readonly sync: CloudSync;

  constructor(
    readonly drive: FakeDrive,
    seed: number,
    auth: GoogleAuth = new FixedAuth(),
  ) {
    this.library = open(this.store, { random: new Random(seed) });
    this.provider = new GoogleDriveProvider({ transport: drive.transport(), auth });
    this.sync = new CloudSync(this.provider, this.library, {
      eagerDownload: true,
      now: () => clock.now,
      changeDelay: 24 * 3600 * 1000,
      random: new Random(seed + 1000),
    });
  }

  get id(): string {
    return this.library.device.deviceId;
  }

  async add(name: string): Promise<Track> {
    if (!sources.has(name)) sources.set(name, bytes(`audio ${name}`));
    const r = await this.library.importFiles([name]);
    return [...r.imported, ...r.duplicates][0] as Track;
  }
}

async function device(drive: FakeDrive, seed: number, auth?: GoogleAuth): Promise<Device> {
  const d = new Device(drive, seed, auth);
  await d.library.load();
  onTestFinished(() => {
    d.sync.dispose();
    d.library.dispose();
  });
  return d;
}

async function library(): Promise<Library> {
  const lib = open(new MemoryFileStore());
  await lib.load();
  onTestFinished(() => lib.dispose());
  return lib;
}

/** Sign-in that counts its token requests and answers sign-ins with `result`. */
class CountingAuth extends FixedAuth {
  result: SignInResult = 'signedIn';
  doneTexts: string[] = [];
  cancels = 0;
  signOuts = 0;
  ping(): void {
    this.notifyListeners();
  }
  override async signIn(doneText = ''): Promise<SignInResult> {
    this.doneTexts.push(doneText);
    return this.result;
  }
  override cancelSignIn(): void {
    this.cancels++;
  }
  override async signOut(): Promise<void> {
    this.signOuts++;
  }
}

function counter(n: { addListener(l: () => void): void }): () => number {
  let count = 0;
  n.addListener(() => count++);
  return () => count;
}

describe('#54/AK2 the folder WoodshedPlayer', () => {
  it('#54/AK2 the first device creates it, a second one finds it without a choice', async () => {
    const drive = new FakeDrive();
    const a = await device(drive, 1);
    const b = await device(drive, 2);
    // reading creates nothing
    expect(await b.provider.list('devices/')).toEqual([]);
    expect(drive.roots).toEqual([]);
    await a.add('a.mp3');
    await a.sync.syncNow();
    expect(drive.roots).toHaveLength(1);
    await b.sync.syncNow();
    expect(drive.roots, 'no second folder').toHaveLength(1);
    expect(b.library.tracks.map((t) => t.title)).toEqual(['a']);
    expect(b.library.device.libraryId).toBe(a.library.device.libraryId);
  });
});

describe('#54/AK3 list, get, put, delete and quota with the layout of #53', () => {
  it('#54/AK3 two devices sync tracks, state, backups and audio', async () => {
    const drive = new FakeDrive();
    const a = await device(drive, 1);
    const b = await device(drive, 2);
    const t = await a.add('a.mp3');
    await a.sync.syncNow();
    await b.sync.syncNow();
    expect(drive.paths).toEqual(
      new Set([
        'WoodshedPlayer/format.json',
        `WoodshedPlayer/devices/${a.id}.json`,
        `WoodshedPlayer/devices/${b.id}.json`,
        `WoodshedPlayer/audio/${t.id}.mp3`,
      ]),
    );
    expect(b.library.hasFile(t.id)).toBe(true);
    expect(await b.library.readAudio(b.library.tracks[0] as Track)).toEqual(bytes('audio a.mp3'));
    // a change: the old state goes to the backup first
    a.library.editMetadata(t.id, { title: 'New', artist: null });
    await a.sync.syncNow();
    await b.sync.syncNow();
    expect(b.library.tracks[0]?.title).toBe('New');
    expect(drive.paths.has(`WoodshedPlayer/backup/${a.id}/state-2.json`)).toBe(true);
    // deleted: the audio file goes
    a.library.delete(new Set([t.id]));
    await a.sync.syncNow();
    expect([...drive.paths].filter((p) => p.includes('/audio/'))).toEqual([]);
    await b.sync.syncNow();
    expect(b.library.tracks).toEqual([]);
    expect(a.sync.status).toBe('idle');
    expect([...b.sync.devices.keys()]).toEqual(expect.arrayContaining([a.id, b.id]));
  });
});

describe('#54/AK5 an expired token is renewed silently', () => {
  it('#54/AK5 desktop: refresh refused: the engine waits as when offline and sends nothing', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    await secrets.write(DesktopGoogleAuth.refreshKey, 'revoked');
    const auth = new DesktopGoogleAuth({ transport: drive.transport(), secrets, openBrowser: async () => {} });
    await auth.load();
    const d = await device(drive, 3, auth);
    await d.sync.syncNow();
    expect(auth.needsSignIn).toBe(true);
    expect(d.sync.status).toBe('offline');
    const n = drive.calls.length;
    await d.sync.syncNow();
    expect(d.sync.status).toBe('offline');
    expect(drive.calls.length).toBe(n);
  });
});

describe('#54/AK6 without a chosen sync no connection to Google', () => {
  it('#54/AK6 chosen but not signed in: the module loads, no request goes out', async () => {
    const drive = new FakeDrive();
    const lib = await library();
    await lib.setSyncProvider('google');
    let backend: GoogleBackend | null = null;
    const account = new CloudAccount({
      library: lib,
      loadGoogle: async () =>
        (backend = new GoogleBackend({
          auth: new DesktopGoogleAuth({
            transport: drive.transport(),
            secrets: new MemorySecretStore(),
            openBrowser: async () => {
              throw new Error('no browser');
            },
          }),
          transport: drive.transport(),
          library: lib,
          eagerDownload: true,
        })),
    });
    onTestFinished(() => account.dispose());
    await account.open();
    expect(backend).not.toBeNull();
    expect(account.sync.inner).toBeInstanceOf(NoSync);
    await account.sync.start();
    await account.syncNow();
    expect(drive.calls).toEqual([]);
  });
});

describe('#54/AK11 sign-out removes the tokens, keeps local data, ends all traffic', () => {
  it('#54/AK11 desktop: revoked at Google, keychain empty, library unchanged, no more requests', async () => {
    const drive = new FakeDrive();
    const secrets = new MemorySecretStore();
    const loopback = new FakeLoopback();
    const store = new MemoryFileStore();
    const lib = open(store);
    await lib.load();
    onTestFinished(() => lib.dispose());
    sources.set('k.mp3', bytes('audio k'));
    await lib.importFiles(['k.mp3']);
    await lib.setSyncProvider('google');
    const transport = drive.transport();
    const backend = new GoogleBackend({
      auth: new DesktopGoogleAuth({ transport, secrets, loopback, openBrowser: browser(loopback) }),
      transport,
      library: lib,
      eagerDownload: true,
    });
    const account = new CloudAccount({ library: lib, loadGoogle: async () => backend });
    onTestFinished(() => account.dispose());
    await account.open();
    expect(await account.signIn({ doneText: 'ok' })).toBe(true);
    await account.sync.inner.syncNow();
    expect(drive.paths.size).toBeGreaterThan(0);
    const refresh = [...secrets.values.values()][0] as string;
    const before = new Set(store.files.keys());
    await account.signOut();
    expect(secrets.values.size).toBe(0);
    expect(drive.refresh.has(refresh), 'revoked').toBe(false);
    expect(account.signedIn).toBe(false);
    expect(account.sync.inner).toBeInstanceOf(NoSync);
    expect(lib.tracks).toHaveLength(1);
    expect([...store.files.keys()]).toEqual(expect.arrayContaining([...before]));
    expect(account.choice, 'the choice stays, the sign-in goes').toBe('google');
    const n = drive.calls.length;
    lib.editMetadata(lib.tracks[0]?.id as string, { title: 'x', artist: null });
    await backend.engine.syncNow();
    await account.syncNow();
    await expect(backend.provider.list('')).rejects.toBeInstanceOf(CloudOffline);
    expect(drive.calls.length).toBe(n);
    expect(transport.closed).toBe(true);
    // choosing «Off» afterwards changes nothing else
    await account.choose('none');
    expect(lib.device.syncProvider).toBeNull();
  });
});

describe('#54/AK13 tests answer with simulated responses, never a real account', () => {
  it('#54/AK13 a full sync of two devices opens no HTTP connection', async () => {
    const net = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('network access in a test');
    });
    const drive = new FakeDrive();
    const a = await device(drive, 1);
    const b = await device(drive, 2);
    await a.add('z.mp3');
    await a.sync.syncNow();
    await b.sync.syncNow();
    expect(b.library.tracks).toHaveLength(1);
    expect(net).not.toHaveBeenCalled();
  });
});

describe('#54/AK7 account and backend', () => {
  it('#54/AK7 backend: notifications, failed sign-in, the engine ends with sign-out and dispose', async () => {
    const drive = new FakeDrive();
    const lib = await library();
    const auth = new CountingAuth();
    const backend = new GoogleBackend({ auth, transport: drive.transport(), library: lib, eagerDownload: true });
    expect(backend.sync).toBe(backend.engine);
    expect(backend.engine.eagerDownload).toBe(true);
    expect(backend.provider.auth).toBe(auth);
    const n = counter(backend);
    auth.ping();
    expect(n()).toBe(1);
    backend.engine.notifyListeners();
    expect(n()).toBe(2);
    expect(await backend.signIn({ doneText: 'done' })).toBe(true);
    expect(auth.doneTexts).toEqual(['done']);
    auth.result = 'failed';
    expect(await backend.signIn({ doneText: '' })).toBe(false);
    auth.result = 'redirected';
    expect(await backend.signIn({ doneText: '' })).toBeNull();
    backend.cancelSignIn();
    expect(auth.cancels).toBe(1);
    expect(backend.signedIn).toBe(true);
    expect(backend.needsSignIn).toBe(false);
    await backend.signOut();
    expect(auth.signOuts).toBe(1);
    expect(() => backend.engine.addListener(() => {})).toThrow();
    await expect(backend.provider.list(''), 'provider closed').rejects.toBeInstanceOf(CloudOffline);
    backend.dispose(); // the engine is not disposed twice
    const otherAuth = new CountingAuth();
    const other = new GoogleBackend({
      auth: otherAuth,
      transport: drive.transport(),
      library: lib,
      eagerDownload: false,
    });
    expect(other.engine.eagerDownload).toBe(false);
    other.dispose();
    expect(() => other.engine.addListener(() => {})).toThrow();
    expect(otherAuth.hasListeners, 'the backend no longer listens').toBe(false);
    otherAuth.ping(); // no call into the disposed backend
    expect(() => other.addListener(() => {})).toThrow();
  });

  it('#54/AK7 backend: load, state and errors come from the sign-in and the engine', async () => {
    const drive = new FakeDrive();
    const lib = await library();
    const secrets = new MemorySecretStore();
    await secrets.write(DesktopGoogleAuth.refreshKey, 'r');
    const auth = new DesktopGoogleAuth({ transport: drive.transport(), secrets, openBrowser: async () => {} });
    const backend = new GoogleBackend({ auth, transport: drive.transport(), library: lib, eagerDownload: true });
    onTestFinished(() => backend.dispose());
    const n = counter(backend);
    expect(backend.signedIn).toBe(false);
    await backend.load();
    expect(backend.signedIn).toBe(true);
    expect(n()).toBe(1);
    expect(backend.lastSync).toBeNull();
    expect(backend.devices).toEqual(new Map());
    expect(backend.errors).toEqual([]);
    const [a, b] = [backend.engine.pending, backend.engine.failed];
    expect(a).toEqual([]);
    expect(b).toEqual([]);
    vi.spyOn(backend.engine, 'failed', 'get').mockReturnValue([
      Object.assign(new (await import('../sync-engine.ts')).SyncTask('up:abc'), { lastError: new CloudError('x') }),
      Object.assign(new (await import('../sync-engine.ts')).SyncTask('down:def'), { lastError: 'plain' }),
    ]);
    expect(backend.errors).toEqual(['up:abc: CloudError(x)', 'down:def: plain']);
    vi.spyOn(backend.engine, 'lastSync', 'get').mockReturnValue(new Date(5));
    expect(backend.lastSync).toEqual(new Date(5));
    vi.spyOn(backend.engine, 'devices', 'get').mockReturnValue(new Map([['d', null]]));
    expect(backend.devices).toEqual(new Map([['d', null]]));
    drive.refresh.set('r', 'x');
    auth.rejected();
    await auth.token().catch(() => {});
    expect(backend.needsSignIn).toBe(false);
    drive.refresh.clear();
    auth.rejected();
    await auth.token().catch(() => {});
    expect(backend.needsSignIn).toBe(true);
  });

  it('#54/AK7 the desktop module downloads every file right away; macOS with the window and the iOS client', () => {
    const lib = open(new MemoryFileStore());
    const transport = new FakeDrive().transport();
    const window = new FakeWindow();
    const mac = openDesktopGoogle({
      library: lib,
      secrets: new MemorySecretStore(),
      transport,
      openUrl: async () => {},
      systemSignIn: window,
    });
    onTestFinished(() => mac.dispose());
    expect(mac.engine.eagerDownload).toBe(true);
    const a = mac.auth as DesktopGoogleAuth;
    expect(a).toBeInstanceOf(DesktopGoogleAuth);
    expect(a.systemSignIn).toBe(window);
    expect(a.clientId).toBe(googleMacClientId);
    expect(a.clientSecret, 'not sent, see google-auth-desktop.test.ts').toBe(googleDesktopSecret);
    expect(a.transport).toBe(transport);
    const loopback = new FakeLoopback();
    const openUrl = async () => {};
    const secrets = new MemorySecretStore();
    const other = openDesktopGoogle({ library: lib, secrets, transport, openUrl, loopback, clientSecret: 's' });
    onTestFinished(() => other.dispose());
    const b = other.auth as DesktopGoogleAuth;
    expect(b.systemSignIn).toBeUndefined();
    expect(b.loopback).toBe(loopback);
    expect(b.openBrowser).toBe(openUrl);
    expect(b.secrets).toBe(secrets);
    expect(b.clientId).toBe(googleDesktopClientId);
    expect(b.clientSecret).toBe('s');
    expect(b.clientId).not.toBe(a.clientId);
    expect(a.loopback).toBeUndefined();
  });

  it('#54/AK7 the browser module loads audio only when played and comes back to the app page', async () => {
    const lib = open(new MemoryFileStore());
    const went: string[] = [];
    const store = new MemorySecretStore();
    let playing = false;
    const navigate = (u: string) => void went.push(u);
    const b = openWebGoogle({
      library: lib,
      store,
      transport: new FakeDrive().transport(),
      origin: 'https://example.test',
      pathname: '/app/index.html',
      navigate,
      playing: () => playing,
      fragment: 'state=x&access_token=t',
    });
    onTestFinished(() => b.dispose());
    expect(b.engine.eagerDownload).toBe(false);
    const auth = b.auth as WebGoogleAuth;
    expect(auth).toBeInstanceOf(WebGoogleAuth);
    expect(auth.redirectUri).toBe('https://example.test/app/');
    expect(auth.fragment).toBe('state=x&access_token=t');
    expect(auth.clientId).toBe(googleWebClientId);
    expect(auth.store).toBe(store);
    expect(auth.navigate).toBe(navigate);
    playing = true;
    expect(auth.playing()).toBe(true);
    const plain = openWebGoogle({
      library: lib,
      store,
      transport: new FakeDrive().transport(),
      origin: 'https://example.test',
      pathname: '/',
      navigate,
      playing: () => false,
    });
    onTestFinished(() => plain.dispose());
    expect((plain.auth as WebGoogleAuth).fragment).toBe('');
  });
});

describe('#54/AK8 last sync per device', () => {
  it('#54/AK8 the own device after its first write; a file without time is listed too', async () => {
    const drive = new FakeDrive();
    const lib = await library();
    const now = new Date(Date.UTC(2026, 10, 22, 12));
    const p = () => new GoogleDriveProvider({ transport: drive.transport(), auth: new FixedAuth() });
    const sync = new CloudSync(p(), lib, { now: () => now });
    onTestFinished(() => sync.dispose());
    await sync.syncNow();
    expect(sync.devices).toEqual(new Map([[lib.device.deviceId, now]]));
    // another device whose file has no time, and a newer and an older time of a known one
    const other = CloudSync.encodeDevice(lib.state, 'aaaaaaaaaaaaaaaa', 1, now);
    const j = JSON.parse(new TextDecoder().decode(other)) as Record<string, unknown>;
    delete j['written'];
    const writer = p();
    await writer.put('devices/aaaaaaaaaaaaaaaa.json', bytes(JSON.stringify(j)));
    await sync.syncNow();
    expect(sync.devices.has('aaaaaaaaaaaaaaaa')).toBe(true);
    expect(sync.devices.get('aaaaaaaaaaaaaaaa')).toBeNull();
    const dayBefore = new Date(now.getTime() - 24 * 3600 * 1000);
    await writer.put(
      'devices/aaaaaaaaaaaaaaaa.json',
      CloudSync.encodeDevice(lib.state, 'aaaaaaaaaaaaaaaa', 2, dayBefore),
    );
    await sync.syncNow();
    expect(sync.devices.get('aaaaaaaaaaaaaaaa')).toEqual(dayBefore);
  });
});

describe('#54/AK9 backups and restore', () => {
  it('#54/AK9 the backend lists the backups of this device with time and state', async () => {
    const drive = new FakeDrive();
    const lib = await library();
    let now = new Date(Date.UTC(2026, 10, 20, 10));
    const backend = new GoogleBackend({
      auth: new FixedAuth(),
      transport: drive.transport(),
      library: lib,
      eagerDownload: true,
    });
    onTestFinished(() => backend.dispose());
    const sync = new CloudSync(backend.provider, lib, { now: () => now });
    onTestFinished(() => sync.dispose());
    sources.set('r.mp3', bytes('audio r'));
    await lib.importFiles(['r.mp3']);
    await sync.syncNow();
    expect(await backend.backups()).toEqual([]);
    now = new Date(now.getTime() + 24 * 3600 * 1000);
    lib.editMetadata(lib.tracks[0]?.id as string, { title: 'New', artist: null });
    await sync.syncNow();
    // a damaged backup is not offered
    await backend.provider.put(`backup/${lib.device.deviceId}/state-5.json`, bytes('{'));
    const list = await backend.backups();
    expect(list).toHaveLength(1);
    expect(list[0]?.name).toBe(`backup/${lib.device.deviceId}/state-2.json`);
    expect(list[0]?.written).toEqual(new Date(Date.UTC(2026, 10, 20, 10)));
    expect(list[0]?.state).toBeInstanceOf(SharedState);
    expect([...(list[0]?.state.tracks.values() ?? [])][0]?.values.get('title')).toBe('r');
    expect((await backend.space())?.used).toBeGreaterThan(0);
    expect((await backend.space())?.total).toBe(drive.limit);
  });

  it('#54/AK9 a backup gone between listing and reading is left out', async () => {
    const drive = new FakeDrive();
    const lib = await library();
    const backend = new GoogleBackend({
      auth: new FixedAuth(),
      transport: drive.transport(),
      library: lib,
      eagerDownload: true,
    });
    onTestFinished(() => backend.dispose());
    const name = `backup/${lib.device.deviceId}/state-1.json`;
    await backend.provider.put(name, CloudSync.encodeDevice(lib.state, lib.device.deviceId, 1, new Date(0)));
    vi.spyOn(backend.provider, 'get').mockResolvedValue(null);
    expect(await backend.backups()).toEqual([]);
  });
});
