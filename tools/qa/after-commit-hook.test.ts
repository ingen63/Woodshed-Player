// #7/AK7: tests of the Claude Code hook after a commit (.claude/hooks/after-commit.sh), ported from
// app/tool/after_commit_hook_test.dart (#189).
//
// Every test creates a small git repository and puts fake `cmake`, `ctest`, `flutter`, `make` and `xcodebuild` first
// on the PATH. The fakes record their arguments and fail on request, so the tests check which steps the hook runs and
// what it reports to Claude, without building anything.
//
// Run: node --test tools/qa/after-commit-hook.test.ts   (or `make test-hook`)
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { git, initRepo, repoRoot, run, tempDir, write } from './test-support.ts';

const hook = join(repoRoot, '.claude/hooks/after-commit.sh');

/** Records `tool args` and fails when `tool first-arg` is listed in FAKE_FAIL. */
const fakeTool = `#!/bin/sh
name="$(basename "$0")"
echo "$name $*" >> "$FAKE_LOG"
case ",\${FAKE_FAIL:-}," in
  *",$name $1,"*) echo "error: fake failure in $name $1"; exit 1 ;;
esac
exit 0
`;

interface HookResult {
  status: number | null;
  stdout: string;
  calls: string[];
  blocked: boolean;
  reason: string;
  context: string;
}

class Repo {
  readonly root = tempDir('wp_hook_test');
  readonly repo = join(this.root, 'repo');
  readonly log = join(this.root, 'tools.log');

  constructor() {
    for (const tool of ['cmake', 'ctest', 'flutter', 'make', 'xcodebuild'])
      write(this.root, `bin/${tool}`, fakeTool, 0o755);
    mkdirSync(this.repo);
    initRepo(this.repo);
    for (const p of [
      'app/lib/main.dart',
      'app/test/main_test.dart',
      'packages/audio-core/src/engine.cpp',
      'packages/audio-core/tests/engine_tests.cpp',
      'WoodshedPlayer/Audio/AudioPlayer.swift',
      'docs/TESTS.md',
    ]) {
      this.write(p, '// start\n');
    }
    this.commit('Start (#1)');
  }

  write(rel: string, text: string): void {
    write(this.repo, rel, text);
  }

  change(paths: string[]): void {
    for (const p of paths) appendFileSync(join(this.repo, p), '// changed\n');
  }

  commit(message: string): void {
    git(this.repo, ['add', '-A']);
    git(this.repo, ['commit', '-q', '-m', message]);
  }

  /** Runs the hook as Claude Code would after the Bash call [command]. */
  runHook(command = 'git commit -m "x"', fail = ''): HookResult {
    if (existsSync(this.log)) unlinkSync(this.log);
    const r = run(
      'bash',
      [hook],
      this.root,
      {
        ...process.env,
        PATH: `${this.root}/bin:${process.env.PATH ?? ''}`,
        CLAUDE_PROJECT_DIR: this.repo,
        TMPDIR: this.root,
        FAKE_LOG: this.log,
        FAKE_FAIL: fail,
      },
      JSON.stringify({ tool_input: { command } }),
    );
    const calls = existsSync(this.log)
      ? readFileSync(this.log, 'utf8')
          .split('\n')
          .filter((l) => l !== '')
      : [];
    const json =
      r.stdout.trim() === ''
        ? null
        : (JSON.parse(r.stdout) as {
            decision?: string;
            reason?: string;
            hookSpecificOutput?: { additionalContext?: string };
          });
    return {
      status: r.status,
      stdout: r.stdout,
      calls,
      blocked: json?.decision === 'block',
      reason: json?.reason ?? '',
      context: json?.hookSpecificOutput?.additionalContext ?? '',
    };
  }
}

describe('#7/AK7 hook after commit', () => {
  let r: Repo;
  beforeEach(() => {
    r = new Repo();
  });
  afterEach(() => rmSync(r.root, { recursive: true, force: true }));

  it('Dart change with test: analyze and test, no C++ or builds, green', () => {
    r.change(['app/lib/main.dart', 'app/test/main_test.dart']);
    r.commit('Dart change (#7)');
    const res = r.runHook();
    assert.equal(res.status, 0);
    assert.deepEqual(res.calls, ['flutter analyze --no-pub', 'flutter test --reporter failures-only']);
    assert.equal(res.blocked, false);
    assert.ok(res.context.includes('grün'));
    assert.ok(res.context.includes('flutter test'));
  });

  it('C++ change with test: core build, ctest, Dart checks and the macOS build', () => {
    r.change(['packages/audio-core/src/engine.cpp', 'packages/audio-core/tests/engine_tests.cpp']);
    r.commit('Core change (#7)');
    const res = r.runHook();
    assert.deepEqual(
      res.calls.map((c) => c.split(' ').slice(0, 2).join(' ')),
      ['cmake -S', 'cmake --build', 'ctest --test-dir', 'flutter analyze', 'flutter test', 'flutter build'],
    );
    assert.ok(res.calls.includes('flutter build macos --debug'));
    assert.deepEqual(
      res.calls.filter((c) => c.includes(' ios')),
      [],
    ); // #117
    assert.equal(res.blocked, false);
    assert.ok(res.context.includes('grün'));
  });

  it('logic without test: green steps, then the test-agent is requested', () => {
    r.change(['app/lib/main.dart']);
    r.commit('Logic only (#7)');
    const res = r.runHook();
    assert.equal(res.calls.length, 2);
    assert.equal(res.blocked, true);
    assert.ok(res.reason.includes('ändert Logik ohne Tests (app/lib/main.dart)'));
    assert.ok(res.reason.includes('test-agent'));
    assert.ok(res.reason.includes('SCHNELLMODUS'));
  });

  it('C++ logic without test also requests the test-agent', () => {
    r.change(['packages/audio-core/src/engine.cpp']);
    r.commit('Core logic only (#7)');
    const res = r.runHook();
    assert.equal(res.blocked, true);
    assert.ok(res.reason.includes('packages/audio-core/src/engine.cpp'));
    assert.ok(res.reason.includes('test-agent'));
  });

  it('failure: the hook stops at the failing step and reports its error lines', () => {
    r.change(['app/lib/main.dart', 'app/test/main_test.dart']);
    r.commit('Breaks a test (#7)');
    const res = r.runHook(undefined, 'flutter test');
    assert.deepEqual(res.calls, ['flutter analyze --no-pub', 'flutter test --reporter failures-only']);
    assert.equal(res.blocked, true);
    assert.ok(res.reason.includes('«flutter test» ist fehlgeschlagen'));
    assert.ok(res.reason.includes('error: fake failure in flutter test'));
    assert.ok(!res.reason.includes('SCHNELLMODUS'));
  });

  it('failing core build: no further steps', () => {
    r.change(['packages/audio-core/src/engine.cpp', 'packages/audio-core/tests/engine_tests.cpp']);
    r.commit('Breaks the core (#7)');
    const res = r.runHook(undefined, 'cmake --build');
    assert.equal(res.calls.length, 2);
    assert.ok(res.reason.includes('«C++-Kern bauen» ist fehlgeschlagen'));
  });

  it('Swift change: xcodebuild test and iOS build only', () => {
    r.change(['WoodshedPlayer/Audio/AudioPlayer.swift']);
    r.commit('Swift change (#7)');
    const res = r.runHook();
    assert.equal(res.calls.length, 2);
    assert.ok(res.calls.every((c) => c.startsWith('xcodebuild ')));
    // Audio logic without a test in WoodshedPlayerTests/
    assert.ok(res.reason.includes('test-agent'));
  });

  it('hook changed: the tool tests run', () => {
    r.write('.claude/hooks/after-commit.sh', '# changed\n');
    r.commit('Hook change (#7)');
    const res = r.runHook();
    assert.deepEqual(res.calls, ['make test-tools']);
    assert.ok(res.context.includes('Werkzeugtests'));
  });

  it('#69/AK2 change under app/tool/: Dart checks and the tool tests run', () => {
    r.write('app/tool/coverage.dart', '// changed\n');
    r.commit('Tool change (#69)');
    const res = r.runHook();
    assert.deepEqual(res.calls, [
      'flutter analyze --no-pub',
      'flutter test --reporter failures-only',
      'make test-tools',
    ]);
    assert.equal(res.blocked, false);
    assert.ok(res.context.includes('Werkzeugtests'));
  });

  it('#69/AK2 script under app/tool/: only the tool tests run', () => {
    r.write('app/tool/web_core_check.sh', '# changed\n');
    r.commit('Tool script change (#69)');
    assert.deepEqual(r.runHook().calls, ['make test-tools']);
  });

  it('#69/AK2 change under tools/git-hooks/: the tool tests run', () => {
    r.write('tools/git-hooks/pre-push', '# changed\n');
    r.commit('Git hook change (#69)');
    const res = r.runHook();
    assert.deepEqual(res.calls, ['make test-tools']);
    assert.ok(res.context.includes('Werkzeugtests'));
  });

  it('#69/AK2 failing tool tests are reported', () => {
    r.write('tools/git-hooks/pre-push', '# changed\n');
    r.commit('Git hook change (#69)');
    const res = r.runHook(undefined, 'make test-tools');
    assert.equal(res.blocked, true);
    assert.ok(res.reason.includes('«Werkzeugtests»'));
  });

  it('other paths named like tools do not start the tool tests', () => {
    r.write('tools/hoervergleich.sh', '# changed\n');
    r.commit('Other tool (#69)');
    assert.deepEqual(r.runHook().calls, []);
  });

  it('#169/AK7 TypeScript change with test: lint and tests of the TypeScript part', () => {
    r.write('packages/storage/src/library.ts', '// changed\n');
    r.write('packages/storage/src/library.test.ts', '// changed\n');
    r.commit('Library (#169)');
    const res = r.runHook();
    assert.deepEqual(res.calls, ['make lint-ts', 'make test-ts']);
    assert.equal(res.blocked, false);
    assert.ok(res.context.includes('TypeScript-Tests'));
  });

  it('#169/AK7 TypeScript logic without test requests the test-agent', () => {
    r.write('apps/woodshed/src/lib/domain/loop.ts', '// changed\n');
    r.commit('Loop (#169)');
    const res = r.runHook();
    assert.deepEqual(res.calls, ['make lint-ts', 'make test-ts']);
    assert.equal(res.blocked, true);
    assert.ok(res.reason.includes('test-agent'));
    assert.ok(res.reason.includes('apps/woodshed/src/lib/domain/loop.ts'));
  });

  it('#169/AK7 Rust change: lint and tests of TypeScript and Rust', () => {
    r.write('packages/tauri-audio/src/lib.rs', '// changed\n');
    r.commit('Plugin (#169)');
    const res = r.runHook();
    assert.deepEqual(res.calls, ['make lint-ts', 'make test-ts', 'make test-rust']);
    assert.equal(res.blocked, false);
  });

  it('#169/AK7 Tauri configuration alone: the Rust tests run', () => {
    r.write('apps/woodshed/src-tauri/capabilities/main.json', '{}\n');
    r.commit('Rights (#169)');
    assert.deepEqual(r.runHook().calls, ['make lint-ts', 'make test-ts', 'make test-rust']);
  });

  it('#169/AK7 failing TypeScript tests are reported', () => {
    r.write('packages/sync/src/engine.ts', '// changed\n');
    r.write('packages/sync/src/engine.test.ts', '// changed\n');
    r.commit('Sync (#169)');
    const res = r.runHook(undefined, 'make test-ts');
    assert.equal(res.blocked, true);
    assert.ok(res.reason.includes('«TypeScript-Tests»'));
  });

  it('#169/AK7 the C++ core in packages/ is not the TypeScript part', () => {
    r.change(['packages/audio-core/src/engine.cpp', 'packages/audio-core/tests/engine_tests.cpp']);
    r.commit('Core (#169)');
    const res = r.runHook();
    assert.deepEqual(
      res.calls.filter((c) => c.startsWith('make')),
      [],
    );
  });

  it('documents only: no steps and no output', () => {
    r.change(['docs/TESTS.md']);
    r.commit('Docs (#7)');
    const res = r.runHook();
    assert.deepEqual(res.calls, []);
    assert.equal(res.stdout.trim(), '');
  });

  it('commit message without issue number is reported', () => {
    r.change(['docs/TESTS.md']);
    r.commit('Docs without issue');
    const res = r.runHook();
    assert.equal(res.blocked, true);
    assert.ok(res.reason.includes('nicht das Format «Titel (#22)»'));
  });

  it('other Bash commands and test(auto) commits are ignored', () => {
    r.change(['app/lib/main.dart']);
    r.commit('Logic only (#7)');
    const other = r.runHook('git status');
    assert.deepEqual(other.calls, []);
    assert.equal(other.stdout.trim(), '');

    r.change(['app/test/main_test.dart']);
    r.commit('test(auto): tests for main (abc123)');
    const auto = r.runHook();
    assert.deepEqual(auto.calls, []);
    assert.equal(auto.stdout.trim(), '');
  });

  it('git -C <dir> commit is recognised as a commit', () => {
    r.change(['app/lib/main.dart', 'app/test/main_test.dart']);
    r.commit('Dart change (#7)');
    const res = r.runHook(`git -C "${r.repo}" commit -m x`);
    assert.equal(res.calls.length, 2);
  });
});
