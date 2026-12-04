// #12: tests of the overview page «Testqualität» (tools/qa/report.ts, report-run.ts): status rules per layer,
// marks of the tests, check comments, history, missing data, the page offline. Ported from
// app/tool/report/report_test.dart (#189).
//
// Run: node --test tools/qa/report.test.ts   (or `make test-tools`)
// Issues with German check comments: tools/qa/testdata/report/issues.json (numbers from 901, made up).
import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync, realpathSync, rmSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  adequacyStatus,
  checkedCriteria,
  count,
  criterion,
  delta,
  escapes,
  hygieneStatus,
  isTestFile,
  JUnitSource,
  kinds,
  metricKeys,
  mutantOutcomes,
  outcomeStatus,
  parseJUnit,
  parseMutants,
  recordHistory,
  renderPage,
  renderSummary,
  Report,
  requirements,
  scanMarks,
  statuses,
  survived,
  testCase,
  Texts,
  traceabilityStatus,
  type CoverageData,
  type Issue,
  type Marks,
  type MutantsData,
  type ReportInput,
} from './report.ts';
import { besides, git, repoRoot, run, tempDir, write } from './test-support.ts';

const textsFile = besides(import.meta.url, 'report-texts.de.json');
const issuesFile = besides(import.meta.url, 'testdata/report/issues.json');
const t = Texts.parse(readFileSync(textsFile, 'utf8'));

function issues(): Issue[] {
  return JSON.parse(readFileSync(issuesFile, 'utf8')) as Issue[];
}

function issue(n: number): Issue {
  return issues().find((i) => i.number === n)!;
}

function input(o: Partial<ReportInput> = {}): ReportInput {
  return { version: '1.0.0', commit: 'abc1234', generated: new Date(2026, 10, 20, 9, 30), ...o };
}

function cov(core: number): CoverageData {
  return { min: 80, parts: new Map([['core', { percent: core, lines: 100, covered: Math.round(core) }]]) };
}

function mut(n: number): MutantsData {
  return {
    mode: 'full',
    counts: new Map([
      [
        'core',
        new Map([
          ['killed', 10],
          ['survived', n],
        ]),
      ],
    ]),
    missed: Array.from({ length: n }, (_, i) => `packages/audio-core/src/a.cpp:${i}:1: x | y`),
  };
}

/** The status badge of a layer in the page («<h2>title <span class="badge key">…»). */
function badge(html: string, section: string): string | undefined {
  return new RegExp(`<section id="${section}"><h2>[^<]*<span class="badge (\\w+)">`).exec(html)?.[1];
}

const ctestJUnit = `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="Linux" tests="3" failures="1">
  <testcase name="engine_tests" classname="engine_tests" time="1.5" status="run"/>
  <testcase name="player_tests" classname="player_tests" time="0.2" status="fail">
    <failure message="Failed"/>
  </testcase>
  <testcase name="bench_tests" classname="bench_tests" time="0" status="notrun">
    <skipped message="Disabled"/>
  </testcase>
</testsuite>
`;

/** JUnit as Vitest writes it (--reporter=junit): a passing and a failing test. */
const vitestJUnit = `<?xml version="1.0" encoding="UTF-8" ?>
<testsuites name="vitest tests" tests="2" failures="1" errors="0" time="0.5">
    <testsuite name="src/a.test.ts" timestamp="2026-11-20T09:30:00.000Z" hostname="x" tests="2" failures="1" errors="0" skipped="0" time="0.5">
        <testcase classname="src/a.test.ts" name="a &gt; passes" time="0.1">
        </testcase>
        <testcase classname="src/a.test.ts" name="a &gt; fails" time="0.4">
            <failure message="expected 1 to be 2" type="AssertionError">AssertionError: expected 1 to be 2</failure>
        </testcase>
    </testsuite>
</testsuites>
`;

describe('#12/AK1 make report writes the page from the existing results', () => {
  let repo: string;
  let bin: string;

  const runReport = (ghWorks = true, args: string[] = []) => {
    write(bin, 'gh', ghWorks ? `#!/bin/sh\ncat "${issuesFile}"\n` : '#!/bin/sh\necho "not logged in" >&2\nexit 4\n');
    chmodSync(join(bin, 'gh'), 0o755);
    return run('node', [join(repoRoot, 'tools/qa/report-run.ts'), '--root', repo, ...args], repo, {
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ''}`,
    });
  };
  const page = (): string => readFileSync(join(repo, 'local/test-quality/report/index.html'), 'utf8');

  beforeEach(() => {
    // resolved: git reports /private/var/… for /var/… on macOS
    repo = realpathSync(tempDir('wp_report'));
    bin = join(repo, '.bin');
    git(repo, ['init', '-q']);
    write(repo, '.gitignore', '/local/\n/.bin/\n');
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it('AK1: every input ends up on the page', () => {
    write(repo, 'apps/woodshed/package.json', '{ "name": "x", "version": "2.3.4" }\n');
    write(repo, 'tools/coverage-min', '80\n');
    write(
      repo,
      'packages/audio-core/build-cov/lcov.info',
      `SF:${repo}/packages/audio-core/src/b.cpp\nDA:1,1\nDA:2,0\nend_of_record\n`,
    );
    write(repo, 'local/test-quality/junit/core.xml', ctestJUnit);
    write(repo, 'local/test-quality/junit/ts.xml', vitestJUnit);
    write(
      repo,
      'local/mutants/full/results.json',
      JSON.stringify({
        mode: 'full',
        head: '0123456789',
        date: '2026-11-20T03:38:04Z',
        counts: { core: { killed: 3, survived: 1 } },
        mutants: [
          {
            outcome: 'survived',
            file: 'packages/audio-core/src/b.cpp',
            line: 2,
            column: 3,
            mutator: 'cxx_add_to_sub',
            code: 'a + b',
          },
        ],
      }),
    );
    write(repo, 'packages/x/src/a.test.ts', "it('#901/AK1 marked', () => {});\n");
    const r = runReport(true, ['--summary']);
    assert.equal(r.status, 0, r.stderr);
    const html = page();
    assert.ok(html.includes('2.3.4'));
    // JUnit of ctest and of Vitest
    assert.ok(html.includes('player_tests'));
    assert.ok(html.includes('ts: src/a.test.ts a &gt; fails'));
    // coverage of the core, mutants, issues
    assert.ok(html.includes('50,0 %'));
    assert.ok(html.includes('packages/audio-core/src/b.cpp:2:3: cxx_add_to_sub | a + b'));
    assert.ok(html.includes(`#901 ${String(issue(901).title)}`));
    assert.ok(html.includes('packages/x/src/a.test.ts:1'));
    assert.ok(html.includes(`#903 ${String(issue(903).title)}`));
    assert.ok(r.stdout.includes('2.3.4'));
  });

  it('AK1: the page works offline: no script, no external resource', () => {
    const r = runReport();
    assert.equal(r.status, 0, r.stderr);
    const html = page();
    assert.ok(html.startsWith('<!doctype html>'));
    assert.ok(!html.includes('<script'));
    assert.ok(!html.includes('<link'));
    assert.ok(!html.includes('src='));
    assert.ok(!html.includes('url('));
    assert.doesNotMatch(html, /https?:\/\//);
  });

  it('AK1: the page is not checked in (local/ is ignored in the repository)', () => {
    const r = run('git', ['check-ignore', '-q', 'local/test-quality/report/index.html'], repoRoot);
    assert.equal(r.status, 0);
    const makefile = readFileSync(join(repoRoot, 'Makefile'), 'utf8');
    assert.ok(makefile.includes('node tools/qa/report-run.ts'));
    // quoted: the path of the repository may contain a space
    assert.ok(makefile.includes('--output-junit "$(QA_DIR)/junit/core.xml"'));
    assert.ok(makefile.includes('--outputFile.junit="$(QA_DIR)/junit/ts.xml"'));
    assert.ok(makefile.includes('--test-reporter-destination="$(QA_DIR)/junit/tools.xml"'));
  });

  it('AK5: without any data every layer says «no data», exit code 0', () => {
    const r = runReport(false);
    assert.equal(r.status, 0, r.stderr);
    const html = page();
    for (const s of ['hygiene', 'fit', 'req', 'esc']) assert.equal(badge(html, s), 'noData', s);
    assert.ok(html.includes(t.t('req.none')));
    assert.ok(html.includes(t.t('fit.noCoverage')));
    assert.ok(html.includes(t.t('fit.noMutants')));
    assert.ok(html.includes(t.t('hist.first')));
  });

  it('AK5: broken files are «no data», not a crash', () => {
    write(repo, 'local/mutants/full/results.json', '{not json');
    write(repo, 'local/test-quality/junit/ts.xml', 'garbage\n<testsuite');
    write(repo, 'tools/coverage-min', 'eighty\n');
    write(repo, 'packages/audio-core/build-cov/lcov.info', 'SF:/x/a.cpp\nDA:1,1\nend_of_record\n');
    const r = runReport(false, ['--no-gh']);
    assert.equal(r.status, 0, r.stderr);
    const html = page();
    assert.equal(badge(html, 'fit'), 'noData');
    assert.equal(badge(html, 'hygiene'), 'noData');
    assert.ok(html.includes(t.t('fit.noMutants')));
  });
});

describe('#12/AK2 status per layer', () => {
  it('AK2: hygiene from failed and flaky tests', () => {
    assert.equal(hygieneStatus([new JUnitSource('core')]), 'noData');
    assert.equal(hygieneStatus([new JUnitSource('core', { cases: [testCase('a')] }), new JUnitSource('ts')]), 'ok');
    assert.equal(hygieneStatus([new JUnitSource('core', { cases: [testCase('a', { flaky: true })] })]), 'hint');
    assert.equal(
      hygieneStatus([
        new JUnitSource('core', { cases: [testCase('a', { flaky: true }), testCase('b', { failed: true })] }),
      ]),
      'fail',
    );
  });

  it('AK2: JUnit of ctest: failed, skipped, time', () => {
    const cases = parseJUnit(ctestJUnit);
    assert.deepEqual(
      cases.map((c) => c.name),
      ['engine_tests', 'player_tests', 'bench_tests'],
    );
    assert.deepEqual(
      cases.map((c) => c.failed),
      [false, true, false],
    );
    assert.deepEqual(
      cases.map((c) => c.skipped),
      [false, false, true],
    );
    assert.equal(cases[0]!.seconds, 1.5);
  });

  it('AK2: JUnit of Vitest and node --test: name with the file, failed', () => {
    const cases = parseJUnit(vitestJUnit);
    assert.deepEqual(
      cases.map((c) => c.name),
      ['src/a.test.ts a > passes', 'src/a.test.ts a > fails'],
    );
    assert.deepEqual(
      cases.map((c) => c.failed),
      [false, true],
    );
    // node --test --test-reporter=junit: flaky after a rerun, skipped with <skipped/>
    const node = parseJUnit(
      '<testsuites><testcase name="x" time="0.2" classname="test"><rerunFailure/></testcase>' +
        '<testcase name="y" time="0" classname="test"><skipped type="skipped" message="no"/></testcase></testsuites>',
    );
    assert.deepEqual(
      node.map((c) => [c.name, c.flaky, c.skipped]),
      [
        ['test x', true, false],
        ['test y', false, true],
      ],
    );
  });

  it('AK2: adequacy from the coverage of the core and not detected mutants', () => {
    assert.equal(adequacyStatus(null, mut(0)), 'noData');
    assert.equal(adequacyStatus(cov(85), mut(0)), 'ok');
    assert.equal(adequacyStatus(cov(85), mut(2)), 'hint');
    assert.equal(adequacyStatus(cov(85), null), 'hint');
    assert.equal(adequacyStatus(cov(79.9), mut(0)), 'fail');
    assert.equal(adequacyStatus(cov(70), null), 'fail');
    // the core without data is no data, not a failure (#12/AK5)
    assert.equal(adequacyStatus({ min: 80, parts: new Map([['core', null]]) }, mut(0)), 'noData');
  });

  it('AK2: results of a mutation run', () => {
    const m = parseMutants(
      JSON.stringify({
        mode: 'diff',
        base: 'origin/main',
        counts: { core: { killed: 3, survived: 1 }, dart: { killed: 1, survived: 2, excluded: 1 } },
        mutants: [
          { outcome: 'killed', file: 'a', line: 1 },
          { outcome: 'survived', file: 'lib/x.dart', line: 7, column: 2, mutator: 'dart_lt_to_le', code: 'a < b' },
        ],
      }),
    )!;
    assert.equal(survived(m), 3);
    assert.equal(m.base, 'origin/main');
    assert.deepEqual(m.missed, ['lib/x.dart:7:2: dart_lt_to_le | a < b']);
    assert.equal(parseMutants('[]'), null);
  });

  it('AK2: requirements: kinds per criterion and status', () => {
    const marks: Marks = new Map([[criterion(901, 1), ['packages/x/src/a.test.ts:3']]]);
    const rows = requirements(issues(), marks);
    // #902 is not planned, #903 and #904 have no checklist
    assert.deepEqual(
      rows.map((r) => r.number),
      [901, 905, 906],
    );
    assert.deepEqual(
      rows[0]!.items.map((i) => i.kind),
      ['test', 'checked', 'manual', 'none', 'manual'],
    );
    assert.equal(traceabilityStatus(rows), 'hint');
    assert.equal(traceabilityStatus(null), 'noData');
    assert.equal(traceabilityStatus(rows.filter((r) => count(r, 'none') === 0)), 'ok');
  });

  it('AK2: outcome: escaped bugs name the test that should have caught them', () => {
    const esc = escapes(issues(), t.t('esc.whichHeading'), t.t('esc.regressionHeading'));
    // #906 has the label bug but no found:* label
    assert.deepEqual(
      esc.map((e) => e.number),
      [903, 904],
    );
    assert.equal(esc[0]!.found, 'usage');
    assert.notEqual(esc[0]!.which, null);
    assert.ok(esc[0]!.regression!.startsWith('`test/load_test.dart`'));
    // only the hints of the template: no answer
    assert.equal(esc[1]!.which, null);
    assert.equal(esc[1]!.regression, null);
    assert.equal(outcomeStatus(esc), 'hint');
    assert.equal(outcomeStatus(esc.slice(0, 1)), 'ok');
    assert.equal(outcomeStatus([]), 'noData');
    assert.equal(outcomeStatus(null), 'noData');
  });

  it('AK2: the page shows each layer with its status, no overall grade', () => {
    const html = renderPage(
      new Report(
        input({
          junit: [new JUnitSource('core', { cases: [testCase('a', { failed: true })] })],
          coverage: cov(85),
          mutantsFull: mut(0),
          issues: issues(),
        }),
        t,
      ),
      t,
    );
    assert.equal(badge(html, 'hygiene'), 'fail');
    assert.equal(badge(html, 'fit'), 'ok');
    assert.equal(badge(html, 'req'), 'hint');
    assert.equal(badge(html, 'esc'), 'hint');
    assert.equal([...html.matchAll(/class="badge/g)].length, 4);
    for (const key of ['hygiene.rule', 'req.rule', 'esc.rule']) assert.ok(html.includes(t.t(key)), key);
  });
});

describe('#12/AK3 marks of the tests and check comments', () => {
  const marks = (path: string, source: string): Set<string> =>
    new Set(
      [...scanMarks(path, source)].map(([k, v]) => {
        const [i, a] = k.split('/');
        return `#${i}/AK${a}@${v.join(',')}`;
      }),
    );

  it('AK3: in the test name and in a comment, leading zeros do not matter', () => {
    assert.deepEqual(
      marks('packages/x/src/a.test.ts', "// #0907/AK2 and #907/AK03\nit('#908/AK1: works', () => {});\n"),
      new Set([
        '#907/AK2@packages/x/src/a.test.ts:1',
        '#907/AK3@packages/x/src/a.test.ts:1',
        '#908/AK1@packages/x/src/a.test.ts:2',
      ]),
    );
    assert.deepEqual(
      marks('packages/audio-core/tests/x_tests.cpp', '  // #909/AK4: limit\n'),
      new Set(['#909/AK4@packages/audio-core/tests/x_tests.cpp:1']),
    );
    // no mark: other issue syntax, inside a word, anchor
    assert.deepEqual(marks('packages/x/src/b.test.ts', '// FEA-9/AK1 a#9/AK1 &#9/AK1\n'), new Set());
  });

  it('AK3: AKn in a test inside a describe that names exactly one issue', () => {
    const src = `describe('Loop (#910)', () => {
  it('AK2 drag', () => {});
  test(
    'AK3 and AK4',
    async () => {},
  );
  describe('inner', () => {
    it('AK5 nested', () => {});
  });
});
describe('#911/AK1 whole group', () => {
  it('inherits the criterion of the group', () => {});
});
describe('two issues #912 #913', () => {
  it('AK1 does not count', () => {});
});
it('AK6 outside of a group does not count', () => {});
`;
    assert.deepEqual(
      marks('packages/x/src/c.test.ts', src),
      new Set([
        '#910/AK2@packages/x/src/c.test.ts:2',
        '#910/AK3@packages/x/src/c.test.ts:3',
        '#910/AK4@packages/x/src/c.test.ts:3',
        '#910/AK5@packages/x/src/c.test.ts:8',
        '#911/AK1@packages/x/src/c.test.ts:11',
      ]),
    );
  });

  it('AK3: which files are test files', () => {
    for (const f of [
      'packages/storage/src/library.test.ts',
      'apps/woodshed/src/ui/player.test.ts',
      'apps/woodshed/e2e/player.spec.ts',
      'tools/qa/report.test.ts',
      'packages/audio-core/tests/engine_tests.cpp',
      'packages/tauri-audio/tests/cli.rs',
    ]) {
      assert.ok(isTestFile(f), f);
    }
    for (const f of [
      'app/test/a_test.dart',
      'apps/woodshed/src/main.ts',
      'tools/qa/report.ts',
      'packages/audio-core/third_party/x/tests/a.cpp',
      'node_modules/x/a.test.ts',
    ]) {
      assert.ok(!isTestFile(f), f);
    }
  });

  it('AK3: the order of the checklist is the criterion number', () => {
    const row = requirements([issue(901)], new Map([[criterion(901, 4), ['x:1']]]))[0]!;
    assert.equal(row.items[3]!.kind, 'test');
    assert.ok(row.items[3]!.text.startsWith('AK4:'));
    assert.equal(row.items[0]!.kind, 'none');
  });

  it('AK3: check comments after CLAUDE.md count as «checked»', () => {
    const comments = (n: number): Issue[] => issue(n).comments as Issue[];
    // AK2 «erfüllt»; AK5 ✅ first, «nicht erfüllt» later: the last statement counts;
    // AK3 only by the user (manual), AK4 «offen» and a comment that is no check
    assert.deepEqual(checkedCriteria(comments(901), 5), new Map([[2, '2026-11-01']]));
    // «Alle 2 Kriterien sind erfüllt»
    assert.deepEqual(
      checkedCriteria(comments(905), 2),
      new Map([
        [1, '2026-11-05'],
        [2, '2026-11-05'],
      ]),
    );
    // «AKn erfüllt in <commit>» starts a check, «AK1, AK2 ok», «teilweise» is not
    assert.deepEqual([...checkedCriteria(comments(906), 3).keys()], [1, 2]);
  });
});

describe('#12/AK4 history', () => {
  let dir: string;
  beforeEach(() => {
    dir = tempDir('wp_hist');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('AK4: compares with the previous version, not with itself', () => {
    assert.equal(recordHistory(dir, '1.0.0', { coverage_core: 80.0 }), null);
    // the same version again: still no previous one
    assert.equal(recordHistory(dir, '1.0.0', { coverage_core: 81.0 }), null);
    const prev = recordHistory(dir, '1.1.0', { coverage_core: 82.5 })!;
    assert.equal(prev.version, '1.0.0');
    assert.equal(prev.metrics.coverage_core, 81.0);
    // the newest other version is the previous one
    recordHistory(dir, '1.2.0', { coverage_core: 83.0 });
    const later = new Date(Date.now() + 5000);
    utimesSync(join(dir, '1.2.0.json'), later, later);
    assert.equal(recordHistory(dir, '1.1.0', {})!.version, '1.2.0');
  });

  it('AK4: change with direction (higher or lower is better)', () => {
    assert.equal(delta(t, 'coverage_core', 82.5, 80.0), '+2,5 ▲');
    assert.equal(delta(t, 'coverage_core', 79.0, 80.0), '−1,0 ▼');
    assert.equal(delta(t, 'survived', 3, 5), '−2 ▲');
    assert.equal(delta(t, 'flaky', 1, 0), '+1 ▼');
    assert.equal(delta(t, 'survived', 3, 3), t.t('hist.same'));
    assert.equal(delta(t, 'survived', null, 3), '–');
  });

  it('AK4: the page shows the previous version and every metric', () => {
    const report = new Report(
      input({
        coverage: cov(85),
        mutantsFull: mut(4),
        previous: { version: '0.9.0', metrics: { coverage_core: 80.0, survived: 6 } },
      }),
      t,
    );
    assert.deepEqual(Object.keys(report.metrics), metricKeys);
    assert.equal(report.metrics.survived, 4);
    const html = renderPage(report, t);
    assert.ok(html.includes(t.t('hist.rule', { version: '0.9.0' })));
    assert.ok(html.includes('+5,0 ▲'));
    assert.ok(html.includes('−2 ▲'));
    for (const k of metricKeys) assert.ok(html.includes(t.t(`hist.m.${k}`)), k);
  });
});

describe('#12/AK5 missing data', () => {
  it('AK5: an empty input renders «no data» everywhere', () => {
    const report = new Report(input(), t);
    assert.equal(report.hygiene, 'noData');
    assert.equal(report.adequacy, 'noData');
    assert.equal(report.traceability, 'noData');
    assert.equal(report.outcome, 'noData');
    assert.ok(Object.values(report.metrics).every((v) => v === null));
    const html = renderPage(report, t);
    assert.ok(html.includes(t.t('status.noData')));
    assert.ok(renderSummary(report, t, 'x').includes(t.t('status.noData')));
  });

  it('AK5: every text key used by the page exists in the table', () => {
    const source = readFileSync(besides(import.meta.url, 'report.ts'), 'utf8');
    const keys = new Set([...source.matchAll(/\bt\.t\(\s*'([\w.]+)'/g)].map((m) => m[1]!));
    assert.ok(keys.size > 0);
    for (const k of keys) assert.ok(t.has(k), k);
    for (const s of statuses) assert.ok(t.has(`status.${s}`), s);
    for (const k of kinds) assert.ok(t.has(`req.kind.${k}`), k);
    for (const o of mutantOutcomes) assert.ok(t.has(`fit.outcome.${o}`), o);
    for (const k of metricKeys) assert.ok(t.has(`hist.m.${k}`), k);
  });

  it('AK5: the tool has its own tests in make test-tools', () => {
    const makefile = readFileSync(join(repoRoot, 'Makefile'), 'utf8');
    assert.ok(makefile.includes("TOOL_TESTS_TS = 'tools/qa/**/*.test.ts'"));
    assert.ok(existsSync(besides(import.meta.url, 'report.test.ts')));
  });
});
