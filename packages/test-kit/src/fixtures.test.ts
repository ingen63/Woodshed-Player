// #172: the fixtures of M0 as the tests of the new stack read them.
import { describe, expect, it } from 'vitest';
import { fixturesDir, readFixtures } from './fixtures.ts';

describe('#172 fixtures of M0', () => {
  it('reads every file of a folder, folders left out, names with «/»', () => {
    const files = readFixtures('opfs/WoodshedPlayer');
    const names = [...files.keys()];
    expect(names).toContain('library.json');
    expect(names).toContain('device.json');
    expect(names.filter((n) => n.startsWith('Tracks/') && n.endsWith('.wav'))).toHaveLength(2);
    expect(names).not.toContain('Tracks');
    const library = new TextDecoder().decode(files.get('library.json'));
    expect(JSON.parse(library)).toHaveProperty('tracks');
    expect(files.get('library.json')).toBeInstanceOf(Uint8Array);
  });

  it('lives in packages/test-kit/fixtures', () => {
    expect(fixturesDir.href).toMatch(/packages\/test-kit\/fixtures\/$/);
    expect([...readFixtures('library').keys()]).toContain('library_v2.json');
  });
});
