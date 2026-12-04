// #139: release workflow, release notes (tools/changelog.py) and packages (tools/package.sh); since #178 (M11) the
// packages come from the Tauri app (tools/build_tauri.sh). Ported from app/tool/release_test.dart (#189).
// The changelog tests need python3 (#125: WP_PYTHON_REQUIRED), the macOS package tests run on macOS only (clang,
// codesign, hdiutil).
import assert from 'node:assert/strict';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it, type TestContext } from 'node:test';
import {
  besides,
  hasProgram,
  job,
  needs,
  readRepo,
  repoRoot,
  run,
  tempDir,
  write,
  type RunResult,
} from './test-support.ts';

const changelogTool = join(repoRoot, 'tools/changelog.py');
const packageTool = join(repoRoot, 'tools/package.sh');

const python = (t: TestContext): boolean =>
  needs(t, 'WP_PYTHON_REQUIRED', hasProgram('python3'), 'python3 not installed');

/** German fixture in a file: no German literals in the tools (#45/AK5). */
const de = readFileSync(besides(import.meta.url, './testdata/changelog/CHANGELOG.md'), 'utf8');

/** German section headings of the fixture, in their order: «new, changed, fixed», «tests». */
const deSections = [...de.matchAll(/^### (.*)$/gm)].map((m) => m[1] as string).slice(0, 2);

/** The German entry 0.9.0 of the fixture without its heading. */
const deEntry = de.substring(
  de.indexOf('## Version 0.9.0\n\n') + '## Version 0.9.0\n\n'.length,
  de.indexOf('\n\n## Version 0.8.2'),
);

const en = `# Changelog

Introduction.

## Version 0.9.0

Up front.

### New, changed, fixed

- **Something (#5, #7):** Text.

### Tests and development

- Tests (#9).

## Version 0.8.2

### New, changed, fixed

- Window (#130).
`;

/** Temporary directories of the running test, removed after it. */
function temp(t: TestContext, prefix: string): string {
  const dir = tempDir(prefix);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A repository root with both changelogs and app/pubspec.yaml; with [tauriVersion] also apps/woodshed/package.json
 *  (#178). */
function fixture(
  t: TestContext,
  opts: { german?: string; english?: string | null; version?: string; tauriVersion?: string } = {},
): string {
  const dir = temp(t, 'wp_changelog');
  writeFileSync(join(dir, 'CHANGELOG.md'), opts.german ?? de);
  const english = opts.english === undefined ? en : opts.english;
  if (english !== null) writeFileSync(join(dir, 'CHANGELOG.en.md'), english);
  write(dir, 'app/pubspec.yaml', `name: woodshed_player\nversion: ${opts.version ?? '0.9.0'}+3\n`);
  if (opts.tauriVersion !== undefined) {
    write(dir, 'apps/woodshed/package.json', `{"name": "@woodshed/app", "version": "${opts.tauriVersion}"}\n`);
  }
  return dir;
}

const changelog = (args: string[], root?: string): RunResult =>
  run('python3', [changelogTool, ...(root === undefined ? [] : ['--root', root]), ...args], repoRoot);

const pkg = (args: string[], env?: NodeJS.ProcessEnv): RunResult =>
  run('bash', [packageTool, ...args], repoRoot, env === undefined ? undefined : { ...process.env, ...env });

const workflow = readRepo('.github/workflows/release.yml');
const pages = readRepo('.github/workflows/pages.yml');

describe('#139/AK1 a tag push creates a release draft with the packages', () => {
  it('runs on tags v* and creates a draft with the tag', () => {
    assert.ok(workflow.includes("tags: ['v*']"));
    const release = job(workflow, 'release');
    assert.ok(release.includes('gh release create "$TAG"'));
    assert.ok(release.includes('--draft'));
    assert.ok(release.includes('--verify-tag'));
    assert.ok(release.includes('contents: write'));
    // no automatic publishing: the draft is published by hand
    assert.ok(!workflow.includes('--draft=false'));
  });

  it('builds the macOS .dmg and the web .zip and attaches both', () => {
    assert.ok(job(workflow, 'macos').includes('runs-on: macos-latest'));
    assert.ok(job(workflow, 'macos').includes('tools/build_tauri.sh macos'));
    assert.ok(job(workflow, 'macos').includes('tools/package.sh macos "$TAG" dist'));
    assert.ok(job(workflow, 'web').includes('tools/package.sh web "$TAG" dist'));
    const release = job(workflow, 'release');
    assert.ok(release.includes("-name '*.dmg' -o -name '*.zip' -o -name '*.tar.gz'"));
    assert.ok(release.includes('test "$(find dist -type f | wc -l)" -eq 4'));
  });

  it('#60: builds the Windows .zip and the Linux .tar.gz (x64)', () => {
    const windows = job(workflow, 'windows');
    assert.ok(windows.includes('runs-on: windows-latest'));
    assert.ok(windows.includes('tools/build_tauri.sh windows'));
    assert.ok(windows.includes('tools/package.sh windows "$TAG" dist'));
    const linux = job(workflow, 'linux');
    assert.ok(linux.includes('runs-on: ubuntu-latest'));
    assert.ok(linux.includes('libgtk-3-dev'));
    assert.ok(linux.includes('libwebkit2gtk-4.1-dev'));
    assert.ok(linux.includes('tools/build_tauri.sh linux'));
    assert.ok(linux.includes('tools/package.sh linux "$TAG" dist'));
    // #178: the tag of the release goes into the program (WP_GIT_TAG, tools/package.sh checks it)
    for (const j of [windows, linux]) assert.ok(j.includes('WP_GIT_TAG: ${{ needs.notes.outputs.tag }}'));
  });

  it('the web app is built like the one on GitHub Pages', () => {
    const web = job(workflow, 'web');
    // same steps as pages.yml: WASM core, its test under Node.js, the tests of the app, the build of Vite (#178;
    // the page has relative paths, so the same build serves /<repo>/app/ and the root of a web server)
    for (const step of [
      'build_web_core.sh',
      'wp_core_web_test.mjs',
      'pnpm exec vitest run --silent',
      'tools/build_tauri.sh web',
    ]) {
      assert.ok(pages.includes(step), step);
      assert.ok(web.includes(step), step);
    }
    assert.ok(readRepo('apps/woodshed/vite.config.ts').includes("base: './'"));
    const versions = (text: string): string =>
      [...new Set([...text.matchAll(/(EMSDK_VERSION): (\S+)/g)].map((m) => m[0]))].join(',');
    assert.equal(versions(workflow), versions(pages));
  });
});

describe('#139/AK2 file names with app name, version and platform', () => {
  it('name of each package', () => {
    assert.equal(pkg(['name', 'macos', 'v0.9.0']).stdout, 'WoodshedPlayer-0.9.0-macos.dmg\n');
    assert.equal(pkg(['name', 'web', 'v0.9.0']).stdout, 'WoodshedPlayer-0.9.0-web.zip\n');
    assert.equal(pkg(['name', 'web', 'v1.0.0-beta.2']).stdout, 'WoodshedPlayer-1.0.0-beta.2-web.zip\n');
    // #60
    assert.equal(pkg(['name', 'windows', 'v1.0.0']).stdout, 'WoodshedPlayer-1.0.0-windows.zip\n');
    assert.equal(pkg(['name', 'linux', 'v1.0.0']).stdout, 'WoodshedPlayer-1.0.0-linux.tar.gz\n');
  });

  it('no name without a version tag or for an unknown platform', () => {
    const noTag = pkg(['name', 'macos', '0.9.0']);
    assert.equal(noTag.status, 1);
    assert.ok(noTag.stderr.includes("tag '0.9.0' is not vX.Y.Z"));
    const platform = pkg(['name', 'android', 'v0.9.0']);
    assert.equal(platform.status, 1);
    assert.ok(platform.stderr.includes("unknown platform 'android'"));
  });
});

describe('#139/AK3 #139/AK4 web package', () => {
  function webBuild(t: TestContext, js: string): string {
    const dir = temp(t, 'wp_web_build');
    writeFileSync(join(dir, 'index.html'), '<html></html>');
    write(dir, 'assets/index.js', js);
    return dir;
  }

  it('#139/AK3 the zip carries the app, LICENSE and the licence texts, without LAME', (t) => {
    const build = webBuild(t, 'var a={WP_GIT_TAG:`v0.9.0`};');
    const out = temp(t, 'wp_release');
    const result = pkg(['web', 'v0.9.0', out, build]);
    assert.equal(result.status, 0, result.stderr);
    const zip = `${out}/WoodshedPlayer-0.9.0-web.zip`;
    assert.equal(result.stdout, `${zip}\n`);
    const files = new Set(
      run('unzip', ['-Z1', zip], out)
        .stdout.split('\n')
        .filter((f) => f !== '' && !f.endsWith('/')),
    );
    const p = 'WoodshedPlayer-0.9.0-web';
    for (const f of [
      `${p}/index.html`,
      `${p}/assets/index.js`,
      `${p}/licenses/LICENSE`,
      `${p}/licenses/fonts/README.md`,
      `${p}/licenses/fonts/inter/OFL.txt`,
      `${p}/licenses/fonts/jetbrains-mono/OFL.txt`,
      `${p}/licenses/core/README.md`,
      `${p}/licenses/core/miniaudio/LICENSE`,
      `${p}/licenses/core/signalsmith-stretch/LICENSE.txt`,
      `${p}/licenses/core/signalsmith-linear/LICENSE.txt`,
      `${p}/licenses/core/flac/COPYING.Xiph`,
    ]) {
      assert.ok(files.has(f), f);
    }
    assert.deepEqual(
      [...files].filter((f) => f.includes('lame')),
      [],
    );
  });

  it('#139/AK4 refuses a build without the tag of the release', (t) => {
    const out = temp(t, 'wp_release');
    const noTag = pkg(['web', 'v0.9.0', out, webBuild(t, 'var b="0.9.0";')]);
    assert.equal(noTag.status, 1);
    assert.ok(noTag.stderr.includes('tag v0.9.0 not in the scripts'));
    // #178: another tag, or the tag only as part of a longer one, is not the tag of the release
    for (const js of ['var a=`v0.8.2`;', 'var a=`v0.9.0-beta.1`;', 'var a=`v0x9x0`;']) {
      assert.equal(pkg(['web', 'v0.9.0', out, webBuild(t, js)]).status, 1, js);
    }
    assert.deepEqual(readdirSync(out), []);
  });

  it('#139/AK4 the workflow stamps the tag into the web build', () => {
    assert.ok(job(workflow, 'web').includes('WP_GIT_TAG: ${{ needs.notes.outputs.tag }}'));
    assert.ok(readRepo('tools/build_tauri.sh').includes('export WP_GIT_TAG='));
  });
});

describe('#60 #139/AK4 Windows and Linux packages refuse a wrong build', () => {
  function build(t: TestContext, files: Record<string, string>): string {
    const dir = temp(t, 'wp_desktop_build');
    for (const [name, text] of Object.entries(files)) write(dir, name, text);
    return dir;
  }

  it('without the tag in the program', (t) => {
    const out = temp(t, 'wp_release');
    const noTag = pkg(['linux', 'v0.9.0', out, build(t, { 'woodshed-player': 'x', woodshed: 'x' })]);
    assert.equal(noTag.status, 1);
    assert.ok(noTag.stderr.includes('linux: tag v0.9.0 not in woodshed'));
    const oldTag = pkg([
      'windows',
      'v0.9.0',
      out,
      build(t, { 'WoodshedPlayer.exe': 'v0.8.2', 'WoodshedPlayer.com': 'x' }),
    ]);
    assert.equal(oldTag.status, 1);
    assert.ok(oldTag.stderr.includes('windows: tag v0.9.0 not in WoodshedPlayer.exe'));
    assert.deepEqual(readdirSync(out), []);
  });

  it('a program that is not x64', (t) => {
    const out = temp(t, 'wp_release');
    const result = pkg([
      'linux',
      'v0.9.0',
      out,
      build(t, { 'woodshed-player': 'x', woodshed: 'v0.9.0', 'lib/libwp_core.so': 'x' }),
    ]);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes('linux: woodshed-player is not x86-64'));
  });

  it('Linux names the system libraries (LGPL, not in the package)', () => {
    assert.ok(readRepo('tools/package.sh').includes('SYSTEM-LIBRARIES.txt'));
    // #178: the list of the Tauri app (WebKitGTK instead of the GTK embedder of Flutter)
    const text = readRepo('apps/woodshed/src-tauri/linux/SYSTEM-LIBRARIES.txt');
    for (const s of ['WebKitGTK', 'GTK 3', 'Lesser General Public License', 'not part of this package']) {
      assert.ok(text.includes(s), s);
    }
  });
});

describe('#139/AK2 #139/AK3 #139/AK4 macOS package', () => {
  const macos = process.platform === 'darwin';
  const skip = macos ? false : 'macOS only (clang, codesign, hdiutil)';
  let work = '';
  const binaries = new Map<string, string>();

  before(() => {
    if (macos) work = tempDir('wp_macos_package');
  });
  after(() => {
    if (macos) rmSync(work, { recursive: true, force: true });
  });

  /** A program with the text [tag] in it (#178: the tag of the build, BUILD_TAG of src-tauri/src/main.rs), for both
   *  architectures or only for Intel. */
  function binary(tag: string, intelOnly = false): string {
    const key = `${tag} ${intelOnly}`;
    const known = binaries.get(key);
    if (known !== undefined) return known;
    const name = `${work}/bin-${binaries.size}`;
    writeFileSync(
      `${name}.c`,
      `__attribute__((used)) static const char tag[] = "${tag}";\nint main(void) { return 0; }\n`,
    );
    const cc = run(
      'clang',
      [...(intelOnly ? [] : ['-arch', 'arm64']), '-arch', 'x86_64', `${name}.c`, '-o', name],
      work,
    );
    assert.equal(cc.status, 0, cc.stderr);
    binaries.set(key, name);
    return name;
  }

  /** A minimal ad hoc signed app as tools/build_tauri.sh puts it together: the program with the tag, the command
   *  line, the library of the core, Info.plist with the version, maybe LAME. */
  function app(
    name: string,
    opts: { version?: string; tag?: string; intelOnly?: boolean; lame?: boolean } = {},
  ): string {
    const bundle = `${work}/${name}/Woodshed Player.app`;
    const contents = `${bundle}/Contents`;
    mkdirSync(`${contents}/MacOS`, { recursive: true });
    mkdirSync(`${contents}/Frameworks`, { recursive: true });
    copyFileSync(binary(opts.tag ?? 'v0.9.0', opts.intelOnly ?? false), `${contents}/MacOS/woodshed`);
    copyFileSync(binary('cli'), `${contents}/MacOS/woodshed-player`);
    copyFileSync(binary('core'), `${contents}/Frameworks/libwp_core.dylib`);
    if (opts.lame === true) {
      mkdirSync(`${contents}/Resources/lame`, { recursive: true });
      copyFileSync(binary('lame'), `${contents}/Resources/lame/libmp3lame.dylib`);
    }
    writeFileSync(
      `${contents}/Info.plist`,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>woodshed</string>
<key>CFBundleIdentifier</key><string>test.woodshed.release</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>${opts.version ?? '0.9.0'}</string>
</dict></plist>
`,
    );
    const sign = run('codesign', ['--force', '--deep', '--sign', '-', bundle], work);
    assert.equal(sign.status, 0, sign.stderr);
    return bundle;
  }

  const pack = (bundle: string, env?: NodeJS.ProcessEnv, tag = 'v0.9.0'): RunResult =>
    pkg(['macos', tag, `${work}/out`, bundle], env);

  it('the dmg carries the universal app, Applications, LICENSE and the licence texts with LAME', { skip }, (t) => {
    const result = pack(app('ok', { lame: true }));
    assert.equal(result.status, 0, result.stderr);
    const dmg = `${work}/out/WoodshedPlayer-0.9.0-macos.dmg`;
    assert.equal(result.stdout, `${dmg}\n`);
    const mount = `${work}/mount`;
    mkdirSync(mount);
    const attach = run('hdiutil', ['attach', '-quiet', '-nobrowse', '-readonly', '-mountpoint', mount, dmg], work);
    assert.equal(attach.status, 0, attach.stderr);
    t.after(() => run('hdiutil', ['detach', '-quiet', mount], work));
    const files = run('find', ['.'], mount).stdout.split('\n');
    for (const f of [
      './Woodshed Player.app/Contents/MacOS/woodshed',
      './Woodshed Player.app/Contents/MacOS/woodshed-player',
      './Woodshed Player.app/Contents/Frameworks/libwp_core.dylib',
      './Woodshed Player.app/Contents/Resources/lame/libmp3lame.dylib',
      './Applications',
      './Licenses/LICENSE',
      './Licenses/fonts/inter/OFL.txt',
      './Licenses/fonts/jetbrains-mono/OFL.txt',
      './Licenses/core/miniaudio/LICENSE',
      './Licenses/core/flac/COPYING.Xiph',
      './Licenses/core/lame/LICENSE.txt',
    ]) {
      assert.ok(files.includes(f), f);
    }
    assert.equal(readlinkSync(`${mount}/Applications`), '/Applications');
    assert.equal(readFileSync(`${mount}/Licenses/LICENSE`, 'utf8'), readRepo('LICENSE'));
  });

  it('refuses an app that is not universal', { skip }, () => {
    const result = pack(app('intel', { intelOnly: true }));
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes('not universal (x86_64): Contents/MacOS/woodshed'));
  });

  it('#139/AK4 refuses an app with another version or tag', { skip }, () => {
    const version = pack(app('version', { version: '0.8.2' }));
    assert.equal(version.status, 1);
    assert.ok(version.stderr.includes('app version 0.8.2, tag v0.9.0'));
    const tag = pack(app('tag', { tag: 'v0.8.2' }));
    assert.equal(tag.status, 1);
    assert.ok(tag.stderr.includes('tag v0.9.0 not in the program'));
  });

  it('#139/AK4 a pre-release: the app carries the version with digits only', { skip }, () => {
    // Flutter turned 1.0.0-beta.1 into 1.0.0.1 in CFBundleShortVersionString; both forms are taken
    const tag = 'v1.0.0-beta.1';
    const ok = pack(app('beta', { version: '1.0.0.1', tag }), undefined, tag);
    assert.equal(ok.status, 0, ok.stderr);
    assert.ok(ok.stdout.endsWith('WoodshedPlayer-1.0.0-beta.1-macos.dmg\n'));
    const other = pack(app('beta2', { version: '1.0.0.2', tag }), undefined, tag);
    assert.equal(other.status, 1);
    assert.ok(other.stderr.includes(`app version 1.0.0.2, tag ${tag}`));
  });

  it('refuses a broken signature', { skip }, () => {
    const bundle = app('unsigned');
    const plist = `${bundle}/Contents/Info.plist`;
    writeFileSync(plist, readFileSync(plist, 'utf8').replace('</dict>', '<key>X</key><string>y</string></dict>'));
    const result = pack(bundle);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes('signature of the app is not valid'));
  });

  it('WP_LAME_REQUIRED=1 refuses an app without LAME (#141)', { skip }, () => {
    const result = pack(app('nolame'), { WP_LAME_REQUIRED: '1' });
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes('no LAME in the app'));
    assert.ok(job(workflow, 'macos').includes("WP_LAME_REQUIRED: '1'"));
  });

  it('#139/AK4 the workflow builds with the tag of the release for the stamp', () => {
    // #178: WP_GIT_TAG goes into the page (Vite) and the program (src-tauri/build.rs, main.rs BUILD_TAG)
    assert.ok(job(workflow, 'macos').includes('WP_GIT_TAG: ${{ needs.notes.outputs.tag }}'));
    assert.ok(readRepo('apps/woodshed/src-tauri/build.rs').includes('rerun-if-env-changed=WP_GIT_TAG'));
    assert.ok(readRepo('apps/woodshed/src-tauri/src/main.rs').includes('option_env!("WP_GIT_TAG")'));
  });

  it('#178: a package without the command line or the library of the core is refused', { skip }, () => {
    for (const [i, file] of ['MacOS/woodshed-player', 'Frameworks/libwp_core.dylib'].entries()) {
      const bundle = app(`missing-${i}`);
      unlinkSync(`${bundle}/Contents/${file}`);
      const result = pack(bundle);
      assert.equal(result.status, 1, file);
      assert.ok(result.stderr.includes(`${file} missing in the app`));
    }
  });
});

describe('#139/AK4 tag and app version', () => {
  it('the tag gives the version when it equals app/pubspec.yaml', (t) => {
    if (!python(t)) return;
    const ok = changelog(['tag', 'v0.9.0'], fixture(t));
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(ok.stdout, '0.9.0\n');
  });

  it('a tag that differs from the app version or is no version fails', (t) => {
    if (!python(t)) return;
    const other = changelog(['tag', 'v0.9.1'], fixture(t));
    assert.equal(other.status, 1);
    assert.ok(other.stderr.includes('tag v0.9.1 differs from version 0.9.0 in app/pubspec.yaml'));
    const bad = changelog(['tag', 'release-1'], fixture(t));
    assert.equal(bad.status, 1);
    assert.ok(bad.stderr.includes("tag 'release-1' is not vX.Y.Z"));
  });

  it('#178: the version of the Tauri app (package.json) must equal the tag as well', (t) => {
    if (!python(t)) return;
    const ok = changelog(['tag', 'v0.9.0'], fixture(t, { tauriVersion: '0.9.0' }));
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(ok.stdout, '0.9.0\n');
    const other = changelog(['tag', 'v0.9.0'], fixture(t, { tauriVersion: '0.9.1' }));
    assert.equal(other.status, 1);
    assert.ok(other.stderr.includes('tag v0.9.0 differs from version 0.9.1 in apps/woodshed/package.json'));
    // the real repository: both apps have the same version
    const version = (JSON.parse(readRepo('apps/woodshed/package.json')) as { version: string }).version;
    const real = changelog(['tag', `v${version}`]);
    assert.equal(real.status, 0, real.stderr);
  });

  it('the workflow checks it before any package', () => {
    assert.ok(job(workflow, 'notes').includes('python3 tools/changelog.py tag "$TAG"'));
  });
});

describe('#139/AK5 release notes in fixed sections', () => {
  it('the real changelogs pass the check', (t) => {
    if (!python(t)) return;
    const result = changelog(['check']);
    assert.equal(result.status, 0, result.stdout);
    assert.equal(result.stdout, 'changelog: 0 findings\n');
  });

  it('a fitting pair has no findings', (t) => {
    if (!python(t)) return;
    const result = changelog(['check'], fixture(t));
    assert.equal(result.stdout, 'changelog: 0 findings\n');
    assert.equal(result.status, 0);
  });

  it('unknown, misordered or missing sections are findings', (t) => {
    if (!python(t)) return;
    const unknown = changelog(['check'], fixture(t, { german: de.replace(`### ${deSections[1]}`, '### Misc') }));
    assert.equal(unknown.status, 1);
    assert.ok(unknown.stdout.includes('CHANGELOG.md 0.9.0 [sections]: unknown section «Misc»'));
    const newBlock = de.substring(de.indexOf(`### ${deSections[0]}`), de.indexOf(`### ${deSections[1]}`));
    const testsBlock = `### ${deSections[1]}\n\n- Tests (#9).\n`;
    const order = changelog(
      ['check'],
      fixture(t, { german: de.replace(newBlock + testsBlock, `${testsBlock}\n${newBlock}`).trimEnd() }),
    );
    assert.ok(order.stdout.includes('CHANGELOG.md 0.9.0 [sections]: sections not in the order'));
    const none = changelog(
      ['check'],
      fixture(t, { english: en.replace('### New, changed, fixed\n\n- Window (#130).', 'Nothing.') }),
    );
    assert.ok(none.stdout.includes('CHANGELOG.en.md 0.8.2 [sections]: no section'));
  });

  it('every bullet names an issue', (t) => {
    if (!python(t)) return;
    const result = changelog(
      ['check'],
      fixture(t, { german: de.replace('- Tests (#9).', '- Tests (#9).\n- No number.') }),
    );
    assert.equal(result.status, 1);
    assert.ok(
      result.stdout.includes(
        `CHANGELOG.md 0.9.0 [issues]: «${deSections[1]}»: bullet without an issue number: «No number.»`,
      ),
    );
  });

  it('a heading that is not «## Version X.Y.Z» or a repeated version is a finding', (t) => {
    if (!python(t)) return;
    const heading = changelog(['check'], fixture(t, { german: de.replace('## Version 0.8.2', '## 0.8.2') }));
    assert.ok(heading.stdout.includes('CHANGELOG.md file [versions]: heading is not «## Version X.Y.Z»: «## 0.8.2»'));
    const twice = changelog(['check'], fixture(t, { english: en.replace('## Version 0.8.2', '## Version 0.9.0') }));
    assert.ok(twice.stdout.includes('CHANGELOG.en.md 0.9.0 [versions]: version appears more than once'));
  });
});

describe('#139/AK6 the tool compares both languages, in make test and CI', () => {
  it('different versions are a finding of the translation', (t) => {
    if (!python(t)) return;
    const result = changelog(['check'], fixture(t, { english: en.substring(0, en.indexOf('## Version 0.8.2')) }));
    assert.equal(result.status, 1);
    assert.ok(
      result.stdout.includes(
        "CHANGELOG.en.md file [versions]: versions ['0.9.0'], German ['0.9.0', '0.8.2']; missing ['0.8.2']",
      ),
    );
  });

  it('different sections are a finding', (t) => {
    if (!python(t)) return;
    const result = changelog(
      ['check'],
      fixture(t, { english: en.replace('### Tests and development\n\n- Tests (#9).\n', '') }),
    );
    assert.equal(result.status, 1);
    assert.ok(result.stdout.includes("CHANGELOG.en.md 0.9.0 [sections]: sections ['New, changed, fixed'], German"));
  });

  it('different issue numbers are a finding per section', (t) => {
    if (!python(t)) return;
    const result = changelog(['check'], fixture(t, { english: en.replace('(#5, #7)', '(#5, #8)') }));
    assert.equal(result.status, 1);
    assert.ok(
      result.stdout.includes('CHANGELOG.en.md 0.9.0 [issues]: «New, changed, fixed»: missing #7; not in German #8'),
    );
  });

  it('a missing file stops the check (exit 2)', (t) => {
    if (!python(t)) return;
    const result = changelog(['check'], fixture(t, { english: null }));
    assert.equal(result.status, 2);
    assert.ok(result.stdout.includes('CHANGELOG.en.md (English) missing'));
  });

  it('make test and the CI checks run it', () => {
    const makefile = readRepo('Makefile');
    assert.ok(makefile.includes('test: clean-tmp test-changelog '));
    assert.ok(makefile.includes('test-changelog:\n\tpython3 tools/changelog.py check\n'));
    const ci = readRepo('.github/workflows/test-quality.yml');
    assert.ok(job(ci, 'checks').includes('run: make test-changelog\n'));
    assert.ok(job(ci, 'changes').includes('CHANGELOG(\\.en)?\\.md$'));
    assert.ok(job(workflow, 'notes').includes('python3 tools/changelog.py check'));
  });
});

describe('#139/AK7 a missing language stops the workflow before the packages', () => {
  it('notes name the file and the language that lack the version', (t) => {
    if (!python(t)) return;
    const result = changelog(
      ['notes', 'v0.9.0'],
      fixture(t, { english: en.replace('## Version 0.9.0', '## Version 0.8.9') }),
    );
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes('CHANGELOG.en.md (English): version 0.9.0 missing'));
    const german = changelog(['notes', 'v1.0.0'], fixture(t));
    assert.ok(
      german.stderr.includes(
        'CHANGELOG.en.md (English): version 1.0.0 missing; CHANGELOG.md (German): version 1.0.0 missing',
      ),
    );
  });

  it('the package jobs need the notes job', () => {
    assert.ok(job(workflow, 'notes').includes('python3 tools/changelog.py notes "$TAG"'));
    for (const name of ['macos', 'web', 'windows', 'linux'])
      assert.ok(job(workflow, name).includes('needs: notes'), name);
  });
});

describe('#139/AK8 text and title of the draft', () => {
  it('English open, German folded', (t) => {
    if (!python(t)) return;
    const result = changelog(['notes', 'v0.9.0'], fixture(t));
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      result.stdout,
      'Up front.\n\n### New, changed, fixed\n\n- **Something (#5, #7):** Text.\n\n### Tests and development\n\n' +
        `- Tests (#9).\n\n<details>\n<summary>Deutsch</summary>\n\n${deEntry}\n\n</details>\n`,
    );
  });

  it('-o writes the text into a file', (t) => {
    if (!python(t)) return;
    const root = fixture(t);
    const out = `${root}/notes.md`;
    const result = changelog(['notes', '0.8.2', '-o', out], root);
    assert.equal(result.status, 0);
    assert.equal(result.stdout, '');
    assert.ok(readFileSync(out, 'utf8').startsWith('### New, changed, fixed\n\n- Window (#130).\n\n<details>'));
  });

  it('the title is language-neutral', (t) => {
    if (!python(t)) return;
    assert.equal(changelog(['title', 'v0.9.0']).stdout, 'Woodshed Player 0.9.0\n');
    assert.equal(changelog(['title', '1.0.0-beta.2']).stdout, 'Woodshed Player 1.0.0 Beta 2\n');
    assert.equal(changelog(['title', 'next']).status, 1);
  });

  it('the draft takes title and text from the tool', () => {
    assert.ok(job(workflow, 'notes').includes('title=$(python3 tools/changelog.py title "$TAG")'));
    const release = job(workflow, 'release');
    assert.ok(release.includes('TITLE: ${{ needs.notes.outputs.title }}'));
    assert.ok(release.includes('--title "$TITLE"'));
    assert.ok(release.includes('--notes-file artifacts/release-notes/release-notes.md'));
  });
});

describe('#139/AK9 versions 0.8.0 to 0.8.2', () => {
  it('both files have them, newest first', () => {
    for (const file of ['CHANGELOG.md', 'CHANGELOG.en.md']) {
      const versions = [...readRepo(file).matchAll(/^## Version (\S+)$/gm)].map((m) => m[1] as string);
      const positions = ['0.8.2', '0.8.1', '0.8.0'].map((v) => versions.indexOf(v));
      assert.ok(
        positions.every((p, i) => p !== -1 && (i === 0 || p > (positions[i - 1] as number))),
        file,
      );
    }
  });
});

describe('#139/AK10 a failed platform build gives no draft', () => {
  it('the draft needs every package job and runs only after their success', () => {
    const release = job(workflow, 'release');
    assert.ok(release.includes('needs: [notes, macos, web, windows, linux]'));
    // #178: its only `if:` leaves out a probe; no status function (always(), failure(), !cancelled()) that would
    // let it run after a failure: without one GitHub adds success()
    assert.deepEqual(
      [...release.matchAll(/^ {4}if: (.*)$/gm)].map((m) => m[1]),
      ['${{ !inputs.probe }}'],
    );
  });

  it('a failed job names its platform', () => {
    assert.ok(job(workflow, 'macos').includes('::error title=macOS package failed::'));
    assert.ok(job(workflow, 'web').includes('::error title=Web package failed::'));
    assert.ok(job(workflow, 'windows').includes('::error title=Windows package failed::'));
    assert.ok(job(workflow, 'linux').includes('::error title=Linux package failed::'));
  });
});

describe('#139/AK11 README', () => {
  function section(file: string, heading: string): string {
    const text = readRepo(file);
    const start = text.indexOf(`\n## ${heading}\n`);
    assert.notEqual(start, -1, `${file}: section «${heading}» missing`);
    const end = text.indexOf('\n## ', start + 1);
    return text.substring(start, end === -1 ? text.length : end);
  }

  // #145: English README.md and German README.de.md both explain the installation.
  for (const [file, rightClick] of [
    ['README.md', '**Right-click › '],
    ['README.de.md', '**Rechtsklick › '],
  ] as const) {
    it(`installation in ../${file}: where the packages are, how to open the unsigned app`, () => {
      const install = section(file, 'Installation');
      for (const s of [
        '/releases',
        'WoodshedPlayer-<Version>-macos.dmg',
        'WoodshedPlayer-<Version>-web.zip',
        // #60: Windows and Linux, x64
        'WoodshedPlayer-<Version>-windows.zip',
        'WoodshedPlayer-<Version>-linux.tar.gz',
        'SmartScreen',
        'libgtk-3-0',
        rightClick,
      ]) {
        assert.ok(install.includes(s), s);
      }
    });
  }

  it('release flow: write, translate, check, tag', () => {
    // #145: the release flow moved to docs/ENTWICKLUNG.md.
    const release = section('docs/ENTWICKLUNG.md', 'Release');
    for (const step of ['CHANGELOG.md', 'CHANGELOG.en.md', 'make test-changelog', 'git tag v', 'Publish']) {
      assert.ok(release.includes(step), step);
    }
  });
});

describe('#139/AK12 free GitHub runners, no new secrets', () => {
  it('only GitHub-hosted runners', () => {
    // #60: Windows on windows-latest
    assert.deepEqual(
      new Set([...workflow.matchAll(/runs-on: (\S+)/g)].map((m) => m[1])),
      new Set(['ubuntu-latest', 'macos-latest', 'windows-latest']),
    );
  });

  it('no secret besides the run token and the Google desktop secret (#164)', () => {
    // #164: AK12 adapted; the Windows and Linux packages need the secret of Google's desktop client.
    assert.deepEqual(
      new Set([...workflow.matchAll(/secrets\.(\w+)/g)].map((m) => m[1])),
      new Set(['WP_GOOGLE_DESKTOP_SECRET']),
    );
    for (const name of ['notes', 'macos', 'web', 'release']) assert.ok(!job(workflow, name).includes('secrets.'), name);
    assert.deepEqual(
      new Set([...workflow.matchAll(/GH_TOKEN: (.*)/g)].map((m) => m[1])),
      new Set(['${{ github.token }}']),
    );
  });
});

describe('#164 Google desktop secret for the Windows and Linux packages', () => {
  for (const platform of ['windows', 'linux']) {
    it(`#164/AK2: the ${platform} build gets the secret from the environment`, () => {
      const build = job(workflow, platform);
      assert.ok(build.includes('WP_GOOGLE_DESKTOP_SECRET: ${{ secrets.WP_GOOGLE_DESKTOP_SECRET }}'));
      // #178: Vite takes it from the environment into the build of tools/build_tauri.sh
      assert.ok(build.includes(`tools/build_tauri.sh ${platform}`));
      assert.ok(!build.includes('echo "$WP_GOOGLE_DESKTOP_SECRET'));
    });
  }

  it('#178: the web app never gets the secret', () => {
    const script = readRepo('tools/build_tauri.sh');
    const web = script.substring(script.indexOf('build_web() {'));
    assert.ok(web.includes('unset WP_GOOGLE_DESKTOP_SECRET'));
    assert.ok(!job(workflow, 'web').includes('WP_GOOGLE_DESKTOP_SECRET'));
    assert.ok(readRepo('apps/woodshed/vite.config.ts').includes("envPrefix: ['VITE_', 'WP_']"));
  });

  it('#164/AK2: no Google client secret in the repository', () => {
    const files = run('git', ['ls-files'], repoRoot)
      .stdout.split('\n')
      .filter((f) => f !== '');
    const secret = /GOCSPX-[\w-]{10,}/;
    for (const f of files) {
      const path = join(repoRoot, f);
      if (!existsSync(path) || !statSync(path).isFile() || statSync(path).size > 2000000) continue;
      let text: string;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path));
      } catch {
        continue; // binary
      }
      assert.ok(!secret.test(text), f);
    }
  });

  it('#164/AK3: docs/ENTWICKLUNG.md names where the build takes the secret from', () => {
    const docs = readRepo('docs/ENTWICKLUNG.md');
    assert.ok(docs.includes('WP_GOOGLE_DESKTOP_SECRET'));
    assert.ok(docs.includes('Secrets and variables'));
  });
});

describe('#178/AK2 a probe builds every package and publishes nothing', () => {
  it('by hand with «probe», the version of the app as tag, the commit of the run', () => {
    assert.ok(workflow.includes('      probe:\n'));
    assert.ok(workflow.includes('type: boolean'));
    assert.ok(workflow.includes('TAG="v$(node -p "require(\'./apps/woodshed/package.json\').version")"'));
    assert.ok(workflow.includes('inputs.probe && github.sha'));
    for (const name of ['macos', 'web', 'windows', 'linux']) {
      const j = job(workflow, name);
      assert.ok(j.includes('ref: ${{ env.REF }}'), name);
      assert.ok(j.includes('actions/upload-artifact@'), name);
    }
    // the draft is the only job that writes; a probe ends before it
    assert.ok(job(workflow, 'release').includes('if: ${{ !inputs.probe }}'));
    assert.equal([...workflow.matchAll(/contents: write/g)].length, 1);
  });
});
