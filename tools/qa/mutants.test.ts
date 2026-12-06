// #11: tests of the mutation tools (tools/qa/mutants.ts, tools/qa/mutants-run.ts), ported from
// app/tool/mutants_test.dart (#189): exclusions only with a reason, Mull reports, limits, the Mull cache, reusing the
// previous run (--exclusions-only). The cases of the Dart mutator of the Flutter app are gone with it.
//
// Run: node --test tools/qa/mutants.test.ts   (or `make test-tools`)
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { describe, it } from 'node:test';
import {
  applyExclusions,
  cmakeMutantTests,
  coreCacheName,
  coreTestPrograms,
  exitCodeFor,
  mergeMutants,
  mutant,
  mutantToJson,
  notCovered,
  originalTestFailed,
  originalTestReport,
  parseExclusions,
  parseMullReport,
  parseResults,
  runLimited,
  summaryText,
  withoutExclusions,
  type LimitedResult,
  type Mutant,
  type Outcome,
  type RunEnd,
} from './mutants.ts';
import { besides, readRepo, repoRoot, run, tempDir } from './test-support.ts';

const m = (file: string, line: number, mutator: string, code: string, outcome: Outcome): Mutant =>
  mutant({ part: 'core', file, line, column: 5, mutator, replacement: '', code, outcome });

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

describe('#11/AK2: exclusions need a reason', () => {
  it('entries with a reason, shared by the entries below', () => {
    const list = parseExclusions(
      '# header without a reason\n' +
        '\n' +
        '# gleichwertig: x is never negative here,\n' +
        '# so both branches give 0.\n' +
        'packages/audio-core/src/a.cpp | cxx_lt_to_le | if (x < 0)\n' +
        'packages/audio-core/src/a.cpp | cxx_gt_to_ge | if (x > 0)\n' +
        '\n' +
        '# Grenzfall: exactly 1 s.\n' +
        'packages/audio-core/src/b.cpp | cxx_ge_to_gt | if (d >= 1000) {\n',
    );
    assert.deepEqual(
      list.map((e) => e.mutator),
      ['cxx_lt_to_le', 'cxx_gt_to_ge', 'cxx_ge_to_gt'],
    );
    assert.ok(list[0]?.reason.startsWith('gleichwertig: x is never'));
    assert.ok(list[0]?.reason.endsWith('both branches give 0.'));
    assert.equal(list[1]?.reason, list[0]?.reason);
    assert.equal(list[2]?.reason, 'Grenzfall: exactly 1 s.');
  });

  it("#61/AK3 the two kinds of the core: memory release and Mull's limit", () => {
    const list = parseExclusions(
      '# Speicherfreigabe: frees a replaced title, nothing else changes.\n' +
        'packages/audio-core/src/a.cpp | cxx_remove_void_call | collectGarbage();\n' +
        '\n' +
        '# Mull-Grenze: measured, the mutant has no effect.\n' +
        'packages/audio-core/src/a.cpp | cxx_remove_void_call | cancelLoad();\n',
    );
    assert.ok(list[0]?.reason.startsWith('Speicherfreigabe: frees'));
    assert.ok(list[1]?.reason.startsWith('Mull-Grenze: measured'));
    assert.throws(() => parseExclusions('# Leck: no\npackages/audio-core/src/a.cpp | m | free(p);\n'));
  });

  it('an entry without a reason is an error', () => {
    assert.throws(() => parseExclusions('packages/audio-core/src/a.cpp | cxx_lt_to_le | if (x < 0)\n'));
    assert.throws(() =>
      parseExclusions('# just a comment\npackages/audio-core/src/a.cpp | cxx_lt_to_le | if (x < 0)\n'),
    );
    // the reason ends at an empty line
    assert.throws(() => parseExclusions('# gleichwertig: a\nx | y | z\n\nx | y | w\n'));
    assert.throws(() => parseExclusions('# Grenzfall: a\nonly two | parts\n'));
  });

  it('matched by file, mutator and source line, not by line number', () => {
    const mutants = [
      m('packages/audio-core/src/a.cpp', 40, 'cxx_lt_to_le', 'if (x  <  0)', 'survived'),
      m('packages/audio-core/src/a.cpp', 41, 'cxx_lt_to_le', 'if (y < 0)', 'survived'),
      m('packages/audio-core/src/a.cpp', 42, 'cxx_lt_to_le', 'if (x < 0)', 'killed'),
    ];
    const ex = parseExclusions('# gleichwertig: x >= 0\npackages/audio-core/src/a.cpp | cxx_lt_to_le | if (x < 0)\n');
    assert.equal(applyExclusions(mutants, ex), 1);
    assert.deepEqual(
      mutants.map((x) => x.outcome),
      ['excluded', 'survived', 'killed'],
    );
    assert.equal(mutants[0]?.note, 'gleichwertig: x >= 0');
    assert.equal(ex.length, 1);
    assert.equal(ex[0]?.used, 1);
  });

  it('a column picks one of two operators on the line; «||» stays in the line', () => {
    const ex = parseExclusions(
      '# Grenzfall: only the second\n' + 'packages/audio-core/src/a.cpp | cxx_lt_to_le | if (a < b || c < d) | 20\n',
    );
    assert.equal(ex.length, 1);
    assert.equal(ex[0]?.code, 'if (a < b || c < d)');
    assert.equal(ex[0]?.column, 20);
    const at = (column: number): Mutant =>
      mutant({
        part: 'core',
        file: 'packages/audio-core/src/a.cpp',
        line: 3,
        column,
        mutator: 'cxx_lt_to_le',
        replacement: '<=',
        code: 'if (a < b || c < d)',
      });
    const ms = [at(9), at(20)];
    assert.equal(applyExclusions(ms, ex), 1);
    assert.deepEqual(
      ms.map((x) => x.outcome),
      ['survived', 'excluded'],
    );
  });

  it('#189: the exclusion file of the repository reads without an error', () => {
    assert.ok(parseExclusions(readRepo('tools/mutants-exclude.txt')).length > 0);
  });
});

describe('#197/AK1, AK2: test programs of the mutation run', () => {
  const runner = coreTestPrograms('/core').map(([name]) => name);

  it('the runner runs the sequencer tests and their fuzz replay', () => {
    assert.ok(runner.includes('sequencer_tests'));
    assert.ok(runner.includes('fuzz_seq_replay'));
  });

  it('the runner and WP_MUTANT_TESTS in CMakeLists.txt name the same programs', () => {
    const cmake = cmakeMutantTests(readRepo('packages/audio-core/CMakeLists.txt'));
    assert.deepEqual([...runner].sort(), [...cmake].sort());
    assert.equal(new Set(runner).size, runner.length);
  });

  it('reads the list over several lines; a missing list is empty', () => {
    assert.deepEqual(cmakeMutantTests('if(X)\n  set(WP_MUTANT_TESTS a_tests b_tests\n    c_replay)\nendif()'), [
      'a_tests',
      'b_tests',
      'c_replay',
    ]);
    assert.deepEqual(cmakeMutantTests('set(OTHER a)'), []);
  });
});

describe('#11/AK1: Mull reports', () => {
  const report = (status: string): string =>
    JSON.stringify({
      files: {
        '/repo/packages/audio-core/src/engine.cpp': {
          mutants: [
            {
              mutatorName: 'cxx_lt_to_le',
              replacement: '<=',
              location: { start: { line: 7, column: 9 } },
              status,
            },
          ],
        },
      },
    });
  const parse = (status: string): Mutant[] => parseMullReport(report(status), ['/repo'], () => '');

  it('paths relative to the repository, outcomes mapped', () => {
    const ms = parseMullReport(report('NoCoverage'), ['/repo'], (f, l) => `${f}@${l}`);
    assert.equal(ms.length, 1);
    assert.equal(ms[0]?.file, 'packages/audio-core/src/engine.cpp');
    assert.equal(ms[0]?.code, 'packages/audio-core/src/engine.cpp@7');
    assert.equal(ms[0]?.outcome, 'survived');
    assert.equal(ms[0]?.note, 'not covered');
    assert.equal(parse('Timeout')[0]?.outcome, 'timeout');
  });

  it('a mutant counts as detected if one test program detects it', () => {
    const [a, b, c] = [parse('Survived'), parse('Killed'), parse('Timeout')];
    assert.equal(mergeMutants([...a, ...b, ...c])[0]?.outcome, 'killed');
    assert.equal(mergeMutants([...a, ...c])[0]?.outcome, 'timeout');
    assert.equal(mergeMutants(a)[0]?.outcome, 'survived');
  });

  it('a mutant no program executes is «not covered», one executed only «not detected»', () => {
    const listed = (): Mutant => ({ ...(parse('Killed')[0] as Mutant), outcome: 'survived', note: notCovered });
    const ran = parse('Survived');
    assert.equal(mergeMutants([listed()])[0]?.note, notCovered);
    assert.equal(mergeMutants([listed(), ...ran])[0]?.note, undefined);
    assert.equal(mergeMutants([...ran, listed()])[0]?.note, undefined);
    assert.equal(mergeMutants([listed(), ...parse('Killed')])[0]?.outcome, 'killed');
  });
});

describe('#11/AK4: time and memory limit', () => {
  const dir = tmpdir();
  it('an endless loop ends as timeout', async () => {
    const r = await runLimited('sh', ['-c', 'while :; do :; done'], { cwd: dir, timeoutMs: 1000, memoryMiB: 1024 });
    assert.equal(r.end, 'timeout');
    assert.ok(r.elapsedMs < 5000);
  });

  it('growing memory in a child process ends the whole tree', async () => {
    // perl in a child of sh grows to about 600 MiB and then waits; the limit is 200 MiB
    const r = await runLimited('sh', ['-c', 'perl -e "\\$x = q(a) x (600 * 1024 * 1024); sleep 60"; echo done'], {
      cwd: dir,
      timeoutMs: 30000,
      memoryMiB: 200,
      pollMs: 50,
    });
    assert.equal(r.end, 'memory');
    assert.ok(!r.output.includes('done'));
    assert.ok(r.elapsedMs < 20000);
  });

  it('passed and failed', async () => {
    const opts = { cwd: dir, timeoutMs: 10000, memoryMiB: 1024 };
    assert.equal((await runLimited('sh', ['-c', 'exit 0'], opts)).end, 'passed');
    assert.equal((await runLimited('sh', ['-c', 'exit 1'], opts)).end, 'failed');
  });
});

describe('#138/AK1: Mull cache per state of the core sources', () => {
  it('a change of a source gives another cache, the order does not', () => {
    const a = new Map([
      ['packages/audio-core/src/trim.cpp', utf8('if (a >= b)')],
      ['packages/audio-core/src/flac_writer.cpp', utf8('x')],
    ]);
    const name = coreCacheName(a);
    assert.match(name, /^core-cache-[0-9a-f]{16}\.db$/);
    assert.equal(
      coreCacheName(
        new Map([
          ['packages/audio-core/src/flac_writer.cpp', utf8('x')],
          ['packages/audio-core/src/trim.cpp', utf8('if (a >= b)')],
        ]),
      ),
      name,
    );
    assert.notEqual(
      coreCacheName(new Map([...a, ['packages/audio-core/src/trim.cpp', utf8('if (a > b)')]])),
      name,
      'other code at the same place',
    );
    assert.notEqual(coreCacheName(new Map([...a, ['packages/audio-core/src/new.cpp', utf8('')]])), name);
    // the same bytes split differently between path and content
    assert.notEqual(coreCacheName(new Map([['ab', utf8('c')]])), coreCacheName(new Map([['a', utf8('bc')]])));
  });
});

describe('a limited run leaves nothing in the temporary directory', () => {
  // a directory with a file in TMPDIR, removed only on a normal end (like flutter test did)
  const leave = 'd="$TMPDIR/flutter_tools.x"; mkdir -p "$d"; echo x > "$d/f"; echo "TMP=$TMPDIR"';
  const tmpOf = (r: LimitedResult): string => /TMP=(\S+)/.exec(r.output)?.[1] as string;

  it('a run killed at the time limit', async () => {
    const r = await runLimited('sh', ['-c', `${leave}; while :; do :; done`], {
      cwd: tmpdir(),
      timeoutMs: 1000,
      memoryMiB: 1024,
    });
    assert.equal(r.end, 'timeout');
    const tmp = tmpOf(r);
    assert.notEqual(tmp, tmpdir());
    assert.equal(existsSync(tmp), false);
  });

  it('a run that ends normally', async () => {
    const r = await runLimited('sh', ['-c', leave], { cwd: tmpdir(), timeoutMs: 10000, memoryMiB: 1024 });
    assert.equal(r.end, 'passed');
    assert.equal(existsSync(tmpOf(r)), false);
  });
});

describe('#103/AK1: output of a failed original test', () => {
  it('only a failed original test is recognised', () => {
    assert.equal(originalTestFailed("[error] Original test failed (warmup run)\nstatus: Failed\nstdout: ''\n"), true);
    assert.equal(originalTestFailed('[info] No mutants found. Mutation score: infinitely high'), false);
  });

  it('the run again shows how it ended and the end of its output', async (t) => {
    const dir = tempDir('mutants_original');
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const r = await runLimited(
      'sh',
      ['-c', 'for i in 1 2 3 4 5; do echo "line $i"; done; echo "FAIL last" >&2; exit 7'],
      { cwd: dir, timeoutMs: 10000, memoryMiB: 1024 },
    );
    assert.equal(r.end, 'failed');
    assert.equal(r.exitCode, 7);
    const report = originalTestReport('build/player_tests', ['--x'], r, 3);
    assert.ok(report.includes('build/player_tests --x'));
    assert.ok(report.includes('exit code 7'));
    assert.ok(report.includes('last 3 of 6 lines'));
    assert.ok(report.includes('FAIL last'));
    assert.ok(!report.includes('line 1'));
  });

  it('a signal, the time and the memory limit are named', () => {
    const how = (end: RunEnd, exitCode: number | null): string =>
      originalTestReport('p', [], { end, output: 'x', elapsedMs: 0, peakMiB: 2048, exitCode }).split('\n')[1] as string;
    assert.ok(how('failed', -11).startsWith('ended by signal 11'));
    assert.ok(how('timeout', -9).startsWith('time limit reached'));
    assert.ok(how('memory', -9).startsWith('memory limit reached (2048 MiB)'));
    assert.ok(how('failed', null).startsWith('exit code unknown'));
  });

  it('a process ended by a signal has the negative signal as exit code', async () => {
    const r = await runLimited('sh', ['-c', 'kill -SEGV $$'], { cwd: tmpdir(), timeoutMs: 10000, memoryMiB: 1024 });
    assert.equal(r.end, 'failed');
    assert.equal(r.exitCode, -11);
  });
});

describe('#11/AK5: summary with file and line', () => {
  it('counts of the core and every not detected mutant', () => {
    const ms = [
      m('packages/audio-core/src/engine.cpp', 7, 'cxx_lt_to_le', 'if (a < b)', 'survived'),
      m('packages/audio-core/src/engine.cpp', 9, 'cxx_add_to_sub', 'x + 1', 'killed'),
    ];
    const text = summaryText(ms, { title: 'T' });
    assert.ok(text.includes('core: 2 mutants: 1 killed, 0 timeout, 1 not detected'));
    assert.ok(text.includes('packages/audio-core/src/engine.cpp:7:5: cxx_lt_to_le | if (a < b)'));
    assert.equal(exitCodeFor(ms), 3);
    assert.equal(exitCodeFor(ms.slice(1)), 0);
  });
});

describe('reusing the previous run', () => {
  const core = (line: number, code: string, outcome: Outcome, note?: string): Mutant => ({
    part: 'core',
    file: 'packages/audio-core/src/engine.cpp',
    line,
    column: 9,
    mutator: 'cxx_lt_to_le',
    replacement: '<=',
    code,
    outcome,
    note,
  });

  it('results.json round trip keeps every field', () => {
    const ms = [core(3, 'if (a < b) {', 'excluded', 'gleichwertig: x'), core(4, 'if (c < d) {', 'unviable')];
    const back = parseResults(JSON.stringify({ mutants: ms.map(mutantToJson) }));
    assert.deepEqual(back.map(mutantToJson), ms.map(mutantToJson));
  });

  it('--exclusions-only applies the current exclusion file again', () => {
    const previous = [
      core(10, 'if (a < b) {', 'excluded', 'gleichwertig: old'),
      core(11, 'if (c < d) {', 'survived'),
      core(12, 'if (e < f) {', 'killed'),
    ];
    const all = withoutExclusions(previous);
    // the previous list stays as it was
    assert.equal(previous[0]?.outcome, 'excluded');
    const exclusions = parseExclusions(
      '# gleichwertig: new reason\npackages/audio-core/src/engine.cpp | cxx_lt_to_le | if (c < d) {\n',
    );
    assert.equal(applyExclusions(all, exclusions), 1);
    assert.deepEqual(
      all.map((x) => x.outcome),
      ['survived', 'excluded', 'killed'],
    );
    assert.equal(all[1]?.note, 'gleichwertig: new reason');
    assert.equal(exitCodeFor(all), 3);
  });

  it('--rerun and --exclusions-only together is a usage error', () => {
    const r = run('node', [besides(import.meta.url, './mutants-run.ts'), '--rerun', '--exclusions-only'], repoRoot);
    assert.equal(r.status, 2);
    assert.ok(r.stderr.includes('not both'));
  });

  it('#189: the Dart part is gone and named as such', () => {
    const r = run('node', [besides(import.meta.url, './mutants-run.ts'), '--part', 'dart'], repoRoot);
    assert.equal(r.status, 2);
    assert.ok(r.stderr.includes('--part dart is gone (#189)'));
  });
});
