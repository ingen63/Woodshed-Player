// #177 (#179): the errors of a cloud provider name themselves in logs and messages (String(e), as the smoke tests and the
// hints of the app show them); without a detail the text stays empty.
import { describe, expect, it } from 'vitest';
import { CloudError, CloudOffline, CloudSignInRequired, VersionConflict } from './cloud-provider.ts';

describe('#177 errors of the cloud provider', () => {
  it('carry their name and detail into the text', () => {
    expect(String(new CloudOffline())).toBe('CloudOffline: CloudOffline()');
    expect(new CloudOffline().detail).toBe('');
    expect(String(new CloudSignInRequired())).toBe('CloudSignInRequired: CloudSignInRequired()');
    expect(new CloudSignInRequired().detail).toBe('');
    expect(String(new VersionConflict('a.json'))).toBe('VersionConflict: VersionConflict(a.json)');
    expect(String(new CloudError('500'))).toBe('CloudError: CloudError(500)');
  });
});
