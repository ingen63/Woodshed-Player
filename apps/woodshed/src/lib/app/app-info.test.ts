// #50/AK6 (#179): the version the app shows (window title, «About Woodshed Player») is the version of its package,
// which the release checks against the tag (tools/package.sh).
import { describe, expect, it } from 'vitest';
import pkg from '../../../package.json?raw';
import pubspec from '../../../../../app/pubspec.yaml?raw';
import { appVersion } from './app-info.ts';

describe('#50/AK6 version of the app', () => {
  it('equals the version of apps/woodshed/package.json and of the previous app', () => {
    expect(appVersion).toBe((JSON.parse(pkg) as { version: string }).version);
    expect(pubspec).toMatch(new RegExp(`^version: ${appVersion.replaceAll('.', '\\.')}\\+`, 'm'));
  });
});
