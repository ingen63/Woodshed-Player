// #169/AK3: placeholder test of @woodshed/test-kit.
import { describe, expect, it } from 'vitest';
import { packageName } from './index.ts';

describe('#169/AK3 @woodshed/test-kit', () => {
  it('exports its package name', () => {
    expect(packageName).toBe('@woodshed/test-kit');
  });
});
