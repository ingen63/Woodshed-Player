// #39/AK6: ported from app/test/pwa_test.dart (same user agents, same expected values).
import { describe, expect, it } from 'vitest';
import { isIosBrowser, wantsInstallHint } from './install-hint.ts';

const iphone =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ipad =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const android =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';

describe('#39/AK6 hint «Add to Home Screen» on iOS', () => {
  it('iPhone and iPad in the browser, not when installed or elsewhere', () => {
    expect(wantsInstallHint({ userAgent: iphone, maxTouchPoints: 5, standalone: false })).toBe(true);
    expect(wantsInstallHint({ userAgent: ipad, maxTouchPoints: 5, standalone: false })).toBe(true);
    expect(wantsInstallHint({ userAgent: iphone, maxTouchPoints: 5, standalone: true })).toBe(false);
    // a Mac
    expect(wantsInstallHint({ userAgent: ipad, maxTouchPoints: 0, standalone: false })).toBe(false);
    // a Mac with one touch point (pen tablet), iPads report 5
    expect(wantsInstallHint({ userAgent: ipad, maxTouchPoints: 1, standalone: false })).toBe(false);
    expect(wantsInstallHint({ userAgent: android, maxTouchPoints: 5, standalone: false })).toBe(false);
  });

  it('iPod and iPad by name', () => {
    expect(isIosBrowser('Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0)', 0)).toBe(true);
    expect(isIosBrowser('Mozilla/5.0 (iPad; CPU OS 12_0 like Mac OS X)', 0)).toBe(true);
    expect(isIosBrowser('Mozilla/5.0 (Windows NT 10.0)', 10)).toBe(false);
  });
});
