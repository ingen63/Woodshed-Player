// #54/AK7–AK10 (#175): the texts and the order of the settings «Sync», as app/test/sync_settings_test.dart checks them
// through the view.
import { translator } from '@woodshed/i18n';
import { describe, expect, it } from 'vitest';
import { type CloudAccount, noCloud } from '../app/cloud-account.ts';
import { accountStatusText, deviceName, freeSpace, sortedDevices, syncTime } from './sync-settings.ts';

const en = translator('en');
const de = translator('de');
const account = (o: Partial<CloudAccount>): CloudAccount => ({ ...noCloud, ...o });

describe('#54 settings «Sync»', () => {
  it('#54/AK8 the status: off, sign in (again), then the state of the engine', () => {
    expect(accountStatusText(en, noCloud)).toBe(en.t('syncStatusOff'));
    const google = account({ choice: 'google' });
    expect(accountStatusText(en, google)).toBe(en.t('syncNotSignedIn'));
    expect(accountStatusText(en, { ...google, signedIn: true, needsSignIn: true })).toBe(en.t('syncSignInAgain'));
    const states = ['off', 'idle', 'syncing', 'offline', 'failed', 'tooNew', 'foreignLibrary'] as const;
    expect(states.map((status) => accountStatusText(de, { ...google, signedIn: true, status }))).toEqual([
      de.t('syncStatusWaiting'),
      de.t('syncStatusIdle'),
      de.t('syncStatusSyncing'),
      de.t('syncStatusOffline'),
      de.t('syncStatusFailed'),
      de.t('syncStatusTooNew'),
      de.t('syncStatusForeign'),
    ]);
  });

  it('#54/AK8 the devices: this one first, then the latest sync first, unknown last', () => {
    const a = account({
      deviceId: 'me0000',
      devices: new Map<string, Date | null>([
        ['old000', new Date(2026, 0, 1)],
        ['none00', null],
        ['me0000', new Date(2025, 0, 1)],
        ['new000', new Date(2026, 5, 1)],
      ]),
    });
    expect(sortedDevices(a).map(([id]) => id)).toEqual(['me0000', 'new000', 'old000', 'none00']);
    expect(deviceName(en, a, 'me0000')).toBe(en.t('syncThisDevice'));
    expect(deviceName(en, a, 'abcdef123456')).toBe(en.t('syncDevice', { id: 'abcdef' }));
  });

  it('times in the language of the UI, 24 hours', () => {
    const t = new Date(2026, 11, 3, 14, 5);
    expect(syncTime(en, t)).toBe('12/3/2026 14:05');
    expect(syncTime(de, t)).toBe('3.12.2026 14:05');
    expect(syncTime(translator('pseudo'), t)).toBe('12/3/2026 14:05');
  });

  it('#54/AK10 the free space: unknown without a limit, never below 0', () => {
    expect(freeSpace(null)).toBeNull();
    expect(freeSpace({ used: 5, total: null })).toBeNull();
    expect(freeSpace({ used: 5, total: 20 })).toBe(15);
    expect(freeSpace({ used: 30, total: 20 })).toBe(0);
  });

  it('without a provider (until M10) nothing can be chosen or signed in', async () => {
    expect(noCloud.googleAvailable).toBe(false);
    expect(await noCloud.signIn({ doneText: '' })).toBe(false);
    expect(await noCloud.backups()).toEqual([]);
    expect(await noCloud.restore({ name: 'x', written: null })).toBe(false);
  });
});
