// Random tests (#10/AK1, AK2), as app/test/property/property.dart: every property runs over many cases of a seeded
// Random; the failure names the case seed, so it can be repeated exactly. No extra package.
//
// - WP_PROPERTY_CASES: number of random cases per property (default `defaultCases`); a property may scale it.
// - WP_PROPERTY_SEED: seed of the run (default `defaultSeed`); case i uses `caseSeed(runSeed, i)`.
// The random numbers differ from Dart's `Random`, so the regression seeds of the Flutter app do not carry over; each
// of them has a named regression test with the reduced input (docs/TESTS.md, «Gefundene Fehler»).
import { it } from 'vitest';
import { Random } from './random.ts';

export const defaultCases = 100;
export const defaultSeed = 20261119;

/** Seed of case `index` in a run with `runSeed`, as in property.dart. */
export function caseSeed(runSeed: number, index: number): number {
  return Number((BigInt(runSeed) * 1000003n + BigInt(index) * 7919n + 12345n) & 0x7fffffffn);
}

/** The run configuration from the environment (or a given one). */
export function propertyConfig(env: { readonly [k: string]: string | undefined } = environment()): {
  cases: number;
  seed: number;
} {
  const cases = Number.parseInt(env['WP_PROPERTY_CASES'] ?? '', 10);
  const seed = Number.parseInt(env['WP_PROPERTY_SEED'] ?? '', 10);
  return { cases: cases > 0 ? cases : defaultCases, seed: Number.isNaN(seed) ? defaultSeed : seed };
}

function environment(): { readonly [k: string]: string | undefined } {
  const p = (globalThis as { process?: { env: { [k: string]: string | undefined } } }).process;
  return p?.env ?? {};
}

/** Defines a test that checks `body` for every case seed. `scale` multiplies the number of cases (at least 1). */
export function property(
  name: string,
  body: (random: Random) => void | Promise<void>,
  o: { scale?: number; timeout?: number } = {},
): void {
  const config = propertyConfig();
  const cases = Math.max(1, Math.round(config.cases * (o.scale ?? 1)));
  it(
    name,
    async () => {
      for (let i = 0; i < cases; i++) {
        const seed = caseSeed(config.seed, i);
        try {
          await body(new Random(seed));
        } catch (e) {
          throw new Error(
            `property "${name}" failed for case seed ${seed} (case ${i}, run seed ${config.seed}): ${String(e)}`,
            { cause: e },
          );
        }
      }
    },
    o.timeout,
  );
}

/** Picks one element. */
export function pick<T>(r: Random, items: readonly T[]): T {
  return items[r.nextInt(items.length)] as T;
}
