// #169/AK3: placeholder test of @woodshed/platform.
import { describe, expect, it } from 'vitest';
import { packageName } from './index.ts';

describe('#169/AK3 @woodshed/platform', () => {
  it('exports its package name', () => {
    expect(packageName).toBe('@woodshed/platform');
  });
});
