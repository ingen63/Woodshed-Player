// #169/AK3: placeholder test of @woodshed/audio-web.
import { describe, expect, it } from 'vitest';
import { packageName } from './index.ts';

describe('#169/AK3 @woodshed/audio-web', () => {
  it('exports its package name', () => {
    expect(packageName).toBe('@woodshed/audio-web');
  });
});
