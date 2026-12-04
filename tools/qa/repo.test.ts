// Checks of the repository's files outside the app: build flags of the core (#9/AK7), the recording texts of the
// core (#44), the command line script and its documentation (#140), the commit in the builds, no Dropbox (#84) and
// the smoke script (#13/AK5, #161/AK5). Ported from app/test/*_test.dart (#189); what tests the Flutter app itself
// stays with it.
//
// Run: node --test tools/qa/repo.test.ts   (or `make test-tools`)
import assert from 'node:assert/strict';
import { chmodSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { readRepo, repoRoot, run, tempDir, write } from './test-support.ts';

describe('#9/AK7 no FMA contraction in any build of the core', () => {
  it('CMake (tests, tools, web) builds with -ffp-contract=off', () => {
    assert.ok(readRepo('packages/audio-core/CMakeLists.txt').includes('add_compile_options(-ffp-contract=off)'));
  });
});

describe('#44 recording errors of the core', () => {
  const recorder = readRepo('packages/audio-core/src/recorder_mac.mm');

  it('#44/AK3: aggregate device and tap have a language-neutral name', () => {
    assert.ok(recorder.includes('kAudioAggregateDeviceNameKey : @"Woodshed Player Recording"'));
    assert.ok(recorder.includes('desc.name = @"Woodshed Player Recording"'));
    assert.ok(!recorder.includes('Player Aufnahme'));
  });

  it('#44/AK5: wp_rec_error is English and only meant for logs', () => {
    const codes = [...readRepo('packages/audio-core/include/wp_core.h').matchAll(/#define WP_REC_ERR_\w+ -\d+/g)];
    const literals = [...recorder.matchAll(/fail\(r, WP_REC_ERR_\w+, "([^"]*)"/g)].map((m) => m[1]!);
    // at least one text per code of the C API (the Flutter app listed the same codes as WpRecCode.all)
    assert.equal(codes.length, 13);
    assert.ok(literals.length >= codes.length, `${literals.length} texts for ${codes.length} codes`);
    const stub = /wp_rec_error\(void\) \{ return "([^"]*)"/.exec(readRepo('packages/audio-core/src/recorder_stub.cpp'));
    assert.notEqual(stub, null);
    for (const t of [...literals, stub![1]!]) assert.match(t, /^[\x20-\x7e]+$/, t);
  });
});

describe('#140 command line', () => {
  it('#140/AK18, AK21: the shell script runs the program of the app; the README says how to install it', () => {
    const script = join(repoRoot, 'tools/woodshed');
    assert.ok((statSync(script).mode & 0o700) === 0o700, 'rwx for the owner');
    const text = readFileSync(script, 'utf8');
    assert.ok(text.startsWith('#!/bin/bash'));
    for (const s of [
      '/Applications/Woodshed Player.app',
      'Contents/MacOS/woodshed-player',
      'exec -a "$(basename "$0")" "$BIN" "$@"',
      'set -- --help',
    ]) {
      assert.ok(text.includes(s), s);
    }
    // #145: the feature table moved to docs/FUNKTIONEN.md; both READMEs keep a short section.
    assert.ok(readRepo('docs/FUNKTIONEN.md').includes('| Kommandozeile (#140; Windows und Linux nur `play`, #60) |'));
    // #60: Windows (WoodshedPlayer.com) and Linux in both READMEs
    for (const name of ['README.md', 'README.de.md']) {
      const readme = readRepo(name);
      assert.ok(readme.includes('WoodshedPlayer play --title'), name);
      assert.ok(readme.includes('./woodshed-player play --title'), name);
    }
    for (const name of ['README.md', 'README.de.md', 'docs/FUNKTIONEN.md']) {
      const readme = readRepo(name);
      for (const s of ['cp tools/woodshed ~/bin/woodshed', 'woodshed play --title', 'woodshed record']) {
        assert.ok(readme.includes(s), `${name}: ${s}`);
      }
    }
  });
});

describe('builds stamp the commit', () => {
  // the Flutter web app of older tags on Pages
  it('web build of pages.yml passes the commit', () => {
    assert.ok(
      readRepo('.github/workflows/pages.yml').includes('--dart-define=WP_GIT_COMMIT="$(git rev-parse --short HEAD)"'),
    );
  });

  // #178: the packages of release.yml and the new web app on Pages come from tools/build_tauri.sh
  it('web build of release.yml passes the commit', () => {
    assert.ok(readRepo('.github/workflows/release.yml').includes('tools/build_tauri.sh web'));
    assert.ok(
      readRepo('tools/build_tauri.sh').includes(
        'export WP_GIT_COMMIT="${WP_GIT_COMMIT:-$(git rev-parse --short HEAD)}"',
      ),
    );
  });
});

describe('#84 no Dropbox', () => {
  const skipDirs = new Set(['build', '.dart_tool', 'Pods', 'ephemeral', '.symlinks', 'node_modules']);
  const textExtensions = [
    '.dart',
    '.md',
    '.html',
    '.js',
    '.json',
    '.arb',
    '.yaml',
    '.txt',
    '.css',
    '.swift',
    '.cc',
    '.h',
    '.cmake',
  ];

  function* textFiles(dir: string): Generator<string> {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (!skipDirs.has(e.name)) yield* textFiles(p);
      } else if (e.isFile() && textExtensions.some((x) => e.name.endsWith(x))) {
        yield p;
      }
    }
  }

  /**
   * Mentions that #84 explicitly keeps: reasons in the concepts, tests that forbid Dropbox, the note on #71 in
   * TESTS.md and the deletion note in the plan. Paths relative to app/, as `grep -ri dropbox app docs` from there.
   */
  function allowed(path: string, line: string): boolean {
    if (/^\.\.\/docs\/KONZEPT-[^/]*\.md$/.test(path)) return true;
    if (path.startsWith('test/')) return true;
    if (path.startsWith('tool/') && path.endsWith('_test.dart')) return true;
    if (path === '../docs/TESTS.md') return line.includes('#71');
    if (path === '../docs/PLAN-WEB-UND-SYNC.md') return line.includes('gestrichen') || line.includes('entfällt');
    // #167: the parity list quotes the criteria of every issue, also those of #84 and the dropped ones;
    // only its criterion rows, nothing else in it.
    if (path === '../docs/MIGRATION-PARITAET.md') return /^\| #\d+\/AK\d+ \|/.test(line);
    return false;
  }

  it('#84/AK4 grep for Dropbox in app and docs finds only allowed mentions', () => {
    const app = join(repoRoot, 'app');
    const hits: string[] = [];
    for (const root of [app, join(repoRoot, 'docs')]) {
      for (const file of textFiles(root)) {
        const path = relative(app, file);
        readFileSync(file, 'utf8')
          .split('\n')
          .forEach((line, i) => {
            if (line.toLowerCase().includes('dropbox') && !allowed(path, line)) hits.push(`${path}:${i + 1}`);
          });
      }
    }
    assert.deepEqual(hits, []);
  });
});

describe('#13/AK5 tools/smoke_app.sh', () => {
  let tmp: string;
  beforeEach(() => {
    tmp = tempDir('wp_smoke_test');
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  /** Runs tools/smoke_app.sh against a fake app whose binary runs [script] (sh); [mode] is the second argument. */
  function smokeScript(script: string | null, mode?: string) {
    if (script !== null) {
      const bin = write(tmp, 'Fake.app/Contents/MacOS/Woodshed Player', `#!/bin/sh\n${script}\n`);
      chmodSync(bin, 0o755);
    }
    const args = [join(tmp, 'Fake.app'), ...(mode === undefined ? [] : [mode])];
    return run(join(repoRoot, 'tools/smoke_app.sh'), args, repoRoot);
  }

  it('passes on exit code 0 with «smoke: ok», WP_SMOKE=1 set', () => {
    const r = smokeScript('[ "$WP_SMOKE" = 1 ] || exit 3; echo "smoke: ok"; exit 0');
    assert.equal(r.status, 0, r.stdout);
    assert.ok(r.stdout.includes('smoke: ok'));
    assert.ok(r.stdout.includes('smoke_app: passed, exit code 0'));
  });

  it('fails on another exit code or without «smoke: ok»', () => {
    let r = smokeScript('echo "smoke: FAILED, no playback"; exit 1');
    assert.equal(r.status, 1);
    assert.ok(r.stdout.includes('smoke: FAILED, no playback'));
    assert.ok(r.stdout.includes('failed, exit code 1'));
    r = smokeScript('echo crashed; exit 0');
    assert.equal(r.status, 1);
    assert.ok(r.stdout.includes('crashed')); // the end of the log
  });

  it('#161/AK5 mode «google» sets WP_SMOKE=google, other modes are refused', () => {
    let r = smokeScript('[ "$WP_SMOKE" = google ] || exit 3; echo "smoke: ok"; exit 0', 'google');
    assert.equal(r.status, 0, r.stdout);
    assert.ok(r.stdout.includes('smoke_app: passed, exit code 0'));
    r = smokeScript('echo "smoke: ok"; exit 0', 'cloud');
    assert.equal(r.status, 2);
    assert.ok(r.stdout.includes('unknown mode cloud'));
  });

  it('names the missing build', () => {
    const r = smokeScript(null);
    assert.equal(r.status, 2);
    assert.ok(r.stdout.includes('flutter build macos --release'));
  });
});

describe('#119 the core libraries', () => {
  /** Library folders listed in the table of packages/audio-core/third_party/README.md (rows like «| `flac/` | …»). */
  const folders = [...readRepo('packages/audio-core/third_party/README.md').matchAll(/^\|\s*`([^`/]+)\/`/gm)].map(
    (m) => m[1]!,
  );

  it('#119/AK2 the core libraries are built for the web', () => {
    assert.ok(folders.length > 0);
    const text = readRepo('packages/audio-core/web/web.cmake') + readRepo('packages/audio-core/CMakeLists.txt');
    for (const folder of folders) {
      assert.ok(text.includes(`third_party/${folder}`) || text.includes(`THIRD_PARTY}/${folder}`), `web: ${folder}`);
    }
  });
});
