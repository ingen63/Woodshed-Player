// #54: the account behind the settings «Sync» (AK5–AK11), as app/test/sync_settings_test.dart drives it through the
// settings; here without the UI (the settings themselves are tested in apps/woodshed). The provider part is a fake
// backend, the library lives in memory. Also NoSync without an account (#37/AK2, #53/AK10).
import { ChangeNotifier, SharedState, type Library, type TrackFolder } from '@woodshed/storage';
import { beforeEach, describe, expect, it } from 'vitest';
import { CloudAccount, CloudSpace, NoSync, SyncSwitch, type CloudBackend, type CloudBackup } from './cloud-account.ts';
import type { SyncStatus } from './sync-service.ts';
import { MemoryFileStore, bytes, open, resetClock, sources, tick } from './testing/harness.ts';

class FakeSync extends NoSync {
  value: SyncStatus = 'idle';
  now = 0;
  started = 0;
  resumes = 0;
  changes = 0;
  override get status(): SyncStatus {
    return this.value;
  }
  override resumed(): void {
    this.resumes++;
  }
  override localChanged(): void {
    this.changes++;
  }
  override async syncNow(): Promise<void> {
    this.now++;
  }
  override async start(): Promise<void> {
    this.started++;
  }
  override inCloud(id: string): boolean {
    return id === 'here';
  }
  override async fetchAudio(): Promise<boolean> {
    return true;
  }
}

class FakeBackend extends ChangeNotifier implements CloudBackend {
  readonly sync = new FakeSync();
  signedInValue = false;
  needs = false;
  signInAnswer: boolean | null = true;
  doneTexts: string[] = [];
  signOuts = 0;
  cancels = 0;
  loads = 0;
  disposed = false;
  spaceValue: CloudSpace | null = new CloudSpace(4000000000, 15000000000);
  spaceFails = false;
  backupList: CloudBackup[] = [];
  backupsFail = false;
  lastSync: Date | null = null;
  devices: ReadonlyMap<string, Date | null> = new Map();
  errors: readonly string[] = [];

  expire(): void {
    this.needs = true;
    this.notifyListeners();
  }
  async load(): Promise<void> {
    this.loads++;
  }
  get signedIn(): boolean {
    return this.signedInValue;
  }
  get needsSignIn(): boolean {
    return this.needs;
  }
  async signIn(o: { doneText: string }): Promise<boolean | null> {
    this.doneTexts.push(o.doneText);
    if (this.signInAnswer === true) {
      this.signedInValue = true;
      this.needs = false;
    }
    return this.signInAnswer;
  }
  cancelSignIn(): void {
    this.cancels++;
  }
  async signOut(): Promise<void> {
    this.signOuts++;
    this.signedInValue = false;
  }
  async space(): Promise<CloudSpace | null> {
    if (this.spaceFails) throw new Error('offline');
    return this.spaceValue;
  }
  async backups(): Promise<readonly CloudBackup[]> {
    if (this.backupsFail) throw new Error('offline');
    return this.backupList;
  }
  override dispose(): void {
    this.disposed = true;
    super.dispose();
  }
}

async function library(): Promise<Library> {
  const l = open(new MemoryFileStore());
  await l.load();
  return l;
}

/** Account with a fake backend; `google` false: as where Google Drive is not offered. */
async function account(
  b: FakeBackend,
  o: { google?: boolean; folders?: boolean; noSecretStore?: boolean; provider?: string | null } = {},
): Promise<CloudAccount> {
  const lib = await library();
  if (o.provider !== null) await lib.setSyncProvider(o.provider ?? 'google');
  return new CloudAccount({
    library: lib,
    loadGoogle: o.google === false ? null : async () => b,
    chooseFolders: o.folders ?? false,
    secretStoreMissing: o.noSecretStore ?? false,
  });
}

/** Waits for the promises the account starts without waiting (the first sync). */
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  resetClock();
  sources.clear();
});

describe('#37/AK2, #53/AK10 without an account it stays NoSync', () => {
  it('NoSync does nothing and knows no cloud', async () => {
    const s = new NoSync();
    let heard = 0;
    const stop = s.listen(() => heard++);
    await s.start();
    s.resumed();
    s.localChanged();
    await s.syncNow();
    expect(s.status).toBe('off');
    expect(s.inCloud('x')).toBe(false);
    expect(await s.fetchAudio(null as never)).toBe(false);
    expect(heard).toBe(0);
    s.notifyListeners();
    expect(heard).toBe(1);
    stop();
    s.notifyListeners();
    expect(heard).toBe(1);
  });

  it('a new account points to NoSync and loads nothing', async () => {
    const b = new FakeBackend();
    const a = await account(b, { provider: null });
    expect(a.sync.inner).toBeInstanceOf(NoSync);
    expect(a.status).toBe('off');
    expect(a.choice).toBe('none');
    expect(a.googleAvailable).toBe(true);
    expect(a.signedIn).toBe(false);
    expect(a.needsSignIn).toBe(false);
    expect(a.signingIn).toBe(false);
    expect(a.needsFolderChoice).toBe(false);
    expect(a.lastSync).toBeNull();
    expect(a.devices.size).toBe(0);
    expect(a.errors).toEqual([]);
    expect(a.deviceId).toBe(a.library.device.deviceId);
    await a.open();
    expect(await a.signIn()).toBe(false);
    await a.syncNow();
    expect(await a.space()).toBeNull();
    expect(await a.backups()).toEqual([]);
    a.cancelSignIn();
    expect(b.loads).toBe(0);
  });
});

describe('#54/AK7 choose Google Drive, sign in, sign out', () => {
  it('choose, sign in and sign out; the choice stays per device', async () => {
    const b = new FakeBackend();
    const a = await account(b, { provider: null });
    let heard = 0;
    a.addListener(() => heard++);
    await a.choose('google');
    expect(a.library.device.syncProvider).toBe('google');
    expect(a.choice).toBe('google');
    expect(heard).toBe(1);
    expect(b.loads, 'nothing loaded before signing in').toBe(0);
    await a.choose('google'); // the same: nothing
    expect(heard).toBe(1);
    const seen: boolean[] = [];
    a.addListener(() => seen.push(a.signingIn));
    expect(await a.signIn({ doneText: 'done' })).toBe(true);
    expect(seen[0], 'signing in is shown').toBe(true);
    expect(seen.at(-1)).toBe(false);
    expect(b.doneTexts).toEqual(['done']);
    expect(b.signedInValue).toBe(true);
    expect(a.signedIn).toBe(true);
    expect(a.sync.inner).toBe(b.sync);
    await settle();
    expect(b.sync.now, 'the first sync starts').toBe(1);
    expect(a.status).toBe('idle');
    // what the backend tells reaches the listeners of the account
    const before = heard;
    b.expire();
    expect(a.needsSignIn).toBe(true);
    expect(heard).toBe(before + 1);
    b.sync.value = 'offline';
    b.sync.notifyListeners();
    expect(a.status).toBe('offline');
    expect(heard).toBe(before + 2);
    await a.signOut();
    expect(b.signOuts).toBe(1);
    expect(b.disposed).toBe(true);
    expect(a.sync.inner).toBeInstanceOf(NoSync);
    expect(a.signedIn).toBe(false);
    expect(a.library.device.syncProvider, 'signing out keeps the choice').toBe('google');
    const after = heard;
    b.sync.notifyListeners();
    expect(heard, 'the old engine is no longer heard').toBe(after);
    await a.choose('none');
    expect(a.library.device.syncProvider).toBeNull();
    expect(a.choice).toBe('none');
  });

  it('«None» signs out first; nothing local is removed', async () => {
    const b = new FakeBackend();
    b.signedInValue = true;
    const a = await account(b);
    await a.open();
    expect(a.sync.inner).toBe(b.sync);
    await a.choose('none');
    expect(b.signOuts).toBe(1);
    expect(a.sync.inner).toBeInstanceOf(NoSync);
    expect(a.library.device.syncProvider).toBeNull();
  });

  it('a failed sign-in says so and leaves the sync off', async () => {
    const b = new FakeBackend();
    b.signInAnswer = false;
    const a = await account(b);
    expect(await a.signIn()).toBe(false);
    expect(b.doneTexts).toEqual(['']);
    expect(a.sync.inner).toBeInstanceOf(NoSync);
    expect(a.signingIn).toBe(false);
  });

  it('web: the page goes to Google (no answer yet), nothing else happens', async () => {
    const b = new FakeBackend();
    b.signInAnswer = null;
    const a = await account(b);
    expect(await a.signIn()).toBeNull();
    expect(b.loads).toBe(1);
    expect(a.signingIn).toBe(false);
    expect(a.sync.inner).toBeInstanceOf(NoSync);
    // loaded once only
    await a.signIn();
    expect(b.loads).toBe(1);
  });

  it('a second sign-in while one runs is refused', async () => {
    const b = new FakeBackend();
    let answer!: (v: boolean) => void;
    b.signIn = () => new Promise((r) => (answer = r));
    const a = await account(b);
    const first = a.signIn();
    await settle();
    expect(a.signingIn).toBe(true);
    expect(await a.signIn()).toBe(false);
    a.cancelSignIn();
    expect(b.cancels).toBe(1);
    answer(false);
    expect(await first).toBe(false);
  });

  it('a backend that cannot be loaded: no sync this run, signing in fails with the error', async () => {
    const lib = await library();
    await lib.setSyncProvider('google');
    const a = new CloudAccount({ library: lib, loadGoogle: () => Promise.reject(new Error('module')) });
    await a.open();
    expect(a.sync.inner).toBeInstanceOf(NoSync);
    await expect(a.signIn()).rejects.toThrow('module');
    expect(a.signingIn).toBe(false);
  });

  it('where Google Drive is not offered (iPhone/iPad app, Linux without a token store) nothing loads', async () => {
    for (const noSecretStore of [false, true]) {
      const b = new FakeBackend();
      b.signedInValue = true;
      const a = await account(b, { google: false, noSecretStore });
      expect(a.secretStoreMissing).toBe(noSecretStore);
      expect(a.googleAvailable).toBe(false);
      expect(a.choice).toBe('none');
      await a.open();
      expect(b.loads).toBe(0);
      expect(a.sync.inner).toBeInstanceOf(NoSync);
      expect(await a.signIn()).toBe(false);
    }
  });

  it('at start the chosen and signed-in sync runs; one not signed in waits for the sign-in', async () => {
    const b = new FakeBackend();
    b.signedInValue = true;
    const a = await account(b);
    await a.open();
    expect(a.sync.inner).toBe(b.sync);
    await a.sync.start();
    expect(b.sync.started).toBe(1);
    const c = new FakeBackend();
    const other = await account(c);
    let heard = 0;
    other.addListener(() => heard++);
    await other.open();
    expect(c.loads).toBe(1);
    expect(heard, 'what load found is shown').toBe(1);
    expect(other.sync.inner).toBeInstanceOf(NoSync);
  });
});

describe('#54/AK8 status, last sync per device, errors, «Sync now»', () => {
  it('the account shows what the backend knows; «Sync now» syncs', async () => {
    const b = new FakeBackend();
    b.signedInValue = true;
    b.lastSync = new Date(Date.UTC(2026, 10, 22, 9, 30));
    b.errors = ['up:abc: CloudError(write: 500)', 'down:def: x'];
    b.devices = new Map([['aaaaaaaaaaaaaaaa', null]]);
    const a = await account(b);
    await a.open();
    expect(a.lastSync).toEqual(b.lastSync);
    expect(a.errors).toEqual(b.errors);
    expect(a.devices).toBe(b.devices);
    await a.syncNow();
    expect(b.sync.now).toBe(1);
    // the sync switch passes everything on to the engine
    a.sync.resumed();
    a.sync.localChanged();
    expect([b.sync.resumes, b.sync.changes]).toEqual([1, 1]);
    expect(a.sync.inCloud('here')).toBe(true);
    expect(await a.sync.syncNow()).toBeUndefined();
    expect(b.sync.now).toBe(2);
    expect(await a.sync.fetchAudio(null as never)).toBe(true);
  });

  it('«Sync now» does nothing when signed out or while the folders are chosen', async () => {
    const b = new FakeBackend();
    const a = await account(b, { folders: true });
    await a.open();
    await a.syncNow();
    expect(b.sync.now).toBe(0);
    await a.signIn();
    expect(a.needsFolderChoice).toBe(true);
    await a.syncNow();
    expect(b.sync.now).toBe(0);
  });
});

describe('#54/AK9 a backup can be restored', () => {
  it('the list of backups, newest first; the chosen one comes back', async () => {
    const b = new FakeBackend();
    b.signedInValue = true;
    const a = await account(b);
    await a.open();
    const lib = a.library;
    sources.set('a.mp3', bytes('audio a'));
    sources.set('b.mp3', bytes('audio b'));
    await lib.importFiles(['a.mp3', 'b.mp3']);
    await lib.save();
    const before = lib.state;
    const first = lib.sortedTracks[0] as { id: string; title: string };
    tick();
    lib.editMetadata(first.id, { title: 'Geändert', artist: null });
    lib.delete(new Set([lib.sortedTracks.at(-1)?.id as string]));
    await lib.save();
    b.backupList = [
      { name: 'backup/x/state-1.json', written: new Date(Date.UTC(2026, 10, 11, 10)), state: before },
      { name: 'backup/x/state-0.json', written: null, state: before },
      { name: 'backup/x/state-2.json', written: new Date(Date.UTC(2026, 10, 12, 10)), state: before },
    ];
    const list = await a.backups();
    expect(list.map((x) => x.name)).toEqual([
      'backup/x/state-2.json',
      'backup/x/state-1.json',
      'backup/x/state-0.json',
    ]);
    expect(b.backupList[0]?.name, 'the list of the backend is left as it is').toBe('backup/x/state-1.json');
    expect(await a.restore(list[0] as CloudBackup)).toBe(true);
    expect(lib.tracks).toHaveLength(2);
    expect(lib.track(first.id)?.title).toBe(first.title);
    await settle();
    expect(b.sync.now, 'the restored state goes out').toBe(1);
  });

  it('no backups yet, not signed in, or not reachable: an empty list', async () => {
    const b = new FakeBackend();
    const a = await account(b);
    await a.open();
    expect(await a.backups()).toEqual([]);
    b.signedInValue = true;
    expect(await a.backups()).toEqual([]);
    b.backupList = [{ name: 'x', written: null, state: a.library.state }];
    b.backupsFail = true;
    expect(await a.backups()).toEqual([]);
  });

  it('a library from a newer app restores nothing and does not sync', async () => {
    const b = new FakeBackend();
    b.signedInValue = true;
    const a = await account(b);
    await a.open();
    a.library.restore = async () => false;
    expect(await a.restore({ name: 'x', written: null, state: a.library.state })).toBe(false);
    await settle();
    expect(b.sync.now).toBe(0);
  });
});

describe('#54/AK10 first sign-in on the desktop: folders with size and free space', () => {
  async function withFolders(b: FakeBackend) {
    const a = await account(b, { folders: true });
    const lib = a.library;
    sources.set('a.mp3', bytes('audio Ärger'));
    sources.set('b.mp3', bytes('audio b'));
    sources.set('c.mp3', bytes('audio cc'));
    await lib.importFiles(['a.mp3', 'b.mp3', 'c.mp3']);
    const keep = lib.createFolder('Üben');
    const skip = lib.createFolder('Aufnahmen');
    const ts = lib.sortedTracks;
    lib.moveTracks(new Set([ts[0]?.id as string]), keep.id);
    lib.moveTracks(new Set([ts[1]?.id as string, ts[2]?.id as string]), skip.id);
    await lib.save();
    return { a, keep, skip };
  }

  it('the choice comes before the first sync and sets «sync» per folder', async () => {
    const b = new FakeBackend();
    const { a, keep, skip } = await withFolders(b);
    expect(await a.signIn()).toBe(true);
    expect(a.needsFolderChoice).toBe(true);
    await settle();
    expect(b.sync.now, 'no sync before the choice').toBe(0);
    expect(a.sync.inner).toBeInstanceOf(NoSync);
    expect((await a.space())?.free).toBe(11000000000);
    const sizes = await a.folderSizes();
    expect(sizes.map((s) => [s.folder.name, s.bytes])).toEqual([
      ['Aufnahmen', bytes('audio b').length + bytes('audio cc').length],
      ['Üben', bytes('audio Ärger').length],
    ]);
    let heard = 0;
    a.addListener(() => heard++);
    await a.confirmFolders(new Map([[skip.id, false]]));
    expect(heard).toBeGreaterThan(0);
    expect(a.needsFolderChoice).toBe(false);
    const sync = (f: TrackFolder) => a.library.folders.find((x) => x.id === f.id)?.sync;
    expect(sync(skip)).toBe(false);
    expect(sync(keep)).toBe(true);
    expect(a.sync.inner).toBe(b.sync);
    await settle();
    expect(b.sync.now).toBe(1);
  });

  it('free space unknown or not reachable; no folders', async () => {
    const b = new FakeBackend();
    b.spaceValue = null;
    const a = await account(b, { folders: true });
    expect(await a.space(), 'not loaded yet').toBeNull();
    await a.signIn();
    expect(await a.space()).toBeNull();
    b.spaceFails = true;
    expect(await a.space()).toBeNull();
    expect(await a.folderSizes()).toEqual([]);
  });

  it('a device that synced before is not asked again', async () => {
    const b = new FakeBackend();
    const a = await account(b, { folders: true });
    await a.library.markSynced();
    expect(await a.signIn()).toBe(true);
    expect(a.needsFolderChoice).toBe(false);
    await settle();
    expect(b.sync.now).toBe(1);
  });

  it('folders confirmed after signing out start no sync', async () => {
    const b = new FakeBackend();
    const { a, skip } = await withFolders(b);
    await a.signIn();
    await a.signOut();
    expect(a.needsFolderChoice).toBe(false);
    await a.confirmFolders(new Map([[skip.id, false]]));
    expect(a.sync.inner).toBeInstanceOf(NoSync);
    await settle();
    expect(b.sync.now).toBe(0);
  });

  it('CloudSpace.free never below zero; unlimited is unknown', () => {
    expect(new CloudSpace(5, 10).free).toBe(5);
    expect(new CloudSpace(15, 10).free).toBe(0);
    expect(new CloudSpace(0, 10).free).toBe(10);
    expect(new CloudSpace(5, null).free).toBeNull();
  });
});

describe('#54/AK11 dispose', () => {
  it('the account lets go of the switch and the backend', async () => {
    const b = new FakeBackend();
    b.signedInValue = true;
    const a = await account(b);
    await a.open();
    let heard = 0;
    a.addListener(() => heard++);
    const sync = a.sync;
    a.dispose();
    expect(b.disposed).toBe(true);
    sync.notifyListeners();
    expect(heard).toBe(0);
    // an account without a backend
    const other = await account(new FakeBackend(), { provider: null });
    other.dispose();
  });

  it('the switch: one listener per engine, none after dispose', () => {
    const s = new SyncSwitch();
    let heard = 0;
    const stop = s.listen(() => heard++);
    const first = new FakeSync();
    s.use(first);
    expect(heard).toBe(1);
    s.use(first); // the same: nothing
    expect(heard).toBe(1);
    first.notifyListeners();
    expect(heard).toBe(2);
    const initial = new NoSync();
    s.use(initial);
    first.notifyListeners();
    expect(heard, 'the previous engine is no longer heard').toBe(3);
    initial.notifyListeners();
    expect(heard).toBe(4);
    stop();
    initial.notifyListeners();
    expect(heard).toBe(4);
    s.dispose();
    expect(first.hasListeners || initial.hasListeners).toBe(false);
  });

  it('the switch hears its first NoSync until another sync is used', () => {
    const s = new SyncSwitch();
    let heard = 0;
    s.addListener(() => heard++);
    (s.inner as NoSync).notifyListeners();
    expect(heard).toBe(1);
    const inner = s.inner as NoSync;
    s.use(new FakeSync());
    inner.notifyListeners();
    expect(heard).toBe(2);
  });
});

/** A backend whose dispose keeps its listeners, to see that the account removes its own. */
class KeepsListeners extends FakeBackend {
  override dispose(): void {
    this.disposed = true;
  }
}

describe('#54 account details', () => {
  it('the token store counts as there unless it is said to be missing', async () => {
    const a = new CloudAccount({ library: await library() });
    expect(a.secretStoreMissing).toBe(false);
    expect(a.choice).toBe('none');
  });

  it('a sign-in shows that it runs and when it is over', async () => {
    const b = new FakeBackend();
    const a = await account(b);
    await a.open();
    b.signInAnswer = false;
    const seen: boolean[] = [];
    a.addListener(() => seen.push(a.signingIn));
    expect(await a.signIn()).toBe(false);
    expect(seen).toEqual([true, false]);
  });

  it('confirmed folders are shown once, also when signed out', async () => {
    const a = await account(new FakeBackend(), { folders: true });
    let heard = 0;
    a.addListener(() => heard++);
    await a.confirmFolders(new Map());
    expect(heard).toBe(1);
  });

  it('signing out: the old backend is no longer heard, the account says so once more', async () => {
    const b = new KeepsListeners();
    b.signedInValue = true;
    const a = await account(b);
    await a.open();
    let heard = 0;
    a.addListener(() => heard++);
    await a.signOut();
    const afterSignOut = heard;
    expect(afterSignOut).toBe(2);
    b.expire();
    expect(heard).toBe(afterSignOut);
    expect(b.hasListeners).toBe(false);
  });

  it('signing out without a backend still tells the listeners', async () => {
    const a = await account(new FakeBackend(), { provider: null });
    let heard = 0;
    a.addListener(() => heard++);
    await a.signOut();
    expect(heard).toBe(2);
  });

  it('no backups while signed out, even if the backend still has some', async () => {
    const b = new FakeBackend();
    b.signedInValue = true;
    b.backupList = [{ name: 'backup/x/state-1.json', written: null, state: SharedState.empty }];
    const a = await account(b);
    await a.open();
    expect(await a.backups()).toHaveLength(1);
    b.signedInValue = false;
    expect(await a.backups()).toEqual([]);
  });

  it('dispose removes the listeners from the switch and the backend; the account takes no more', async () => {
    const b = new KeepsListeners();
    b.signedInValue = true;
    const a = await account(b);
    await a.open();
    const sync = a.sync;
    a.dispose();
    expect(sync.hasListeners).toBe(false);
    expect(b.hasListeners).toBe(false);
    expect(() => a.addListener(() => {})).toThrow();
  });

  it('a disposed switch takes no more listeners', () => {
    const s = new SyncSwitch();
    s.dispose();
    expect(() => s.addListener(() => {})).toThrow();
  });
});
