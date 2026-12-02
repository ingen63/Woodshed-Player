// Ported from app/test/device_settings_test.dart, the device.json cases of app/test/year_test.dart (#141/AK3) and
// app/test/subfolders_model_test.dart (#146/AK2): same cases, same expected values. MemoryFileStore only.
import { MemoryFileStore } from '@woodshed/platform';
import { describe, expect, it } from 'vitest';
import { DeviceSettings } from './device-settings.ts';
import { Random } from './testing/random.ts';

const ID = '0123456789abcdef';
const put = (store: MemoryFileStore, text: string) =>
  store.files.set(DeviceSettings.fileName, new TextEncoder().encode(text));
const fileJson = (store: MemoryFileStore) =>
  JSON.parse(new TextDecoder().decode(store.files.get(DeviceSettings.fileName))) as Record<string, unknown>;

describe('#54/AK7 the chosen storage is kept per device (device.json)', () => {
  it('written and read back; missing fields stay missing', async () => {
    const store = new MemoryFileStore();
    const d = new DeviceSettings({ deviceId: ID, syncProvider: 'google', area: 'practice', installHintClosed: true });
    await d.save(store);
    const j = fileJson(store);
    expect(j['syncProvider']).toBe('google');
    expect(j['area']).toBe('practice');
    const back = await DeviceSettings.load(store, new Random(1));
    expect(back.syncProvider).toBe('google');
    expect(back.area).toBe('practice');
    expect(back.installHintClosed).toBe(true);
    const none = new DeviceSettings({ deviceId: ID }).toJson();
    expect('syncProvider' in none).toBe(false);
    expect('area' in none).toBe(false);
    expect(d.copyWith({ syncProvider: null }).syncProvider).toBeNull();
    expect(d.copyWith({}).syncProvider).toBe('google');
    put(store, `{"deviceId":"${ID}","syncProvider":"","installHintClosed":"yes"}`);
    const odd = await DeviceSettings.load(store);
    expect(odd.syncProvider).toBeNull();
    expect(odd.installHintClosed).toBe(false);
  });
});

it('#129/AK3 device.json: kept with the other fields, odd values ignored', async () => {
  const store = new MemoryFileStore();
  const d = new DeviceSettings({ deviceId: ID, sidebarWidth: 312.5, area: 'practice' });
  await d.save(store);
  const back = await DeviceSettings.load(store, new Random(1));
  expect(back.sidebarWidth).toBe(312.5);
  expect(back.area).toBe('practice');
  expect(back.copyWith({}).sidebarWidth).toBe(312.5);
  expect(back.copyWith({ sidebarWidth: null }).sidebarWidth).toBeNull();
  expect(back.copyWith({ area: 'player' }).sidebarWidth).toBe(312.5);
  expect('sidebarWidth' in new DeviceSettings({ deviceId: ID }).toJson()).toBe(false);
  for (const odd of ['"wide"', '0', '-10', 'null', '1e400']) {
    put(store, `{"deviceId":"${ID}","sidebarWidth":${odd}}`);
    const o = await DeviceSettings.load(store);
    expect(o.sidebarWidth, odd).toBeNull();
    expect(o.deviceId).toBe(ID);
  }
  put(store, `{"deviceId":"${ID}","sidebarWidth":300}`);
  expect((await DeviceSettings.load(store)).sidebarWidth).toBe(300);
});

it('#147/AK9 device.json: threshold and pause of «Armed» are kept, odd values ignored', async () => {
  const store = new MemoryFileStore();
  const d = new DeviceSettings({ deviceId: ID, synced: true, armThresholdDb: -42, armSilenceSeconds: 7.5 });
  await d.save(store);
  expect(fileJson(store)['synced']).toBe(true);
  const back = await DeviceSettings.load(store, new Random(1));
  expect(back.synced).toBe(true);
  expect(back.armThresholdDb).toBe(-42);
  expect(back.armSilenceSeconds).toBe(7.5);
  expect(back.libraryOpen).toBe(false);
  expect(back.copyWith({ area: 'player' }).armThresholdDb).toBe(-42);
  const none = new DeviceSettings({ deviceId: ID });
  expect(none.libraryOpen).toBe(false);
  expect(none.synced).toBe(false);
  expect('armThresholdDb' in none.toJson()).toBe(false);
  expect('armSilenceSeconds' in none.toJson()).toBe(false);
  expect('synced' in none.toJson()).toBe(false);
  for (const odd of ['"loud"', 'null', '[]']) {
    put(store, `{"deviceId":"${ID}","armThresholdDb":${odd},"armSilenceSeconds":${odd}}`);
    const o = await DeviceSettings.load(store);
    expect(o.armThresholdDb, odd).toBeNull();
    expect(o.armSilenceSeconds, odd).toBeNull();
  }
});

it('#156/AK1 device.json: «Armed» goes off after a take unless kept on', async () => {
  const store = new MemoryFileStore();
  const off = new DeviceSettings({ deviceId: ID });
  expect(off.armKeepsOn).toBe(false);
  expect('armKeepsOn' in off.toJson()).toBe(false);
  const on = off.copyWith({ armKeepsOn: true });
  expect(on.toJson()['armKeepsOn']).toBe(true);
  await on.save(store);
  expect((await DeviceSettings.load(store)).armKeepsOn).toBe(true);
  expect(on.copyWith({ area: 'player' }).armKeepsOn).toBe(true);
  for (const odd of ['false', '"true"', '1', 'null']) {
    put(store, `{"deviceId":"${ID}","armKeepsOn":${odd}}`);
    expect((await DeviceSettings.load(store)).armKeepsOn, odd).toBe(false);
  }
});

it('#141/AK3 device.json reads yearsRead back', async () => {
  const store = new MemoryFileStore();
  const load = async (value: unknown) => {
    put(store, JSON.stringify({ deviceId: ID, ...(value == null ? {} : { yearsRead: value }) }));
    return (await DeviceSettings.load(store)).yearsRead;
  };
  expect(await load(true)).toBe(true);
  expect(await load(null)).toBe(false);
  expect(await load(false)).toBe(false);
  expect(await load('true')).toBe(false);
});

it('#141/AK3 device.json keeps yearsRead', () => {
  const d = new DeviceSettings({ deviceId: ID });
  expect('yearsRead' in d.toJson()).toBe(false);
  expect(d.copyWith({ yearsRead: true }).toJson()['yearsRead']).toBe(true);
  expect(d.copyWith({ yearsRead: true }).copyWith({ area: 'x' }).yearsRead).toBe(true);
});

describe('#146/AK2 closed folders in device.json', () => {
  it('sorted, none when all are open, kept by copyWith', () => {
    const d = new DeviceSettings({ deviceId: ID });
    expect(d.closedFolders.size).toBe(0);
    expect('closedFolders' in d.toJson()).toBe(false);
    const c = d.copyWith({ closedFolders: new Set(['b', 'a']) });
    expect(c.toJson()['closedFolders']).toEqual(['a', 'b']);
    expect(c.copyWith({ libraryOpen: true }).closedFolders).toEqual(new Set(['a', 'b']));
  });
});

describe('#173 device.json: every field round trip, damaged files', () => {
  it('all fields are written and read back', async () => {
    const store = new MemoryFileStore();
    const d = new DeviceSettings({
      deviceId: ID,
      synced: true,
      cacheLimit: 5,
      keepOffline: new Set(['k2', 'k1']),
      evicted: new Set(['e']),
      lastUsed: new Map([['t', 42]]),
      libraryId: 'lib',
      installHintClosed: true,
      heldTracks: new Set(['ht']),
      heldFolders: new Set(['hf']),
      heldPlaylists: new Set(['hp']),
      area: 'metronome',
      recordingSource: 'microphone',
      syncProvider: 'google',
      libraryOpen: true,
      closedFolders: new Set(['c']),
      sidebarWidth: 280,
      yearsRead: true,
      armThresholdDb: -30,
      armSilenceSeconds: 4,
      armKeepsOn: true,
    });
    await d.save(store);
    expect(fileJson(store)['keepOffline']).toEqual(['k1', 'k2']);
    expect(await DeviceSettings.load(store)).toEqual(d);
    const changed = d.copyWith({
      synced: false,
      cacheLimit: 6,
      keepOffline: new Set(),
      evicted: new Set(),
      lastUsed: new Map(),
      libraryId: 'other',
      installHintClosed: false,
      heldTracks: new Set(),
      heldFolders: new Set(),
      heldPlaylists: new Set(),
      recordingSource: 'system',
      libraryOpen: false,
      yearsRead: false,
      armThresholdDb: -10,
      armSilenceSeconds: 2,
      armKeepsOn: false,
    });
    expect(changed.toJson()).toEqual({
      deviceId: ID,
      cacheLimit: 6,
      libraryId: 'other',
      area: 'metronome',
      recordingSource: 'system',
      syncProvider: 'google',
      closedFolders: ['c'],
      sidebarWidth: 280,
      armThresholdDb: -10,
      armSilenceSeconds: 2,
    });
    expect(d.copyWith({}).toJson()).toEqual(d.toJson());
  });

  it('odd values fall back, the device ID stays', async () => {
    const store = new MemoryFileStore();
    put(
      store,
      `{"deviceId":"${ID}","cacheLimit":0,"keepOffline":["a",1],"evicted":"x","lastUsed":{"a":1,"b":1.5,"c":"x"},` +
        `"libraryId":"","area":7,"recordingSource":""}`,
    );
    const d = await DeviceSettings.load(store);
    expect(d.deviceId).toBe(ID);
    expect(d.cacheLimit).toBe(DeviceSettings.defaultCacheLimit);
    expect(d.keepOffline).toEqual(new Set(['a']));
    expect(d.evicted.size).toBe(0);
    expect(d.lastUsed).toEqual(new Map([['a', 1]]));
    expect([d.libraryId, d.area, d.recordingSource]).toEqual([null, null, null]);
    put(store, `{"deviceId":"${ID}","cacheLimit":2.5,"lastUsed":[1]}`);
    const e = await DeviceSettings.load(store);
    expect(e.cacheLimit).toBe(DeviceSettings.defaultCacheLimit);
    expect(e.lastUsed.size).toBe(0);
  });

  it('a missing, damaged or foreign file gives a new device ID, which is saved', async () => {
    for (const text of [null, '{', '[]', '"x"', '{"deviceId":"ABC"}', '{"deviceId":"0123456789abcdeg"}']) {
      const store = new MemoryFileStore();
      if (text !== null) put(store, text);
      const d = await DeviceSettings.load(store, new Random(2));
      expect(d.deviceId, String(text)).toMatch(/^[0-9a-f]{16}$/);
      expect(fileJson(store)['deviceId']).toBe(d.deviceId);
    }
    const bad = new MemoryFileStore();
    bad.files.set(DeviceSettings.fileName, new Uint8Array([0x7b, 0xff, 0x7d]));
    expect((await DeviceSettings.load(bad)).deviceId).toMatch(/^[0-9a-f]{16}$/);
    // a store that cannot write keeps the new ID in memory
    const readOnly = new MemoryFileStore();
    readOnly.write = () => Promise.reject(new Error('read-only'));
    expect((await DeviceSettings.load(readOnly)).deviceId).toMatch(/^[0-9a-f]{16}$/);
    expect(DeviceSettings.newDeviceId()).toMatch(/^[0-9a-f]{16}$/);
    expect(DeviceSettings.newDeviceId(new Random(3))).toBe(DeviceSettings.newDeviceId(new Random(3)));
  });
});

// #173: rules the cases above leave implicit (found by mutation testing of the port, make mutants-ts).
describe('#173 device.json rules', () => {
  it('the file name is that of the Flutter app', () => {
    expect(DeviceSettings.fileName).toBe('device.json');
  });

  it('only 16 lower hex digits as text are a device ID', async () => {
    for (const id of ['1234567890123456', `"${ID}0"`, `"x${ID}"`, 'null']) {
      const store = new MemoryFileStore();
      put(store, `{"deviceId":${id}}`);
      const d = await DeviceSettings.load(store, new Random(2));
      expect(d.deviceId, id).not.toBe(JSON.parse(id) as unknown);
      expect(d.deviceId, id).toMatch(/^[0-9a-f]{16}$/);
    }
  });

  it('bytes that are no UTF-8, a byte order mark or no map give a new device ID', async () => {
    const enc = (t: string) => [...new TextEncoder().encode(t)];
    for (const raw of [
      [...enc(`{"deviceId":"${ID}","libraryId":"`), 0xff, ...enc('"}')],
      [0xef, 0xbb, 0xbf, ...enc(`{"deviceId":"${ID}"}`)],
      enc('null'),
      enc('7'),
    ]) {
      const store = new MemoryFileStore();
      store.files.set(DeviceSettings.fileName, new Uint8Array(raw));
      expect((await DeviceSettings.load(store, new Random(2))).deviceId).not.toBe(ID);
    }
  });

  it('only true is true; lastUsed null is empty', async () => {
    const store = new MemoryFileStore();
    put(store, `{"deviceId":"${ID}","synced":"yes","lastUsed":null}`);
    const d = await DeviceSettings.load(store);
    expect(d.deviceId).toBe(ID);
    expect(d.synced).toBe(false);
    expect(d.lastUsed.size).toBe(0);
  });
});
