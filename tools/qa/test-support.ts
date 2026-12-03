// Helpers of the tool tests (#189): temporary directories, staged git repositories, running programs.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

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
