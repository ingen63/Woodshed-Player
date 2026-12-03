// Checks the line coverage of the C++ core against tools/coverage-min (#8), ported from app/tool/coverage_check.dart
// (#189).
//
// Usage: node tools/qa/coverage-check.ts [--root <repository>]
// Reads packages/audio-core/build-cov/lcov.info (written by `make coverage-run`).
// Exit code 0: every part with a minimum reaches it; 1: a part is below the minimum; 2: coverage data or
// tools/coverage-min missing, or wrong usage.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { evaluate, failures, FormatError, MissingFileError, parseMinimum, readCoverage, report } from './coverage.ts';

const args = process.argv.slice(2);
let root = process.cwd();
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--root' && i + 1 < args.length) {
    root = args[++i] as string;
  } else {
    console.error('usage: node tools/qa/coverage-check.ts [--root <dir>]');
    process.exit(2);
  }
}
root = resolve(root);
try {
  let minText: string;
  try {
    minText = readFileSync(`${root}/tools/coverage-min`, 'utf8');
  } catch {
    throw new MissingFileError('minimum missing', `${root}/tools/coverage-min`);
  }
  const e = evaluate(parseMinimum(minText), readCoverage(root));
  process.stdout.write(report(e));
  process.exit(failures(e).length === 0 ? 0 : 1);
} catch (err) {
  if (err instanceof MissingFileError) console.error(`coverage check: ${err.message}: ${err.path}`);
  else if (err instanceof FormatError) console.error(`coverage check: ${err.message}`);
  else throw err;
  process.exit(2);
}
