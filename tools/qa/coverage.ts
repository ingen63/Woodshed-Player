// Line coverage of the C++ core and of the changed lines (#8), ported from app/tool/coverage.dart (#189).
//
// Pure functions behind tools/qa/coverage-check.ts and tools/qa/coverage-diff.ts, tested in
// tools/qa/coverage.test.ts. Only Node.js built-ins, so the tools run with plain `node <file>` from any
// directory (the pre-push hook and its tests rely on that).
//
// Parts (rules in docs/TESTS.md, section «Abdeckung»):
// - C++ core: everything under packages/audio-core/src and packages/audio-core/include that the instrumented
//   build compiles (llvm-cov). It must reach the minimum from tools/coverage-min.
// - Other: every other file in the data; not counted.
// Since #189 the frozen Flutter app is no longer measured, so its Dart parts are gone.
import { existsSync, readFileSync } from 'node:fs';

/** Executable lines of one file: line number -> hits. */
export type LineHits = Map<number, number>;

/** Raised for a malformed lcov line or minimum (exit code 2 in the tools). */
export class FormatError extends Error {}

/** Raised for a missing coverage file (exit code 2 in the tools). */
export class MissingFileError extends Error {
  readonly path: string;
  constructor(message: string, path: string) {
    super(message);
    this.path = path;
  }
}

/** Reads an lcov file. Absolute paths below [root] lose the root, so they become repository paths. */
export function parseLcov(text: string, root = ''): Map<string, LineHits> {
  const files = new Map<string, LineHits>();
  let current: LineHits | null = null;
  const rootSlash = root === '' || root.endsWith('/') ? root : `${root}/`;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('SF:')) {
      let path = line.substring(3);
      if (rootSlash !== '' && path.startsWith(rootSlash)) path = path.substring(rootSlash.length);
      current = files.get(path) ?? new Map<number, number>();
      files.set(path, current);
    } else if (line.startsWith('DA:') && current !== null) {
      const fields = line.substring(3).split(',');
      const n = Number.parseInt(fields[0] ?? '', 10);
      const field = fields[1] ?? '';
      // llvm-cov may print counters beyond 64 bits for merged profiles; such a line ran.
      if (!/^\d+$/.test(field) || Number.isNaN(n)) throw new FormatError(`bad lcov line: ${line}`);
      const parsed = Number(field);
      const hits = Number.isSafeInteger(parsed) ? parsed : 2 ** 62;
      const before = current.get(n);
      current.set(n, before === undefined || hits > before ? hits : before);
    } else if (line === 'end_of_record') {
      current = null;
    }
  }
  return files;
}

export type Part = 'core' | 'other';

export const partLabel: Record<Part, string> = {
  core: 'C++ core (packages/audio-core/)',
  other: 'Other',
};

/** Whether the part must reach the minimum from tools/coverage-min. */
export const partThreshold: Record<Part, boolean> = { core: true, other: false };

/** Part of a file given its repository path. */
export function classify(path: string): Part {
  if (path.startsWith('packages/audio-core/src/') || path.startsWith('packages/audio-core/include/')) return 'core';
  return 'other';
}

export interface PartResult {
  part: Part;
  lines: number;
  covered: number;
  files: string[];
}

export function percent(r: PartResult): number {
  return r.lines === 0 ? 100 : (100 * r.covered) / r.lines;
}

export interface CoverageResult {
  min: number;
  results: Map<Part, PartResult>;
}

export function formatPercent(p: number): string {
  return `${p.toFixed(1)} %`;
}

/** Reasons why the check fails; empty if every part with threshold reaches the minimum. */
export function failures(e: CoverageResult): string[] {
  const out: string[] = [];
  for (const r of e.results.values()) {
    if (!partThreshold[r.part]) continue;
    if (r.lines === 0) {
      out.push(`${partLabel[r.part]}: no coverage data`);
      continue;
    }
    if (percent(r) < e.min)
      out.push(`${partLabel[r.part]}: ${formatPercent(percent(r))} is below ${formatPercent(e.min)}`);
  }
  return out;
}

/** Coverage per part of the merged lcov data (repository paths). */
export function evaluate(min: number, coverage: Map<string, LineHits>): CoverageResult {
  const results = new Map<Part, PartResult>();
  for (const part of ['core', 'other'] as const) results.set(part, { part, lines: 0, covered: 0, files: [] });
  for (const [file, hits] of coverage) {
    const r = results.get(classify(file)) as PartResult;
    r.files.push(file);
    r.lines += hits.size;
    r.covered += [...hits.values()].filter((h) => h > 0).length;
  }
  for (const r of results.values()) r.files.sort();
  return { min, results };
}

/** Report of [evaluate] for the terminal. */
export function report(e: CoverageResult): string {
  const lines = [`Line coverage per part (minimum ${formatPercent(e.min)} from tools/coverage-min)`];
  const r = e.results.get('core') as PartResult;
  const rule = percent(r) >= e.min && r.lines > 0 ? 'ok' : 'BELOW MINIMUM';
  lines.push(
    `  ${partLabel.core.padEnd(24)} ${formatPercent(percent(r)).padStart(8)}  (${r.covered} of ${r.lines} lines)  ${rule}`,
  );
  const f = failures(e);
  if (f.length === 0) {
    lines.push('Every part reaches the minimum.');
  } else {
    lines.push('Coverage check failed:');
    for (const x of f) lines.push(`  - ${x}`);
  }
  return `${lines.join('\n')}\n`;
}

/** Reads the minimum (a number of percent) from the text of tools/coverage-min. */
export function parseMinimum(text: string): number {
  const t = text.trim();
  const value = /^\d+(\.\d+)?$/.test(t) ? Number(t) : Number.NaN;
  if (Number.isNaN(value) || value < 0 || value > 100) {
    throw new FormatError(`tools/coverage-min must hold a percentage: ${text}`);
  }
  return value;
}

/** Source files whose changed lines coverage-diff looks at. */
export const measuredSource = /\.(c|cc|cpp|h|hpp|mm)$/;

/** Changed or added lines per file from `git diff -U0` output. */
export function changedLines(diff: string): Map<string, Set<number>> {
  const files = new Map<string, Set<number>>();
  let current: string | null = null;
  const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      current = line === '+++ /dev/null' ? null : line.substring(6);
    } else if (current !== null) {
      const m = hunk.exec(line);
      if (m === null) continue;
      const start = Number(m[1]);
      const count = m[2] === undefined ? 1 : Number(m[2]);
      const set = files.get(current) ?? new Set<number>();
      files.set(current, set);
      for (let i = start; i < start + count; i++) set.add(i);
    }
  }
  for (const [f, s] of files) if (s.size === 0) files.delete(f);
  return files;
}

/** «3, 5–7» for {3, 5, 6, 7}. */
export function lineRanges(lines: Iterable<number>): string {
  const sorted = [...lines].sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (const n of sorted) {
    const last = out[out.length - 1];
    if (last !== undefined && n === last[1] + 1) last[1] = n;
    else out.push([n, n]);
  }
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ');
}

/** Markdown report of the coverage of the changed executable lines. A hint, never a gate. */
export function diffReport(changed: Map<string, Set<number>>, coverage: Map<string, LineHits>, base: string): string {
  const b = [`### Coverage of the changed code (base ${base})`, ''];
  if (changed.size === 0) return `${[...b, 'No changed source files.'].join('\n')}\n`;
  let total = 0;
  let covered = 0;
  const missing = new Map<string, number[]>();
  for (const file of [...changed.keys()].sort()) {
    const hits = coverage.get(file) ?? new Map<number, number>();
    for (const n of changed.get(file) ?? []) {
      const h = hits.get(n);
      if (h === undefined) continue; // not executable or not measured
      total++;
      if (h > 0) covered++;
      else missing.set(file, [...(missing.get(file) ?? []), n]);
    }
  }
  if (total === 0) {
    b.push('No changed executable lines (only comments, declarations, tests or files outside the measurement).');
    return `${b.join('\n')}\n`;
  }
  b.push(
    `**${formatPercent((100 * covered) / total)}** of the changed executable lines are run by tests ` +
      `(${covered} of ${total}). This is a hint, not a gate; the minimum applies per part.\n`,
  );
  if (missing.size === 0) {
    b.push('Every changed executable line is covered.');
  } else {
    b.push('Lines not covered:\n');
    for (const [f, lines] of missing) b.push(`- \`${f}\`: ${lineRanges(lines)}`);
  }
  return `${b.join('\n')}\n`;
}

/** Merges lcov data of several files (highest hit count per line). */
export function merge(parts: Iterable<Map<string, LineHits>>): Map<string, LineHits> {
  const out = new Map<string, LineHits>();
  for (const part of parts) {
    for (const [file, hits] of part) {
      const target = out.get(file) ?? new Map<number, number>();
      out.set(file, target);
      for (const [n, h] of hits) {
        const before = target.get(n);
        target.set(n, before === undefined || h > before ? h : before);
      }
    }
  }
  return out;
}

/** Coverage file of `make coverage-run`, relative to the repository root. */
export const coreLcov = 'packages/audio-core/build-cov/lcov.info';

/** Reads the coverage file below [root]; throws [MissingFileError] if it is missing. */
export function readCoverage(root: string): Map<string, LineHits> {
  const path = `${root}/${coreLcov}`;
  if (!existsSync(path)) throw new MissingFileError('coverage file missing, run make coverage', path);
  return parseLcov(readFileSync(path, 'utf8'), root);
}
