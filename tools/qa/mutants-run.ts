// Mutation tests (#11): make mutants (everything) and make mutants-diff (the lines changed since BASE), ported from
// app/tool/mutants_run.dart (#189). Strategy, limits, test selection and open mutants: docs/TESTS.md
// «Mutationstests (#11)».
//
// Usage: node tools/qa/mutants-run.ts [--part all|core] [--base <commit>] [--jobs <n>] [--memory-mib <n>]
//                                     [--file <regex>] [--fresh] [--rerun | --exclusions-only]
//
// - Without --base: every mutant (make mutants), results in local/mutants/full/. With --base: only mutants on lines
//   changed since the base (`git diff base...HEAD` and the working tree), results in local/mutants/diff/.
// - core: builds packages/audio-core/build-mutants with Mull (Homebrew llvm or CC/CXX of the same major version as the
//   plugin) and ASan/UBSan like make sanitize, runs the self-test (#11/AK4) and every test program with mull-runner.
//   Tools: MULL_RUNNER, MULL_PLUGIN or MULL_DIR (default ~/.local/opt/mull, docs/TESTS.md).
// - --fresh forgets the Mull cache (local/mutants/core-cache-<hash>.db, one per state of packages/audio-core/src,
//   packages/audio-core/include and packages/audio-core/web, #138): by default a killed mutant stays killed while these
//   sources stay the same (new tests only add kills), the others run again.
// - --rerun (after new tests): the Mull cache already keeps detected mutants, so only the not detected and new ones
//   run; the flag is accepted for the same commands as before (#189: the Dart part that needed it is gone).
// - --exclusions-only (after a change to tools/mutants-exclude.txt): runs no mutant, applies the current exclusions to
//   the previous run again and writes the results anew.
// - --part dart (the Dart logic of the Flutter app) is gone since #189; the app is frozen.
//
// Writes summary.txt, missed.txt and results.json. Exit code 3 if a mutant is not detected (and not excluded with a
// reason in tools/mutants-exclude.txt), 2 on a usage or tool error, else 0.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { changedLines } from './coverage.ts';
import {
  applyExclusions,
  coreCacheName,
  counts,
  exitCodeFor,
  FormatError,
  mergeMutants,
  missedLine,
  mutantToJson,
  originalTestFailed,
  originalTestReport,
  parseExclusions,
  parseMullReport,
  parseResults,
  runLimited,
  summaryText,
  withoutExclusions,
  type Exclusion,
  type Mutant,
} from './mutants.ts';

/** Time limit of Mull: max(10 × baseline, minimum). */
const coreMinimumTimeoutMs = 20000;

/** Test programs of the core and their arguments (ctest in packages/audio-core/CMakeLists.txt, without the
 *  benchmarks). capi_tests and device_tests use miniaudio's null device, so parallel mutants open no audio device. */
function coreTestPrograms(core: string): [string, string[]][] {
  return [
    ['engine_tests', []],
    ['metronome_tests', []],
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
  ];
}

function usage(message: string): never {
  console.error(`mutants: ${message}`);
  console.error(
    'usage: node tools/qa/mutants-run.ts [--part all|core] [--base <commit>] [--jobs <n>] [--memory-mib <n>] ' +
      '[--file <regex>] [--fresh] [--rerun | --exclusions-only]',
  );
  process.exit(2);
}

/** The last [n] lines of [text]. */
const tail = (text: string, n: number): string => text.split('\n').slice(-n).join('\n');

let root = process.cwd();

function git(args: string[]): string {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout;
}

let part = 'all';
let base: string | null = null;
let jobs = 4;
let memoryMiB = 0;
let fileFilter: RegExp | null = null;
let fresh = false;
let rerun = false;
let exclusionsOnly = false;
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i] as string;
  const value = (): string => (i + 1 < argv.length ? (argv[++i] as string) : usage(`${a} needs a value`));
  switch (a) {
    case '--part':
      part = value();
      break;
    case '--base':
      base = value();
      break;
    case '--jobs':
      jobs = Number.parseInt(value(), 10) || 0;
      break;
    case '--memory-mib':
      memoryMiB = Number.parseInt(value(), 10) || 0;
      break;
    case '--file':
      fileFilter = new RegExp(value());
      break;
    case '--fresh':
      fresh = true;
      break;
    case '--rerun':
      rerun = true;
      break;
    case '--exclusions-only':
      exclusionsOnly = true;
      break;
    default:
      usage(`unknown argument ${a}`);
  }
}
if (part === 'dart') usage('--part dart is gone (#189): the Flutter app is frozen and no longer mutated');
if (!['all', 'core'].includes(part) || jobs < 1) usage('bad --part or --jobs');
if (rerun && exclusionsOnly) usage('--rerun or --exclusions-only, not both');
try {
  root = git(['rev-parse', '--show-toplevel']).trim();
  if (base !== null) git(['rev-parse', '--verify', '--quiet', `${base}^{commit}`]);
} catch {
  usage(`not in a git repository, or base "${base}" not found (set BASE=<commit>)`);
}
const out = `${root}/local/mutants/${base === null ? 'full' : 'diff'}`;
mkdirSync(out, { recursive: true });

let exclusions: Exclusion[];
try {
  exclusions = parseExclusions(readFileSync(`${root}/tools/mutants-exclude.txt`, 'utf8'));
} catch (e) {
  if (!(e instanceof FormatError)) throw e;
  console.error(`mutants: tools/mutants-exclude.txt: ${e.message}`);
  process.exit(2);
}

let changed: Map<string, Set<number>> | null = null;
if (base !== null) {
  changed = new Map();
  for (const spec of [`${base}...HEAD`, base]) {
    for (const [f, lines] of changedLines(git(['diff', '-U0', '--no-color', '--no-ext-diff', spec]))) {
      const set = changed.get(f) ?? new Set<number>();
      changed.set(f, set);
      for (const n of lines) set.add(n);
    }
  }
}

const all: Mutant[] = [];
const durationsMs = new Map<string, number>();
const notes: string[] = [];
const previousFile = `${out}/results.json`;
if (exclusionsOnly) {
  if (!existsSync(previousFile)) usage(`--exclusions-only needs a previous run (${previousFile})`);
  all.push(
    ...withoutExclusions(parseResults(readFileSync(previousFile, 'utf8'))).filter(
      (m) => m.part === 'core' && (fileFilter === null || fileFilter.test(m.file)),
    ),
  );
  notes.push('exclusions only: the previous run applied to tools/mutants-exclude.txt again, no mutant ran');
} else {
  if (rerun) notes.push('rerun: the Mull cache keeps detected mutants, the others ran again');
  const start = Date.now();
  all.push(...(await runCore()));
  durationsMs.set('core', Date.now() - start);
}
const excluded = applyExclusions(all, exclusions);
if (base === null && fileFilter === null) {
  // the entries of the frozen Flutter app (app/lib) match nothing since #189 and are not listed
  for (const e of exclusions.filter((x) => x.used === 0 && !x.file.startsWith('app/'))) {
    notes.push(
      `exclusion without a match (tools/mutants-exclude.txt:${e.lineNumber}): ${e.file} | ${e.mutator} | ${e.code}`,
    );
  }
}

const head = git(['rev-parse', 'HEAD']).trim();
const now = new Date();
const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().substring(0, 16);
const title =
  `Mutation tests (#11), ${base === null ? 'full run' : `lines changed since ${base}`}, ` +
  `${local}, at ${head.substring(0, 7)}, ${jobs} in parallel, ${excluded} excluded`;
const summary = summaryText(all, { title, durationsMs, notes });
writeFileSync(`${out}/summary.txt`, summary);
writeFileSync(
  `${out}/missed.txt`,
  all
    .filter((m) => m.outcome === 'survived')
    .map((m) => `${missedLine(m)}\n`)
    .join(''),
);
writeFileSync(
  `${out}/results.json`,
  JSON.stringify(
    {
      mode: base === null ? 'full' : 'diff',
      base,
      head,
      date: now.toISOString(),
      jobs,
      durations: Object.fromEntries([...durationsMs].map(([k, v]) => [k, Math.floor(v / 1000)])),
      counts: Object.fromEntries(counts(all)),
      mutants: all.map(mutantToJson),
    },
    null,
    2,
  ),
);
process.stdout.write(summary);
console.log(`results: ${out.substring(root.length + 1)}/`);
process.exit(exitCodeFor(all));

// ---------------------------------------------------------------------------------------------
// C++ core with Mull
// ---------------------------------------------------------------------------------------------

function which(name: string): string | null {
  const r = spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' });
  const p = r.stdout.trim();
  return r.status === 0 && p !== '' ? p : null;
}

/** A path without spaces for the build: Mull's AST check splits the recorded compiler command line at spaces
 *  (CMakeLists.txt, WP_MULL_PLUGIN). */
function spaceFreeRoot(): string {
  if (!root.includes(' ')) return root;
  let hash = 7;
  for (let i = 0; i < root.length; i++) hash = (hash * 31 + root.charCodeAt(i)) & 0xffffff;
  const link = `${tmpdir()}/wp-mutants-${hash.toString(16)}`;
  let exists = false;
  try {
    exists = lstatSync(link).isSymbolicLink();
  } catch {
    exists = false;
  }
  if (exists && readlinkSync(link) !== root) {
    unlinkSync(link);
    exists = false;
  }
  if (!exists) symlinkSync(root, link);
  return link;
}

/** Every file below [dir], relative to [from]. */
function listFiles(dir: string, from: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).substring(from.length + 1));
}

async function runCore(): Promise<Mutant[]> {
  const env = process.env;
  const mullDir = env.MULL_DIR ?? `${env.HOME}/.local/opt/mull`;
  let cc = env.MULL_CC ?? env.CC;
  let cxx = env.MULL_CXX ?? env.CXX;
  if (cc === undefined && process.platform === 'darwin') {
    const llvm = spawnSync('brew', ['--prefix', 'llvm'], { encoding: 'utf8' }).stdout.trim();
    cc = `${llvm}/bin/clang`;
    cxx = `${llvm}/bin/clang++`;
  }
  cc ??= 'clang';
  cxx ??= 'clang++';
  const version = spawnSync(cc, ['--version'], { encoding: 'utf8' }).stdout ?? '';
  const major = /clang version (\d+)/.exec(version)?.[1] ?? null;
  const runner =
    env.MULL_RUNNER ??
    (existsSync(`${mullDir}/bin/mull-runner`)
      ? `${mullDir}/bin/mull-runner`
      : (which('mull-runner') ?? which(`mull-runner-${major}`)));
  const plugin =
    env.MULL_PLUGIN ??
    [
      `${mullDir}/lib/mull-ir-frontend-${major}`,
      `/usr/lib/mull-ir-frontend-${major}`,
      `/usr/local/lib/mull-ir-frontend-${major}`,
    ].find((p) => existsSync(p)) ??
    null;
  if (runner === null || plugin === null || major === null) {
    console.error(
      `mutants: Mull not found (mull-runner: ${runner ?? '-'}, plugin for clang ${major ?? '?'}: ${plugin ?? '-'}). ` +
        'Installation: docs/TESTS.md «Mutationstests (#11)».',
    );
    process.exit(2);
  }

  const src = spaceFreeRoot();
  const core = `${src}/packages/audio-core`;
  const build = `${core}/build-mutants`;
  const reports = `${out}/core`;
  rmSync(reports, { recursive: true, force: true });
  mkdirSync(reports, { recursive: true });
  let ranges = '';
  if (changed !== null) {
    const lines: string[] = [];
    for (const [file, set] of changed) {
      if (!/^packages\/audio-core\/(src|web)\/.*\.(c|cc|cpp|h|hpp|mm)$/.test(file)) continue;
      for (const n of [...set].sort((a, b) => a - b)) lines.push(`${src}/${file}:${n}`);
    }
    if (lines.length === 0) {
      notes.push('core: no changed lines in packages/audio-core/src or packages/audio-core/web');
      return [];
    }
    ranges = `${reports}/ranges.txt`.replace(root, src);
    writeFileSync(ranges, `${lines.join('\n')}\n`);
  }

  console.log(`core: Mull ${plugin.split('/').pop()}, ${cc}`);
  const step = (what: string, cmd: string[]): void => {
    const r = spawnSync(cmd[0] as string, cmd.slice(1), { encoding: 'utf8', maxBuffer: 256 << 20 });
    if (r.status !== 0) {
      console.error(tail(`${r.stdout}${r.stderr}`, 30));
      console.error(`mutants: ${what} failed`);
      process.exit(2);
    }
  };

  const flags = '-g -O1';
  step('cmake (packages/audio-core/build-mutants)', [
    'cmake',
    '-S',
    core,
    '-B',
    build,
    '-DCMAKE_BUILD_TYPE=Debug',
    `-DCMAKE_C_FLAGS_DEBUG=${flags}`,
    `-DCMAKE_CXX_FLAGS_DEBUG=${flags}`,
    `-DCMAKE_OBJCXX_FLAGS_DEBUG=${flags}`,
    `-DCMAKE_C_COMPILER=${cc}`,
    `-DCMAKE_CXX_COMPILER=${cxx}`,
    `-DWP_MULL_PLUGIN=${plugin}`,
    `-DWP_MULL_RANGES=${ranges}`,
    // like make sanitize (#57): the workflow runs every core test under ASan and UBSan, so a mutant that writes
    // outside a buffer is detected there
    '-DWP_SANITIZE=address,undefined',
    // No coverage filter: Mull's filter skipped functions the tests do execute (Engine::apply in engine_tests,
    // everything in the shared library for capi_tests). Every test program runs every mutant linked into it; the
    // cache keeps reruns short.
    '-DWP_COVERAGE=OFF',
  ]);
  step('build (packages/audio-core/build-mutants)', ['cmake', '--build', build, '-j', `${availableParallelism()}`]);

  // #138: one cache per state of the mutated sources; caches of other states are removed
  const sources = new Map<string, Uint8Array>();
  for (const dir of ['packages/audio-core/src', 'packages/audio-core/include', 'packages/audio-core/web']) {
    for (const rel of listFiles(`${src}/${dir}`, src)) sources.set(rel, readFileSync(`${src}/${rel}`));
  }
  const cacheDir = `${src}/local/mutants`;
  mkdirSync(cacheDir, { recursive: true });
  const cacheName = coreCacheName(sources);
  const cache = `${cacheDir}/${cacheName}`;
  for (const name of readdirSync(cacheDir)) {
    if (!statSync(`${cacheDir}/${name}`).isFile()) continue;
    if (name.startsWith('core-cache') && (fresh || !name.startsWith(cacheName))) unlinkSync(`${cacheDir}/${name}`);
  }
  const runEnv: NodeJS.ProcessEnv = {
    ...process.env,
    WP_TEST_MEMORY_LIMIT_MB: `${memoryMiB > 0 ? memoryMiB : 1024}`,
    // leaks off on every platform (LeakSanitizer does not run on macOS): the same mutants count and exit with an
    // error code instead of abort(): on macOS every abort writes a crash report
    ASAN_OPTIONS: 'halt_on_error=1:abort_on_error=0:detect_leaks=0',
    UBSAN_OPTIONS: `print_stacktrace=0:halt_on_error=1:abort_on_error=0:suppressions='${core}/tests/sanitizer/ubsan.supp'`,
  };
  const realSrc = realpathSync(src);
  const lineCache = new Map<string, string[]>();
  const sourceLine = (rel: string, line: number): string => {
    let lines = lineCache.get(rel);
    if (lines === undefined) {
      lines = existsSync(`${root}/${rel}`) ? readFileSync(`${root}/${rel}`, 'utf8').split('\n') : [];
      lineCache.set(rel, lines);
    }
    return line >= 1 && line <= lines.length ? (lines[line - 1] as string).trim() : '';
  };

  const mull = async (name: string, args: string[], minimumTimeoutMs = coreMinimumTimeoutMs, cachePath?: string) => {
    const r = spawnSync(
      runner,
      [
        '--workers',
        `${jobs}`,
        '--timeout',
        '300000', // warm-up and baseline run; the mutants get --minimum-timeout
        '--minimum-timeout',
        `${minimumTimeoutMs}`,
        ...(cachePath === undefined ? ['--no-cache'] : ['--cache-path', cachePath]),
        '--reporters',
        'Elements',
        '--report-dir',
        reports,
        '--report-name',
        name,
        '--allow-surviving',
        '--no-output',
        '--ld-search-path',
        build,
        `${build}/${name}`,
        ...args,
      ],
      { env: runEnv, encoding: 'utf8', maxBuffer: 256 << 20 },
    );
    const text = `${r.stdout}${r.stderr}`;
    writeFileSync(`${reports}/${name}.log`, text);
    const json = `${reports}/${name}.json`;
    if (r.status === 0 && text.includes('No mutants found')) return [];
    if (r.status !== 0 || !existsSync(json)) {
      console.error(tail(text, 15));
      if (originalTestFailed(text)) {
        // #103: Mull shows nothing of the failed test (--no-output); run it again by itself, in the same directory
        // and with the same environment as mull-runner
        const again = await runLimited(`${build}/${name}`, args, {
          cwd: process.cwd(),
          timeoutMs: 5 * 60 * 1000,
          memoryMiB: 4096,
          env: runEnv,
        });
        const report = originalTestReport(`${build}/${name}`, args, again);
        writeFileSync(`${reports}/${name}.original.log`, `${report}\n`);
        console.error(report);
      }
      console.error(`mutants: mull-runner ${name} failed`);
      process.exit(2);
    }
    return parseMullReport(readFileSync(json, 'utf8'), [root, src, realSrc], sourceLine);
  };

  // #11/AK4: an endless loop that fills memory ends through the memory guard (killed), one without memory through the
  // time limit (timeout); the run goes on.
  if (changed === null) {
    const start = Date.now();
    const self = await mull('mutants_selftest', [], 5000);
    // the two loops (fill: memory, count: time) have the same source line
    const fill = self.filter((m) => m.mutator === 'cxx_add_assign_to_sub_assign').map((m) => m.outcome);
    if (fill.length !== 2 || !fill.includes('killed') || !fill.includes('timeout')) {
      console.error(
        `mutants: self-test failed, expected one killed (memory guard) and one timeout: ${fill.join(', ')}`,
      );
      process.exit(2);
    }
    notes.push(
      `self-test (#11/AK4): memory mutant killed, endless loop timeout, ${Math.floor((Date.now() - start) / 1000)} s`,
    );
    console.log(notes[notes.length - 1]);
  }

  const found: Mutant[] = [];
  for (const [name, args] of coreTestPrograms(core)) {
    const start = Date.now();
    const ms = await mull(name, args, coreMinimumTimeoutMs, cache);
    console.log(
      `core: ${name} ${ms.length} mutants, ${ms.filter((m) => m.outcome === 'survived').length} not detected, ` +
        `${Math.floor((Date.now() - start) / 1000)} s`,
    );
    found.push(...ms);
  }
  return mergeMutants(found.filter((m) => fileFilter === null || fileFilter.test(m.file)));
}
