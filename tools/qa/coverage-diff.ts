// Coverage of the changed lines (#8), ported from app/tool/coverage_diff.dart (#189): which share of the lines
// changed since BASE is run by tests, with the lines that are not. A hint, not a gate: exit code 0 except for wrong
// usage (2).
//
// Usage: node tools/qa/coverage-diff.ts [--base <commit>] [--root <repository>]
// Base defaults to origin/main. Compared are the commits since the base (`git diff base...HEAD`) and the working
// tree (`git diff base`), so uncommitted changes show up locally too. Reads the coverage file of `make coverage-run`.
import { execFileSync } from 'node:child_process';
import { changedLines, diffReport, measuredSource, MissingFileError, readCoverage } from './coverage.ts';

function git(root: string, args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

const args = process.argv.slice(2);
let base = 'origin/main';
let root = process.cwd();
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--base' && i + 1 < args.length) {
    base = args[++i] as string;
  } else if (args[i] === '--root' && i + 1 < args.length) {
    root = args[++i] as string;
  } else {
    console.error('usage: node tools/qa/coverage-diff.ts [--base <commit>] [--root <dir>]');
    process.exit(2);
  }
}
try {
  root = git(root, ['rev-parse', '--show-toplevel']).trim();
  git(root, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]);
} catch {
  console.error(`coverage diff: base "${base}" not found (set BASE=<commit>)`);
  process.exit(2);
}
const changed = new Map<string, Set<number>>();
for (const spec of [`${base}...HEAD`, base]) {
  for (const [file, lines] of changedLines(git(root, ['diff', '-U0', '--no-color', '--no-ext-diff', spec]))) {
    if (!measuredSource.test(file)) continue;
    const set = changed.get(file) ?? new Set<number>();
    changed.set(file, set);
    for (const n of lines) set.add(n);
  }
}
try {
  process.stdout.write(diffReport(changed, readCoverage(root), base));
} catch (err) {
  if (!(err instanceof MissingFileError)) throw err;
  console.error(`coverage diff: ${err.message}: ${err.path}`);
  process.exit(2);
}
