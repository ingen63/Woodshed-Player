// #175: the platform as the views tell it apart (touch targets, shortcut labels, hints), from the user agent of the
// browser or webview; the demo of the tests can fix it with ?platform=…
import type { PlatformKind } from '@woodshed/ui-kit';

const kinds: readonly PlatformKind[] = ['mac', 'windows', 'linux', 'ios', 'android'];

/** iPhone, iPad and Android: touch first. */
export function isTouchPlatform(p: PlatformKind): boolean {
  return p === 'ios' || p === 'android';
}

/** ⌘ instead of Ctrl. */
export function isApplePlatform(p: PlatformKind): boolean {
  return p === 'mac' || p === 'ios';
}

/** The visual density of Flutter's Material buttons (VisualDensity.adaptivePlatformDensity): compact on macOS, Windows
 *  and Linux, so a button is 8 px lower and narrower and has 4 px less padding on each side; standard on touch
 *  platforms. As CSS variables for the buttons (`--ws-density`, `--ws-density-pad`). */
export function densityCss(p: PlatformKind): string {
  const compact = !isTouchPlatform(p);
  return `:root { --ws-density: ${compact ? '-8px' : '0px'}; --ws-density-pad: ${compact ? '-4px' : '0px'}; }`;
}

/** The tap target of Flutter's Material switch (MaterialTapTargetSize): padded to 60 × 48 on touch platforms, shrunk to
 *  its track (52 × 32) on the desktop platforms. As CSS variables for the switch (`--ws-switch-w`, `--ws-switch-h`). */
export function tapTargetCss(p: PlatformKind): string {
  const padded = isTouchPlatform(p);
  return `:root { --ws-switch-w: ${padded ? '60px' : '52px'}; --ws-switch-h: ${padded ? '48px' : '32px'}; }`;
}

/** The platform named `fixed` (a known kind), else the one of the user agent `ua` (`touchPoints`: iPadOS reports a
 *  Mac). */
export function platformKind(ua: string, touchPoints: number, fixed: string | null = null): PlatformKind {
  const named = kinds.find((k) => k === fixed);
  if (named !== undefined) return named;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Windows/.test(ua)) return 'windows';
  if (/Mac/.test(ua)) return 'mac';
  return 'linux';
}

/** Where the hint of «Open file» points (#30): the browser, a desktop app or a mobile one. */
export type HintPlatform = 'browser' | 'desktop' | 'mobile';
