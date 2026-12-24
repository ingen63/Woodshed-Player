// #57, #10, #58, #13, #59, #11, #64, #77, #67, #79, #89, #88, #125, #60, #189: actionlint, contract native/WASM,
// sanitizer, fuzzing, network check, checks, bench and mutation runs in .github/workflows/test-quality.yml and the
// make targets they call. The runs themselves happen on GitHub; this test pins down when they start and what they
// run. Ported from app/test/test_quality_workflow_test.dart (#189); the checks of the Flutter jobs (macos, windows,
// linux, web, property) are gone with them.
//
// Run: node --test tools/qa/workflow.test.ts   (or `make test-tools`)
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { hasProgram, job, needs, readRepo, repoRoot, run, tempDir, write } from './test-support.ts';

const workflow = readRepo('.github/workflows/test-quality.yml');
const pages = readRepo('.github/workflows/pages.yml');
const makefile = readRepo('Makefile');
const docs = readRepo('docs/TESTS.md');

function has(text: string, needle: string, message?: string): void {
  assert.ok(text.includes(needle), message ?? `missing: ${needle}`);
}

function hasNot(text: string, needle: string, message?: string): void {
  assert.ok(!text.includes(needle), message ?? `unexpected: ${needle}`);
}

/** The recipe of one make target, up to the next blank line. */
function recipe(name: string): string {
  const target = makefile.substring(makefile.indexOf(`\n${name}:`));
  return target.substring(0, target.indexOf('\n\n'));
}

/** One step of a job: from `      - name: <prefix>` up to the next step. */
function step(j: string, prefix: string): string {
  const start = j.indexOf(`      - name: ${prefix}`);
  assert.notEqual(start, -1, `step ${prefix} missing`);
  const next = j.indexOf('\n      - ', start + 1);
  return next === -1 ? j.substring(start) : j.substring(start, next);
}

/**
 * #79: what keeps the workflows from using one fixed Emscripten version. Empty when every workflow sets
 * `EMSDK_VERSION` exactly once, installs and activates emsdk only with it (never `latest` or a literal version), all
 * workflows agree and docs/TESTS.md names only that version.
 */
export function emsdkProblems(workflows: Map<string, string>, tests: string): string[] {
  const problems: string[] = [];
  const versions = new Set<string>();
  for (const [name, text] of workflows) {
    const settings = [...text.matchAll(/EMSDK_VERSION: *(\S+)/g)];
    if (settings.length !== 1) problems.push(`${name} sets EMSDK_VERSION ${settings.length} times`);
    for (const s of settings) {
      const version = s[1]!;
      if (!/^\d+\.\d+\.\d+$/.test(version)) problems.push(`${name}: EMSDK_VERSION ${version} is not fixed`);
      versions.add(version);
    }
    const calls = [...text.matchAll(/emsdk" (install|activate) (\S+)/g)];
    if (calls.length === 0) problems.push(`${name} installs no Emscripten`);
    for (const c of calls) if (c[2] !== '"$EMSDK_VERSION"') problems.push(`${name}: ${c[0]}`);
    if (text.includes('latest >')) problems.push(`${name} uses latest`);
  }
  if (versions.size !== 1) problems.push(`versions differ: ${[...versions].join(', ')}`);
  const documented = new Set([...tests.matchAll(/Emscripten (\d+\.\d+\.\d+)/g)].map((m) => m[1]!));
  const same =
    documented.size > 0 &&
    [...versions].every((v) => documented.has(v)) &&
    [...documented].every((v) => versions.has(v));
  if (!same) problems.push(`docs/TESTS.md names ${[...documented].join(', ')}, workflows ${[...versions].join(', ')}`);
  return problems;
}

/**
 * #89: what keeps one job (or workflow) from taking emsdk from the cache. Empty when `actions/cache` keeps
 * `${{ runner.temp }}/emsdk` under a key with the runner OS and `EMSDK_VERSION`, before the install step, and the
 * install step only runs without a cache hit.
 */
export function emsdkCacheProblems(text: string): string[] {
  const problems: string[] = [];
  const cache =
    /- name: [^\n]*\n(?:\s+if: [^\n]*\n)?\s+id: (\S+)\n\s+uses: actions\/cache@v\d+\n\s+with:\n\s+path: \$\{\{ runner\.temp \}\}\/emsdk\n(?:\s+#[^\n]*\n)?\s+key: ([^\n]+)\n/.exec(
      text,
    );
  if (cache === null) return ['no actions/cache for runner.temp/emsdk'];
  const key = cache[2]!;
  if (!key.includes('${{ env.EMSDK_VERSION }}')) problems.push(`key ${key} without EMSDK_VERSION`);
  if (!key.includes('${{ runner.os }}')) problems.push(`key ${key} without the runner OS`);
  const install = /- name: Install Emscripten[^\n]*\n\s+if: ([^\n]*)\n\s+run: \|\n\s+git clone/.exec(text);
  if (install === null) {
    problems.push('install step without condition');
  } else {
    if (install.index < cache.index) problems.push('install before the cache');
    const hit = `steps.${cache[1]}.outputs.cache-hit != 'true'`;
    if (!install[1]!.includes(hit)) problems.push(`install runs also on a cache hit: ${install[1]}`);
  }
  return problems;
}

const pushJobs = ['checks', 'sanitize', 'contract', 'network-free'];
const nightlyJobs = ['sanitize-thread', 'fuzz', 'bench', 'mutants-diff', 'core-windows', 'tauri'];

/** #125: every variable that makes a resource required (TypeScript, C++ and the frozen Flutter app). */
const requiredVariables = [
  'WP_MACOS_CORE_REQUIRED',
  'WP_AUDIO_DEVICE_REQUIRED',
  'WP_PYTHON_REQUIRED',
  'WP_ACTIONLINT_REQUIRED',
  'WP_OPTIMIZED_BUILD_REQUIRED',
  'WP_LAME_REQUIRED',
  'WP_WINDOWS_REQUIRED',
];

describe('#57/AK1 ASan and UBSan', () => {
  it('make sanitize builds packages/audio-core/build-asan with address,undefined', () => {
    has(makefile, '\nsanitize:\n');
    hasNot(makefile, 'sanitize:      ; $(call not_yet');
    has(makefile, '-B packages/audio-core/build-asan -DCMAKE_BUILD_TYPE=Debug -DWP_SANITIZE=address,undefined');
    has(makefile, 'ctest --test-dir packages/audio-core/build-asan');
  });

  it('runs on Linux on a push to main that changes packages/audio-core/, and by hand', () => {
    has(workflow, 'branches: [main]');
    has(workflow, 'workflow_dispatch:');
    const changes = job(workflow, 'changes');
    has(changes, "if: github.event_name == 'push'");
    has(changes, '^(packages/audio-core/|Makefile$|');
    const sanitize = job(workflow, 'sanitize');
    has(sanitize, 'runs-on: ubuntu-latest');
    has(sanitize, "needs.changes.outputs.core == 'true'");
    has(sanitize, "github.event_name == 'workflow_dispatch'");
    has(sanitize, 'run: make sanitize\n');
  });
});

describe('#57/AK2 ThreadSanitizer', () => {
  it('make sanitize-thread builds packages/audio-core/build-tsan with thread', () => {
    has(makefile, '\nsanitize-thread:\n');
    has(makefile, '-B packages/audio-core/build-tsan -DCMAKE_BUILD_TYPE=Debug -DWP_SANITIZE=thread');
  });

  it('runs nightly only after a new commit, and by hand', () => {
    has(workflow, 'schedule:');
    has(workflow, "- cron: '17 2 * * *'");
    const gate = job(workflow, 'nightly-gate');
    has(gate, "if: github.event_name == 'schedule'");
    has(gate, '--event schedule --status success');
    has(gate, 'if [ "$last" = "$GITHUB_SHA" ]');
    const tsan = job(workflow, 'sanitize-thread');
    has(tsan, 'runs-on: ubuntu-latest');
    has(tsan, "needs.nightly-gate.outputs.run == 'true'");
    has(tsan, "github.event_name == 'workflow_dispatch'");
    has(tsan, 'run: make sanitize-thread\n');
  });
});

describe('#10/AK4, AK9 fuzzing', () => {
  it('make fuzz builds packages/audio-core/build-fuzz with libFuzzer, ASan and UBSan', () => {
    has(makefile, '\nfuzz: fuzz-build\n');
    hasNot(makefile, 'fuzz:          ; $(call not_yet');
    has(makefile, '-DWP_SANITIZE=address,undefined');
    has(makefile, '-DWP_FUZZ=ON');
    // regressions and the checked-in start corpus first, new corpus files in the build folder
    has(makefile, '$(FUZZ_DIR)/corpus/$$t packages/audio-core/tests/fuzz/regressions/$$t');
    has(makefile, 'packages/audio-core/tests/fuzz/corpus/$$t');
    has(makefile, '-artifact_prefix=');
  });

  it('runs nightly only after a new commit, and by hand; findings fail and are kept', () => {
    const fuzz = job(workflow, 'fuzz');
    has(fuzz, 'runs-on: ubuntu-latest');
    has(fuzz, "needs.nightly-gate.outputs.run == 'true'");
    has(fuzz, "github.event_name == 'workflow_dispatch'");
    has(fuzz, 'run: make fuzz FUZZ_SECONDS=');
    has(fuzz, 'if: failure()');
    has(fuzz, 'actions/upload-artifact@');
    has(fuzz, 'packages/audio-core/build-fuzz/artifacts/');
  });

  it('#201/AK1, AK2 every target fits into the time limit of the job, with 15 min to spare', () => {
    const fuzz = job(workflow, 'fuzz');
    const targets = /\nFUZZ_TARGETS \?= ([^\n]+)/.exec(makefile)?.[1]?.trim().split(/\s+/) ?? [];
    const seconds = Number(/run: make fuzz FUZZ_SECONDS=(\d+)/.exec(fuzz)?.[1]);
    const limit = Number(/timeout-minutes: (\d+)/.exec(fuzz)?.[1]);
    assert.ok(targets.length >= 4, `targets: ${targets.join(' ')}`);
    assert.ok(seconds > 0 && limit > 0, `FUZZ_SECONDS ${seconds}, timeout-minutes ${limit}`);
    assert.ok(
      (targets.length * seconds) / 60 + 15 <= limit,
      `${targets.length} targets x ${seconds} s + 15 min exceed timeout-minutes: ${limit}`,
    );
    has(docs, `${targets.length} × ${seconds / 60} min`, 'docs/TESTS.md names targets and minutes of the night');
  });
});

describe('#205 LLVM of the job checks', () => {
  it('#205/AK2, AK3 compiler, coverage tools and run-clang-tidy share one major version', () => {
    const checks = job(workflow, 'checks');
    const major = (re: RegExp, what: string): string => {
      const m = re.exec(checks);
      assert.ok(m, `${what} missing in the job checks`);
      return m[1]!;
    };
    const versions = {
      CC: major(/\n +CC: clang-(\d+)\n/, 'CC'),
      CXX: major(/\n +CXX: clang\+\+-(\d+)\n/, 'CXX'),
      LLVM_COV: major(/\n +LLVM_COV: llvm-cov-(\d+)\n/, 'LLVM_COV'),
      LLVM_PROFDATA: major(/\n +LLVM_PROFDATA: llvm-profdata-(\d+)\n/, 'LLVM_PROFDATA'),
      RUN_TIDY: major(/RUN_TIDY=run-clang-tidy-(\d+)/, 'RUN_TIDY'),
      'apt clang': major(/apt-get install [^\n]*\bclang-(\d+)\b/, 'apt clang'),
      'apt llvm': major(/apt-get install [^\n]*\bllvm-(\d+)\b/, 'apt llvm'),
      'apt clang-tidy': major(/apt-get install [^\n]*\bclang-tidy-(\d+)\b/, 'apt clang-tidy'),
    };
    const compiler = versions.CC;
    for (const [name, version] of Object.entries(versions))
      assert.equal(version, compiler, `${name} is ${version}, the compiler clang-${compiler}`);
    assert.match(checks, /runs-on: ubuntu-latest/);
    // clang-format and clang-tidy stay on the major version of Homebrew llvm (pipx)
    assert.match(workflow, /LLVM_TOOLS_VERSION: '\d+\.\*'/);
    has(step(checks, 'LLVM tools'), 'pipx install "clang-tidy==$LLVM_TOOLS_VERSION"');
    has(docs, `Kern mit clang-${compiler}`, 'docs/TESTS.md names the version of the compiler');
  });
});

describe('#67 fuzz inputs against the WASM core', () => {
  it('#67/AK1, AK3 the WASM build replays regressions and start corpus in make test-wasm', () => {
    // the same replay tests as natively (fuzz_<target>_replay, regressions first, whole folders)
    const web = readRepo('packages/audio-core/web/web.cmake');
    has(web, 'include(tests/fuzz/fuzz.cmake)');
    assert.ok(web.indexOf('include(tests/fuzz/fuzz.cmake)') > web.indexOf('include(tests/reference.cmake)'));
    has(
      readRepo('packages/audio-core/tests/fuzz/fuzz.cmake'),
      '${WP_FUZZ_DIR}/regressions/${name} ${WP_FUZZ_DIR}/corpus/${name}',
    );
    has(readRepo('packages/audio-core/tests/fuzz/replay_main.cpp'), 'fs::directory_iterator(arg)');
    has(recipe('test-wasm-compare'), 'ctest --test-dir packages/audio-core/build-wasm');
  });

  it('#67/AK2, AK3 make fuzz-wasm runs every input of make fuzz under Node.js', () => {
    const target = recipe('fuzz-wasm');
    assert.ok(target.startsWith('\nfuzz-wasm: fuzz-wasm-build\n'));
    has(recipe('fuzz-wasm-build'), 'emcmake cmake -S packages/audio-core -B $(FUZZ_WASM_DIR)');
    has(target, 'packages/audio-core/tests/fuzz/regressions/$$t');
    has(target, 'packages/audio-core/tests/fuzz/corpus/$$t');
    // the corpus grown by make fuzz, if there is one
    has(target, '$(FUZZ_DIR)/corpus/$$t');
    has(target, 'node "fuzz_$${t}_replay.js" "$$@"');
    has(target, 'exit 1');
  });

  it('#67/AK2 runs nightly in the fuzz job after make fuzz, Emscripten fixed', () => {
    const fuzz = job(workflow, 'fuzz');
    const native = fuzz.indexOf('run: make fuzz FUZZ_SECONDS=');
    const emsdk = fuzz.indexOf('emsdk" install "$EMSDK_VERSION"');
    const wasm = fuzz.indexOf('make fuzz-wasm\n');
    assert.notEqual(native, -1);
    assert.ok(emsdk > native);
    assert.ok(wasm > emsdk);
    has(fuzz, 'emsdk_env.sh');
    hasNot(fuzz, 'install latest');
    has(fuzz, 'packages/audio-core/build-wasm/fuzz_*_replay.log');
  });
});

describe('#88 native fuzz findings against the WASM core', () => {
  const fuzz = job(workflow, 'fuzz');

  it('#88/AK1 make fuzz-wasm-findings replays every input of packages/audio-core/build-fuzz/artifacts/<target>/ on its own under Node.js', () => {
    const target = recipe('fuzz-wasm-findings');
    assert.ok(target.startsWith('\nfuzz-wasm-findings: fuzz-wasm-build\n'));
    has(target, 'for t in $(FUZZ_TARGETS); do');
    has(target, 'for f in $(FUZZ_DIR)/artifacts/$$t/*; do');
    has(target, 'node "fuzz_$${t}_replay.js" "$(CURDIR)/$$f"');
  });

  it('#88/AK1 after a native finding the WASM steps still run', () => {
    const native = step(fuzz, 'make fuzz ');
    has(native, 'id: native');
    has(native, 'run: make fuzz FUZZ_SECONDS=');
    // cache and install of emsdk run after a failed step as well
    has(step(fuzz, 'Emscripten from the cache'), 'if: ${{ !cancelled() }}');
    has(step(fuzz, 'Install Emscripten'), "if: ${{ !cancelled() && steps.emsdk.outputs.cache-hit != 'true' }}");
    const findings = step(fuzz, 'Inputs of the native finding');
    has(findings, "if: ${{ !cancelled() && steps.native.outcome == 'failure' }}");
    has(findings, 'emsdk_env.sh');
    has(findings, '\n          make fuzz-wasm-findings');
    assert.ok(fuzz.indexOf('make fuzz-wasm-findings') > fuzz.indexOf('run: make fuzz FUZZ_SECONDS='));
    // the full replay of #67 stays for nights without a finding
    has(step(fuzz, 'The same inputs against the WASM core'), "if: steps.native.outcome == 'success'");
  });

  it('#88/AK2 one result per input in the log and in the artifact', () => {
    const target = recipe('fuzz-wasm-findings');
    has(makefile, 'FUZZ_FINDINGS_REPORT  = $(FUZZ_WASM_DIR)/fuzz_findings_wasm.txt');
    has(target, 'echo "fuzz_$$t: $$name: finding under WASM: $$result" | tee -a "$(FUZZ_FINDINGS_REPORT)"');
    has(target, 'result="no"');
    has(target, 'result="yes (exit $$rc)"');
    has(target, 'result="yes (timeout after');
    // an empty artifacts folder is reported, not silently skipped
    has(target, 'no inputs in $(FUZZ_DIR)/artifacts/');
    const upload = step(fuzz, 'Inputs of the finding');
    has(upload, 'if: failure()');
    has(upload, 'packages/audio-core/build-wasm/fuzz_findings_wasm.txt');
    has(upload, 'packages/audio-core/build-wasm/fuzz_*_finding_*.log');
    has(upload, 'packages/audio-core/build-fuzz/artifacts/');
  });

  it('#88/AK3 the job stays red while the native finding exists', () => {
    // make fuzz fails the step on a finding, nothing hides that failure
    has(recipe('fuzz'), 'exit 1');
    hasNot(fuzz, 'continue-on-error');
    // the WASM result only reports: no exit code of its own turns the job green or red
    const target = recipe('fuzz-wasm-findings');
    hasNot(target, '; exit');
    hasNot(target, '$(PIPEFAIL)');
    hasNot(fuzz, 'success()');
    hasNot(fuzz, 'always()');
  });
});

describe('#58/AK6 network check', () => {
  it('make network-free runs the check, its tests and the #37 test', () => {
    has(makefile, '\nnetwork-free:\n');
    hasNot(makefile, 'call not_yet,58');
    const body = recipe('network-free');
    has(body, 'dart app/tool/network_free.dart');
    has(body, 'tool/network_free_test.dart');
    // #58/AK5: without an account no HttpClient (#37/AK2) stays part of the check
    has(body, 'test/sync_app_test.dart');
  });

  it('runs on every push to main without a path filter, and by hand', () => {
    const j = job(workflow, 'network-free');
    has(j, "github.event_name == 'push'");
    has(j, "github.event_name == 'workflow_dispatch'");
    hasNot(j, 'needs:');
    has(j, 'runs-on: ubuntu-latest');
    has(j, 'run: make network-free\n');
  });
});

describe('#59/AK5 performance and load tests nightly, not on every push', () => {
  it('make bench runs the core cases with label bench', () => {
    has(makefile, '\nbench:\n');
    has(makefile, '-B packages/audio-core/build-bench -DCMAKE_BUILD_TYPE=Release -DWP_BENCH=ON');
    has(makefile, 'ctest --test-dir packages/audio-core/build-bench -L bench');
    // make test never runs them: the core registers them only with WP_BENCH
    const cmake = readRepo('packages/audio-core/CMakeLists.txt');
    has(cmake, 'if(WP_BENCH)\n  add_test(NAME bench_stretch');
    has(cmake, 'option(WP_BENCH "Register the performance and load tests (#59)" OFF)');
  });

  it('the bench job runs nightly and puts the values with machine and date into the summary', () => {
    const bench = job(workflow, 'bench');
    has(bench, "needs.nightly-gate.outputs.run == 'true'");
    has(bench, 'run: make bench\n');
    has(bench, 'packages/audio-core/build-bench/bench.txt');
    has(bench, 'date -u');
    has(bench, 'lscpu');
    has(bench, 'GITHUB_STEP_SUMMARY');
    for (const push of pushJobs) hasNot(job(workflow, push), 'make bench', push);
  });
});

describe('#11/AK1, AK5 mutation tests', () => {
  it('make mutants and make mutants-diff run the mutation tool', () => {
    hasNot(makefile, 'mutants:       ; $(call not_yet');
    has(makefile, '\nmutants: clean-tmp\n\tnode tools/qa/mutants-run.ts --jobs $(MUTANTS_JOBS)');
    has(makefile, '\nmutants-diff: clean-tmp\n\tnode tools/qa/mutants-run.ts --base $(BASE) --jobs');
    has(makefile, 'BASE ?= origin/main');
    assert.ok(existsSync(join(repoRoot, 'tools/qa/mutants.test.ts')));
  });

  it('test runs first remove what aborted runs left in the temp directory', () => {
    has(makefile, '\nclean-tmp:\n\t@tools/clean-tmp.sh\n');
    for (const target of ['test:', 'mutants:', 'mutants-diff:']) has(makefile, `\n${target} clean-tmp`, target);
  });

  it('the mutants-diff job runs nightly against the last nightly run and reports the missed', () => {
    const j = job(workflow, 'mutants-diff');
    has(j, 'mull-project/mull');
    has(j, '--event schedule --status success');
    has(j, "--before='3 days ago'");
    has(j, 'make mutants-diff BASE=');
    has(j, 'local/mutants/diff/summary.txt');
    has(j, 'GITHUB_STEP_SUMMARY');
    for (const push of pushJobs) hasNot(job(workflow, push), 'mutants', push);
  });
});

describe('#60/AK2, #189 the core with MSVC nightly, desktop=true', () => {
  it('core-windows: core with MSVC and ctest on the null device', () => {
    const win = job(workflow, 'core-windows');
    has(win, 'runs-on: windows-latest');
    has(win, "WP_AUDIO_BACKEND: 'null'");
    has(win, 'cmake -S packages/audio-core -B packages/audio-core/build -A x64');
    has(win, 'ctest --test-dir packages/audio-core/build -C Release');
  });

  it('by hand with desktop=true only the desktop jobs run', () => {
    has(workflow, '      desktop:\n');
    for (const name of ['core-windows', 'tauri']) {
      has(job(workflow, name), "(github.event_name == 'workflow_dispatch' && inputs.desktop)", name);
    }
    for (const name of [...pushJobs, 'ts']) {
      has(job(workflow, name), "(github.event_name == 'workflow_dispatch' && !inputs.desktop)", name);
    }
  });

  it('the smoke script takes the program of the build', () => {
    const app = readRepo('tools/smoke_app.sh');
    // #161: WP_SMOKE=1, or «google» as second argument
    has(app, 'mode=${2:-1}');
    has(app, 'WP_SMOKE=$mode "$bin"');
    has(app, '*) bin="$app" ;;');
  });
});

describe('#13/AK3 checks on Linux on every push with a code change', () => {
  it('changes reports code changes', () => {
    const changes = job(workflow, 'changes');
    has(changes, 'code: ${{ steps.diff.outputs.code }}');
    has(
      changes,
      `echo "code=$(has '^(packages/audio-core/|app/|tools/|Makefile$|\\.github/workflows/|CHANGELOG(\\.en)?\\.md$)')"`,
    );
  });

  it('format, lint, tests and coverage of the core and the tools', () => {
    const checks = job(workflow, 'checks');
    has(checks, 'runs-on: ubuntu-latest');
    has(checks, "needs.changes.outputs.code == 'true'");
    has(checks, "github.event_name == 'workflow_dispatch'");
    has(checks, 'run: make format-check\n');
    has(checks, 'run: make lint\n');
    has(checks, 'make coverage-run');
    // the minimum comes from tools/coverage-min through the check of #8
    has(checks, 'node tools/qa/coverage-check.ts');
    has(checks, 'set -o pipefail');
  });

  it('#189/AK3 Flutter only for the cross test of the sync and the network check (until #182), same version as pages.yml', () => {
    const installs = [...workflow.matchAll(/subosito\/flutter-action/g)].length;
    assert.equal(installs, 2);
    has(job(workflow, 'ts'), 'subosito/flutter-action');
    has(job(workflow, 'network-free'), 'subosito/flutter-action');
    for (const gone of ['macos', 'windows', 'linux', 'web', 'property']) {
      assert.throws(() => job(workflow, gone), /missing/, gone);
    }
    const version = /FLUTTER_VERSION: ([\d.]+)/;
    assert.equal(version.exec(workflow)![1], version.exec(pages)![1]);
    hasNot(workflow, 'channel: stable');
    hasNot(readRepo('.github/workflows/spike-bench.yml'), 'flutter');
  });

  it('#189/AK1 make test, lint and format-check call no Flutter or Dart', () => {
    for (const target of ['test', 'lint', 'format-check', 'coverage-run', 'test-tools']) {
      const r = run(
        'make',
        ['-n', '--no-print-directory', target, 'TEST_TS=', 'LINT_TS=', 'FORMAT_CHECK_TS='],
        repoRoot,
      );
      assert.equal(r.status, 0, r.stderr);
      assert.doesNotMatch(r.stdout, /\b(flutter|dart) /, target);
    }
    // #189/AK5: the cross test of the sync needs Flutter and is not part of make test
    assert.doesNotMatch(makefile, /\nTEST_TS +\?=[^\n]*test-sync-cross/);
    has(makefile, '\ntest-sync-cross: ts-deps\n');
  });
});

describe('#117 no native iOS app', () => {
  it('no iOS build, no simulator run', () => {
    hasNot(workflow, 'flutter build ios');
    hasNot(workflow, 'simulator');
    hasNot(makefile, 'test-ios');
    assert.ok(!existsSync(join(repoRoot, 'app/ios')));
    assert.ok(!existsSync(join(repoRoot, 'app/packages/wp_core/ios')));
    assert.ok(!existsSync(join(repoRoot, 'tools/ios_sim_test.sh')));
    hasNot(readRepo('.claude/hooks/after-commit.sh'), 'flutter build ios');
  });

  it('mutation tests on the diff run as a nightly job (#11)', () => {
    has(workflow, '# - mutants-diff: mutation tests');
    has(job(workflow, 'mutants-diff'), 'needs: nightly-gate');
  });
});

describe('#77 contract native and WASM', () => {
  it('#77/AK1 runs on Linux on a push that changes packages/audio-core/, and by hand', () => {
    const contract = job(workflow, 'contract');
    has(contract, 'runs-on: ubuntu-latest');
    has(contract, 'needs: changes');
    has(contract, "needs.changes.outputs.core == 'true'");
    has(contract, "github.event_name == 'workflow_dispatch'");
    // packages/audio-core/ is part of the core path filter of «changes»
    has(job(workflow, 'changes'), `echo "core=$(has '^(packages/audio-core/|`);
  });

  it('#77/AK1 first the native reference cases, then the WASM compare', () => {
    const contract = job(workflow, 'contract');
    const emsdk = contract.indexOf('emsdk" install "$EMSDK_VERSION"');
    const native = contract.indexOf('run: make reference-native\n');
    const wasm = contract.indexOf('make test-wasm-compare\n');
    assert.notEqual(emsdk, -1);
    assert.ok(native > emsdk);
    assert.ok(wasm > native);
    has(contract, 'emsdk_env.sh');
    // make reference-native writes the dump the WASM run reads
    has(
      recipe('reference-native'),
      'packages/audio-core/build/reference_tests --dump packages/audio-core/build/reference_native.bin',
    );
    const compare = recipe('test-wasm-compare');
    has(compare, 'test -f packages/audio-core/build/reference_native.bin');
    has(compare, 'emcmake cmake -S packages/audio-core -B packages/audio-core/build-wasm');
    has(compare, 'ctest --test-dir packages/audio-core/build-wasm');
    // locally the same order in one target
    has(makefile, '\ntest-wasm: reference-native\n\t@$(MAKE) --no-print-directory test-wasm-compare\n');
  });

  it('#77/AK2 the WASM run compares with 1e-6 and checks every C API function', () => {
    const reference = readRepo('packages/audio-core/tests/reference.cmake');
    has(reference, 'add_test(NAME reference_tests COMMAND reference_tests --compare ${WP_REFERENCE_DUMP})');
    has(reference, '"${CMAKE_CURRENT_SOURCE_DIR}/build/reference_native.bin"');
    has(reference, 'add_test(NAME reference_api_coverage');
    has(readRepo('packages/audio-core/tests/reference_tests.cpp'), 'constexpr double kContractTolerance = 1e-6;');
  });

  it('#77 Emscripten in a fixed version, the one in docs/TESTS.md', () => {
    const version = /EMSDK_VERSION: (\d+\.\d+\.\d+)/.exec(workflow);
    assert.notEqual(version, null);
    has(docs, `Emscripten ${version![1]}`);
    hasNot(job(workflow, 'contract'), 'install latest');
  });
});

describe('#79 one fixed Emscripten version in all workflows', () => {
  const workflows = new Map([
    ['test-quality.yml', workflow],
    ['pages.yml', pages],
  ]);

  it('#79/AK1 the jobs and pages.yml install EMSDK_VERSION, none latest', () => {
    assert.deepEqual(emsdkProblems(workflows, docs), []);
    for (const name of ['fuzz', 'contract']) {
      has(job(workflow, name), 'emsdk" install "$EMSDK_VERSION"', name);
      has(job(workflow, name), 'emsdk" activate "$EMSDK_VERSION"', name);
    }
    const deploy = job(pages, 'deploy');
    has(deploy, 'emsdk" install "$EMSDK_VERSION"');
    has(deploy, 'emsdk" activate "$EMSDK_VERSION"');
  });

  it('#79/AK2 one place per workflow, same version, as in docs/TESTS.md', () => {
    const versions = new Set<string>();
    for (const text of workflows.values()) {
      assert.equal([...text.matchAll(/EMSDK_VERSION:/g)].length, 1);
      // workflow-wide env, not inside a job
      versions.add(/^ {2}EMSDK_VERSION: (\d+\.\d+\.\d+) /m.exec(text)![1]!);
    }
    assert.equal(versions.size, 1);
    has(docs, `Emscripten ${[...versions][0]}`);
  });

  it('#79/AK3 the check fails on latest or a differing version', () => {
    const variant = (name: string, text: string): Map<string, string> => new Map([...workflows, [name, text]]);
    const failsWith = (name: string, text: string, tests = docs): void =>
      assert.notDeepEqual(emsdkProblems(variant(name, text), tests), []);
    failsWith('pages.yml', pages.replace('install "$EMSDK_VERSION"', 'install latest'));
    failsWith('test-quality.yml', workflow.replace('activate "$EMSDK_VERSION"', 'activate latest'));
    failsWith('test-quality.yml', workflow.replace('install "$EMSDK_VERSION"', 'install 7.0.0'));
    failsWith('pages.yml', pages.replace('EMSDK_VERSION: 7.0.0', 'EMSDK_VERSION: 6.0.0'));
    failsWith(
      'pages.yml',
      pages.replace(
        '    runs-on: ubuntu-latest\n',
        '    runs-on: ubuntu-latest\n    env:\n      EMSDK_VERSION: 7.0.0\n',
      ),
    );
    assert.notDeepEqual(emsdkProblems(workflows, docs.replace('Emscripten 7.0.0', 'Emscripten 6.0.0')), []);
  });
});

describe('#89 emsdk from the cache', () => {
  it('#89/AK1 contract and fuzz use the cached emsdk, key with version', () => {
    for (const name of ['contract', 'fuzz']) assert.deepEqual(emsdkCacheProblems(job(workflow, name)), [], name);
    // the other install of EMSDK_VERSION uses the same cache
    assert.deepEqual(emsdkCacheProblems(job(pages, 'deploy')), []);
  });

  it('#89/AK2 a new EMSDK_VERSION means a new key and a new install', () => {
    const contract = job(workflow, 'contract');
    has(contract, 'key: emsdk-${{ runner.os }}-${{ env.EMSDK_VERSION }}');
    assert.notDeepEqual(emsdkCacheProblems(contract.replace('${{ env.EMSDK_VERSION }}', '7.0.0')), []);
    assert.notDeepEqual(
      emsdkCacheProblems(contract.replace("if: steps.emsdk.outputs.cache-hit != 'true'", 'if: always()')),
      [],
    );
    assert.notDeepEqual(emsdkCacheProblems(contract.replace('actions/cache@', 'actions/other@')), []);
  });

  it('#89/AK4 only the official actions/cache, no third-party emsdk action', () => {
    for (const text of [workflow, pages]) hasNot(text, 'setup-emsdk');
  });
});

describe('#13/AK8 nightly jobs: gate, nightly=true, own concurrency group', () => {
  it('workflow_dispatch has the boolean input nightly', () => {
    has(workflow, '  workflow_dispatch:\n    inputs:\n      nightly:\n');
    has(workflow, 'type: boolean');
  });

  it('every nightly job: after a new commit, or by hand with nightly', () => {
    for (const name of nightlyJobs) {
      const j = job(workflow, name);
      has(j, 'needs: nightly-gate', name);
      has(j, "(github.event_name == 'workflow_dispatch' && inputs.nightly)", name);
      has(j, "(github.event_name == 'schedule' && needs.nightly-gate.outputs.run == 'true')", name);
    }
  });

  it('nightly runs have their own group, only pushes are cancelled', () => {
    has(workflow, "(github.event_name == 'schedule' || inputs.nightly) && 'nightly'");
    has(workflow, "cancel-in-progress: ${{ github.event_name == 'push' }}");
  });
});

describe('#13/AK9 run summary', () => {
  it('coverage, coverage-diff and the overview page', () => {
    const checks = job(workflow, 'checks');
    has(checks, 'node tools/qa/coverage-diff.ts --base');
    has(checks, '>> "$GITHUB_STEP_SUMMARY"');
    has(checks, 'cat coverage-check.txt');
    has(checks, 'cat coverage-diff.txt');
    // overview page of #12 as an artifact, its summary in the run summary
    has(checks, 'name: test-quality-report');
    has(checks, 'local/test-quality/report/');
    has(checks, 'make -s report');
    has(checks, 'cat report-summary.md');
    has(checks, 'issues: read');
    has(checks, 'GH_TOKEN: ${{ github.token }}');
    // the tools in TypeScript need Node.js (#189)
    has(checks, 'actions/setup-node@');
  });
});

describe('#64 actionlint in make lint', () => {
  it('#64/AK1 fixed version with checksum in the workflow, documented', () => {
    const version = /ACTIONLINT_VERSION: (\d+\.\d+\.\d+)/.exec(workflow);
    assert.notEqual(version, null);
    assert.match(workflow, /ACTIONLINT_SHA256: [0-9a-f]{64}/);
    has(docs, `\`actionlint\` ${version![1]}`);
    has(docs, 'brew install actionlint');
  });

  it('#64/AK2 make lint checks every file in .github/workflows/', () => {
    has(makefile, '\nlint: lint-core lint-workflows\n');
    has(makefile, '\nlint-workflows:\n\t"$(ACTIONLINT)" $(wildcard .github/workflows/*.yml .github/workflows/*.yaml)');
  });

  it('#64/AK3 the Linux job checks installs actionlint and runs make lint', () => {
    const checks = job(workflow, 'checks');
    has(checks, 'runs-on: ubuntu-latest');
    has(checks, 'sha256sum -c');
    has(checks, 'echo "ACTIONLINT=$RUNNER_TEMP/actionlint/actionlint"');
    // installed before make lint runs
    assert.ok(checks.indexOf('ACTIONLINT=') < checks.indexOf('run: make lint\n'));
  });

  it('#64/AK4 a deliberate error in a workflow is reported', (t) => {
    const actionlint = process.env.ACTIONLINT ?? 'actionlint';
    const available = actionlint.includes('/') ? existsSync(actionlint) : hasProgram(actionlint);
    if (!needs(t, 'WP_ACTIONLINT_REQUIRED', available, 'actionlint not installed')) return;
    assert.equal(run(actionlint, ['--version'], repoRoot).status, 0);
    const dir = tempDir('wp_actionlint');
    try {
      const good = join(dir, 'good.yml');
      const bad = join(dir, 'bad.yml');
      writeFileSync(
        good,
        'on: push\njobs:\n  x:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo "${{ github.sha }}"\n',
      );
      writeFileSync(
        bad,
        'on: push\njobs:\n  x:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo "${{ github.no_such_property }}"\n',
      );
      const ok = run(actionlint, [good], dir);
      assert.equal(ok.status, 0, ok.stdout);
      const found = run(actionlint, [bad], dir);
      assert.notEqual(found.status, 0);
      has(found.stdout, 'no_such_property');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('#125 jobs with a resource make its tests required', () => {
  it('#125/AK4 checks: Python, actionlint and LAME; bench: optimized build', () => {
    const checks = job(workflow, 'checks');
    has(checks, "WP_PYTHON_REQUIRED: '1'");
    has(checks, "WP_ACTIONLINT_REQUIRED: '1'");
    has(checks, "WP_LAME_REQUIRED: '1'");
    has(job(workflow, 'bench'), "WP_OPTIMIZED_BUILD_REQUIRED: '1'");
  });

  it('#125/AK4 only the variables of #125, each with the value 1', () => {
    const set = [...workflow.matchAll(/(WP_[A-Z_]+_REQUIRED): *'?([^'\s]*)'?/g)];
    assert.ok(set.length > 0);
    for (const m of set) {
      assert.ok(requiredVariables.includes(m[1]!), m[1]);
      assert.equal(m[2], '1', m[1]);
    }
  });

  it('#125/AK5 docs/TESTS.md lists every variable with its tests', () => {
    for (const v of requiredVariables) has(docs, `\`${v}\``, v);
    for (const file of ['site.test.ts', 'release.test.ts', 'workflow.test.ts', 'capi_tests.cpp', 'bench_tests.cpp']) {
      has(docs, file, file);
    }
  });
});

describe('#210 pages.yml waits for the uploaded artifact', () => {
  /** Runs the script with a `gh` that gives the next of [answers] on each call (the last one again and again). */
  function wait(answers: string[], seconds: number): { status: number | null; stdout: string; calls: string[] } {
    const dir = tempDir('wp_wait_artifact');
    try {
      answers.forEach((a, i) => write(dir, `answer${i + 1}`, a));
      const gh = [
        '#!/bin/sh',
        'cd "$FAKE_GH"',
        'echo "$*" >>calls',
        'n=$(wc -l <calls | tr -d " ")',
        `[ "$n" -le ${answers.length} ] || n=${answers.length}`,
        'if grep -q "^FAIL" "answer$n"; then exit 1; fi',
        'cat "answer$n"',
      ].join('\n');
      write(dir, 'bin/gh', `${gh}\n`, 0o755);
      const r = run('bash', [join(repoRoot, 'tools/wait_artifact.sh'), 'github-pages-2'], repoRoot, {
        ...process.env,
        PATH: `${join(dir, 'bin')}:${process.env['PATH']}`,
        FAKE_GH: dir,
        GITHUB_REPOSITORY: 'owner/repo',
        GITHUB_RUN_ID: '42',
        WAIT_ARTIFACT_SECONDS: String(seconds),
        WAIT_ARTIFACT_INTERVAL: '0.05',
      });
      return { ...r, calls: readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('#210/AK1 waits while the artifact is missing, the request fails or it disappears again', () => {
    const listed = 'github-pages-1\ngithub-pages-2\n';
    const r = wait(['', 'FAIL', 'github-pages-1\n', listed, '', listed], 30);
    assert.equal(r.status, 0, r.stdout);
    assert.equal(r.calls.length, 8); // three times in a row from the 6th call on
    has(r.calls[0]!, 'repos/owner/repo/actions/runs/42/artifacts');
  });

  it('#210/AK2 gives up after the limit and names the artifact; a similar name does not count', () => {
    // 2, not 1: bash counts whole seconds, so a limit of 1 s can be over after the first call
    const r = wait(['github-pages-1\ngithub-pages-22\ngithub-pages\n'], 2);
    assert.equal(r.status, 1);
    has(r.stdout, '::error::');
    has(r.stdout, '«github-pages-2»');
    assert.ok(r.calls.length > 1);
  });

  it('#210/AK3 each attempt has its own artifact name, the same in upload, wait and deploy', () => {
    const deploy = job(pages, 'deploy');
    has(deploy, '          name: github-pages-${{ github.run_attempt }}\n');
    has(deploy, 'run: tools/wait_artifact.sh "github-pages-$GITHUB_RUN_ATTEMPT"');
    has(deploy, '          artifact_name: github-pages-${{ github.run_attempt }}\n');
  });

  it('#210/AK4 the wait is between upload and deployment, and may read the list', () => {
    const deploy = job(pages, 'deploy');
    const at = ['actions/upload-pages-artifact@', 'tools/wait_artifact.sh', 'actions/deploy-pages@'].map((s) =>
      deploy.indexOf(s),
    );
    assert.ok(at[0]! > 0 && at[0]! < at[1]! && at[1]! < at[2]!, at.join(', '));
    has(deploy, '      actions: read');
    hasNot(step(deploy, 'Wait until the artifact is listed'), 'continue-on-error');
  });
});
