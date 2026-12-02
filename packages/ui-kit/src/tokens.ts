// #175/AK1 (docs/UMBAUPLAN-TAURI.md, M8): the design tokens of app/lib/ui/style.dart (design «Studio», #30) as CSS
// variables: colours light and dark, spacing, and the sizes of the three widths (< 600, 600–1000, > 1000 px).

/** Fonts for text and for numbers (tabular figures). */
export const textFont = 'Inter';
export const numberFont = 'JetBrains Mono';

/** Spacing in CSS pixels (`WsSpace`). */
export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24 } as const;

/** Colours of a theme as CSS colours (`WsTheme`). */
export interface Theme {
  /** Background, cards, buttons and selection, borders. */
  bg: string;
  panel: string;
  panel2: string;
  border: string;
  /** Text and muted text. */
  text: string;
  muted: string;
  /** Loop and playhead, background of the loop, text on amber. */
  amber: string;
  amberSoft: string;
  onAmber: string;
  /** Metronome. */
  blue: string;
  /** Waveform outside the loop, beat switched off. */
  wave: string;
  led: string;
  /** Recording and errors. */
  record: string;
  shadow: string;
}

/** `#AARRGGBB` of Flutter as CSS `#RRGGBB` or `#RRGGBBAA`. */
export function cssColor(argb: number): string {
  const hex = (argb >>> 0).toString(16).padStart(8, '0');
  const alpha = hex.slice(0, 2);
  return `#${hex.slice(2)}${alpha === 'ff' ? '' : alpha}`;
}

function theme(c: Record<keyof Theme, number>): Theme {
  return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, cssColor(v)])) as unknown as Theme;
}

/** Dark is the default of the mockups; light follows the system. */
export const dark: Theme = theme({
  bg: 0xff121214,
  panel: 0xff1c1c1f,
  panel2: 0xff26262a,
  border: 0xff2c2c30,
  text: 0xffececef,
  muted: 0xff9a9aa3,
  amber: 0xffff9f0a,
  amberSoft: 0x29ff9f0a,
  onAmber: 0xff121214,
  blue: 0xff4da3ff,
  wave: 0xff4a4a52,
  led: 0xff2c2c30,
  record: 0xffff453a,
  shadow: 0x66000000,
});

export const light: Theme = theme({
  bg: 0xffececef,
  panel: 0xffffffff,
  panel2: 0xfff4f4f6,
  border: 0xffd4d4d9,
  text: 0xff18181b,
  muted: 0xff5a5a63,
  amber: 0xffa85f00,
  amberSoft: 0x2eff9f0a,
  onAmber: 0xff121214,
  blue: 0xff0a63c2,
  wave: 0xffb9b9c0,
  led: 0xffd4d4d9,
  record: 0xffd70015,
  shadow: 0x33000000,
});

/** Size by window width (`WsSize`): phone one column, tablet library on demand, desktop library fixed on the left. */
export type Size = 'phone' | 'tablet' | 'desktop';
export const phoneMax = 600;
export const tabletMax = 1000;

export function sizeForWidth(width: number): Size {
  return width > tabletMax ? 'desktop' : width >= phoneMax ? 'tablet' : 'phone';
}

/** The platforms the metrics tell apart (touch targets, shortcut labels). */
export type PlatformKind = 'mac' | 'windows' | 'linux' | 'ios' | 'android';

/** Measures of a size on a platform (`WsMetrics`), in CSS pixels. */
export interface Metrics {
  size: Size;
  touch: boolean;
  /** Smallest touch target: 44 (iOS), 48 (others), 32 on the desktop. */
  target: number;
  body: number;
  radius: number;
  gap: number;
  pad: number;
  /** Tempo is the largest number (#30/AK7). */
  tempo: number;
  bpm: number;
  loopTimes: number;
  clock: number;
  detailHeight: number;
  overviewHeight: number;
  markerSize: number;
}

const bySize = <T>(desktop: T, tablet: T, phone: T) => ({ desktop, tablet, phone });
const sizes = {
  body: bySize(13, 15, 14),
  tempo: bySize(48, 60, 52),
  bpm: bySize(40, 40, 26),
  loopTimes: bySize(20, 26, 18),
  clock: bySize(22, 18, 14),
  detailHeight: bySize(200, 240, 130),
  overviewHeight: bySize(22, 26, 16),
} as const;

export function metrics(size: Size, platform: PlatformKind): Metrics {
  const touch = size !== 'desktop';
  const target = !touch ? 32 : platform === 'ios' ? 44 : 48;
  return {
    size,
    touch,
    target,
    body: sizes.body[size],
    radius: touch ? 12 : 8,
    gap: touch ? space.l : space.m,
    pad: touch ? space.l : 14,
    tempo: sizes.tempo[size],
    bpm: sizes.bpm[size],
    loopTimes: sizes.loopTimes[size],
    clock: sizes.clock[size],
    detailHeight: sizes.detailHeight[size],
    overviewHeight: sizes.overviewHeight[size],
    markerSize: touch ? target : 24,
  };
}

/** `camelCase` → `camel-case`. */
function kebab(name: string): string {
  return name.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

/** The colours of `t` as CSS declarations (`--ws-amber-soft: …;`). */
export function themeVariables(t: Theme): string {
  return Object.entries(t)
    .map(([k, v]) => `--ws-${kebab(k)}: ${v};`)
    .join(' ');
}

/** The measures of `m` as CSS declarations (`--ws-target: 32px;`). */
export function metricsVariables(m: Metrics): string {
  return Object.entries(m)
    .filter(([, v]) => typeof v === 'number')
    .map(([k, v]) => `--ws-${kebab(k)}: ${String(v)}px;`)
    .join(' ');
}

/** The whole style sheet of the tokens: dark by default, light with `prefers-color-scheme` or `data-theme`, the
 *  measures of the three widths by media query; fonts and spacing for every size. */
export function tokensCss(platform: PlatformKind): string {
  const base =
    `--ws-font-text: '${textFont}', system-ui, sans-serif; --ws-font-number: '${numberFont}', ui-monospace, monospace; ` +
    Object.entries(space)
      .map(([k, v]) => `--ws-space-${k}: ${String(v)}px;`)
      .join(' ');
  return [
    `:root { ${base} ${themeVariables(dark)} ${metricsVariables(metrics('phone', platform))} }`,
    `@media (prefers-color-scheme: light) { :root:not([data-theme='dark']) { ${themeVariables(light)} } }`,
    `:root[data-theme='light'] { ${themeVariables(light)} }`,
    `@media (min-width: ${String(phoneMax)}px) { :root { ${metricsVariables(metrics('tablet', platform))} } }`,
    `@media (min-width: ${String(tabletMax + 0.02)}px) { :root { ${metricsVariables(metrics('desktop', platform))} } }`,
  ].join('\n');
}

/** Label of a shortcut: ⌘ on Apple platforms, Ctrl on Windows and Linux. */
export function shortcutLabel(
  platform: PlatformKind,
  key: string,
  options: { command?: boolean; shift?: boolean } = {},
): string {
  if (options.command !== true) return key;
  const shift = options.shift === true;
  return platform === 'mac' || platform === 'ios'
    ? `${shift ? '⇧' : ''}⌘${key}`
    : `Ctrl+${shift ? 'Shift+' : ''}${key}`;
}
