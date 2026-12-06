// Mutation tests (#11): shared code of tools/qa/mutants-run.ts (make mutants, make mutants-diff) and its tests
// (tools/qa/mutants.test.ts), ported from app/tool/mutants.dart (#189). Strategy, limits and open mutants:
// docs/TESTS.md «Mutationstests (#11)».
//
// - C++ core: Mull (compiler plugin and mull-runner) mutates packages/audio-core/src and packages/audio-core/web; this
//   file reads its reports (Mutation Testing Elements JSON) and merges the test programs.
// - Exclusions with a reason (tools/mutants-exclude.txt), outcome, summary.
// Since #189 the Dart logic of the frozen Flutter app is no longer mutated, so the own Dart mutator is gone.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';

/** Outcome of one mutant. «timeout» counts as detected (an endless loop), like in VivaPlan. */
export type Outcome = 'killed' | 'timeout' | 'survived' | 'excluded' | 'unviable';

export const outcomes: readonly Outcome[] = ['killed', 'timeout', 'survived', 'excluded', 'unviable'];

/** Labels of the summary. */
export const outcomeLabels: Record<Outcome, string> = {
  killed: 'killed',
  timeout: 'timeout',
  survived: 'not detected',
  excluded: 'excluded',
  unviable: 'not compilable',
};

export interface Mutant {
  /** 'core' (before #189 also 'dart'). */
  part: string;
  /** Path relative to the repository root. */
  file: string;
  line: number;
  column: number;
  mutator: string;
  replacement: string;
  /** The source line, trimmed. */
  code: string;
  outcome: Outcome;
  /** Reason of an exclusion, or how it was detected («not covered»). */
  note?: string | undefined;
}

export const mutantKey = (m: Mutant): string => `${m.file}:${m.line}:${m.column}:${m.mutator}`;

/** A mutant with defaults: not detected, no note. */
export function mutant(m: Omit<Mutant, 'outcome'> & { outcome?: Outcome }): Mutant {
  return { ...m, outcome: m.outcome ?? 'survived' };
}

/** The JSON form of a mutant in results.json (no `note` key without a note). */
export function mutantToJson(m: Mutant): Record<string, unknown> {
  const out: Record<string, unknown> = {
    part: m.part,
    file: m.file,
    line: m.line,
    column: m.column,
    mutator: m.mutator,
    replacement: m.replacement,
    code: m.code,
    outcome: m.outcome,
  };
  if (m.note !== undefined) out.note = m.note;
  return out;
}

export function mutantFromJson(j: Record<string, unknown>): Mutant {
  const outcome = j.outcome as Outcome;
  if (!outcomes.includes(outcome)) throw new Error(`unknown outcome ${String(j.outcome)}`);
  return {
    part: j.part as string,
    file: j.file as string,
    line: j.line as number,
    column: j.column as number,
    mutator: j.mutator as string,
    replacement: (j.replacement as string | undefined) ?? '',
    code: (j.code as string | undefined) ?? '',
    outcome,
    note: (j.note as string | null | undefined) ?? undefined,
  };
}

// ---------------------------------------------------------------------------------------------
// Exclusions with a reason (#11/AK2), tools/mutants-exclude.txt
// ---------------------------------------------------------------------------------------------

/** Raised for a malformed exclusion file (exit code 2 in mutants-run.ts). */
export class FormatError extends Error {}

export interface Exclusion {
  file: string;
  mutator: string;
  code: string;
  reason: string;
  lineNumber: number;
  /** Only the mutant at this column (when the line holds the operator more than once). */
  column?: number | undefined;
  used: number;
}

/** Kinds of reasons allowed (docs/TESTS.md): equivalent mutants, boundary cases, and in the core (#61/AK3) the
 *  release of memory without an observable effect and Mull's limit (a mutant Mull does not switch effectively,
 *  measured by hand). */
export const exclusionKinds = ['gleichwertig', 'Grenzfall', 'Speicherfreigabe', 'Mull-Grenze'];

const squash = (s: string): string => s.trim().replace(/\s+/g, ' ');

/** Reads the exclusion file. An entry is `<file> | <mutator> | <source line>`, optionally followed by `| <column>`
 *  when the line holds the operator more than once; it needs a reason above it: a comment block starting with one of
 *  [exclusionKinds] and a colon. Entries right below each other share the reason, an empty line ends it. Throws a
 *  [FormatError] for an entry without a reason or with a malformed line. */
export function parseExclusions(text: string): Exclusion[] {
  const out: Exclusion[] = [];
  let reason: string | null = null;
  let inComment = false;
  const lines = text.split('\n');
  for (let n = 0; n < lines.length; n++) {
    const line = (lines[n] as string).trim();
    if (line === '') {
      reason = null;
      inComment = false;
      continue;
    }
    if (line.startsWith('#')) {
      const body = line.substring(1).trim();
      const kind = exclusionKinds.find((k) => body.startsWith(`${k}:`));
      if (kind !== undefined) {
        reason = body;
        inComment = true;
      } else if (inComment && reason !== null) {
        reason = `${reason} ${body}`;
      } else {
        reason = null; // a plain comment (header) gives no reason
      }
      continue;
    }
    inComment = false;
    // fields are separated by « | » (a source line may hold «||», never « | » in this code)
    let parts = line.split(' | ').map((p) => p.trim());
    let column: number | undefined;
    if (parts.length === 4 && /^\d+$/.test(parts[3] as string)) {
      column = Number(parts[3]);
      parts = parts.slice(0, 3);
    }
    if (parts.length !== 3 || parts.some((p) => p === '')) {
      throw new FormatError(`line ${n + 1}: expected «<file> | <mutator> | <source line> [| <column>]»: ${line}`);
    }
    if (reason === null) {
      throw new FormatError(
        `line ${n + 1}: exclusion without a reason (# gleichwertig: …, # Grenzfall: …, ` +
          `# Speicherfreigabe: … or # Mull-Grenze: … above it): ${line}`,
      );
    }
    out.push({
      file: parts[0] as string,
      mutator: parts[1] as string,
      code: squash(parts[2] as string),
      reason,
      lineNumber: n + 1,
      column,
      used: 0,
    });
  }
  return out;
}

/** Marks the not detected mutants that an exclusion matches (same file, mutator and source line, whitespace
 *  ignored; the line number may move). Returns the number marked. */
export function applyExclusions(mutants: Mutant[], exclusions: Exclusion[]): number {
  let n = 0;
  for (const m of mutants) {
    if (m.outcome !== 'survived') continue;
    for (const e of exclusions) {
      if (
        e.file === m.file &&
        e.mutator === m.mutator &&
        e.code === squash(m.code) &&
        (e.column === undefined || e.column === m.column)
      ) {
        m.outcome = 'excluded';
        m.note = e.reason;
        e.used++;
        n++;
        break;
      }
    }
  }
  return n;
}

// ---------------------------------------------------------------------------------------------
// Mull reports (Mutation Testing Elements JSON), one per test program
// ---------------------------------------------------------------------------------------------

function mullOutcome(status: string): Outcome {
  switch (status) {
    case 'Killed':
    case 'RuntimeError':
      return 'killed';
    case 'Timeout':
      return 'timeout';
    case 'CompileError':
      return 'unviable';
    case 'Ignored':
      return 'excluded';
    default:
      return 'survived'; // Survived, NoCoverage
  }
}

/** Note of a mutant that no test program executes (Mull's coverage filter, #11/AK3). */
export const notCovered = 'not covered';

interface MullMutant {
  mutatorName?: string;
  replacement?: string;
  location: { start: { line: number; column: number } };
  status?: string;
}

/** The mutants of one Mull report. [roots] are the prefixes that make a path relative to the repository (the real
 *  path and the link without spaces, see mutants-run.ts); [lineOf] reads a source line (for the summary and the
 *  exclusions). */
export function parseMullReport(
  json: string,
  roots: string[],
  lineOf: (file: string, line: number) => string,
): Mutant[] {
  const data = JSON.parse(json) as { files?: Record<string, { mutants?: MullMutant[] }> };
  const out: Mutant[] = [];
  for (const [path, entry] of Object.entries(data.files ?? {})) {
    let rel = path;
    for (const r of roots) {
      const prefix = r.endsWith('/') ? r : `${r}/`;
      if (rel.startsWith(prefix)) rel = rel.substring(prefix.length);
    }
    for (const m of entry.mutants ?? []) {
      const { line, column } = m.location.start;
      const status = m.status ?? 'Survived';
      out.push({
        part: 'core',
        file: rel,
        line,
        column,
        mutator: m.mutatorName ?? '?',
        replacement: m.replacement ?? '',
        code: lineOf(rel, line),
        outcome: mullOutcome(status),
        note: status === 'NoCoverage' ? notCovered : undefined,
      });
    }
  }
  return out;
}

const rank: Record<Outcome, number> = { killed: 4, timeout: 3, excluded: 2, unviable: 1, survived: 0 };

/** Merges the reports of several test programs: a mutant is detected if any program detects it. A mutant some
 *  program executes without detecting it is «not detected», one that no program executes «not detected, not
 *  covered». */
export function mergeMutants(all: Iterable<Mutant>): Mutant[] {
  const byKey = new Map<string, Mutant>();
  for (const m of all) {
    const old = byKey.get(mutantKey(m));
    if (
      old === undefined ||
      rank[m.outcome] > rank[old.outcome] ||
      (rank[m.outcome] === rank[old.outcome] && old.note === notCovered && m.note !== notCovered)
    ) {
      byKey.set(mutantKey(m), m);
    }
  }
  return [...byKey.values()].sort((a, b) =>
    a.file !== b.file ? (a.file < b.file ? -1 : 1) : a.line !== b.line ? a.line - b.line : a.column - b.column,
  );
}

// ---------------------------------------------------------------------------------------------
// Running a test command with a time limit and a memory limit (#11/AK4)
// ---------------------------------------------------------------------------------------------

/** How a limited run ended. */
export type RunEnd = 'passed' | 'failed' | 'timeout' | 'memory';

export interface LimitedResult {
  end: RunEnd;
  output: string;
  elapsedMs: number;
  peakMiB: number;
  /** Exit code of the process (negative: ended by that signal), null if unknown. */
  exitCode: number | null;
}

/** Resident memory (KiB) per process and the children of each (ps works on macOS and Linux). */
function processTable(): { rss: Map<number, number>; children: Map<number, number[]> } {
  const r = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,rss='], { encoding: 'utf8' });
  const rss = new Map<number, number>();
  const children = new Map<number, number[]>();
  for (const line of (r.stdout ?? '').split('\n')) {
    const f = line.trim().split(/\s+/);
    if (f.length < 3) continue;
    const [pid, ppid, kib] = f.map((x) => Number.parseInt(x, 10)) as [number, number, number];
    if ([pid, ppid, kib].some(Number.isNaN)) continue;
    rss.set(pid, kib);
    children.set(ppid, [...(children.get(ppid) ?? []), pid]);
  }
  return { rss, children };
}

function tree(root: number, children: Map<number, number[]>): number[] {
  const out = [root];
  for (let i = 0; i < out.length; i++) out.push(...(children.get(out[i] as number) ?? []));
  return out;
}

/** Runs [executable] and ends it with its whole process tree when it takes longer than [timeoutMs] or the tree holds
 *  more than [memoryMiB] of resident memory (checked every [pollMs]). macOS has no address space limit for
 *  processes, so the tree is watched from outside.
 *
 *  The run gets its own temporary directory (TMPDIR) that is removed afterwards, however it ended: a killed test run
 *  may leave its temporary files behind, and those would pile up in the system's temporary directory. */
export async function runLimited(
  executable: string,
  args: string[],
  opts: { cwd: string; timeoutMs: number; memoryMiB: number; env?: NodeJS.ProcessEnv; pollMs?: number },
): Promise<LimitedResult> {
  const start = Date.now();
  const tmp = mkdtempSync(join(tmpdir(), 'wp-run-'));
  try {
    return await new Promise<LimitedResult>((resolve, reject) => {
      const p = spawn(executable, args, { cwd: opts.cwd, env: { ...(opts.env ?? process.env), TMPDIR: tmp } });
      let output = '';
      p.stdout.setEncoding('utf8').on('data', (d: string) => (output += d));
      p.stderr.setEncoding('utf8').on('data', (d: string) => (output += d));
      let forced: RunEnd | null = null;
      let peak = 0;
      const killTree = (): void => {
        if (p.pid === undefined) return;
        for (const pid of tree(p.pid, processTable().children).reverse()) {
          try {
            process.kill(pid, 'SIGKILL');
          } catch {
            // already gone
          }
        }
      };
      const timer = setInterval(() => {
        if (forced !== null || p.pid === undefined) return;
        if (Date.now() - start > opts.timeoutMs) {
          forced = 'timeout';
          killTree();
          return;
        }
        const { rss, children } = processTable();
        const mib = Math.floor(tree(p.pid, children).reduce((a, pid) => a + (rss.get(pid) ?? 0), 0) / 1024);
        if (mib > peak) peak = mib;
        if (mib > opts.memoryMiB) {
          forced = 'memory';
          killTree();
        }
      }, opts.pollMs ?? 250);
      p.on('error', (e) => {
        clearInterval(timer);
        reject(e);
      });
      p.on('close', (code, signal) => {
        clearInterval(timer);
        const exitCode = code ?? (signal === null ? null : -(constants.signals[signal] ?? 0));
        resolve({
          end: forced ?? (code === 0 ? 'passed' : 'failed'),
          output,
          elapsedMs: Date.now() - start,
          peakMiB: peak,
          exitCode,
        });
      });
    });
  } finally {
    try {
      rmSync(tmp, { recursive: true, force: true });
    } catch {
      // a process outside the tree may still write there; make clean-tmp removes it later
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Failed original test of a core program (#103)
// ---------------------------------------------------------------------------------------------

/** Whether mull-runner stopped because the unmutated test program failed (warm-up or baseline run). Mull runs with
 *  --no-output and shows nothing of the test then. */
export const originalTestFailed = (mullOutput: string): boolean => mullOutput.includes('Original test failed');

/** What the job shows when the original test failed: the test program run again by itself with the same arguments
 *  and environment, how it ended and the last [lines] lines of its output. */
export function originalTestReport(program: string, args: string[], r: LimitedResult, lines = 60): string {
  const how =
    r.end === 'timeout'
      ? 'time limit reached'
      : r.end === 'memory'
        ? `memory limit reached (${r.peakMiB} MiB)`
        : r.exitCode === null
          ? 'exit code unknown'
          : r.exitCode < 0
            ? `ended by signal ${-r.exitCode}`
            : `exit code ${r.exitCode}`;
  const text = r.output.trimEnd().split('\n');
  const shown = text.slice(Math.max(0, text.length - lines));
  return [
    `original test run again without Mull: ${program}${args.map((a) => ` ${a}`).join('')}`,
    `${how} after ${r.elapsedMs} ms${shown.length < text.length ? `, last ${shown.length} of ${text.length} lines` : ''}:`,
    ...shown,
  ].join('\n');
}

/** File name of Mull's cache for the core sources [sources] (path → content), in local/mutants/. Mull keys a cached
 *  result only by the mutant's place (mutator, file, line, column), not by the code standing there. A cache filled
 *  from other sources gave old results for new code at the same place, e.g. «killed» for a mutant that no test can
 *  detect (#138/AK1). So each state of the mutated sources gets its own cache; new or changed tests keep it. */
export function coreCacheName(sources: Map<string, Uint8Array>): string {
  const hash = createHash('sha256');
  for (const path of [...sources.keys()].sort()) {
    const content = sources.get(path) as Uint8Array;
    hash.update(Buffer.from(`${path}\u0000${content.length}\u0000`, 'utf8'));
    hash.update(content);
  }
  return `core-cache-${hash.digest('hex').substring(0, 16)}.db`;
}

// ---------------------------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------------------------

/** Counts per part and outcome. */
export function counts(mutants: Mutant[]): Map<string, Record<Outcome, number>> {
  const out = new Map<string, Record<Outcome, number>>();
  for (const m of mutants) {
    const c = out.get(m.part) ?? { killed: 0, timeout: 0, survived: 0, excluded: 0, unviable: 0 };
    out.set(m.part, c);
    c[m.outcome]++;
  }
  return out;
}

function minutes(ms: number): string {
  const s = Math.floor(ms / 1000);
  return s < 120 ? `${s} s` : `${(s / 60).toFixed(1)} min`;
}

/** «file:line:column: mutator → replacement | code» of a not detected mutant. */
export const missedLine = (m: Mutant): string =>
  `${m.file}:${m.line}:${m.column}: ${m.mutator}` +
  `${m.replacement === '' ? '' : ` → ${m.replacement}`}` +
  `${m.note === undefined ? '' : ` (${m.note})`} | ${m.code}`;

/** The text of `local/mutants/<mode>/summary.txt`: counts of the core, then every not detected mutant with file and
 *  line (#11/AK5). */
export function summaryText(
  mutants: Mutant[],
  opts: { title: string; durationsMs?: Map<string, number>; notes?: string[] },
): string {
  const b = [opts.title];
  const c = counts(mutants);
  for (const part of ['core']) {
    const n = c.get(part);
    const time = opts.durationsMs?.get(part);
    const t = time === undefined ? '' : `, ${minutes(time)}`;
    if (n === undefined) {
      b.push(`${part}: no mutants${t}`);
      continue;
    }
    const total = outcomes.reduce((a, o) => a + n[o], 0);
    b.push(`${part}: ${total} mutants: ${outcomes.map((o) => `${n[o]} ${outcomeLabels[o]}`).join(', ')}${t}`);
  }
  b.push(...(opts.notes ?? []));
  const missed = mutants.filter((m) => m.outcome === 'survived');
  if (missed.length === 0) {
    b.push('No undetected mutants.');
  } else {
    b.push(`Not detected (${missed.length}):`);
    for (const m of missed) b.push(`  ${missedLine(m)}`);
  }
  return `${b.join('\n')}\n`;
}

/** Exit code of a run: 3 with not detected mutants (like cargo-mutants), else 0. */
export const exitCodeFor = (mutants: Mutant[]): number => (mutants.some((m) => m.outcome === 'survived') ? 3 : 0);

// ---------------------------------------------------------------------------------------------
// Reusing the previous run: --exclusions-only
// ---------------------------------------------------------------------------------------------

/** The mutants of a `results.json`. */
export function parseResults(json: string): Mutant[] {
  const data = JSON.parse(json) as { mutants?: Record<string, unknown>[] };
  return (data.mutants ?? []).map(mutantFromJson);
}

/** `--exclusions-only`: the mutants of the previous run as they were before the exclusions, so the current
 *  tools/mutants-exclude.txt can be applied again without running a mutant. */
export function withoutExclusions(previous: Iterable<Mutant>): Mutant[] {
  return [...previous].map((m) => (m.outcome === 'excluded' ? { ...m, outcome: 'survived', note: undefined } : m));
}

/** Test programs of the core and their arguments (ctest in packages/audio-core/CMakeLists.txt, without the
 *  benchmarks). capi_tests and device_tests use miniaudio's null device, so parallel mutants open no audio device.
 *  #197: the names are those of WP_MUTANT_TESTS in packages/audio-core/CMakeLists.txt (see cmakeMutantTests). */
export function coreTestPrograms(core: string): [string, string[]][] {
  return [
    ['engine_tests', []],
    ['metronome_tests', []],
    // #188: sample sequencer
    ['sequencer_tests', []],
    ['waveform_tests', []],
    ['player_tests', []],
    ['recorder_tests', []],
    // #140: armed recording (sound and silence)
    ['sound_gate_tests', []],
    // #157: recording in the browser
    ['stream_recorder_tests', []],
    // #162: recording of Windows and Linux with the artificial input
    ['recorder_desktop_tests', []],
    // #140: command line
    ['cli_tests', []],
    // #141: MP3 export (LAME from local/lame)
    ['mp3_export_tests', []],
    ['capi_tests', ['--null-backend']],
    ['device_tests', []],
    ['realtime_tests', []],
    ['reference_tests', ['--dump', `${core}/build-mutants/reference_native.bin`]],
    ['fuzz_decoder_replay', [`${core}/tests/fuzz/regressions/decoder`, `${core}/tests/fuzz/corpus/decoder`]],
    ['fuzz_capi_replay', [`${core}/tests/fuzz/regressions/capi`, `${core}/tests/fuzz/corpus/capi`]],
    // #116: trimming; #120: MP4
    ['trim_tests', []],
    ['trim_mp4_tests', []],
    ['fuzz_trim_replay', [`${core}/tests/fuzz/regressions/trim`, `${core}/tests/fuzz/corpus/trim`]],
    // #188: sequencer commands of the fuzz target fuzz_seq
    ['fuzz_seq_replay', [`${core}/tests/fuzz/regressions/seq`, `${core}/tests/fuzz/corpus/seq`]],
  ];
}

/** #197: the test programs of `set(WP_MUTANT_TESTS …)` in packages/audio-core/CMakeLists.txt, which get the memory
 *  guard and the mutant switch; empty if the list is missing. */
export function cmakeMutantTests(cmake: string): string[] {
  const m = /set\(WP_MUTANT_TESTS\s([^)]*)\)/.exec(cmake);
  return m === null ? [] : m[1].split(/\s+/).filter((name) => name !== '');
}
