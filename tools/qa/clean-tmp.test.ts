// tools/clean-tmp.sh: removes what aborted test runs left in the temp directory, nothing else. Ported from
// app/tool/clean_tmp_test.dart (#189).
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'node:test';
import { repoRoot, run, tempDir } from './test-support.ts';

const script = join(repoRoot, 'tools/clean-tmp.sh');

/** A directory [name] in [tmp] with one file; [old] sets both to two hours ago. */
function entry(tmp: string, name: string, old = true): string {
  const d = join(tmp, name);
  mkdirSync(d);
  const f = join(d, 'f');
  writeFileSync(f, 'x');
  if (old) {
    const t = new Date(Date.now() - 2 * 3600 * 1000);
    utimesSync(f, t, t);
    utimesSync(d, t, t);
  }
  return d;
}

it('old leftovers go; recent ones, the mutation cache and foreign entries stay', (t) => {
  const tmp = tempDir('clean_tmp_test');
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const gone = [entry(tmp, 'flutter_tools.abc123'), entry(tmp, 'wp_ui_testXYZ'), entry(tmp, 'wp-run-123')];
  const stay = [
    entry(tmp, 'flutter_tools.recent', false),
    entry(tmp, 'wp-mutants-6a8f7d'),
    entry(tmp, 'com.example.other'),
    entry(tmp, 'flutter_toolsx'),
  ];
  const r = run(script, [], tmp, { ...process.env, TMPDIR: tmp });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes('removed 3 entries'));
  for (const d of gone) assert.equal(existsSync(d), false, d);
  for (const d of stay) assert.equal(existsSync(d), true, d);
});

it('-n only lists', (t) => {
  const tmp = tempDir('clean_tmp_test');
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const d = join(tmp, 'flutter_tools.old');
  mkdirSync(d);
  utimesSync(d, new Date(2020, 0, 1), new Date(2020, 0, 1));
  const r = run(script, ['-n'], tmp, { ...process.env, TMPDIR: tmp });
  assert.ok(r.stdout.includes('would remove 1 entries'));
  assert.equal(existsSync(d), true);
});
