// #209: writes the manifests of the audio library into its folder (called by package.sh):
//   node tools/audio-lib/manifests.ts <repository> <library> <version> <commit>
// - VERSION.json: version and commit (#209/AK5)
// - Cargo.toml: the Cargo workspace of the repository with the plugin as its only member
// - packages/*/package.json: the version, fixed versions instead of «catalog:», without the scripts (the tests stay
//   behind). «workspace:*» stays: the app takes the packages into its own pnpm workspace.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

type Json = Record<string, unknown>;

/** The versions under `catalog:` of a pnpm-workspace.yaml. */
export function catalog(yaml: string): Map<string, string> {
  const block = /^catalog:\n((?: {2}.*\n)+)/m.exec(yaml)?.[1] ?? '';
  return new Map([...block.matchAll(/^ {2}'?([^':]+)'?: (\S+)$/gm)].map((m) => [m[1]!, m[2]!]));
}

/** The package.json of a package as the library carries it. */
export function packageManifest(source: Json, version: string, versions: Map<string, string>): Json {
  const result: Json = { ...source, version };
  delete result['scripts'];
  for (const field of ['dependencies', 'devDependencies']) {
    const entries = Object.entries((source[field] ?? {}) as Record<string, string>);
    if (entries.length === 0) continue;
    result[field] = Object.fromEntries(
      entries.map(([name, range]) => {
        if (range !== 'catalog:') return [name, range];
        const fixed = versions.get(name);
        if (fixed === undefined) throw new Error(`${name} is not in the catalog of pnpm-workspace.yaml`);
        return [name, fixed];
      }),
    );
  }
  return result;
}

/** The Cargo workspace of the library: only the plugin. */
export function cargoWorkspace(source: string): string {
  const result = source
    .replace(/^#.*\n/gm, '')
    .replace(/^members = .*$/m, 'members = ["packages/tauri-audio"]')
    .replace(/^exclude = .*\n/m, '');
  if (!result.includes('members = ["packages/tauri-audio"]')) throw new Error('Cargo.toml: no members line');
  return result;
}

function main([root, library, version, commit]: string[]): void {
  if (!root || !library || !version || !commit)
    throw new Error('usage: manifests.ts <repository> <library> <version> <commit>');
  const json = (value: Json): string => `${JSON.stringify(value, null, 2)}\n`;
  writeFileSync(join(library, 'VERSION.json'), json({ version, commit }));
  writeFileSync(join(library, 'Cargo.toml'), cargoWorkspace(readFileSync(join(root, 'Cargo.toml'), 'utf8')));
  const versions = catalog(readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8'));
  for (const name of readdirSync(join(library, 'packages'))) {
    if (name === 'audio-core') continue; // not a pnpm package
    const path = join(library, 'packages', name, 'package.json');
    writeFileSync(path, json(packageManifest(JSON.parse(readFileSync(path, 'utf8')) as Json, version, versions)));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
