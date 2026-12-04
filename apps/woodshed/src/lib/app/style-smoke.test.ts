// #195: the style check of the smoke test (style-smoke.ts); the built app runs it in tools/smoke_app.sh.
import { describe, expect, it } from 'vitest';
import { smokeStyles, type StyleProbe } from './style-smoke.ts';

function probe(vars: Record<string, string>, bodyFont: string): StyleProbe {
  return { variable: (name) => vars[name] ?? '', bodyFont };
}

const applied = { '--ws-font-text': " 'Inter', system-ui", '--ws-bg': ' #121214', '--ws-text': ' #ececf0' };

describe('#195/AK1 style check of the smoke test', () => {
  it('passes when the variables of the theme and the text font apply', () => {
    expect(smokeStyles(probe(applied, '"Inter", system-ui, sans-serif'))).toBeNull();
  });

  it('names the first variable that is missing (inserted <style> dropped)', () => {
    expect(smokeStyles(probe({}, 'Times'))).toBe('styles missing: --ws-font-text is not set');
    expect(smokeStyles(probe({ ...applied, '--ws-bg': '  ' }, 'Inter'))).toBe('styles missing: --ws-bg is not set');
    expect(smokeStyles(probe({ ...applied, '--ws-text': '' }, 'Inter'))).toBe('styles missing: --ws-text is not set');
  });

  it('fails when the body falls back to another font', () => {
    expect(smokeStyles(probe(applied, 'Times'))).toBe('styles missing: body font Times');
  });
});
