// #169/AK3: placeholder test of @woodshed/sync.
import { describe, expect, it } from 'vitest';
import { packageName } from './index.ts';

describe('#169/AK3 @woodshed/sync', () => {
  it('exports its package name', () => {
    expect(packageName).toBe('@woodshed/sync');
  });
});
