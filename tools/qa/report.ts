// Overview page «Testqualität» (#12): pure functions behind tools/qa/report-run.ts, tested in
// tools/qa/report.test.ts. Ported from app/tool/report/report.dart (#189); node standard library only.
//
// Four layers, each with its own status by a rule stated on the page, no overall grade (rules in
// docs/TESTS.md, section «Übersichtsseite Testqualität (#12)»):
// 1 Hygiene: failed and flaky tests from JUnit (ctest, Vitest, node --test).
// 2 Adequacy: line coverage of the core (tools/qa/coverage.ts) and not detected mutants (local/mutants/).
// 3 Traceability: per acceptance criterion «with test», «checked», «manual only» or «without».
// 4 Outcome: bug issues with a found:* label name the test that should have caught them and the
//   regression test.
// Missing data is a status of its own («no data»), never an error. The page texts live in
// tools/qa/report-texts.de.json, so this code stays English (#45/AK5).
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  coreLcov,
  evaluate,
  measuredSource,
  parseLcov,
  partLabel as englishPartLabel,
  partThreshold,
  percent,
  type LineHits,
  type Part,
} from './coverage.ts';

// ---------------------------------------------------------------- texts and status

/** Text table of the page: key -> text with `{name}` placeholders. */
export class Texts {
  private readonly map: Record<string, unknown>;

  constructor(map: Record<string, unknown>) {
    this.map = map;
  }

  static parse(json: string): Texts {
    return new Texts(JSON.parse(json) as Record<string, unknown>);
  }

  /** The text of [key] with [args] filled in; an unknown key is shown as itself. */
  t(key: string, args: Record<string, unknown> = {}): string {
    const v = this.map[key];
    let s = typeof v === 'string' ? v : key;
    for (const [k, a] of Object.entries(args)) s = s.replaceAll(`{${k}}`, String(a));
    return s;
  }

  has(key: string): boolean {
    return typeof this.map[key] === 'string';
  }

  /** A number with [digits] decimals and the decimal separator of the table. */
  number(v: number, digits = 1): string {
    return v.toFixed(digits).replace('.', this.t('decimal'));
  }

  percent(v: number): string {
    return `${this.number(v)} %`;
  }
}

export type Status = 'ok' | 'hint' | 'fail' | 'noData';
export const statuses: Status[] = ['ok', 'hint', 'fail', 'noData'];

// ---------------------------------------------------------------- layer 1: hygiene (JUnit)

export interface TestCase {
  name: string;
  seconds: number;
  failed: boolean;
  flaky: boolean;
  skipped: boolean;
}

export function testCase(name: string, o: Partial<Omit<TestCase, 'name'>> = {}): TestCase {
  return {
    name,
    seconds: o.seconds ?? 0,
    failed: o.failed ?? false,
    flaky: o.flaky ?? false,
    skipped: o.skipped ?? false,
  };
}

function unescapeXml(s: string): string {
  return s
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');
}

function attributes(s: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of s.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) out.set(m[1]!, unescapeXml(m[2]!));
  return out;
}

/**
 * The test cases of one JUnit file (ctest --output-junit, Vitest and node --test with their JUnit reporter).
 * Tolerant: only `<testcase>` elements with their attributes and child elements are read.
 */
export function parseJUnit(xml: string): TestCase[] {
  const out: TestCase[] = [];
  for (const m of xml.matchAll(/<testcase\b((?:[^>"]|"[^"]*")*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const attrs = attributes(m[1]!);
    const body = m[2] ?? '';
    const cls = attrs.get('classname') ?? '';
    const name = attrs.get('name') ?? '';
    const status = attrs.get('status') ?? '';
    const time = Number.parseFloat(attrs.get('time') ?? '');
    out.push({
      name: cls === '' || cls === name ? name : `${cls} ${name}`,
      seconds: Number.isFinite(time) ? time : 0,
      failed: /<(failure|error)\b/.test(body) || status === 'fail',
      flaky: /<(flakyFailure|flakyError|rerunFailure|rerunError)\b/.test(body),
      skipped: /<skipped\b/.test(body) || status === 'notrun' || status === 'disabled',
    });
  }
  return out;
}

/** The JUnit results of one source (ctest, Vitest, node --test); cases null: no data. */
export class JUnitSource {
  readonly name: string;
  readonly cases: TestCase[] | null;
  readonly when: Date | null;
  readonly error: string | null;

  constructor(name: string, o: { cases?: TestCase[]; when?: Date; error?: string } = {}) {
    this.name = name;
    this.cases = o.cases ?? null;
    this.when = o.when ?? null;
    this.error = o.error ?? null;
  }

  get failed(): TestCase[] {
    return (this.cases ?? []).filter((c) => c.failed);
  }

  get flaky(): TestCase[] {
    return (this.cases ?? []).filter((c) => c.flaky);
  }

  get skipped(): number {
    return (this.cases ?? []).filter((c) => c.skipped).length;
  }
}

export function hygieneStatus(sources: JUnitSource[]): Status {
  const withData = sources.filter((s) => s.cases !== null);
  if (withData.length === 0) return 'noData';
  if (withData.some((s) => s.failed.length > 0)) return 'fail';
  if (withData.some((s) => s.flaky.length > 0)) return 'hint';
  return 'ok';
}

// ---------------------------------------------------------------- layer 2: adequacy

export interface PartCoverage {
  percent: number;
  lines: number;
  covered: number;
}

/** Coverage per part; a part is null when its lcov file is missing. */
export interface CoverageData {
  min: number;
  parts: Map<Part, PartCoverage | null>;
  when?: Date | null;
}

/** Parts shown on the page (the others are listed by coverage-check). */
export const shownParts: Part[] = ['core'];

/** Label of a part from the text table (`part.<name>`), else the English label of coverage.ts. */
export function partLabel(t: Texts, p: Part): string {
  return t.has(`part.${p}`) ? t.t(`part.${p}`) : englishPartLabel[p];
}

/** Coverage from the file of `make coverage-run` below [root]; null if it does not exist. */
export function readCoverageData(root: string, min: number): CoverageData | null {
  const core = join(root, coreLcov);
  if (!existsSync(core)) return null;
  const result = evaluate(min, parseLcov(readFileSync(core, 'utf8'), root));
  const parts = new Map<Part, PartCoverage | null>();
  for (const p of shownParts) {
    const r = result.results.get(p)!;
    parts.set(p, { percent: percent(r), lines: r.lines, covered: r.covered });
  }
  return { min, parts, when: statSync(core).mtime };
}

/** Result of a mutation run (local/mutants/full|diff/results.json of tools/qa/mutants-run.ts). */
export interface MutantsData {
  mode: string;
  base?: string | null;
  head?: string | null;
  date?: Date | null;
  /** part -> outcome -> number */
  counts: Map<string, Map<string, number>>;
  /** «file:line:column: mutator | code» of every not detected mutant. */
  missed: string[];
}

export function survived(m: MutantsData): number {
  let n = 0;
  for (const c of m.counts.values()) n += c.get('survived') ?? 0;
  return n;
}

export const mutantOutcomes = ['killed', 'timeout', 'survived', 'excluded', 'unviable'];

/** Parses results.json; null if it is not valid. */
export function parseMutants(json: string): MutantsData | null {
  try {
    const d = JSON.parse(json) as unknown;
    if (typeof d !== 'object' || d === null || Array.isArray(d)) return null;
    const o = d as Record<string, unknown>;
    const counts = new Map<string, Map<string, number>>();
    for (const [part, c] of Object.entries((o.counts ?? {}) as Record<string, Record<string, unknown>>)) {
      const m = new Map<string, number>();
      for (const [k, v] of Object.entries(c)) {
        if (typeof v !== 'number') return null;
        m.set(k, Math.trunc(v));
      }
      counts.set(part, m);
    }
    const missed: string[] = [];
    for (const x of (o.mutants ?? []) as Record<string, unknown>[]) {
      if (x.outcome !== 'survived') continue;
      missed.push(`${String(x.file)}:${String(x.line)}:${String(x.column)}: ${String(x.mutator)} | ${String(x.code)}`);
    }
    const date = typeof o.date === 'string' ? new Date(o.date) : null;
    return {
      mode: String(o.mode ?? ''),
      base: typeof o.base === 'string' ? o.base : null,
      head: typeof o.head === 'string' ? o.head : null,
      date: date && !Number.isNaN(date.getTime()) ? date : null,
      counts,
      missed,
    };
  } catch {
    return null;
  }
}

/** Coverage of the changed lines against [base] (like tools/qa/coverage-diff.ts); ok false: base unknown. */
export interface DiffCoverage {
  base: string;
  total: number;
  covered: number;
  ok: boolean;
}

export function diffCoverage(
  changed: Map<string, Set<number>>,
  coverage: Map<string, LineHits>,
  base: string,
): DiffCoverage {
  let total = 0;
  let covered = 0;
  for (const [file, lines] of changed) {
    if (!measuredSource.test(file)) continue;
    const hits = coverage.get(file) ?? new Map<number, number>();
    for (const n of lines) {
      const h = hits.get(n);
      if (h === undefined) continue;
      total++;
      if (h > 0) covered++;
    }
  }
  return { base, total, covered, ok: true };
}

export function adequacyStatus(cov: CoverageData | null, mutants: MutantsData | null): Status {
  if (cov === null || ![...cov.parts.values()].some((p) => p !== null)) return 'noData';
  const withMin = shownParts.filter((p) => partThreshold[p]);
  for (const p of withMin) {
    const v = cov.parts.get(p);
    if (v && v.percent < cov.min) return 'fail';
  }
  const partMissing = withMin.some((p) => !cov.parts.get(p));
  if (partMissing || mutants === null || survived(mutants) > 0) return 'hint';
  return 'ok';
}

// ---------------------------------------------------------------- layer 3: traceability

/** Criterion «#issue/AKak» as a map key. */
export function criterion(issue: number, ak: number): string {
  return `${issue}/${ak}`;
}

export type Marks = Map<string, string[]>;

const markRe = /(?<![\w&])#0*(\d+)\/AK0*(\d+)\b/g;
const issueNumberRe = /(?<![\w&/])#0*(\d+)\b/g;
const bareAkRe = /(?<![/\w])AK0*(\d+)\b/g;
const callRe = /\b(group|test|testWidgets|describe|it)\(\s*r?(['"`])((?:\\.|(?!\2)[^\\])*)\2/g;
const groupCalls = new Set(['group', 'describe']);

/**
 * Marks of one test file: criterion -> locations «path:line». Every `#nn/AKn` counts (test name, comment, group
 * title). In TypeScript (describe/it/test) and Dart (group/test), a test whose own name says `AKn` inside a group
 * whose title names exactly one issue number covers that issue's criterion n; without `AKn` it inherits the
 * criterion of the group, which is already counted at the group title.
 */
export function scanMarks(path: string, source: string): Marks {
  const marks: Marks = new Map();
  const add = (issue: number, ak: number, line: number): void => {
    const k = criterion(issue, ak);
    if (!marks.has(k)) marks.set(k, []);
    marks.get(k)!.push(`${path}:${line}`);
  };
  const lines = source.split('\n');
  const lineStart = [0];
  for (let i = 0; i < lines.length; i++) {
    lineStart.push(lineStart.at(-1)! + lines[i]!.length + 1);
    for (const m of lines[i]!.matchAll(markRe)) add(Number(m[1]), Number(m[2]), i + 1);
  }
  if (!/\.(dart|[cm]?[jt]s)$/.test(path)) return marks;
  const lineOf = (offset: number): number => {
    let lo = 0;
    let hi = lineStart.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi + 1) / 2);
      if (lineStart[mid]! <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo; // 0-based
  };
  const indentOf = (l: string): number => l.length - l.trimStart().length;

  const groups: { from: number; to: number; ids: Set<number> }[] = [];
  const calls = [...source.matchAll(callRe)];
  for (const m of calls.filter((c) => groupCalls.has(c[1]!))) {
    const from = lineOf(m.index);
    const indent = indentOf(lines[from]!);
    let to = lines.length - 1;
    for (let i = from + 1; i < lines.length; i++) {
      const l = lines[i]!;
      if (l.trim() === '});' && indentOf(l) === indent) {
        to = i;
        break;
      }
    }
    const ids = new Set([...m[3]!.matchAll(issueNumberRe)].map((n) => Number(n[1])));
    groups.push({ from, to, ids });
  }
  for (const m of calls.filter((c) => !groupCalls.has(c[1]!))) {
    const line = lineOf(m.index);
    const enclosing = groups.filter((g) => g.from < line && line <= g.to && g.ids.size > 0);
    if (enclosing.length === 0) continue;
    // the innermost group that names issue numbers
    enclosing.sort((a, b) => b.from - a.from);
    const ids = enclosing[0]!.ids;
    if (ids.size !== 1) continue;
    const issue = [...ids][0]!;
    const withoutMarks = m[3]!.replace(markRe, '');
    for (const a of withoutMarks.matchAll(bareAkRe)) add(issue, Number(a[1]), line + 1);
  }
  return marks;
}

/**
 * Test files whose marks count: tests of the core (C++, CMake), of the TypeScript packages and the app (Vitest,
 * Playwright), of the tools (node --test) and of the Rust crates. The Flutter app is no longer tested (#189).
 */
export function isTestFile(path: string): boolean {
  if (/(^|\/)(third_party|node_modules)\//.test(path) || path.includes('/build')) return false;
  if (path.startsWith('packages/audio-core/tests/')) return /\.(cpp|hpp|h|mm|cmake|txt|mjs|js)$/.test(path);
  if (!/^(packages|apps|tools)\//.test(path)) return false;
  if (/\.(test|spec)\.[cm]?[jt]s$/.test(path)) return true;
  return /\/tests\/[^/]+\.rs$/.test(path);
}

/** The marks of every test file below [root] out of [files] (git ls-files). */
export function testMarks(root: string, files: string[]): Marks {
  const marks: Marks = new Map();
  for (const f of files.filter(isTestFile)) {
    const file = join(root, f);
    if (!existsSync(file)) continue;
    for (const [k, v] of scanMarks(f, readFileSync(file, 'utf8'))) {
      if (!marks.has(k)) marks.set(k, []);
      marks.get(k)!.push(...v);
    }
  }
  return marks;
}

// Check comments after CLAUDE.md («Prüfe #22»): a comment starting with «Prüfung …», «Erneute
// Prüfung …», «Nacharbeit AKn …» or «AKn erfüllt|ok in <commit>». A line «AKn erfüllt», «AKn ok»,
// «**AKn …** ✅» marks the criterion as checked, «nicht», «offen», «teilweise», «überholt» or ❌
// take it back; the last statement per criterion counts. An acceptance by the user («… durch den
// Anwender») is no check: the criterion stays «manual only».
// \b of Dart is ASCII-only like the one of JavaScript without the u flag, so the patterns match the same.
const checkHead = /^\W*(?:(?:Erneute )?Prüfung\b|Nacharbeit AK\d+|AK\d+ (?:erfüllt|ok) in [0-9a-f]{7})/i;
const byUser = /durch den Anwender/i;
const checkLine = /^\s*(?:[-*]\s+)?\**\s*((?:AK\d+(?:\s*,\s*|\s+und\s+)?)+)(.*)$/gm;
const verdict = /✅|❌|\bnicht\b|\boffen\b|\bteilweise\b|überholt|erfüllt|\bok\b|ist belegt/i;
const checkAll = /\balle (?:\d+ |\w+ )?Kriterien (?:sind )?(?:erfüllt|ok)|Ergebnis: \d+ von \d+ Kriterien ok/i;
const negative = /^(?:❌|nicht|offen|teilweise|überholt)$/i;

export type Issue = Record<string, unknown>;

/** Checked criteria of one issue: criterion number -> day of the check (yyyy-mm-dd). */
export function checkedCriteria(comments: Issue[], n: number): Map<number, string> {
  const res = new Map<number, string>();
  const sorted = [...comments].sort((a, b) => {
    const x = String(a.createdAt);
    const y = String(b.createdAt);
    return x < y ? -1 : x > y ? 1 : 0;
  });
  for (const c of sorted) {
    const body = String(c.body ?? '');
    const firstLine = body.trimStart().split('\n')[0]!;
    if (!checkHead.test(firstLine) || byUser.test(firstLine)) continue;
    const created = String(c.createdAt ?? '');
    const day = created.length >= 10 ? created.slice(0, 10) : created;
    if (checkAll.test(body)) for (let i = 1; i <= n; i++) res.set(i, day);
    for (const m of body.matchAll(checkLine)) {
      const rest = m[2]!;
      const v = verdict.exec(rest.length > 120 ? rest.slice(0, 120) : rest);
      if (v === null) continue;
      const numbers = [...m[1]!.matchAll(/\d+/g)].map((d) => Number(d[0]));
      const positive = !negative.test(v[0]);
      for (const k of numbers) {
        if (positive) res.set(k, day);
        else res.delete(k);
      }
    }
  }
  return res;
}

export type Kind = 'test' | 'checked' | 'manual' | 'none';
export const kinds: Kind[] = ['test', 'checked', 'manual', 'none'];

export interface CriterionRow {
  kind: Kind;
  text: string;
  evidence: string[];
}

export interface IssueRow {
  number: number;
  title: string;
  state: string;
  items: CriterionRow[];
}

export function count(row: IssueRow, k: Kind): number {
  return row.items.filter((i) => i.kind === k).length;
}

const checkboxRe = /^\s*[-*] \[( |x|X)\] (.+)$/gm;

/** Per issue with a checklist, the kind of every criterion in the order of the list. Issues closed as not planned do not count. */
export function requirements(issues: Issue[], marks: Marks): IssueRow[] {
  const rows: IssueRow[] = [];
  for (const it of issues) {
    if (String(it.stateReason).toUpperCase() === 'NOT_PLANNED') continue;
    const number = Math.trunc(it.number as number);
    const crit = [...String(it.body ?? '').matchAll(checkboxRe)];
    if (crit.length === 0) continue;
    const checked = checkedCriteria((it.comments ?? []) as Issue[], crit.length);
    const items: CriterionRow[] = crit.map((c, i) => {
      const n = i + 1;
      const text = c[2]!.trim();
      const ev = marks.get(criterion(number, n)) ?? [];
      if (ev.length > 0) return { kind: 'test', text, evidence: ev };
      if (checked.has(n)) return { kind: 'checked', text, evidence: [checked.get(n)!] };
      return { kind: c[1] === ' ' ? 'none' : 'manual', text, evidence: [] };
    });
    rows.push({ number, title: String(it.title), state: String(it.state), items });
  }
  return rows.sort((a, b) => a.number - b.number);
}

export function traceabilityStatus(rows: IssueRow[] | null): Status {
  if (rows === null) return 'noData';
  return rows.every((r) => count(r, 'none') === 0) ? 'ok' : 'hint';
}

// ---------------------------------------------------------------- layer 4: outcome

export interface Escape {
  number: number;
  title: string;
  found: string;
  which: string | null;
  regression: string | null;
}

/**
 * The answer below the bold heading [heading] in an issue body: the text after the heading up to the next bold
 * heading or blank line, without the hint in parentheses of the template; null if empty.
 */
export function answerAfter(body: string, heading: string): string | null {
  const i = body.indexOf(`**${heading}`);
  if (i < 0) return null;
  const close = body.indexOf('**', i + 2 + heading.length);
  if (close < 0) return null;
  let rest = body.slice(close + 2);
  const stop = /\n\s*\n|\n\*\*/.exec(rest);
  if (stop) rest = rest.slice(0, stop.index);
  rest = rest.trim().replace(/^:\s*/, '');
  rest = rest.replace(/^\([^)]*\)\s*/, '').trim();
  return rest === '' ? null : rest;
}

/** Bug issues with a found:* label; [which] and [regression] are the headings of the template. */
export function escapes(issues: Issue[], which: string, regression: string): Escape[] {
  const out: Escape[] = [];
  for (const it of issues) {
    const labels = ((it.labels ?? []) as Record<string, unknown>[]).map((l) => String(l.name));
    const found = labels.filter((l) => l.startsWith('found:'));
    if (!labels.includes('bug') || found.length === 0) continue;
    const body = String(it.body ?? '');
    out.push({
      number: Math.trunc(it.number as number),
      title: String(it.title),
      found: found[0]!.slice(6).trim(),
      which: answerAfter(body, which),
      regression: answerAfter(body, regression),
    });
  }
  return out.sort((a, b) => a.number - b.number);
}

export function outcomeStatus(esc: Escape[] | null): Status {
  if (esc === null || esc.length === 0) return 'noData';
  return esc.every((e) => e.which !== null && e.regression !== null) ? 'ok' : 'hint';
}

// ---------------------------------------------------------------- history

/** Metrics of a run for the comparison with the previous version (null: no data). */
export type Metrics = Record<string, number | null>;

export interface Previous {
  version: string;
  metrics: Metrics;
}

/** The Dart metrics coverage_logic and coverage_ui are gone with the Flutter app (#189). */
export const metricKeys = [
  'tests',
  'failed',
  'flaky',
  'coverage_core',
  'survived',
  'criteria_test',
  'criteria_checked',
  'escapes',
];

/** Whether a higher value is better. */
const higherIsBetter = new Set(['tests', 'coverage_core', 'criteria_test', 'criteria_checked']);

/** Metrics that are counts (shown without decimals). */
const countMetrics = new Set(['tests', 'failed', 'flaky', 'survived', 'escapes']);

function safeName(s: string): string {
  return s.replace(/[^\w.+-]/g, '_');
}

/**
 * Stores [metrics] as `<dir>/<version>.json` and returns the most recently written other version with its
 * metrics, or null on the first run.
 */
export function recordHistory(dir: string, version: string, metrics: Metrics): Previous | null {
  mkdirSync(dir, { recursive: true });
  const file = `${safeName(version)}.json`;
  const others = readdirSync(dir)
    .filter((f) => f.endsWith('.json') && f !== file)
    .map((f) => ({ f, mtime: statSync(join(dir, f)).mtimeMs }))
    .sort((a, b) => a.mtime - b.mtime);
  let prev: Previous | null = null;
  for (const { f } of others.reverse()) {
    try {
      const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { version: unknown; metrics: Metrics };
      if (typeof d.metrics !== 'object' || d.metrics === null) continue;
      prev = { version: String(d.version), metrics: d.metrics };
      break;
    } catch {
      continue;
    }
  }
  writeFileSync(join(dir, file), JSON.stringify({ version, metrics }, null, ' '));
  return prev;
}

/** «+1,2 ▲», «−3 ▼» or «unverändert»; «–» without both values. */
export function delta(t: Texts, key: string, cur: number | null | undefined, prev: number | null | undefined): string {
  if (cur == null || prev == null) return '–';
  const d = cur - prev;
  if (Math.abs(d) < 0.05) return t.t('hist.same');
  const better = d > 0 === higherIsBetter.has(key);
  const digits = countMetrics.has(key) && Number.isInteger(cur) && Number.isInteger(prev) ? 0 : 1;
  return `${d > 0 ? '+' : '−'}${t.number(Math.abs(d), digits)} ${better ? '▲' : '▼'}`;
}

// ---------------------------------------------------------------- page

const css = `:root{--bg:#fff;--fg:#1d2330;--muted:#5b6475;--line:#d9dde5;--ok:#1a7f4b;--hint:#9a6200;--fail:#c0262d;--none:#6b7280;--card:#f6f7fa}
@media (prefers-color-scheme:dark){:root{--bg:#14171d;--fg:#e6e9ef;--muted:#9aa3b2;--line:#2c313c;--ok:#4cc38a;--hint:#e0a030;--fail:#ff6b6b;--none:#9ca3af;--card:#1c2028}}
body{background:var(--bg);color:var(--fg);font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;max-width:1000px;margin:0 auto;padding:24px 16px}
h1{margin:0 0 4px}h2{margin:4px 0 6px}h3{margin:14px 0 4px;font-size:16px}.muted{color:var(--muted)}
section{border:1px solid var(--line);border-radius:10px;padding:14px 18px;margin:16px 0;background:var(--card)}
.badge{display:inline-block;padding:2px 10px;border-radius:12px;font-weight:600;font-size:13px;border:1px solid currentColor;vertical-align:middle}
.ok{color:var(--ok)}.hint{color:var(--hint)}.fail{color:var(--fail)}.noData{color:var(--none)}
table{border-collapse:collapse;width:100%;margin:8px 0;display:block;overflow-x:auto}th,td{text-align:left;padding:4px 8px;border-bottom:1px solid var(--line);vertical-align:top;font-size:14px}
td.n,th.n{text-align:right;white-space:nowrap}details{margin:6px 0}summary{cursor:pointer;font-weight:600}
code{font-size:13px;overflow-wrap:anywhere}.rule{font-size:13px;color:var(--muted);margin:2px 0 10px}ul{margin:4px 0;padding-left:22px}
`;

/** < > & and double quotes; slashes stay readable in paths. */
function e(s: unknown): string {
  return String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function badge(t: Texts, s: Status): string {
  return `<span class="badge ${s}">${e(t.t(`status.${s}`))}</span>`;
}

function table(head: string[], rows: string[][], num: Set<number> = new Set()): string {
  let b = '<table><tr>';
  head.forEach((h, i) => (b += `<th${num.has(i) ? ' class="n"' : ''}>${e(h)}</th>`));
  b += '</tr>';
  for (const r of rows) {
    b += '<tr>';
    r.forEach((c, i) => (b += `<td${num.has(i) ? ' class="n"' : ''}>${c}</td>`));
    b += '</tr>';
  }
  return `${b}</table>`;
}

function date(d: Date | null | undefined): string {
  if (!d) return '?';
  const two = (v: number): string => String(v).padStart(2, '0');
  return `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** Everything the page shows; built by report-run.ts from the files, by the tests directly. */
export interface ReportInput {
  version: string;
  commit: string;
  generated: Date;
  junit?: JUnitSource[];
  junitDir?: string;
  coverage?: CoverageData | null;
  diff?: DiffCoverage | null;
  mutantsFull?: MutantsData | null;
  mutantsDiff?: MutantsData | null;
  /** Issues from `gh issue list --json …`; null without GitHub. */
  issues?: Issue[] | null;
  marks?: Marks;
  previous?: Previous | null;
}

/** The evaluated layers. */
export class Report {
  readonly input: ReportInput;
  readonly reqs: IssueRow[] | null;
  readonly esc: Escape[] | null;

  constructor(input: ReportInput, t: Texts) {
    this.input = input;
    const issues = input.issues ?? null;
    this.reqs = issues === null ? null : requirements(issues, input.marks ?? new Map());
    this.esc = issues === null ? null : escapes(issues, t.t('esc.whichHeading'), t.t('esc.regressionHeading'));
  }

  get junit(): JUnitSource[] {
    return this.input.junit ?? [];
  }

  get hygiene(): Status {
    return hygieneStatus(this.junit);
  }

  get adequacy(): Status {
    return adequacyStatus(this.input.coverage ?? null, this.input.mutantsFull ?? null);
  }

  get traceability(): Status {
    return traceabilityStatus(this.reqs);
  }

  get outcome(): Status {
    return outcomeStatus(this.esc);
  }

  kind(k: Kind): number {
    return (this.reqs ?? []).reduce((a, r) => a + count(r, k), 0);
  }

  get criteria(): number {
    return (this.reqs ?? []).reduce((a, r) => a + r.items.length, 0);
  }

  get metrics(): Metrics {
    const withData = this.junit.filter((s) => s.cases !== null);
    const has = withData.length > 0;
    const sum = (f: (s: JUnitSource) => number): number | null => (has ? withData.reduce((a, s) => a + f(s), 0) : null);
    const cov = (p: Part): number | null => {
      const v = this.input.coverage?.parts.get(p)?.percent;
      return v == null ? null : Math.round(v * 10) / 10;
    };
    const share = (n: number): number | null =>
      this.reqs === null || this.criteria === 0 ? null : Math.round((1000 * n) / this.criteria) / 10;
    const m = this.input.mutantsFull;
    return {
      tests: sum((s) => s.cases!.length),
      failed: sum((s) => s.failed.length),
      flaky: sum((s) => s.flaky.length),
      coverage_core: cov('core'),
      survived: m ? survived(m) : null,
      criteria_test: share(this.kind('test')),
      criteria_checked: share(this.kind('checked')),
      escapes: this.esc?.length ?? null,
    };
  }
}

/** The HTML page: static, no scripts, no external resources (works offline). */
export function renderPage(r: Report, t: Texts): string {
  const i = r.input;
  const h: string[] = [
    `<!doctype html><html lang="${e(t.t('lang'))}"><head><meta charset="utf-8">` +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      `<title>${e(t.t('title'))}</title><style>${css}</style></head><body>`,
    `<h1>${e(t.t('title'))}</h1><p class="muted">`,
    e(t.t('intro', { version: i.version, commit: i.commit, date: date(i.generated) })),
    '</p>',
  ];
  hygiene(h, r, t);
  adequacy(h, r, t);
  traceability(h, r, t);
  outcome(h, r, t);
  history(h, r, t);
  h.push('</body></html>\n');
  return h.join('');
}

function section(h: string[], t: Texts, key: string, s: Status, rule: string): void {
  h.push(
    `<section id="${key.split('.')[0]!}"><h2>${e(t.t(key))} ${badge(t, s)}</h2>` + `<p class="rule">${e(rule)}</p>`,
  );
}

function list(h: string[], t: Texts, key: string, names: string[]): void {
  if (names.length === 0) return;
  h.push(`<p><b>${e(t.t(key))}</b></p><ul>`);
  for (const n of names) h.push(`<li><code>${e(n)}</code></li>`);
  h.push('</ul>');
}

function hygiene(h: string[], r: Report, t: Texts): void {
  section(h, t, 'hygiene.title', r.hygiene, t.t('hygiene.rule'));
  const sources = r.junit;
  if (sources.every((s) => s.cases === null)) {
    h.push(`<p class="muted">${e(t.t('hygiene.none', { dir: r.input.junitDir ?? 'local/test-quality/junit' }))}</p>`);
  }
  const rows: string[][] = [];
  for (const s of sources) {
    if (s.cases === null) {
      const text = s.error === null ? t.t('noData') : t.t('hygiene.broken', { name: s.name, error: s.error });
      rows.push([e(s.name), e(text), '', '', '', '', '']);
      continue;
    }
    const secs = s.cases.reduce((a, c) => a + c.seconds, 0);
    rows.push([
      e(s.name),
      `${s.cases.length}`,
      s.failed.length === 0 ? '0' : `<b class="fail">${s.failed.length}</b>`,
      s.flaky.length === 0 ? '0' : `<b class="hint">${s.flaky.length}</b>`,
      `${s.skipped}`,
      e(t.number(secs, 0)),
      e(date(s.when)),
    ]);
  }
  if (rows.length > 0) {
    h.push(
      table(
        [
          t.t('hygiene.source'),
          t.t('hygiene.tests'),
          t.t('hygiene.failed'),
          t.t('hygiene.flaky'),
          t.t('hygiene.skipped'),
          t.t('hygiene.seconds'),
          t.t('asOf', { date: '' }).trim(),
        ],
        rows,
        new Set([1, 2, 3, 4, 5]),
      ),
    );
  }
  list(
    h,
    t,
    'hygiene.failedList',
    sources.flatMap((s) => s.failed.map((c) => `${s.name}: ${c.name}`)),
  );
  list(
    h,
    t,
    'hygiene.flakyList',
    sources.flatMap((s) => s.flaky.map((c) => `${s.name}: ${c.name}`)),
  );
  const all = sources
    .flatMap((s) => (s.cases ?? []).map((c) => ({ src: s.name, c })))
    .sort((a, b) => b.c.seconds - a.c.seconds);
  if (all.length > 0) {
    const slowest = all
      .slice(0, 10)
      .map(({ src, c }) => [`<code>${e(`${src}: ${c.name}`)}</code>`, e(t.number(c.seconds))]);
    h.push(
      `<details><summary>${e(t.t('hygiene.slowest'))}</summary>` +
        `${table([t.t('hygiene.test'), t.t('hygiene.seconds')], slowest, new Set([1]))}</details>`,
    );
  }
  h.push('</section>');
}

function short(sha: string | null | undefined): string {
  return sha == null ? '?' : sha.length > 7 ? sha.slice(0, 7) : sha;
}

function mutantTable(h: string[], m: MutantsData, t: Texts): void {
  const rows = [...m.counts].map(([part, c]) => [
    e(part),
    ...mutantOutcomes.map((o) =>
      o === 'survived' && (c.get(o) ?? 0) > 0 ? `<b class="hint">${c.get(o)}</b>` : `${c.get(o) ?? 0}`,
    ),
  ]);
  h.push(
    table([t.t('fit.part'), ...mutantOutcomes.map((o) => t.t(`fit.outcome.${o}`))], rows, new Set([1, 2, 3, 4, 5])),
  );
}

function missedList(h: string[], missed: string[]): void {
  h.push('<ul>');
  for (const m of missed) h.push(`<li><code>${e(m)}</code></li>`);
  h.push('</ul>');
}

function adequacy(h: string[], r: Report, t: Texts): void {
  const cov = r.input.coverage ?? null;
  section(h, t, 'fit.title', r.adequacy, t.t('fit.rule', { min: cov === null ? '?' : t.percent(cov.min) }));
  h.push(`<h3>${e(t.t('fit.coverage'))}</h3>`);
  if (cov === null) {
    h.push(`<p class="muted">${e(t.t('fit.noCoverage'))}</p>`);
  } else {
    const rows = shownParts.map((p) => {
      const v = cov.parts.get(p) ?? null;
      const value =
        v === null
          ? e(t.t('noData'))
          : partThreshold[p]
            ? `<b class="${v.percent >= cov.min ? 'ok' : 'fail'}">${e(t.percent(v.percent))}</b>`
            : e(t.percent(v.percent));
      return [
        e(partLabel(t, p)),
        value,
        e(partThreshold[p] ? t.percent(cov.min) : t.t('fit.noMin')),
        v === null ? '–' : `${v.covered} / ${v.lines}`,
      ];
    });
    h.push(table([t.t('fit.part'), t.t('fit.percent'), t.t('fit.min'), t.t('fit.lines')], rows, new Set([1, 2, 3])));
    h.push(`<p class="muted">${e(t.t('asOf', { date: date(cov.when) }))}</p>`);
    const d = r.input.diff;
    if (d) {
      const text = !d.ok
        ? t.t('fit.diffNoData', { base: d.base })
        : d.total === 0
          ? t.t('fit.diffNone', { base: d.base })
          : t.t('fit.diff', {
              base: d.base,
              percent: t.percent((100 * d.covered) / d.total),
              covered: d.covered,
              total: d.total,
            });
      h.push(`<p>${e(text)}</p>`);
    }
  }
  h.push(`<h3>${e(t.t('fit.mutants'))}</h3>`);
  const full = r.input.mutantsFull ?? null;
  if (full === null) {
    h.push(`<p class="muted">${e(t.t('fit.noMutants'))}</p>`);
  } else {
    h.push(`<p>${e(t.t('fit.mutantsFull', { date: date(full.date), head: short(full.head) }))}</p>`);
    mutantTable(h, full, t);
    h.push(`<p class="rule">${e(t.t('fit.mutantsRule'))}</p>`);
    h.push(`<details><summary>${e(t.t('fit.missedList', { n: full.missed.length }))}</summary>`);
    if (full.missed.length === 0) h.push(`<p>${e(t.t('fit.missedNone'))}</p>`);
    else missedList(h, full.missed);
    h.push('</details>');
  }
  const diff = r.input.mutantsDiff ?? null;
  if (diff === null) {
    h.push(`<p class="muted">${e(t.t('fit.noMutantsDiff'))}</p>`);
  } else {
    h.push(
      `<p>${e(t.t('fit.mutantsDiff', { base: diff.base ?? '?', date: date(diff.date), head: short(diff.head) }))}</p>`,
    );
    mutantTable(h, diff, t);
    if (diff.missed.length > 0) {
      h.push(`<details><summary>${e(t.t('fit.missedList', { n: diff.missed.length }))}</summary>`);
      missedList(h, diff.missed);
      h.push('</details>');
    }
  }
  h.push('</section>');
}

function traceability(h: string[], r: Report, t: Texts): void {
  section(h, t, 'req.title', r.traceability, t.t('req.rule'));
  const reqs = r.reqs;
  if (reqs === null) {
    h.push(`<p class="muted">${e(t.t('req.none'))}</p></section>`);
    return;
  }
  h.push(
    `<p>${e(
      t.t('req.total', {
        test: r.kind('test'),
        total: r.criteria,
        checked: r.kind('checked'),
        manual: r.kind('manual'),
        none: r.kind('none'),
      }),
    )}</p>`,
  );
  const rows: string[][] = [];
  for (const row of reqs) {
    let det = `<details><summary>${e(t.t('req.criteria'))}</summary><ul>`;
    row.items.forEach((it, k) => {
      const ev =
        it.kind === 'checked' ? t.t('req.checkedOn', { date: it.evidence[0] }) : it.evidence.slice(0, 2).join(', ');
      det +=
        `<li>AK${k + 1} ${e(t.t(`req.kind.${it.kind}`))}: ${e(it.text)}` +
        `${ev === '' ? '' : ` <code class="muted">${e(ev)}</code>`}</li>`;
    });
    det += '</ul></details>';
    const state = t.has(`req.state.${row.state}`) ? t.t(`req.state.${row.state}`) : row.state;
    const none = count(row, 'none');
    rows.push([
      `#${row.number} ${e(row.title)} <span class="muted">(${e(state)})</span>${det}`,
      e(t.t('req.ofN', { n: count(row, 'test'), total: row.items.length })),
      `${count(row, 'checked')}`,
      `${count(row, 'manual')}`,
      none === 0 ? '0' : `<b class="hint">${none}</b>`,
    ]);
  }
  h.push(
    table(
      [t.t('req.issue'), t.t('req.test'), t.t('req.checked'), t.t('req.manual'), t.t('req.without')],
      rows,
      new Set([1, 2, 3, 4]),
    ),
  );
  h.push('</section>');
}

function outcome(h: string[], r: Report, t: Texts): void {
  section(h, t, 'esc.title', r.outcome, t.t('esc.rule'));
  const esc = r.esc;
  if (esc === null) {
    h.push(`<p class="muted">${e(t.t('req.none'))}</p>`);
  } else if (esc.length === 0) {
    h.push(`<p class="muted">${e(t.t('esc.none'))}</p>`);
  } else {
    h.push(
      table(
        [t.t('req.issue'), t.t('esc.found'), t.t('esc.which'), t.t('esc.regression')],
        esc.map((x) => [
          `#${x.number} ${e(x.title)}`,
          e(x.found),
          x.which === null ? '<b class="hint">–</b>' : e(x.which),
          x.regression === null ? '<b class="hint">–</b>' : e(x.regression),
        ]),
      ),
    );
  }
  h.push('</section>');
}

function history(h: string[], r: Report, t: Texts): void {
  const prev = r.input.previous ?? null;
  const cur = r.metrics;
  h.push(
    `<section id="hist"><h2>${e(t.t('hist.title'))}</h2><p class="rule">` +
      `${e(prev === null ? t.t('hist.first') : t.t('hist.rule', { version: prev.version }))}</p>`,
  );
  const fmt = (k: string, v: number | null | undefined): string =>
    v == null ? e(t.t('noData')) : countMetrics.has(k) && Number.isInteger(v) ? `${v}` : e(t.number(v));
  h.push(
    table(
      [t.t('hist.metric'), t.t('hist.current', { version: r.input.version }), t.t('hist.previous'), t.t('hist.change')],
      metricKeys.map((k) => [
        e(t.t(`hist.m.${k}`)),
        fmt(k, cur[k]),
        prev === null ? '–' : fmt(k, prev.metrics[k]),
        e(delta(t, k, cur[k], prev?.metrics[k])),
      ]),
      new Set([1, 2, 3]),
    ),
  );
  h.push('</section>');
}

/** Short Markdown summary for the GitHub run summary. */
export function renderSummary(r: Report, t: Texts, pagePath: string): string {
  const i = r.input;
  const m = r.metrics;
  const cov = i.coverage ?? null;
  const lines = [
    t.t('summary.title', { version: i.version, commit: i.commit }),
    '',
    t.t('summary.hygiene', { status: t.t(`status.${r.hygiene}`) }) +
      (m.tests === null ? '' : t.t('summary.tests', { tests: m.tests, failed: m.failed, flaky: m.flaky })),
    t.t('summary.fit', { status: t.t(`status.${r.adequacy}`) }) +
      (cov === null
        ? ''
        : t.t('summary.coverage', {
            parts: shownParts
              .map((p) => {
                const v = cov.parts.get(p) ?? null;
                return `${partLabel(t, p)} ${v === null ? t.t('noData') : t.percent(v.percent)}`;
              })
              .join(', '),
          })) +
      (i.mutantsFull ? t.t('summary.mutants', { n: survived(i.mutantsFull) }) : ''),
    t.t('summary.req', { status: t.t(`status.${r.traceability}`) }) +
      (r.reqs === null
        ? ''
        : t.t('summary.criteria', { test: r.kind('test'), total: r.criteria, checked: r.kind('checked') })),
    t.t('summary.esc', { status: t.t(`status.${r.outcome}`) }),
    '',
    t.t('summary.page', { path: pagePath }),
  ];
  return `${lines.join('\n')}\n`;
}
