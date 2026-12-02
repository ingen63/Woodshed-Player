// #175/AK1: the design tokens are those of app/lib/ui/style.dart; the colours are read from there.
import { describe, expect, it } from 'vitest';
import {
  cssColor,
  dark,
  light,
  metrics,
  metricsVariables,
  shortcutLabel,
  sizeForWidth,
  space,
  themeVariables,
  tokensCss,
  type Theme,
} from './tokens.ts';

interface NodeFs {
  readFileSync(path: URL, encoding: 'utf8'): string;
}
const fs = (globalThis as unknown as { process: { getBuiltinModule(name: string): unknown } }).process.getBuiltinModule(
  'node:fs',
) as NodeFs;
const styleDart = fs.readFileSync(new URL('../../../app/lib/ui/style.dart', import.meta.url), 'utf8');

/** The colours of `static const <name> = WsTheme(...)` in style.dart. */
function dartTheme(name: string): Record<string, string> {
  const block = new RegExp(`static const ${name} = WsTheme\\(([^;]*?)\\);`).exec(styleDart)?.[1] ?? '';
  return Object.fromEntries(
    [...block.matchAll(/(\w+): Color\(0x([0-9A-Fa-f]{8})\)/g)].map((m) => [
      m[1] as string,
      cssColor(parseInt(m[2] as string, 16)),
    ]),
  );
}

describe('#175/AK1 design tokens', () => {
  it('colours light and dark as in style.dart', () => {
    expect(Object.keys(dartTheme('dark'))).toHaveLength(14);
    expect(dark).toEqual(dartTheme('dark'));
    expect(light).toEqual(dartTheme('light'));
  });

  it('Flutter colours become CSS colours, with alpha only when not opaque', () => {
    expect(cssColor(0xff121214)).toBe('#121214');
    expect(cssColor(0x29ff9f0a)).toBe('#ff9f0a29');
    expect(cssColor(0x00000000)).toBe('#00000000');
  });

  it('spacing and widths as in style.dart', () => {
    expect(styleDart).toContain(
      `static const xs = ${String(space.xs)}.0, s = ${String(space.s)}.0, m = ${String(space.m)}.0, l = ${String(space.l)}.0, xl = ${String(space.xl)}.0;`,
    );
    expect(styleDart).toContain('static const phoneMax = 600.0, tabletMax = 1000.0;');
    expect(sizeForWidth(599.9)).toBe('phone');
    expect(sizeForWidth(600)).toBe('tablet');
    expect(sizeForWidth(1000)).toBe('tablet');
    expect(sizeForWidth(1000.1)).toBe('desktop');
  });

  it('measures of the three sizes (WsMetrics)', () => {
    expect(metrics('desktop', 'mac')).toEqual({
      size: 'desktop',
      touch: false,
      target: 32,
      body: 13,
      radius: 8,
      gap: 12,
      pad: 14,
      tempo: 48,
      bpm: 40,
      loopTimes: 20,
      clock: 22,
      detailHeight: 200,
      overviewHeight: 22,
      markerSize: 24,
    });
    expect(metrics('tablet', 'ios')).toEqual({
      size: 'tablet',
      touch: true,
      target: 44,
      body: 15,
      radius: 12,
      gap: 16,
      pad: 16,
      tempo: 60,
      bpm: 40,
      loopTimes: 26,
      clock: 18,
      detailHeight: 240,
      overviewHeight: 26,
      markerSize: 44,
    });
    const phone = metrics('phone', 'android');
    expect([phone.target, phone.body, phone.tempo, phone.bpm, phone.loopTimes, phone.clock]).toEqual([
      48, 14, 52, 26, 18, 14,
    ]);
    expect([phone.detailHeight, phone.overviewHeight, phone.markerSize]).toEqual([130, 16, 48]);
    expect(metrics('desktop', 'ios').target).toBe(32);
  });

  it('CSS variables: dark by default, light by system or choice, measures by width', () => {
    expect(themeVariables(dark)).toContain('--ws-amber-soft: #ff9f0a29;');
    expect(themeVariables({ panel2: '#fff' } as unknown as Theme)).toBe('--ws-panel2: #fff;');
    expect(metricsVariables(metrics('desktop', 'mac'))).toContain('--ws-detail-height: 200px;');
    expect(metricsVariables(metrics('desktop', 'mac'))).not.toContain('--ws-size');
    expect(metricsVariables(metrics('desktop', 'mac'))).not.toContain('--ws-touch');
    expect(themeVariables({ amberSoft: '#a', panel: '#b' } as unknown as Theme)).toBe(
      '--ws-amber-soft: #a; --ws-panel: #b;',
    );
    expect(metricsVariables(metrics('desktop', 'mac'))).toBe(
      '--ws-target: 32px; --ws-body: 13px; --ws-radius: 8px; --ws-gap: 12px; --ws-pad: 14px; --ws-tempo: 48px; ' +
        '--ws-bpm: 40px; --ws-loop-times: 20px; --ws-clock: 22px; --ws-detail-height: 200px; ' +
        '--ws-overview-height: 22px; --ws-marker-size: 24px;',
    );
    expect(tokensCss('mac').split('\n')[0]).toBe(
      ":root { --ws-font-text: 'Inter', system-ui, sans-serif; --ws-font-number: 'JetBrains Mono', ui-monospace, " +
        'monospace; --ws-space-xs: 4px; --ws-space-s: 8px; --ws-space-m: 12px; --ws-space-l: 16px; --ws-space-xl: 24px; ' +
        `${themeVariables(dark)} ${metricsVariables(metrics('phone', 'mac'))} }`,
    );
    const css = tokensCss('mac');
    expect(css.split('\n')).toEqual([
      expect.stringMatching(
        /^:root \{ --ws-font-text: 'Inter', system-ui, sans-serif; --ws-font-number: 'JetBrains Mono', ui-monospace, monospace; --ws-space-xs: 4px; .*--ws-bg: #121214;.*--ws-target: 48px;.* \}$/,
      ),
      `@media (prefers-color-scheme: light) { :root:not([data-theme='dark']) { ${themeVariables(light)} } }`,
      `:root[data-theme='light'] { ${themeVariables(light)} }`,
      `@media (min-width: 600px) { :root { ${metricsVariables(metrics('tablet', 'mac'))} } }`,
      `@media (min-width: 1000.02px) { :root { ${metricsVariables(metrics('desktop', 'mac'))} } }`,
    ]);
    expect(css).toContain('--ws-space-xl: 24px;');
  });

  it('shortcut labels: ⌘ on Apple, Ctrl elsewhere', () => {
    expect(shortcutLabel('mac', 'O')).toBe('O');
    expect(shortcutLabel('mac', 'O', { command: true })).toBe('⌘O');
    expect(shortcutLabel('ios', 'Z', { command: true, shift: true })).toBe('⇧⌘Z');
    expect(shortcutLabel('windows', 'O', { command: true })).toBe('Ctrl+O');
    expect(shortcutLabel('linux', 'Z', { command: true, shift: true })).toBe('Ctrl+Shift+Z');
    expect(shortcutLabel('linux', 'Z', { shift: true })).toBe('Z');
  });
});
