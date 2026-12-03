// #10/AK6, AK7: random tests of the sync engine (#37) on 2 to 4 devices with the InMemoryProvider, ported from
// app/test/property/sync_property_test.dart. Libraries in memory with generated audio bytes, never a real account or the
// real library. The random numbers differ from Dart's (test-kit), the properties are the same:
// - AK6: any sequence of imports, edits, deletions, folder moves and syncs (some offline) converges: after syncing every
//   device all have the same state, whatever the order; merging the states in any order gives that state; a second sync
//   changes nothing; no track that was never deleted is lost.
// - #98/AK5: the clock sometimes jumps by more than the 90 days of a tombstone; no deleted track or folder comes back,
//   and only tracks last changed before the purge horizon may be lost.
// - #104/AK5: some devices sync for the first time only late; their first sync loses none of their own tracks.
// - #107/AK8: a device that would lose own tracks or folders to the purge horizon asks first; the test answers at
//   random («Keep», «Remove» or not yet).
// - #114: playlists change at random; a playlist only on one device never reaches another device or the cloud.
// - #116: tracks are trimmed at random (new ID); every device shows the trimmed track instead of the old one and the old
//   audio file leaves the cloud.
// - AK7, #53/AK5: a damaged device file in the cloud never crashes the sync and never loses local data; it is skipped
//   without an error (a newer format gets a message, worded by the UI: packages/i18n) and read again once its device
//   wrote it anew.
import { Library, type Hlc, type SharedState } from '@woodshed/storage';
import { pick, property } from '@woodshed/test-kit/property';
import { Random } from '@woodshed/test-kit/random';
import { afterAll, describe, expect, it } from 'vitest';
import { corrupt } from '../../storage/src/testing/corrupt.ts';
import { InMemoryProvider } from './in-memory-provider.ts';
import { CloudSync } from './sync-engine.ts';
import { DAY, MemoryFileStore, bytes, clock, resetClock, text } from './testing/harness.ts';
import { playlistStep, randomSettings, randomText, trimStep } from './testing/library-steps.ts';

class PDevice {
  readonly store = new MemoryFileStore();
  readonly library: Library;
  readonly sync: CloudSync;

  constructor(
    readonly name: string,
    readonly cloud: InMemoryProvider,
    readonly random: Random,
    readonly sources: Map<string, Uint8Array>,
  ) {
    this.library = this.open();
    this.sync = new CloudSync(cloud, this.library, {
      now: () => clock.now,
      changeDelay: 60 * 60 * 1000,
      backoffBase: 60 * 60 * 1000,
    });
  }

  open(): Library {
    return new Library(this.store, {
      probe: () => 30,
      readSource: async (s) => this.sources.get(s) ?? null,
      now: () => clock.now,
      saveDelay: 0,
      random: new Random(this.random.nextInt(2 ** 31)),
    });
  }
}

const stateJson = (l: Library) => l.state.toJson();
const fileOf = (d: PDevice) => CloudSync.deviceName(d.library.device.deviceId);

/** The same contents in every device's pool: the same file gives the same track ID everywhere. */
const pool = (n: number) => new Map(Array.from({ length: n }, (_, i) => [`p${i}.mp3`, bytes(`audio p${i}`)]));

const shuffle = <T>(r: Random, items: readonly T[]): T[] => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = r.nextInt(i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
};

const shared = (l: Library) => Object.fromEntries(l.tracks.map((t) => [t.id, Object.fromEntries(t.toShared())]));

describe('#10/AK6 sync on 2 to 4 devices', () => {
  // slow: every random case runs 2 to 4 devices with edits and syncs through one cloud
  property(
    'random edits, deletions and syncs on 2 to 4 devices converge',
    async (r) => {
      resetClock();
      const cloud = new InMemoryProvider();
      const sources = pool(8);
      const devices: PDevice[] = [];
      for (let i = 0, n = 2 + r.nextInt(3); i < n; i++) devices.push(new PDevice(`d${i}`, cloud, r, sources));
      for (const d of devices) await d.library.load();
      const log: string[] = [];
      const imported = new Set<string>();
      const deleted = new Set<string>();
      // #107/AK8: tracks removed by the answer «Remove»
      const removed = new Set<string>();
      const answer = async (d: PDevice, later = true) => {
        const lib = d.library;
        if (lib.heldNames.length === 0) return;
        switch (r.nextInt(later ? 3 : 2)) {
          case 0:
            await lib.keepHeld();
            log.push(`${d.name} keep`);
            break;
          case 1:
            for (const id of lib.device.heldTracks) removed.add(id);
            await lib.removeHeld();
            log.push(`${d.name} remove`);
            break;
          default:
            log.push(`${d.name} later`);
        }
      };

      // #98/AK5: stamp of every deletion of a track or folder
      const deletions: [string, Hlc][] = [];
      // #98/AK5: newest change of each track seen on any device
      const lastChange = new Map<string, Hlc>();
      // #116: old ID → stamp of its tombstone for every trim; old IDs imported again afterwards
      const trims = new Map<string, Hlc>();
      const reimported = new Set<string>();
      const steps = 10 + r.nextInt(30);
      // #104/AK5: step from which a device syncs; before that it works on its own library only
      const joinAt = new Map(devices.map((d) => [d, d === devices[0] || r.nextBool() ? 0 : r.nextInt(steps)]));
      for (let step = 0; step < steps; step++) {
        const d = pick(r, devices);
        const lib = d.library;
        const ids = lib.tracks.map((t) => t.id);
        const folders = [null, ...lib.folders.map((f) => f.id)];
        clock.now = new Date(clock.now.getTime() + r.nextInt(3) * 700);
        if (r.nextInt(8) === 0) {
          // #98/AK5: devices not syncing now stay offline beyond the tombstones
          clock.now = new Date(clock.now.getTime() + (85 + r.nextInt(20)) * DAY);
          log.push('+days');
        }
        switch (r.nextInt(11)) {
          case 0:
          case 1: {
            const names = [...sources.keys()].filter(() => r.nextInt(4) === 0);
            const res = await lib.importFiles(names);
            for (const t of [...res.imported, ...res.duplicates]) imported.add(t.id);
            for (const t of res.imported) if (trims.has(t.id)) reimported.add(t.id);
            log.push(`${d.name} import ${names.length}`);
            break;
          }
          case 2:
            if (ids.length > 0) {
              const id = pick(r, ids);
              lib.delete(new Set([id]));
              deleted.add(id);
              deletions.push([`t${id}`, lib.state.tracks.get(id)?.deleted as Hlc]);
              log.push(`${d.name} delete`);
            }
            break;
          case 3:
            if (ids.length > 0) {
              lib.editMetadata(pick(r, ids), { title: randomText(r) });
              log.push(`${d.name} edit`);
            }
            break;
          case 4:
            if (r.nextBool() || folders.length === 1) {
              lib.createFolder(randomText(r));
            } else {
              const f = pick(
                r,
                folders.filter((x): x is string => x !== null),
              );
              lib.deleteFolder(f);
              deletions.push([`f${f}`, lib.state.folders.get(f)?.deleted as Hlc]);
            }
            log.push(`${d.name} folder`);
            break;
          case 5:
            if (ids.length > 0) {
              lib.moveTracks(new Set([pick(r, ids)]), pick(r, folders));
              log.push(`${d.name} move`);
            }
            break;
          case 6:
            if (ids.length > 0) {
              lib.updateSettings(pick(r, ids), randomSettings(r));
              log.push(`${d.name} settings`);
            }
            break;
          case 7:
            log.push(`${d.name} ${playlistStep(r, lib)}`);
            break;
          case 8: {
            // #116: the old ID counts as deleted, the new one as imported
            const before = new Set(lib.tracks.map((t) => t.id));
            const what = await trimStep(r, lib);
            const after = new Set(lib.tracks.map((t) => t.id));
            if (what === 'trim') {
              const old = [...before].find((x) => !after.has(x)) as string;
              const next = [...after].find((x) => !before.has(x)) as string;
              const stamp = lib.state.tracks.get(old)?.deleted as Hlc;
              trims.set(old, stamp);
              reimported.delete(old);
              deleted.add(old);
              imported.add(next);
              deletions.push([`t${old}`, stamp]);
            }
            log.push(`${d.name} ${what}`);
            break;
          }
          default: {
            if (step < (joinAt.get(d) as number)) {
              log.push(`${d.name} not yet`);
              break;
            }
            const first = !lib.device.synced;
            const own = new Set(lib.tracks.map((t) => t.id));
            cloud.offline = r.nextInt(5) === 0;
            await d.sync.sync();
            cloud.offline = false;
            log.push(`${d.name} sync`);
            await answer(d);
            if (first && lib.device.synced) {
              // #104/AK5: nothing of its own lost on the first sync, unless deleted elsewhere
              for (const id of own) {
                if (deleted.has(id)) continue;
                expect(lib.track(id), `${id} lost on the first sync: ${log.join(', ')}`).not.toBeNull();
                expect(lib.hasFile(id), log.join(', ')).toBe(true);
              }
            }
          }
        }
        for (const dev of devices) {
          for (const [k, rec] of dev.library.state.tracks) {
            const known = lastChange.get(k);
            const l = rec.latest;
            if (l !== null && (known === undefined || l.gt(known))) lastChange.set(k, l);
          }
        }
      }
      const reason = log.join(', ');

      // Merging the states in any order gives the same state (commutative, associative).
      const states = devices.map((d) => d.library.state);
      const fold = (s: SharedState[]) => s.slice(1).reduce((a, b) => a.merge(b), s[0] as SharedState);
      expect(fold(shuffle(r, states)).toJson(), `merge depends on the order: ${reason}`).toEqual(
        fold([...states].reverse()).toJson(),
      );

      // Converge: every device syncs, in a random order, until a round changes nothing (at least twice). #98/AK5: a
      // purged tombstone may have held field values that a device offline since then brings back once the track was
      // revived by a newer change; that takes another round.
      for (let round = 0, changed = true; changed; round++) {
        expect(round, `no end state: ${reason}`).toBeLessThan(5);
        const before = devices.map((d) => JSON.stringify(stateJson(d.library)));
        for (const d of shuffle(r, devices)) {
          await d.sync.sync();
          await answer(d, false);
        }
        changed = round === 0 || devices.some((d, i) => JSON.stringify(stateJson(d.library)) !== before[i]);
      }
      // compared as objects: the order of keys carries no meaning
      const first = stateJson((devices[0] as PDevice).library);
      for (const d of devices) {
        expect(stateJson(d.library), `${d.name} differs after syncing: ${reason}`).toEqual(first);
        expect(d.sync.failed, reason).toEqual([]);
      }

      // A second sync changes nothing: no write, the same state.
      const puts = cloud.requests.filter((q) => q.startsWith('put')).length;
      for (const d of shuffle(r, devices)) {
        await d.sync.sync();
        expect(stateJson(d.library), reason).toEqual(first);
      }
      expect(cloud.requests.filter((q) => q.startsWith('put')).length, `a second sync wrote: ${reason}`).toBe(puts);

      // #98/AK5: no deleted track or folder comes back unless changed after its deletion (a new import).
      const end = (devices[0] as PDevice).library.state;
      for (const [key, stamp] of deletions) {
        const id = key.substring(1);
        const rec = key.startsWith('t') ? end.tracks.get(id) : end.folders.get(id);
        if (rec !== undefined && rec.alive) expect(rec.latest?.gt(stamp), `${key} came back: ${reason}`).toBe(true);
      }

      // No track lost that was never deleted, with its audio on every device and in the cloud; #98/AK5, #107/AK8:
      // except one removed by «Remove» and last changed before the purge horizon.
      for (const id of imported) {
        if (deleted.has(id)) continue;
        const horizon = end.purged;
        if (removed.has(id) && horizon !== null && (lastChange.get(id) as Hlc).lt(horizon)) continue;
        for (const d of devices) {
          expect(d.library.track(id), `${id} lost: ${reason}`).not.toBeNull();
          expect(d.library.hasFile(id), `audio: ${reason}`).toBe(true);
        }
        expect(
          [...cloud.files.keys()].some((k) => k.startsWith(`audio/${id}`)),
          `audio not in the cloud: ${reason}`,
        ).toBe(true);
      }

      // #116/AK8: a trimmed track shows nowhere under its old ID and its old audio file is gone from the cloud, unless
      // the old file was imported again afterwards, or the tombstone was purged (#98, #104 and #107 decide then).
      for (const [old, stamp] of trims) {
        const horizon = end.purged;
        const file = end.tracks.get(old)?.stamps.get('fileName');
        if (reimported.has(old) || (horizon !== null && !stamp.gt(horizon)) || (file !== undefined && file.gt(stamp))) {
          continue;
        }
        for (const d of devices) expect(d.library.track(old), `${old} shown: ${reason}`).toBeNull();
        expect(
          [...cloud.files.keys()].some((k) => k.startsWith(`audio/${old}`)),
          `old audio of ${old} in the cloud: ${reason}`,
        ).toBe(false);
      }

      // #114/AK10: a playlist only on one device is known to no other device and to no file in the cloud.
      const cloudText = [...cloud.files.values()].map((b) => text(b)).join();
      for (const d of devices) {
        for (const p of d.library.playlists.filter((x) => !x.shared)) {
          expect(cloudText, reason).not.toContain(p.id);
          for (const e of devices.filter((x) => x !== d)) {
            expect(e.library.state.playlists.has(p.id), `${p.name} reached ${e.name}: ${reason}`).toBe(false);
          }
        }
        // #114/AK7: a playlist lists only tracks of the library
        for (const p of d.library.playlists) {
          for (const t of d.library.playlistTracks(p.id)) expect(d.library.track(t.id), reason).not.toBeNull();
        }
      }

      // What each device saved loads again as the same state.
      for (const d of devices) {
        const again = d.open();
        await again.load();
        expect(again.lastError).toBeNull();
        expect(stateJson(again), reason).toEqual(first);
        d.sync.dispose();
      }
    },
    { scale: 0.3, timeout: 300000 },
  );
});

it('#10/AK6 a new device does not reset the settings chosen on the others', async () => {
  // #10 regression (found bug 14): the first save of a new device must not win over older settings of the others.
  resetClock();
  const cloud = new InMemoryProvider();
  const sources = pool(2);
  const a = new PDevice('a', cloud, new Random(1), sources);
  const b = new PDevice('b', cloud, new Random(2), sources);
  await a.library.load();
  await b.library.load();
  a.library.sortOrder = 'alphabetical';
  a.library.appearance = 'light'; // not the default dark (#149)
  await a.sync.sync();
  clock.now = new Date(clock.now.getTime() + 60 * 60 * 1000);
  await b.library.importFiles(['p1.mp3']); // first save of b, with its defaults, an hour later
  await b.sync.sync();
  await a.sync.sync();
  for (const d of [a, b]) expect([d.library.sortOrder, d.library.appearance]).toEqual(['alphabetical', 'light']);
  a.sync.dispose();
  b.sync.dispose();
});

it('#137/AK2 regression (found bug 47): a deleted playlist only on this device does not move the purge horizon on loading', async () => {
  // Loading purged the tombstone of a playlist only on this device into the purge horizon, which the sync keeps out;
  // after a restart the device had another horizon than the others.
  resetClock();
  const cloud = new InMemoryProvider();
  const sources = pool(1);
  const a = new PDevice('a', cloud, new Random(1), sources);
  const b = new PDevice('b', cloud, new Random(2), sources);
  await a.library.load();
  await b.library.load();
  await a.library.importFiles(['p0.mp3']);
  // shared first, then only on a (new ID, the old one a tombstone for the others), then deleted
  const sharedId = a.library.createPlaylist('Etüden').id;
  clock.now = new Date(clock.now.getTime() + 60 * 60 * 1000);
  const local = a.library.setPlaylistShared(sharedId, false);
  clock.now = new Date(clock.now.getTime() + 60 * 60 * 1000);
  a.library.deletePlaylist(local);
  await a.sync.sync();
  await b.sync.sync();
  // both tombstones are older than 90 days; the sync purges the shared one into the horizon
  clock.now = new Date(clock.now.getTime() + 91 * DAY);
  await a.sync.sync();
  await b.sync.sync();
  await a.sync.sync();
  const horizon = a.library.state.purged;
  expect(horizon).not.toBeNull();
  expect(stateJson(a.library)).toEqual(stateJson(b.library));
  const again = a.open();
  await again.load();
  expect(again.state.purged?.equals(horizon)).toBe(true);
  expect(stateJson(again)).toEqual(stateJson(b.library));
  // the private tombstone itself is gone after loading, as every tombstone after 90 days
  await again.save();
  expect(text(await a.store.read(Library.indexName))).not.toContain(local);
  a.sync.dispose();
  b.sync.dispose();
});

it('#98/AK2, AK3, AK4 a device offline beyond the tombstones does not revive deleted tracks and folders', async () => {
  resetClock(new Date(Date.UTC(2026, 0, 1)));
  const cloud = new InMemoryProvider();
  const sources = pool(1);
  const a = new PDevice('a', cloud, new Random(1), sources);
  const b = new PDevice('b', cloud, new Random(2), sources);
  await a.library.load();
  await b.library.load();
  const x = (await a.library.importFiles(['p0.mp3'])).imported[0]?.id as string;
  const f = a.library.createFolder('Etüden').id;
  await a.sync.sync();
  await b.sync.sync();
  expect(b.library.track(x)).not.toBeNull();
  clock.now = new Date(Date.UTC(2026, 0, 2)); // a deletes, b stays offline from now on
  a.library.delete(new Set([x]));
  a.library.deleteFolder(f);
  await a.sync.sync();
  // horizon 2026-01-03: a's sync purges the tombstones
  clock.now = new Date(Date.UTC(2026, 3, 3));
  await a.sync.sync();
  expect(a.library.state.tracks.size).toBe(0);
  expect(a.library.state.purged).not.toBeNull();
  // b comes back
  await b.sync.sync();
  await a.sync.sync();
  for (const d of [a, b]) {
    expect(d.library.track(x), d.name).toBeNull();
    expect(d.library.folders, d.name).toEqual([]);
  }
  // #98/AK4: importing the same audio file again after the horizon revives the track everywhere
  clock.now = new Date(Date.UTC(2026, 3, 4));
  await b.library.importFiles(['p0.mp3']);
  await b.sync.sync();
  await a.sync.sync();
  for (const d of [a, b]) {
    expect(d.library.track(x)).not.toBeNull();
    expect(d.library.hasFile(x)).toBe(true);
  }
  // the horizon survives saving and loading
  const again = a.open();
  await again.load();
  expect(again.state.purged?.equals(a.library.state.purged)).toBe(true);
  a.sync.dispose();
  b.sync.dispose();
});

describe('#10/AK7, #53/AK5 damaged device file', () => {
  const outcomes = new Map<string, number>();
  // slow: every case builds two devices on a cloud and syncs a damaged device file
  property(
    'a damaged device file never crashes and never loses local data',
    async (r) => {
      resetClock();
      const cloud = new InMemoryProvider();
      const sources = pool(6);
      const a = new PDevice('a', cloud, r, sources);
      const b = new PDevice('b', cloud, r, sources);
      await a.library.load();
      await b.library.load();
      // a: tracks p0–p2 in the cloud; b: its own tracks p3–p5, never synced
      await a.library.importFiles(['p0.mp3', 'p1.mp3', 'p2.mp3']);
      const f = a.library.createFolder('Etüden');
      a.library.moveTracks(new Set([a.library.tracks[0]?.id as string]), f.id);
      a.library.updateSettings(a.library.tracks.at(-1)?.id as string, randomSettings(r));
      await a.sync.sync();
      clock.now = new Date(clock.now.getTime() + 60000);
      await b.library.importFiles(['p3.mp3', 'p4.mp3', 'p5.mp3']);
      b.library.editMetadata(b.library.tracks[0]?.id as string, { title: 'Eigene' });
      const mine = new Map(b.library.tracks.map((t) => [t.id, Object.fromEntries(t.toShared())]));

      const state: unknown = JSON.parse(text(cloud.files.get(fileOf(a))));
      const [damagedBytes, damage] = corrupt(r, state, {
        ids: [...a.library.tracks.map((t) => t.id), ...mine.keys(), f.id],
      });
      cloud.putDirect(fileOf(a), damagedBytes);
      const what = `${damage}: ${text(damagedBytes)}`;

      await b.sync.sync(); // must not throw
      b.library.flush();
      // b's own tracks are all there, unchanged
      for (const [id, values] of mine) {
        const t = b.library.track(id);
        expect(t === null ? null : Object.fromEntries(t.toShared()), `local track changed or lost: ${what}`).toEqual(
          values,
        );
      }
      // what b saved loads again without a message and with the same tracks
      const again = b.open();
      await again.load();
      expect(again.lastError, `library.json damaged: ${what}`).toBeNull();
      expect(shared(again), what).toEqual(shared(b.library));
      const msg = b.library.lastError;
      const key = msg !== null ? msg.kind : b.library.tracks.length > mine.size ? 'used' : 'skipped';
      outcomes.set(key, (outcomes.get(key) ?? 0) + 1);
      if (msg !== null) {
        expect(msg.kind, what).toBe('cloudTooNew');
      } else {
        // #53/AK5: used or skipped, the sync went through without an error
        expect(b.sync.failed, what).toEqual([]);
        expect(b.sync.status, what).toBe('idle');
        expect([...cloud.files.keys()], what).toContain(fileOf(b));
      }
      if (msg?.kind !== 'cloudTooNew') {
        // a writes its file anew (its own file is unreadable or differs); b reads it on the next sync
        const mineA = a.library.tracks.map((t) => t.id);
        clock.now = new Date(clock.now.getTime() + 60000);
        await a.sync.sync();
        await b.sync.sync();
        await a.sync.sync();
        expect(stateJson(a.library), what).toEqual(stateJson(b.library));
        for (const id of [...mineA, ...mine.keys()]) {
          expect(b.library.track(id), `lost ${id}: ${what}`).not.toBeNull();
          expect(a.library.track(id), `lost ${id}: ${what}`).not.toBeNull();
        }
      }
      a.sync.dispose();
      b.sync.dispose();
    },
    { scale: 0.5, timeout: 300000 },
  );

  it('#53/AK5 a damaged device file: no message, left as it is, merged once readable; newer format: one message', async () => {
    resetClock();
    const cloud = new InMemoryProvider();
    const b = new PDevice('b', cloud, new Random(3), pool(2));
    await b.library.load();
    await b.library.importFiles(['p0.mp3']);
    const before = b.library.state.toJson();
    const other = 'devices/00000000000000aa.json';
    cloud.putDirect(other, bytes('{"formatVersion": 2, "tracks": 7}'));
    await b.sync.sync();
    expect(b.library.lastError).toBeNull();
    expect(b.library.state.toJson()).toEqual(before);
    expect(b.sync.pending).toEqual([]);
    expect(b.sync.status).toBe('idle');
    // the file is left as it is, for its device to write anew
    expect(text(cloud.files.get(other))).toContain('"tracks": 7');
    cloud.putDirect(other, bytes('{"formatVersion": 3}'));
    await b.sync.syncNow();
    expect(b.library.lastError).toEqual({ kind: 'cloudTooNew', version: 3 });
    b.library.lastError = null;
    await b.sync.syncNow(); // the same version: no second message
    expect(b.library.lastError).toBeNull();
    expect(b.sync.status).toBe('tooNew');
    // another newer version is reported again
    cloud.putDirect(other, bytes('{"formatVersion": 4}'));
    await b.sync.syncNow();
    expect(b.library.lastError).toEqual({ kind: 'cloudTooNew', version: 4 });
    b.sync.dispose();
  });

  afterAll(() => {
    console.log(`damaged device file: ${JSON.stringify(Object.fromEntries(outcomes))}`);
  });
});
