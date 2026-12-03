// #50/AK6 (#179): the version the app shows (window title, «About Woodshed Player») is the version of its package,
// which the release checks against the tag (tools/package.sh).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { appVersion } from './app-info.ts';

describe('#50/AK6 version of the app', () => {
  it('equals the version of apps/woodshed/package.json and of the previous app', () => {
    const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
      version: string;
    };
    expect(appVersion).toBe(pkg.version);
    const pubspec = readFileSync(new URL('../../../../../app/pubspec.yaml', import.meta.url), 'utf8');
    expect(pubspec).toMatch(new RegExp(`^version: ${appVersion.replaceAll('.', '\\.')}\\+`, 'm'));
  });
});
