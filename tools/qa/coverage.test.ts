// #8/AK6: tests of the coverage check (tools/qa/coverage-check.ts) and of coverage-diff (tools/qa/coverage-diff.ts)
// with staged inputs: lcov files, diffs, minimum reached and missed. Ported from app/tool/coverage_test.dart (#189);
// the cases of the Dart parts of the Flutter app are gone with them.
//
// Run: node --test tools/qa/   (or `make test-tools`)
import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import { rmSync, unlinkSync } from 'node:fs';
import {
  changedLines,
  classify,
  coreLcov,
  diffReport,
  evaluate,
  failures,
  lineRanges,
  parseLcov,
  parseMinimum,
  percent,
  report,
  type LineHits,
} from './coverage.ts';
import { besides, git, initRepo, run, tempDir, write } from './test-support.ts';

const coverageCheck = besides(import.meta.url, './coverage-check.ts');
const coverageDiff = besides(import.meta.url, './coverage-diff.ts');

/** lcov record with the given line -> hits. */
function lcov(path: string, hits: Record<number, number>): string {
  const entries = Object.entries(hits);
  return `SF:${path}\n${entries.map(([n, h]) => `DA:${n},${h}\n`).join('')}LF:${entries.length}\nend_of_record\n`;
}

/** [covered] of [total] lines run. */
function hits(covered: number, total: number): LineHits {
  const m = new Map<number, number>();
  for (let i = 1; i <= total; i++) m.set(i, i <= covered ? 3 : 0);
  return m;
}

/** Report text with runs of spaces reduced to one (the columns are padded). */
const squash = (text: string): string => text.replace(/ +/g, ' ');

describe('#8/AK1 lcov and parts', () => {
  it('lcov paths become repository paths, hits are merged per line', () => {
    const data = parseLcov(
      'SF:/repo/packages/audio-core/src/a.cpp\nDA:1,0\nDA:2,5\nDA:1,2\nend_of_record\n' +
        'SF:/repo/packages/audio-core/src/e.cpp\nDA:7,0\nend_of_record\n',
      '/repo',
    );
    assert.deepEqual([...data.keys()], ['packages/audio-core/src/a.cpp', 'packages/audio-core/src/e.cpp']);
    assert.deepEqual(
      data.get('packages/audio-core/src/a.cpp'),
      new Map([
        [1, 2],
        [2, 5],
      ]),
    ); // line 1: max(0, 2)
    assert.deepEqual(data.get('packages/audio-core/src/e.cpp'), new Map([[7, 0]]));
  });

  it('llvm-cov counters beyond 64 bits count as run', () => {
    const data = parseLcov('SF:/r/packages/audio-core/src/q.hpp\nDA:3,18446744073709550127\n', '/r');
    assert.ok((data.get('packages/audio-core/src/q.hpp')?.get(3) ?? 0) > 0);
    assert.throws(() => parseLcov('SF:x\nDA:3,abc\n'), /bad lcov line/);
  });

  it('files are sorted into parts', () => {
    assert.equal(classify('packages/audio-core/src/engine.cpp'), 'core');
    assert.equal(classify('packages/audio-core/include/wp_core.h'), 'core');
    assert.equal(classify('packages/audio-core/tests/engine_tests.cpp'), 'other');
    assert.equal(classify('app/lib/library/library.dart'), 'other');
  });

  it('the report shows the core with its share and rule', () => {
    const text = report(evaluate(80, new Map([['packages/audio-core/src/e.cpp', hits(9, 10)]])));
    assert.match(squash(text), /C\+\+ core \(packages\/audio-core\/\) 90\.0 % \(9 of 10 lines\) ok/);
    assert.match(text, /Every part reaches the minimum\./);
  });
});

describe('#8/AK2 minimum per part', () => {
  it('the minimum is a percentage', () => {
    assert.equal(parseMinimum('80\n'), 80);
    assert.equal(parseMinimum('72.5'), 72.5);
    assert.throws(() => parseMinimum(''));
    assert.throws(() => parseMinimum('120'));
  });

  const evalCore = (core: LineHits, min = 80) => evaluate(min, new Map([['packages/audio-core/src/e.cpp', core]]));

  it('exactly the minimum passes (4 of 5 = 80 %)', () => {
    assert.deepEqual(failures(evalCore(hits(4, 5))), []);
  });

  it('a low core part fails, with the same data a lower minimum passes', () => {
    const core = hits(7, 10);
    assert.deepEqual(failures(evalCore(core)), ['C++ core (packages/audio-core/): 70.0 % is below 80.0 %']);
    assert.deepEqual(failures(evalCore(core, 70)), []);
  });

  it('files outside the core have no minimum', () => {
    const e = evaluate(
      80,
      new Map([
        ['packages/audio-core/src/e.cpp', hits(1, 1)],
        ['other/x.cpp', hits(0, 50)],
      ]),
    );
    assert.deepEqual(failures(e), []);
    assert.equal(percent(e.results.get('other') as never), 0);
  });

  it('a part without data fails', () => {
    const e = evaluate(80, new Map([['app/lib/a.dart', hits(1, 1)]]));
    assert.deepEqual(failures(e), ['C++ core (packages/audio-core/): no coverage data']);
  });

  describe('coverage-check.ts reads tools/coverage-min and the lcov file', () => {
    let root = '';
    beforeEach(() => {
      root = tempDir('wp_cov');
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    function stage(min: string, coreCovered: number): void {
      write(root, 'tools/coverage-min', `${min}\n`);
      write(root, coreLcov, lcov(`${root}/packages/audio-core/src/e.cpp`, Object.fromEntries(hits(coreCovered, 10))));
    }

    it('minimum reached: exit code 0', () => {
      stage('80', 8);
      const r = run('node', [coverageCheck, '--root', root], root);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(squash(r.stdout), /C\+\+ core \(packages\/audio-core\/\) 80\.0 % \(8 of 10 lines\) ok/);
    });

    it('minimum missed: exit code 1 with the part and its share', () => {
      stage('85', 8);
      const r = run('node', [coverageCheck, '--root', root], root);
      assert.equal(r.status, 1);
      assert.ok(r.stdout.includes('(minimum 85.0 % from tools/coverage-min)'));
      assert.ok(r.stdout.includes('C++ core (packages/audio-core/): 80.0 % is below 85.0 %'));
    });

    it('missing coverage data: exit code 2', () => {
      stage('80', 8);
      unlinkSync(`${root}/${coreLcov}`);
      const r = run('node', [coverageCheck, '--root', root], root);
      assert.equal(r.status, 2);
      assert.ok(r.stderr.includes('coverage file missing, run make coverage'));
    });
  });
});

describe('#8/AK3 coverage of the changed lines', () => {
  it('changed lines from git diff -U0', () => {
    const diff = `diff --git a/packages/audio-core/src/a.cpp b/packages/audio-core/src/a.cpp
--- a/packages/audio-core/src/a.cpp
+++ b/packages/audio-core/src/a.cpp
@@ -3 +3 @@ x
-old
+new
@@ -10,0 +11,3 @@
+a
+b
+c
diff --git a/packages/audio-core/src/gone.cpp b/packages/audio-core/src/gone.cpp
--- a/packages/audio-core/src/gone.cpp
+++ /dev/null
@@ -1,2 +0,0 @@
diff --git a/packages/audio-core/src/e.cpp b/packages/audio-core/src/e.cpp
--- a/packages/audio-core/src/e.cpp
+++ b/packages/audio-core/src/e.cpp
@@ -5,2 +4,0 @@
`;
    assert.deepEqual(changedLines(diff), new Map([['packages/audio-core/src/a.cpp', new Set([3, 11, 12, 13])]]));
  });

  it('line ranges', () => {
    assert.equal(lineRanges([7, 3, 5, 6]), '3, 5–7');
    assert.equal(lineRanges([1]), '1');
  });

  it('share of the changed executable lines and the lines not covered', () => {
    const text = diffReport(
      new Map([
        ['packages/audio-core/src/a.cpp', new Set([1, 2, 3, 4, 9])],
        ['packages/audio-core/src/e.cpp', new Set([20])],
      ]),
      new Map([
        // line 4 is not executable (no DA), 9 is a comment outside the data
        [
          'packages/audio-core/src/a.cpp',
          new Map([
            [1, 1],
            [2, 0],
            [3, 0],
            [5, 1],
          ]),
        ],
        ['packages/audio-core/src/e.cpp', new Map([[20, 4]])],
      ]),
      'origin/main',
    );
    // 4 executable changed lines (1, 2, 3, 20), 2 run: 50 %.
    assert.ok(text.includes('### Coverage of the changed code (base origin/main)'));
    assert.ok(text.includes('**50.0 %** of the changed executable lines are run by tests (2 of 4)'));
    assert.ok(text.includes('- `packages/audio-core/src/a.cpp`: 2–3'));
    assert.ok(!text.includes('packages/audio-core/src/e.cpp`:'));
  });

  it('everything covered, nothing executable, nothing changed', () => {
    assert.ok(
      diffReport(new Map([['a.cpp', new Set([1])]]), new Map([['a.cpp', new Map([[1, 2]])]]), 'b').includes(
        'Every changed executable line is covered.',
      ),
    );
    assert.ok(diffReport(new Map([['a.cpp', new Set([1])]]), new Map(), 'b').includes('No changed executable lines'));
    assert.ok(diffReport(new Map(), new Map(), 'b').includes('No changed source files.'));
  });

  describe('coverage-diff.ts in a git repository', () => {
    let root = '';
    beforeEach(() => {
      root = tempDir('wp_cov_diff');
      initRepo(root);
      write(root, 'packages/audio-core/src/a.cpp', 'l1\nl2\nl3\n');
      write(root, 'packages/audio-core/src/e.cpp', 'c1\nc2\n');
      write(root, 'docs/x.md', 'text\n');
      git(root, ['add', '-A']);
      git(root, ['commit', '-q', '-m', 'Start (#1)']);
      git(root, ['tag', 'base']);
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it('commits and working tree since the base, a hint with exit code 0', () => {
      // Committed: line 2 of a.cpp and line 3 (new) of e.cpp; uncommitted: line 4 of a.cpp.
      write(root, 'packages/audio-core/src/a.cpp', 'l1\nL2\nl3\n');
      write(root, 'packages/audio-core/src/e.cpp', 'c1\nc2\nc3\n');
      write(root, 'docs/x.md', 'changed\n');
      git(root, ['commit', '-q', '-am', 'Change (#1)']);
      write(root, 'packages/audio-core/src/a.cpp', 'l1\nL2\nl3\nl4\n');
      write(
        root,
        coreLcov,
        lcov(`${root}/packages/audio-core/src/a.cpp`, { 1: 1, 2: 1, 3: 1, 4: 0 }) +
          lcov(`${root}/packages/audio-core/src/e.cpp`, { 1: 1, 3: 0 }),
      );
      const r = run('node', [coverageDiff, '--base', 'base', '--root', root], root);
      assert.equal(r.status, 0, r.stderr);
      // Changed executable: a.cpp 2 (run), 4 (not run); e.cpp 3 (not run): 1 of 3.
      assert.ok(r.stdout.includes('**33.3 %**'));
      assert.ok(r.stdout.includes('(1 of 3)'));
      assert.ok(r.stdout.includes('- `packages/audio-core/src/a.cpp`: 4'));
      assert.ok(r.stdout.includes('- `packages/audio-core/src/e.cpp`: 3'));
      assert.ok(!r.stdout.includes('docs/x.md'));
    });

    it('an unknown base is wrong usage (exit code 2)', () => {
      const r = run('node', [coverageDiff, '--base', 'nope', '--root', root], root);
      assert.equal(r.status, 2);
      assert.ok(r.stderr.includes('base "nope" not found'));
    });
  });
});
