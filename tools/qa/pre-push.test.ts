// #8/AK4, #8/AK6: tests of the pre-push hook (tools/git-hooks/pre-push), ported from
// app/tool/pre_push_hook_test.dart (#189).
//
// Every test creates a small git repository with the hook, tools/coverage-min and the coverage check
// (tools/qa/coverage*.ts, copied). A fake `make` first on the PATH stands in for `make coverage-run`: it records its
// arguments, fails on request (a failing test) or writes the staged lcov file. The real coverage check then decides,
// so the tests cover minimum reached and missed with real input files. One test pushes for real to a bare repository
// with core.hooksPath = tools/git-hooks.
//
// Run: node --test tools/qa/pre-push.test.ts   (or `make test-tools`)
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { git, initRepo, repoRoot, run, tempDir, write } from './test-support.ts';

const zero = '0000000000000000000000000000000000000000';

/** Fake make: records `make args`, its folder and the repository variables of git it inherited (#218); fails if FAKE_FAIL=make, otherwise copies the staged lcov file. */
const fakeMake = `#!/bin/sh
echo "make $*" >> "$FAKE_LOG"
pwd -P > "$FAKE_DIR/cwd"
for v in $(git rev-parse --local-env-vars); do
  if printenv "$v" >/dev/null; then echo "$v"; fi
done > "$FAKE_DIR/inherited"
if [ "\${FAKE_FAIL:-}" = "make" ]; then
  echo "FAIL loadsFlac (fake test failure)"
  exit 2
fi
if [ -f "$FAKE_DIR/core.lcov" ]; then
  mkdir -p packages/audio-core/build-cov && cp "$FAKE_DIR/core.lcov" packages/audio-core/build-cov/lcov.info
fi
exit 0
`;

/** lcov record: [covered] of [total] lines run. */
function lcov(path: string, covered: number, total: number): string {
  let s = `SF:${path}\n`;
  for (let i = 1; i <= total; i++) s += `DA:${i},${i <= covered ? 1 : 0}\n`;
  return `${s}end_of_record\n`;
}

interface HookResult {
  status: number | null;
  output: string;
  calls: string[];
}

class Repo {
  readonly root = tempDir('wp_pre_push');
  readonly repo = join(this.root, 'repo');
  readonly fake = join(this.root, 'fake');
  readonly log = join(this.root, 'make.log');

  constructor() {
    write(this.root, 'bin/make', fakeMake, 0o755);
    mkdirSync(this.fake);
    mkdirSync(this.repo);
    initRepo(this.repo);
    for (const p of [
      'tools/git-hooks/pre-push',
      'tools/coverage-min',
      'tools/qa/coverage.ts',
      'tools/qa/coverage-check.ts',
    ]) {
      mkdirSync(dirname(join(this.repo, p)), { recursive: true });
      copyFileSync(join(repoRoot, p), join(this.repo, p));
    }
    run('chmod', ['755', join(this.repo, 'tools/git-hooks/pre-push')], this.repo);
    write(this.repo, 'packages/audio-core/src/engine.cpp', 'int f() { return 1; }\n');
    write(this.repo, '.gitignore', 'packages/audio-core/build-cov/\n');
    git(this.repo, ['add', '-A']);
    git(this.repo, ['commit', '-q', '-m', 'Start (#1)']);
  }

  /** Coverage that `make coverage-run` will write: the core, covered of 10 lines. */
  stageCoverage(core = 9, tree = this.repo): void {
    writeFileSync(join(this.fake, 'core.lcov'), lcov(`${tree}/packages/audio-core/src/engine.cpp`, core, 10));
  }

  get env(): NodeJS.ProcessEnv {
    return {
      ...process.env,
      PATH: `${this.root}/bin:${process.env.PATH ?? ''}`,
      FAKE_LOG: this.log,
      FAKE_DIR: this.fake,
      TMPDIR: this.root,
    };
  }

  /** Runs the hook as git does, with one line per ref on stdin. */
  runHook(stdinLine?: string, fail = ''): HookResult {
    if (existsSync(this.log)) unlinkSync(this.log);
    const head = git(this.repo, ['rev-parse', 'HEAD']).trim();
    const r = run(
      'bash',
      [join(this.repo, 'tools/git-hooks/pre-push'), 'origin', 'file:///x'],
      this.repo,
      { ...this.env, FAKE_FAIL: fail },
      `${stdinLine ?? `refs/heads/main ${head} refs/heads/main ${zero}`}\n`,
    );
    const calls = existsSync(this.log)
      ? readFileSync(this.log, 'utf8')
          .split('\n')
          .filter((l) => l !== '')
      : [];
    return { status: r.status, output: r.stdout + r.stderr, calls };
  }
}

describe('#8/AK4 pre-push hook', () => {
  let r: Repo;
  beforeEach(() => {
    r = new Repo();
  });
  afterEach(() => rmSync(r.root, { recursive: true, force: true }));

  it('tests green and the core reaches the minimum: push goes ahead', () => {
    r.stageCoverage(8); // 80 %, minimum 80 %
    const res = r.runHook();
    assert.equal(res.status, 0, res.output);
    assert.deepEqual(res.calls, ['make coverage-run']);
    assert.ok(res.output.includes('every part reaches 80 %. Pushing.'));
  });

  it('a failing test aborts the push and names the reason', () => {
    r.stageCoverage();
    const res = r.runHook(undefined, 'make');
    assert.equal(res.status, 1);
    assert.ok(res.output.includes('FAIL loadsFlac (fake test failure)'));
    assert.ok(res.output.includes('pre-push: a test failed'));
    assert.ok(res.output.includes('Push aborted.'));
    assert.ok(!res.output.includes('checking coverage'));
  });

  it('the core below the minimum aborts the push and names the part', () => {
    r.stageCoverage(7);
    const res = r.runHook();
    assert.equal(res.status, 1);
    assert.ok(res.output.includes('C++ core (packages/audio-core/): 70.0 % is below 80.0 %'));
    assert.ok(res.output.includes('a part is below the minimum of 80 %'));
    assert.ok(res.output.includes('Push aborted.'));
  });

  it('the minimum is read from tools/coverage-min', () => {
    r.stageCoverage(7);
    write(r.repo, 'tools/coverage-min', '70\n');
    const res = r.runHook();
    assert.equal(res.status, 0, res.output);
    assert.ok(res.output.includes('checking coverage per part (minimum 70 %)'));
  });

  it('without tools/coverage-min the push is aborted', () => {
    unlinkSync(join(r.repo, 'tools/coverage-min'));
    const res = r.runHook();
    assert.equal(res.status, 1);
    assert.ok(res.output.includes('tools/coverage-min is missing'));
    assert.deepEqual(res.calls, []);
  });

  it('missing coverage data aborts the push', () => {
    // make succeeds but writes no lcov file
    const res = r.runHook();
    assert.equal(res.status, 1);
    assert.ok(res.output.includes('coverage file missing'));
    assert.ok(res.output.includes('coverage could not be checked'));
  });

  it('only deleting a remote branch checks nothing', () => {
    const res = r.runHook(`(delete) ${zero} refs/heads/old ${git(r.repo, ['rev-parse', 'HEAD']).trim()}`);
    assert.equal(res.status, 0);
    assert.deepEqual(res.calls, []);
  });

  it('installed with core.hooksPath, git push runs it and is refused below the minimum', () => {
    const remote = join(r.root, 'remote.git');
    run('git', ['init', '-q', '--bare', remote], r.root);
    git(r.repo, ['remote', 'add', 'origin', remote]);
    git(r.repo, ['config', 'core.hooksPath', 'tools/git-hooks']);
    const push = () => run('git', ['push', '-q', 'origin', 'main'], r.repo, r.env);
    const remoteHead = () => run('git', ['rev-parse', '--verify', '-q', 'refs/heads/main'], remote).stdout.trim();

    r.stageCoverage(5);
    const refused = push();
    assert.notEqual(refused.status, 0);
    assert.ok((refused.stdout + refused.stderr).includes('C++ core (packages/audio-core/): 50.0 % is below 80.0 %'));
    assert.equal(remoteHead(), '');

    r.stageCoverage(10);
    const accepted = push();
    assert.equal(accepted.status, 0, accepted.stderr);
    assert.equal(remoteHead(), git(r.repo, ['rev-parse', 'HEAD']).trim());
  });

  // Git sets GIT_DIR for hooks only in a linked worktree; the tests behind `make coverage-run` must not see it.
  it('#218/AK1 a push from a linked worktree passes no repository variables on and checks that worktree', () => {
    const remote = join(r.root, 'remote.git');
    const tree = join(r.root, 'tree');
    run('git', ['init', '-q', '--bare', remote], r.root);
    git(r.repo, ['remote', 'add', 'origin', remote]);
    git(r.repo, ['config', 'core.hooksPath', 'tools/git-hooks']);
    git(r.repo, ['worktree', 'add', '-q', '--detach', tree]);

    r.stageCoverage(10, tree);
    const pushed = run('git', ['push', '-q', 'origin', 'HEAD:refs/heads/main'], tree, r.env);
    assert.equal(pushed.status, 0, pushed.stdout + pushed.stderr);
    assert.equal(readFileSync(join(r.fake, 'inherited'), 'utf8'), '');
    assert.equal(readFileSync(join(r.fake, 'cwd'), 'utf8').trim(), tree);
  });
});
