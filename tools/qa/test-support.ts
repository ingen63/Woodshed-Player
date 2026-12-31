// Helpers of the tool tests (#189): temporary directories, staged git repositories, running programs.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// #218: repository variables of git (GIT_DIR, GIT_WORK_TREE, …), inherited for example from a hook in a linked worktree,
// would send the git calls of the tests to that repository. Every program the tests start gets this environment.
for (const name of spawnSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' }).stdout.split('\n')) {
  if (name !== '') delete process.env[name];
}

/** Path of a file next to the calling module ([url] is its import.meta.url). */
export function besides(url: string, rel: string): string {
  return fileURLToPath(new URL(rel, url));
}

/** Repository root (two levels above tools/qa/). */
export const repoRoot = realpathSync(fileURLToPath(new URL('../..', import.meta.url)));

/** A new temporary directory with symbolic links resolved. */
export function tempDir(prefix: string): string {
  return realpathSync(mkdtempSync(join(tmpdir(), `${prefix}-`)));
}

/** Writes [text] to [rel] below [root], creating the folders; [mode] sets the file mode. */
export function write(root: string, rel: string, text: string, mode?: number): string {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  if (mode !== undefined) chmodSync(path, mode);
  return path;
}

export interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Runs a program and returns exit code and output; never throws for a failing program. */
export function run(cmd: string, args: string[], cwd: string, env?: NodeJS.ProcessEnv, input?: string): RunResult {
  const r = spawnSync(cmd, args, { cwd, env: env ?? process.env, encoding: 'utf8', input, maxBuffer: 64 << 20 });
  if (r.error !== undefined) throw r.error;
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** Runs git in [root] and throws when it fails. */
export function git(root: string, args: string[]): string {
  const r = run('git', args, root);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
}

/** A new git repository with a test identity and no signing. */
export function initRepo(root: string): void {
  git(root, ['init', '-q', '-b', 'main']);
  git(root, ['config', 'user.email', 'test@example.invalid']);
  git(root, ['config', 'user.name', 'Test']);
  git(root, ['config', 'commit.gpgsign', 'false']);
}

/** Whether [variable] makes its resource required (#125): unset or empty → false, `1` → true; any other value fails. */
export function isRequired(variable: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const value = env[variable] ?? '';
  if (value === '') return false;
  if (value === '1') return true;
  throw new Error(`${variable}=${value} is not allowed: use 1 (required) or leave it empty (skip)`);
}

/** Call at the start of a test body: `if (!needs(t, ...)) return;`. Whether the test can run; without the resource
 *  it is skipped with [reason], or fails if [variable] is 1 (#125). */
export function needs(
  t: { skip(message?: string): void },
  variable: string,
  available: boolean,
  reason: string,
): boolean {
  const required = isRequired(variable);
  if (available) return true;
  if (required) throw new Error(`${reason}, but ${variable}=1 requires it`);
  t.skip(`${reason} (set ${variable}=1 to require it)`);
  return false;
}

/** Whether [program] is on the path. */
export function hasProgram(program: string): boolean {
  return spawnSync('which', [program]).status === 0;
}

/** The job [name] of [workflow] up to the next job; throws if it is missing. */
export function job(workflow: string, name: string): string {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  if (start === -1) throw new Error(`job ${name} missing`);
  const rest = workflow.substring(start + 1);
  const next = /\n {2}[a-z-]+:\n/.exec(rest.substring(1));
  return next === null ? rest : rest.substring(0, next.index + 1);
}

/** Reads a file of the repository. */
export function readRepo(path: string): string {
  return readFileSync(join(repoRoot, path), 'utf8');
}
