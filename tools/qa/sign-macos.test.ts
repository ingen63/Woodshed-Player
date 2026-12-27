// #212: tools/sign_macos.sh signs the macOS app with the certificate of the setting or ad hoc, and tools/package.sh
// refuses an app signed with a certificate. `security` and `codesign` are stand-ins, so no test touches a keychain.
//
// Run: node --test tools/qa/sign-macos.test.ts   (or `make test-tools`)
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import { git, initRepo, readRepo, run, tempDir, write } from './test-support.ts';

const HASH_A = 'A'.repeat(40);
const HASH_B = 'B'.repeat(40);
const OWNER = 'someone@example.invalid';
const identity = (n: number, hash: string, name: string) => `  ${n}) ${hash} "${name}"\n`;
const DEVELOPMENT = identity(1, HASH_A, `Apple Development: ${OWNER} (TEAM123456)`);

describe('#212 signature of the macOS app', () => {
  let work = '';
  const log = () => (existsSync(`${work}/codesign.log`) ? readFileSync(`${work}/codesign.log`, 'utf8') : '');

  before(() => {
    work = tempDir('wp_sign_macos');
    initRepo(work);
    write(work, 'tools/sign_macos.sh', readRepo('tools/sign_macos.sh'), 0o755);
    for (const file of ['MacOS/woodshed-player', 'Frameworks/libwp_core.dylib', 'Resources/lame/libmp3lame.dylib']) {
      write(work, `The App.app/Contents/${file}`, '');
    }
    write(work, 'bin/security', '#!/bin/bash\ncat "$WORK/identities"\n', 0o755);
    write(
      work,
      'bin/codesign',
      `#!/bin/bash
case "$1" in
--force) echo "$*" >>"$WORK/codesign.log"; echo "signing as ${OWNER}" >&2; exit "\${SIGN_STATUS:-0}" ;;
-d) echo "designated => \${REQUIREMENT:-identifier x and certificate leaf[subject.CN] = y}" ;;
esac
`,
      0o755,
    );
  });
  beforeEach(() => {
    rmSync(`${work}/codesign.log`, { force: true });
    git(work, ['config', 'woodshed.codesignIdentity', '']);
  });
  after(() => rmSync(work, { recursive: true, force: true }));

  function sign(identities: string, env: NodeJS.ProcessEnv = {}) {
    write(work, 'identities', `${identities}     1 valid identities found\n`);
    const base = { ...process.env, WORK: work, PATH: `${work}/bin:${process.env.PATH}` };
    delete (base as NodeJS.ProcessEnv).WOODSHED_CODESIGN_IDENTITY;
    const result = run('bash', ['tools/sign_macos.sh', 'The App.app', 'E.plist'], work, { ...base, ...env });
    // #212/AK6: whatever happens, nothing of the certificate is printed
    assert.ok(!(result.stdout + result.stderr).includes(OWNER), result.stderr);
    return result;
  }

  it('#212/AK1 the certificate of the setting signs libraries, command line and last the app', () => {
    git(work, ['config', 'woodshed.codesignIdentity', 'Apple Development']);
    const result = sign(DEVELOPMENT + identity(2, HASH_B, 'Developer ID Application: x'));
    assert.equal(result.status, 0, result.stderr);
    const lines = log().trim().split('\n');
    assert.equal(lines.length, 4);
    for (const line of lines) assert.ok(line.includes(`--sign ${HASH_A} `), line);
    assert.ok(lines[2]!.endsWith('The App.app/Contents/MacOS/woodshed-player'));
    assert.ok(!lines[2]!.includes('--entitlements'));
    assert.ok(lines[3]!.endsWith('--entitlements E.plist The App.app'), lines[3]); // AK5
  });

  it('#212/AK1 a signature that only knows this one build fails', () => {
    const result = sign(DEVELOPMENT, { WOODSHED_CODESIGN_IDENTITY: HASH_A, REQUIREMENT: 'cdhash H"12"' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /next build/);
  });

  it('#212/AK4 without a setting, and with «-» over it, the app is signed ad hoc', () => {
    assert.equal(sign(DEVELOPMENT).status, 0);
    git(work, ['config', 'woodshed.codesignIdentity', 'Apple Development']);
    assert.equal(sign(DEVELOPMENT, { WOODSHED_CODESIGN_IDENTITY: '-' }).status, 0);
    const lines = log().trim().split('\n');
    assert.equal(lines.length, 8);
    for (const line of lines) assert.ok(line.includes('--sign - '), line);
  });

  it('#212/AK4 a missing, expired or ambiguous certificate stops before anything is signed', () => {
    git(work, ['config', 'woodshed.codesignIdentity', 'Apple Development']);
    const missing = sign('');
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /missing or expired/);
    const several = sign(DEVELOPMENT + identity(2, HASH_B, 'Apple Development: other'));
    assert.equal(several.status, 1);
    assert.match(several.stderr, /several certificates/);
    assert.equal(log(), '');
  });

  it('#212/AK4 a failure of codesign stops the build', () => {
    const result = sign(DEVELOPMENT, { WOODSHED_CODESIGN_IDENTITY: 'Apple Development', SIGN_STATUS: '1' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /codesign failed/);
  });

  it('#212/AK6 the release sets no certificate, and a package signed with one is refused', () => {
    assert.ok(!readRepo('.github/workflows/release.yml').includes('CODESIGN_IDENTITY'));
    const script = readRepo('tools/package.sh');
    assert.ok(script.indexOf('*Authority=*') > 0 && script.indexOf('*Authority=*') < script.indexOf('hdiutil create'));
  });
});
