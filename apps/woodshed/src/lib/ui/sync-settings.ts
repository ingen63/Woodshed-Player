// #54/AK7–AK10 (#175): the texts and the order of the settings «Sync» (sync_settings.dart).
import type { Translator } from '@woodshed/i18n';
import type { CloudAccount, CloudSpace } from '../app/cloud-account.ts';

/** The status line of the settings. */
export function accountStatusText(l: Translator, a: CloudAccount): string {
  if (a.choice === 'none') return l.t('syncStatusOff');
  if (a.needsSignIn) return l.t('syncSignInAgain');
  if (!a.signedIn) return l.t('syncNotSignedIn');
  switch (a.status) {
    case 'off':
      return l.t('syncStatusWaiting');
    case 'idle':
      return l.t('syncStatusIdle');
    case 'syncing':
      return l.t('syncStatusSyncing');
    case 'offline':
      return l.t('syncStatusOffline');
    case 'failed':
      return l.t('syncStatusFailed');
    case 'tooNew':
      return l.t('syncStatusTooNew');
    case 'foreignLibrary':
      return l.t('syncStatusForeign');
  }
}

/** Date and time in the language of the UI, as DateFormat.yMd().add_Hm(): «12/3/2026 14:05». */
export function syncTime(l: Translator, t: Date): string {
  // Stryker disable next-line ConditionalExpression,StringLiteral: Intl takes «pseudo» as an unknown language and falls
  // back to the default locale, which is English on the machines of the tests
  const locale = l.locale === 'pseudo' ? 'en' : l.locale;
  // Stryker disable next-line ObjectLiteral: the default of Intl is the same numeric date; the options say so
  const date = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'numeric', day: 'numeric' }).format(t);
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t);
  return `${date} ${time}`;
}

/** The devices: this one first, then the most recent sync first (unknown last). */
export function sortedDevices(a: CloudAccount): [string, Date | null][] {
  const time = (d: Date | null): number => d?.getTime() ?? Number.NEGATIVE_INFINITY;
  return [...a.devices.entries()].sort(([x, tx], [y, ty]) => {
    if (x === a.deviceId) return -1;
    if (y === a.deviceId) return 1;
    return time(ty) - time(tx);
  });
}

/** The name of a device in the list: «This device» or «Device 1a2b3c». */
export function deviceName(l: Translator, a: CloudAccount, id: string): string {
  return id === a.deviceId ? l.t('syncThisDevice') : l.t('syncDevice', { id: id.substring(0, 6) });
}

/** Free bytes at the provider; null if unlimited or unknown. */
export function freeSpace(s: CloudSpace | null): number | null {
  if (s === null || s.total === null) return null;
  return Math.min(Math.max(s.total - s.used, 0), s.total);
}
