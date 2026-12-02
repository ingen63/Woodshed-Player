// #50/AK6: Git tag, build date and commit of this build in the window title and the About dialog, as BuildInfo
// of app/lib/app/file_platform.dart.
import type { BuildInfo } from './types.ts';

/** Name of the app in the window title; a product name, not translated. */
export const APP_NAME = 'Woodshed Player';

function known(s: string | null | undefined): string | null {
  const t = (s ?? '').trim();
  return t === '' ? null : t;
}

/** A day YYYY-MM-DD (a time after it is ignored); null for anything else. */
function day(s: string | null | undefined): string | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(s.trim());
  if (!m) return null;
  const [, y, mo, d] = m.map(Number) as [number, number, number, number];
  // a day past the end of the month (or 00) moves the date into another month
  return new Date(Date.UTC(y, mo - 1, d)).getUTCMonth() === mo - 1 ? m[0].slice(0, 10) : null;
}

/** From the strings the build wrote (empty means unknown). */
export function parseBuildInfo(tag?: string | null, date?: string | null, commit?: string | null): BuildInfo {
  return { tag: known(tag), date: day(date), commit: known(commit) };
}

/** Title of the window (browser: of the tab), e.g. «Woodshed Player 1.0.1 · 2026-12-02 · 68a619b»; unknown values are
 *  left out with their separator. */
export function windowTitle(build: BuildInfo, version: string): string {
  const head = version === '' ? APP_NAME : `${APP_NAME} ${version}`;
  return [head, build.date, build.commit].filter((p) => p !== null).join(' · ');
}
