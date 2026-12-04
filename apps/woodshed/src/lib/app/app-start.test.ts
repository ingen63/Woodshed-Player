// #192: the start of the app (boot/boot.ts, browser and desktop) opens the chosen sync, in the background. The real
// CloudAccount and the web sign-in of Google with a token store in memory and a network that is not there; never the
// real library.
import { MemoryFileStore } from '@woodshed/platform';
import { Library } from '@woodshed/storage';
import { CloudAccount } from '@woodshed/sync';
import { FetchTransport, googleScope, openWebGoogle, type SecretStore } from '@woodshed/sync/google';
import { describe, expect, it } from 'vitest';
import { MetronomeController, PlayerService } from '../domain/index.ts';
import { FakeCore, FakeMetronome } from '../domain/testing/fakes.ts';
import { noSync, type SyncPort } from './app-controller.ts';
import { startApp } from './app-start.ts';
import { type CloudAccount as CloudPort, noCloud } from './cloud-account.ts';
import { eventually, FakeFiles, settle } from './testing/test-app.ts';

class MemorySecrets implements SecretStore {
  readonly map = new Map<string, string>();
  async read(key: string): Promise<string | null> {
    return this.map.get(key) ?? null;
  }
  async write(key: string, value: string): Promise<void> {
    this.map.set(key, value);
  }
  async delete(key: string): Promise<void> {
    this.map.delete(key);
  }
}

const parts = (store: MemoryFileStore) => ({
  library: new Library(store, { probe: () => 30, readSource: async () => null, saveDelay: 0 }),
  player: new PlayerService(new FakeCore()),
  metronome: new MetronomeController(new FakeMetronome()),
  files: new FakeFiles(),
});

/** A library store whose device chose Google Drive, as after the choice in the settings. */
async function googleChosen(): Promise<MemoryFileStore> {
  const store = new MemoryFileStore();
  const lib = new Library(store, { probe: () => 30, readSource: async () => null, saveDelay: 0 });
  await lib.load();
  await lib.setSyncProvider('google');
  return store;
}

/** The app as bootBrowser starts it: the real cloud account with the web sign-in, no network. */
async function webApp(secrets: MemorySecrets, fragment = '') {
  const p = parts(await googleChosen());
  const cloud = new CloudAccount({
    library: p.library,
    loadGoogle: async () =>
      openWebGoogle({
        library: p.library,
        store: secrets,
        transport: new FetchTransport({ fetch: () => Promise.reject(new TypeError('offline')) }),
        origin: 'https://example.test',
        pathname: '/app/',
        navigate: () => undefined,
        playing: () => false,
        fragment,
      }),
  });
  const controller = await startApp({ ...p, sync: cloud.sync, cloud });
  return { cloud, controller };
}

describe('#192 the start opens the sync', () => {
  it('#192/AK1, AK4: the cloud is opened and the sync started, without holding up the start', async () => {
    const calls: string[] = [];
    let opened = (): void => undefined;
    const cloud: CloudPort = {
      ...noCloud,
      open: () => {
        calls.push('open');
        return new Promise<void>((r) => (opened = r)); // the token store or the network takes its time
      },
    };
    const sync: SyncPort = { ...noSync, start: async () => void calls.push('start') };
    const p = parts(new MemoryFileStore());
    const controller = await startApp({ ...p, sync, cloud });
    expect(controller.library).toBe(p.library);
    expect(calls).toEqual(['open']); // returned before the sync came through
    opened();
    await eventually(() => calls.length === 2, 'sync started');
    expect(calls).toEqual(['open', 'start']);
  });

  it('#192/AK1: a failing start leaves the app running', async () => {
    const cloud: CloudPort = { ...noCloud, open: () => Promise.reject(new Error('token store')) };
    const controller = await startApp({ ...parts(new MemoryFileStore()), cloud });
    await settle();
    expect(controller.cloud).toBe(cloud);
  });

  it('#192/AK1: a stored sign-in in the browser is read at the start', async () => {
    const secrets = new MemorySecrets();
    secrets.map.set('google.signedIn', 'true');
    secrets.map.set('google.token', JSON.stringify({ accessToken: 't', expiresAt: Date.now() + 3_600_000 }));
    const { cloud, controller } = await webApp(secrets);
    await eventually(() => cloud.signedIn, 'signed in');
    expect(cloud.needsSignIn).toBe(false);
    controller.dispose();
  });

  it('#192/AK2: back from Google the web app is signed in', async () => {
    const secrets = new MemorySecrets();
    secrets.map.set('google.pending', JSON.stringify({ state: 's1', silent: false, t: 0 }));
    const answer = `state=s1&access_token=t&expires_in=3599&scope=${encodeURIComponent(googleScope)}`;
    const { cloud, controller } = await webApp(secrets, answer);
    await eventually(() => cloud.signedIn, 'signed in');
    expect(secrets.map.get('google.signedIn')).toBe('true');
    expect(secrets.map.has('google.pending')).toBe(false);
    controller.dispose();
  });
});
