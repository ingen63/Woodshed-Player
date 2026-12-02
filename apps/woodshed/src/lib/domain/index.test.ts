// #169/AK3: placeholder test of the app.
import { describe, expect, it } from 'vitest';
import { appName } from './index.ts';

describe('#169/AK3 apps/woodshed', () => {
  it('knows its name', () => {
    expect(appName).toBe('Woodshed Player');
  });
});
