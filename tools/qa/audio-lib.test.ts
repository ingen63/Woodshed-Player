// #209: the audio library for other apps: its workflow, the manifests and the check of the tag. The archive itself is
// built and used by the workflow (tools/audio-lib/check.sh), not here.
//
// Run: node --test tools/qa/audio-lib.test.ts   (or `make test-tools`)
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { cargoWorkspace, catalog, packageManifest } from '../audio-lib/manifests.ts';
import { job, readRepo, repoRoot, run, write } from './test-support.ts';

const workflow = readRepo('.github/workflows/audio-release.yml');
const version = readRepo('tools/audio-lib/VERSION').trim();
const tag = (name: string) => run('bash', ['tools/audio-lib/package.sh', 'tag', name], repoRoot);

describe('#209 workflow of the audio library', () => {
  it('#209/AK1 its own tags, a release that is not «Latest», release.yml stays out', () => {
    assert.ok(workflow.includes("tags: ['audio-v*']"));
    assert.ok(readRepo('.github/workflows/release.yml').includes("tags: ['v*']"));
    const release = job(workflow, 'release');
    for (const part of [
      'needs: [build, check]',
      'gh release create',
      '--latest=false',
      '--verify-tag',
      '.tar.gz.sha256',
    ]) {
      assert.ok(release.includes(part), part);
    }
  });

  it('#209/AK4 the example app builds before the upload', () => {
    const build = job(workflow, 'build');
    const check = build.indexOf('tools/audio-lib/check.sh');
    assert.ok(check > build.indexOf('package.sh pack dist'));
    assert.ok(check < build.indexOf('actions/upload-artifact'));
    assert.ok(!build.includes('continue-on-error'));
  });

  it('#211/AK6 every system without a Mac builds its core first and the example app before the release', () => {
    const systems = (text: string) => [...text.matchAll(/\{ system: (\w+), os: \S+ \}/g)].map((m) => m[1]).sort();
    const core = job(workflow, 'core');
    const check = job(workflow, 'check');
    assert.deepEqual(systems(core), ['android', 'linux', 'windows']);
    assert.deepEqual(systems(check), systems(core));
    assert.ok(job(workflow, 'build').includes('needs: core'));
    assert.ok(check.includes('needs: build'));
    assert.ok(check.includes('tools/audio-lib/check.sh dist/woodshed-audio-*.tar.gz ${{ matrix.system }}'));
    for (const text of [core, check]) assert.ok(!text.includes('continue-on-error'));
  });

  it('#209/AK7 a run by hand publishes nothing', () => {
    assert.ok(workflow.includes('workflow_dispatch:'));
    assert.ok(job(workflow, 'release').includes("if: github.event_name == 'push'"));
    assert.ok(!job(workflow, 'build').includes('contents: write'));
  });

  it('#79 the same Emscripten version as release.yml', () => {
    const emsdk = (text: string) => /EMSDK_VERSION: (\S+)/.exec(text)?.[1];
    assert.equal(emsdk(workflow), emsdk(readRepo('.github/workflows/release.yml')));
  });
});

describe('#211 cores of the library', () => {
  const script = readRepo('tools/audio-lib/package.sh');
  const cores = /^CORES=\(\n([\s\S]*?)^\)$/m.exec(script)![1]!;
  // The brace lists of bash, at most one per line: a/{b,c}/d stands for a/b/d and a/c/d. No shell runs text of a file.
  const list = cores
    .trim()
    .split(/\s+/)
    .flatMap((line) => {
      const [, before, choices, after] = /^([^{}]*)\{([^{}]+)\}([^{}]*)$/.exec(line) ?? [];
      return choices === undefined ? [line] : choices.split(',').map((choice) => `${before}${choice}${after}`);
    });

  it('#211/AK5 AK7 a complete archive has the core of every folder the plugin looks in, and no other', () => {
    const plugin = readRepo('packages/tauri-audio/src/prebuilt.rs');
    const folders = new Set([...plugin.matchAll(/Some\("([^"]+)"\)/g)].map((m) => m[1]!));
    assert.deepEqual(new Set(list.map((file) => file.slice(0, file.lastIndexOf('/')))), folders);
    assert.equal(folders.size, 10);
  });

  it('#211/AK4 the core for macOS stays where 1.0.0 had it', () => {
    assert.ok(list.includes('macos/libwp_core.dylib'));
  });

  it('#211/AK7 packing without a core or a choice fails and names what is missing', () => {
    assert.match(run('bash', ['tools/audio-lib/package.sh', 'pack', 'x'], repoRoot).stderr, /usage/);
    assert.match(
      run('bash', ['tools/audio-lib/package.sh', 'core', 'solaris', 'x'], repoRoot).stderr,
      /unknown system/,
    );
    assert.ok(script.indexOf('missing, first: tools/audio-lib/package.sh core') < script.indexOf('core_macos "$core'));
  });

  it('#211/AK7 a failed build of the core ends the script, before it takes a library of an earlier build', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wp-audio-lib-'));
    try {
      write(dir, 'ndk/build/cmake/android.toolchain.cmake', '');
      write(
        dir,
        'ndk/toolchains/llvm/prebuilt/host/bin/llvm-strip',
        '#!/bin/sh\necho strip called >&2\nexit 9\n',
        0o755,
      );
      const core = (failing: string) => {
        write(dir, 'bin/cmake', `#!/bin/sh\n[ "$1" != "${failing}" ] || exit 7\n`, 0o755);
        const env = {
          ...process.env,
          ANDROID_NDK_HOME: join(dir, 'ndk'),
          PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
        };
        return run('bash', ['tools/audio-lib/package.sh', 'core', 'android', join(dir, 'out')], repoRoot, env);
      };
      assert.match(core('none').stderr, /strip called/); // the next step after a build that works
      for (const step of ['-S', '--build']) {
        const result = core(step);
        assert.notEqual(result.status, 0, step);
        assert.doesNotMatch(result.stderr, /strip called/, step);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('#211/AK7 the guide in the archive names every folder', () => {
    const readme = readRepo('tools/audio-lib/README.md');
    for (const folder of ['macos', 'ios', 'ios-simulator', 'android', 'linux/x86_64', 'windows/x86_64']) {
      assert.ok(readme.includes(`prebuilt/${folder}/`), folder);
    }
  });
});

describe('#209/AK5 tag and version', () => {
  it('the tag of VERSION passes', () => {
    const result = tag(`audio-v${version}`);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), version);
  });

  it('any other tag fails', () => {
    for (const name of ['audio-v99.0.0', `v${version}`, version, `audio-v${version}-beta.1`]) {
      assert.notEqual(tag(name).status, 0, name);
    }
  });
});

describe('#209/AK6 licence texts of the runtime of Emscripten in the WASM core', () => {
  const dir = 'tools/audio-lib/licenses/emscripten';
  const readme = readRepo(`${dir}/README.md`);

  it('every part linked into the core has its text, and package.sh copies them', () => {
    // from the link map of wp_core_web.wasm; dlmalloc is public domain
    const texts: Record<string, string> = {
      'emscripten/LICENSE': 'Emscripten authors',
      'musl/COPYRIGHT': 'Rich Felker',
      'libcxx/LICENSE.TXT': 'LLVM Exceptions',
      'libcxxabi/LICENSE.TXT': 'LLVM Exceptions',
      'libunwind/LICENSE.TXT': 'LLVM Exceptions',
      'compiler-rt/LICENSE.TXT': 'LLVM Exceptions',
    };
    for (const [file, part] of Object.entries(texts)) {
      assert.ok(existsSync(join(repoRoot, dir, file)), file);
      assert.ok(readRepo(`${dir}/${file}`).includes(part), file);
      assert.ok(readme.includes(`\`${file}\``), file);
    }
    assert.ok(readRepo('tools/audio-lib/package.sh').includes('"$here/licenses/emscripten" "$core/third_party/"'));
  });

  it('the texts are from the Emscripten version that builds the core', () => {
    const emsdk = /EMSDK_VERSION: (\S+)/.exec(workflow)![1]!;
    assert.ok(readme.includes(`Emscripten ${emsdk}.`), emsdk);
    assert.ok(readme.includes(`/tree/${emsdk}`), emsdk);
  });
});

describe('#209/AK2 manifests of the library', () => {
  const versions = catalog(readRepo('pnpm-workspace.yaml'));

  it('reads the catalog, quoted names too, and nothing after it', () => {
    const yaml = "packages:\n  - a\n\ncatalog:\n  '@x/y': 1.2.3\n  z: 4.5.6\n\noverrides:\n  q: 7.0.0\n";
    assert.deepEqual(
      [...catalog(yaml)],
      [
        ['@x/y', '1.2.3'],
        ['z', '4.5.6'],
      ],
    );
  });

  it('fixes the versions of the catalog, keeps the workspace, drops the scripts', () => {
    const source = {
      name: '@woodshed/a',
      scripts: { test: 'vitest run' },
      dependencies: { '@woodshed/b': 'workspace:*', vitest: 'catalog:' },
    };
    assert.deepEqual(packageManifest(source, '1.0.0', new Map([['vitest', '5.1.2']])), {
      name: '@woodshed/a',
      version: '1.0.0',
      dependencies: { '@woodshed/b': 'workspace:*', vitest: '5.1.2' },
    });
    assert.throws(() => packageManifest(source, '1.0.0', new Map()), /vitest is not in the catalog/);
  });

  it('every package of the library has its versions in the catalog and its packages in the library', () => {
    const list = /^PACKAGES=\((.*)\)$/m.exec(readRepo('tools/audio-lib/package.sh'))![1]!.split(' ');
    for (const name of list) {
      const source = JSON.parse(readRepo(`packages/${name}/package.json`)) as Record<string, Record<string, string>>;
      packageManifest(source, version, versions);
      for (const [dependency, range] of Object.entries({ ...source.dependencies, ...source.devDependencies })) {
        if (range === 'workspace:*') assert.ok(list.includes(dependency.replace('@woodshed/', '')), dependency);
      }
    }
  });

  it('the Cargo workspace has only the plugin and keeps the shared versions', () => {
    const cargo = cargoWorkspace(readRepo('Cargo.toml'));
    assert.match(cargo, /^members = \["packages\/tauri-audio"\]$/m);
    assert.ok(!cargo.includes('apps/'));
    assert.ok(cargo.includes('[workspace.dependencies]'));
  });
});
