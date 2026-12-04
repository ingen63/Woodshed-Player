// #50, #41: the published privacy policy and terms, the site build (site/build_site.py) with and without the web
// app, the Pages workflow and the documents that describe platforms, cloud and hosting. Ported from
// app/test/about_test.dart and app/test/web_hosting_test.dart (#189); the About dialog and the service worker of the
// Flutter app stay with it.
//
// Run: node --test tools/qa/site.test.ts   (or `make test-tools`)
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { hasProgram, needs, readRepo, repoRoot, run, tempDir } from './test-support.ts';

const repositoryUrl = 'https://github.com/ingen63/Woodshed-Player';
const docs = ['docs/DATENSCHUTZ.md', 'docs/NUTZUNGSBEDINGUNGEN.md'];
const personPlaceholders = new Set(['{{CONTROLLER_NAME}}', '{{CONTROLLER_ADDRESS}}', '{{CONTACT_EMAIL}}']);
const secrets = {
  CONTROLLER_NAME: 'Test Person',
  CONTROLLER_ADDRESS: 'Teststrasse 1, 0000 Testort',
  CONTACT_EMAIL: 'test@example.org',
};
const python = hasProgram('python3');

/** site/build_site.py into <tmp>/out with only [env] and the PATH (no other variable of the caller). */
function build(tmp: string, extra: string[], env: Record<string, string> = secrets) {
  return run('python3', ['-I', join(repoRoot, 'site/build_site.py'), join(tmp, 'out'), ...extra], tmp, {
    PATH: process.env.PATH ?? '',
    ...env,
  });
}

describe('#50 texts', () => {
  for (const path of docs) {
    const text = readRepo(path);

    it(`#50/AK3 ${path} has no square-bracket placeholders`, () => {
      // Square brackets are only allowed as Markdown links: [text](url).
      assert.deepEqual(
        [...text.matchAll(/\[[^\]]*\](?!\()/g)].map((m) => m[0]),
        [],
      );
    });

    it(`#50/AK3 ${path} keeps only the person placeholders`, () => {
      const found = new Set([...text.matchAll(/\{\{[^}]*\}\}/g)].map((m) => m[0]));
      assert.deepEqual(
        [...found].filter((p) => !personPlaceholders.has(p)),
        [],
      );
      assert.ok(found.has('{{CONTACT_EMAIL}}'));
    });

    it(`#50/AK3 ${path} matches the sync concept and house style`, () => {
      assert.ok(!text.includes('Dropbox'));
      assert.ok(!text.includes('ß'));
      assert.ok(!text.includes('Entwurf'));
      assert.ok(text.includes('Google'));
      assert.ok(!text.includes('OneDrive')); // #55 not planned
    });
  }

  it('#50/AK3 privacy policy names drive.file, app folder and direct connection', () => {
    const text = readRepo(docs[0]!);
    for (const s of [
      '`drive.file`',
      'nur Dateien, die die App selbst anlegt',
      'App-Ordner',
      'STUN-Server',
      'IP-Adresse',
      'keine Inhalte',
    ]) {
      assert.ok(text.includes(s), s);
    }
  });
});

describe('#50 site build', () => {
  let tmp: string;
  beforeEach(() => {
    tmp = tempDir('wp_site');
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  it('#50/AK1 builds start page, both texts and the W0 page', (t) => {
    if (!needs(t, 'WP_PYTHON_REQUIRED', python, 'python3 not installed')) return;
    const r = build(tmp, []);
    assert.equal(r.status, 0, r.stderr);
    const out = join(tmp, 'out');
    for (const page of ['index.html', 'datenschutz.html', 'nutzungsbedingungen.html', 'w0/index.html']) {
      assert.ok(existsSync(join(out, page)), page);
    }
    const index = readFileSync(join(out, 'index.html'), 'utf8');
    assert.ok(index.includes('href="datenschutz.html"'));
    assert.ok(index.includes('href="nutzungsbedingungen.html"'));
    assert.ok(index.includes(repositoryUrl));
    const privacy = readFileSync(join(out, 'datenschutz.html'), 'utf8');
    assert.ok(privacy.includes('Test Person'));
    assert.ok(privacy.includes('test@example.org'));
    assert.ok(!privacy.includes('{{'));
  });

  it('#50/AK3 build fails when a secret is missing', (t) => {
    if (!needs(t, 'WP_PYTHON_REQUIRED', python, 'python3 not installed')) return;
    const rest: Record<string, string> = { ...secrets };
    delete rest.CONTACT_EMAIL;
    const r = build(tmp, [], rest);
    assert.notEqual(r.status, 0);
    assert.ok(r.stderr.includes('CONTACT_EMAIL'));
    assert.ok(!existsSync(join(tmp, 'out/datenschutz.html')));
  });
});

describe('#41/AK1 workflow', () => {
  const workflow = readRepo('.github/workflows/pages.yml');

  it('runs on every push to main and on tags', () => {
    assert.ok(workflow.includes('branches: [main]'));
    assert.ok(workflow.includes("tags: ['v*']"));
    // The whole site goes online with every push, not only when certain files change.
    assert.ok(!workflow.includes('paths:'));
  });

  it('a tag push publishes through a run on main', () => {
    // The github-pages environment only lets main deploy.
    assert.ok(workflow.includes("if: github.ref_type == 'tag'"));
    assert.ok(workflow.includes('gh workflow run pages.yml'));
    assert.ok(workflow.includes('--ref main'));
    assert.ok(workflow.includes("if: github.ref_type != 'tag'"));
  });

  it('builds the app from the latest tag and leaves it out without one', () => {
    assert.ok(workflow.includes('git describe --tags --abbrev=0'));
    assert.ok(workflow.includes('ref: ${{ steps.tag.outputs.tag }}'));
    assert.ok(workflow.includes("if: steps.tag.outputs.tag != ''"));
  });

  it('runs the tests before the build and builds the WASM core', () => {
    // a tag of the Flutter app (1.0) is still built with Flutter (#189: only for its web app on Pages)
    const core = workflow.indexOf('build_web_core.sh');
    const node = workflow.indexOf('wp_core_web_test.mjs');
    const flutterTest = workflow.indexOf('flutter test');
    const build = workflow.indexOf('flutter build web');
    for (const i of [core, node, flutterTest, build]) assert.ok(i > 0);
    assert.ok(core < node && node < build && flutterTest < build);
    assert.ok(workflow.includes('--base-href "$BASE_HREF"'));
    assert.ok(workflow.includes('/app/'));
    // the site gets the built app (--app) only when a tag exists (#64: quoted, without word splitting)
    assert.ok(workflow.includes("&& 'app-src/app/build/web' || ''"));
    assert.ok(workflow.includes('${APP_DIR:+--app "$APP_DIR"}'));
  });
});

describe('#41/AK1 site build with the app', () => {
  let tmp: string;
  beforeEach(() => {
    tmp = tempDir('wp_site_app');
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  it('puts the app under app/ and links it from the start page', (t) => {
    if (!needs(t, 'WP_PYTHON_REQUIRED', python, 'python3 not installed')) return;
    const app = join(tmp, 'web');
    mkdirSync(app);
    writeFileSync(join(app, 'index.html'), '<!doctype html>');
    writeFileSync(join(app, 'sw.js'), '// sw');
    const r = build(tmp, ['--app', app]);
    assert.equal(r.status, 0, r.stderr);
    const out = join(tmp, 'out');
    assert.ok(existsSync(join(out, 'app/index.html')));
    assert.ok(existsSync(join(out, 'app/sw.js')));
    const index = readFileSync(join(out, 'index.html'), 'utf8');
    assert.ok(index.includes('href="app/"'));
    assert.ok(!index.includes('<!--app-->'));
    assert.ok(existsSync(join(out, 'w0/index.html')));
    assert.ok(existsSync(join(out, 'm0/index.html')), '#52');
    assert.ok(existsSync(join(out, 'k0/index.html')), '#52/K0');
    assert.ok(existsSync(join(out, 'datenschutz.html')));
  });

  it('without a tag the app and its button are left out', (t) => {
    if (!needs(t, 'WP_PYTHON_REQUIRED', python, 'python3 not installed')) return;
    const r = build(tmp, []);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!existsSync(join(tmp, 'out/app')));
    assert.ok(!readFileSync(join(tmp, 'out/index.html'), 'utf8').includes('href="app/"'));
  });

  it('fails when the app folder has no index.html', (t) => {
    if (!needs(t, 'WP_PYTHON_REQUIRED', python, 'python3 not installed')) return;
    assert.notEqual(build(tmp, ['--app', join(tmp, 'missing')]).status, 0);
  });
});

describe('#41 documents', () => {
  it('#41/AK3 README names platforms, cloud and hosting', () => {
    // #145: the feature table moved from README.md to docs/FUNKTIONEN.md.
    const readme = readRepo('docs/FUNKTIONEN.md');
    assert.ok(readme.includes('Plattformen'));
    assert.ok(readme.includes('Google Drive'));
    assert.ok(!readme.includes('OneDrive')); // #55 not planned
    assert.ok(readme.includes('direkte Verbindung'));
    assert.ok(readme.includes('GitHub Pages'));
    assert.ok(readme.includes('https://ingen63.github.io/Woodshed-Player/app/'));
    assert.ok(!readme.includes('Dropbox'));
  });

  it('#41/AK4 UMBAUPLAN replaces Android by the web app', () => {
    const plan = readRepo('docs/UMBAUPLAN-FLUTTER.md');
    assert.ok(plan.includes('Web-App'));
    assert.ok(plan.includes('PLAN-WEB-UND-SYNC.md'));
    assert.ok(!plan.includes('Foreground-Service'));
  });

  it('#41/AK5 CLAUDE.md has the network exception with relays and STUN', () => {
    const rules = readRepo('CLAUDE.md');
    for (const s of ['zu Google Drive nach Anmeldung', 'Relays', 'STUN', 'Laden der Web-App'])
      assert.ok(rules.includes(s), s);
  });
});
