// #218: the helpers of the tool tests stay in their own repositories, whatever repository variables of git
// (GIT_DIR, GIT_WORK_TREE, …) the test run inherits, for example from a hook in a linked worktree.
//
// Run: node --test tools/qa/test-support.test.ts   (or `make test-tools`)
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { besides, git, initRepo, run, tempDir, write } from './test-support.ts';

describe('#218 test repositories', () => {
  let root: string;
  beforeEach(() => {
    root = tempDir('wp_test_support');
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('#218/AK2 inherited GIT_DIR and GIT_WORK_TREE leave the other repository unchanged', () => {
    const other = join(root, 'other');
    const own = join(root, 'own');
    mkdirSync(other);
    mkdirSync(own);
    initRepo(other);
    git(other, ['config', 'user.name', 'Owner']);
    write(other, 'a.txt', 'a\n');
    git(other, ['add', '-A']);
    git(other, ['commit', '-q', '-m', 'First']);
    const state = () => [
      readFileSync(join(other, '.git/config'), 'utf8'),
      git(other, ['for-each-ref']),
      git(other, ['log', '--format=%H %an']),
      git(other, ['status', '--porcelain']),
    ];
    const before = state();

    const support = JSON.stringify(besides(import.meta.url, 'test-support.ts'));
    const script = write(
      root,
      'child.mts',
      `const { git, initRepo, run, write } = await import(${support});
const own = process.argv[2];
initRepo(own);
write(own, 'b.txt', 'b\\n');
git(own, ['add', '-A']);
git(own, ['commit', '-q', '-m', 'Own']);
run('git', ['tag', 'base'], own, { ...process.env });
`,
    );
    const env = { ...process.env, GIT_DIR: join(other, '.git'), GIT_WORK_TREE: other };
    const child = run(process.execPath, [script, own], root, env);
    assert.equal(child.status, 0, child.stderr);

    assert.deepEqual(state(), before);
    assert.equal(git(own, ['log', '--format=%s', 'base']).trim(), 'Own');
  });
});
