// make report (#12): reads the existing results and writes local/test-quality/report/index.html. Ported from
// app/tool/report/report_run.dart (#189); the JSON of flutter test and the slow Dart tests (#128) are gone.
//
// Usage: node tools/qa/report-run.ts [--root <dir>] [--out <dir>] [--base <commit>] [--texts <file>] [--no-gh] [--summary]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changedLines, parseMinimum, readCoverage } from './coverage.ts';
import {
  diffCoverage,
  JUnitSource,
  parseJUnit,
  parseMutants,
  recordHistory,
  renderPage,
  renderSummary,
  Report,
  readCoverageData,
  testMarks,
  Texts,
  type CoverageData,
  type DiffCoverage,
  type Issue,
  type MutantsData,
} from './report.ts';

function runText(exe: string, args: string[], dir: string): string | null {
  const r = spawnSync(exe, args, { cwd: dir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

function usage(): never {
  process.stderr.write(
    'usage: node tools/qa/report-run.ts [--root <dir>] [--out <dir>] [--base <commit>] [--texts <file>] [--no-gh] [--summary]\n',
  );
  process.exit(2);
}

/** Sources that always appear (without file as «no data»): ctest, Vitest and node --test. */
export const junitSources = ['core', 'ts', 'tools'];

/** Reads the JUnit files of local/test-quality/junit; the [junitSources] always appear. */
export function readJUnit(root: string): JUnitSource[] {
  const dir = join(root, 'local/test-quality/junit');
  const names = new Set(junitSources);
  if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.endsWith('.xml')) names.add(f.slice(0, -4));
  return [...names].map((n) => {
    const f = join(dir, `${n}.xml`);
    if (!existsSync(f)) return new JUnitSource(n);
    try {
      const cases = parseJUnit(readFileSync(f, 'utf8'));
      // an aborted run without a single test case is no data
      if (cases.length === 0) return new JUnitSource(n);
      return new JUnitSource(n, { cases, when: statSync(f).mtime });
    } catch (err) {
      return new JUnitSource(n, { error: (err as Error).message });
    }
  });
}

function mutants(root: string, mode: string): MutantsData | null {
  const f = join(root, `local/mutants/${mode}/results.json`);
  return existsSync(f) ? parseMutants(readFileSync(f, 'utf8')) : null;
}

function diff(root: string, base: string): DiffCoverage | null {
  const failed = { base, total: 0, covered: 0, ok: false };
  if (runText('git', ['rev-parse', '--verify', '--quiet', `${base}^{commit}`], root) === null) return failed;
  const changed = new Map<string, Set<number>>();
  for (const spec of [`${base}...HEAD`, base]) {
    const d = runText('git', ['diff', '-U0', '--no-color', '--no-ext-diff', spec], root);
    if (d === null) return failed;
    for (const [f, l] of changedLines(d)) {
      if (!changed.has(f)) changed.set(f, new Set());
      for (const n of l) changed.get(f)!.add(n);
    }
  }
  try {
    return diffCoverage(changed, readCoverage(root), base);
  } catch {
    return null;
  }
}

function issues(root: string): Issue[] | null {
  const out = runText(
    'gh',
    [
      'issue',
      'list',
      '--state',
      'all',
      '--limit',
      '2000',
      '--json',
      'number,title,state,stateReason,labels,body,comments',
    ],
    root,
  );
  if (out === null) return null;
  try {
    const d = JSON.parse(out) as unknown;
    return Array.isArray(d) ? (d as Issue[]) : null;
  } catch {
    return null;
  }
}

/** The version of the app (apps/woodshed/package.json), «?» without it. */
function version(root: string): string {
  try {
    const v = (JSON.parse(readFileSync(join(root, 'apps/woodshed/package.json'), 'utf8')) as { version?: unknown })
      .version;
    return typeof v === 'string' ? v : '?';
  } catch {
    return '?';
  }
}

function main(args: string[]): void {
  let root: string | undefined;
  let out: string | undefined;
  let base: string | undefined;
  let texts: string | undefined;
  let gh = true;
  let summary = false;
  for (let i = 0; i < args.length; i++) {
    const next = (): string => (i + 1 < args.length ? args[++i]! : usage());
    switch (args[i]) {
      case '--root':
        root = next();
        break;
      case '--out':
        out = next();
        break;
      case '--base':
        base = next();
        break;
      case '--texts':
        texts = next();
        break;
      case '--no-gh':
        gh = false;
        break;
      case '--summary':
        summary = true;
        break;
      default:
        usage();
    }
  }
  const top = runText('git', ['rev-parse', '--show-toplevel'], root ?? process.cwd())?.trim();
  const repo = resolve(top || root || process.cwd());
  const outDir = out === undefined ? join(repo, 'local/test-quality/report') : isAbsolute(out) ? out : resolve(out);
  mkdirSync(outDir, { recursive: true });
  const textFile = texts ?? fileURLToPath(new URL('report-texts.de.json', import.meta.url));
  const t = Texts.parse(readFileSync(textFile, 'utf8'));

  let coverage: CoverageData | null = null;
  const minFile = join(repo, 'tools/coverage-min');
  try {
    if (existsSync(minFile)) coverage = readCoverageData(repo, parseMinimum(readFileSync(minFile, 'utf8')));
  } catch (err) {
    process.stderr.write(`report: ${(err as Error).message}\n`);
  }
  const diffBase = base ?? process.env.DIFF_BASE ?? 'origin/main';
  const files = (runText('git', ['ls-files', '--cached', '--others', '--exclude-standard'], repo) ?? '')
    .split('\n')
    .filter((l) => l !== '');
  const report = new Report(
    {
      version: version(repo),
      commit: runText('git', ['rev-parse', '--short', 'HEAD'], repo)?.trim() ?? '?',
      generated: new Date(),
      junit: readJUnit(repo),
      coverage,
      diff: coverage === null ? null : diff(repo, diffBase),
      mutantsFull: mutants(repo, 'full'),
      mutantsDiff: mutants(repo, 'diff'),
      issues: gh ? issues(repo) : null,
      marks: testMarks(repo, files),
    },
    t,
  );
  report.input.previous = recordHistory(join(repo, 'local/test-quality/history'), report.input.version, report.metrics);
  const page = join(outDir, 'index.html');
  writeFileSync(page, renderPage(report, t));
  process.stderr.write(`report: ${page}\n`);
  if (summary) process.stdout.write(renderSummary(report, t, page));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
