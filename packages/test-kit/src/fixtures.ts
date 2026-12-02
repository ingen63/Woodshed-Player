// #172 (docs/UMBAUPLAN-TAURI.md, M5): the fixtures of M0 (packages/test-kit/fixtures) for the tests of the new stack.
// Read with the file system of Node (Vitest), without the types of Node: only the two calls needed here.

interface NodeFs {
  readdirSync(dir: URL, options: { withFileTypes: true }): { name: string; isDirectory(): boolean }[];
  readFileSync(path: URL): Uint8Array;
}

function nodeFs(): NodeFs {
  const process = (globalThis as unknown as { process: { getBuiltinModule(name: string): unknown } }).process;
  return process.getBuiltinModule('node:fs') as NodeFs;
}

/** Folder of the fixtures. */
export const fixturesDir = new URL('../fixtures/', import.meta.url);

/** Every file below `dir` (relative to the fixtures, e.g. `opfs/WoodshedPlayer`), by name with «/». */
export function readFixtures(dir: string): Map<string, Uint8Array> {
  const fs = nodeFs();
  const found: [string, URL][] = [];
  const walk = (url: URL, prefix: string) => {
    for (const e of fs.readdirSync(url, { withFileTypes: true })) {
      if (e.isDirectory()) walk(new URL(`${e.name}/`, url), `${prefix}${e.name}/`);
      else found.push([prefix + e.name, new URL(e.name, url)]);
    }
  };
  walk(new URL(`${dir}/`, fixturesDir), '');
  return new Map(found.map(([name, url]) => [name, new Uint8Array(fs.readFileSync(url))]));
}
