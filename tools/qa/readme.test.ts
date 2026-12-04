// #145: English README.md with a German README.de.md; the detailed reference lives in docs/. Ported from
// app/test/readme_test.dart (#189).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { it } from 'node:test';
import { repoRoot } from './test-support.ts';

const read = (path: string): string => readFileSync(join(repoRoot, path), 'utf8');

const headings = (text: string): string[] => [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1] as string);

/** Relative targets of Markdown links and images and of HTML src/srcset. */
function* relativeTargets(text: string): Generator<string> {
  for (const p of [/\]\(([^)\s]+)\)/g, /(?:src|srcset)="([^"]+)"/g]) {
    for (const m of text.matchAll(p)) {
      const target = m[1] as string;
      if (/^(https?:|mailto:|#)/.test(target)) continue;
      yield target.split('#')[0] as string;
    }
  }
}

const en = 'README.md';
const de = 'README.de.md';
const top = (f: string): string => read(f).split('\n## ')[0] as string;

it('#145/AK1 each README links to the other at the top', () => {
  assert.ok(top(en).includes('[Deutsch](README.de.md)'));
  assert.ok(top(de).includes('[English](README.md)'));
});

// #160: «Features» and «New in …» for the current release (1.1 since #179); #178/AK3: «History» for the earlier versions.
it('#145/AK2 both READMEs have the same sections in the same order', () => {
  assert.deepEqual(headings(read(en)), [
    'Why Woodshed Player?',
    'Features',
    'New in 1.1',
    'Platforms',
    'Installation',
    'Command line',
    'Privacy',
    'Under the hood',
    'History',
    'Contributing',
    'License',
  ]);
  assert.deepEqual(headings(read(de)), [
    'Warum Woodshed Player?',
    'Funktionen',
    'Neu in 1.1',
    'Plattformen',
    'Installation',
    'Kommandozeile',
    'Datenschutz',
    'Unter der Haube',
    'Geschichte',
    'Mitarbeit',
    'Lizenz',
  ]);
});

it('#145/AK3 header with icon, web app, releases and badges only from github.com', () => {
  for (const f of [en, de]) {
    const t = top(f);
    assert.ok(t.includes('app/web/icons/Icon-192.png'), f);
    assert.ok(t.includes('https://ingen63.github.io/Woodshed-Player/app/'), f);
    assert.ok(t.includes('https://github.com/ingen63/Woodshed-Player/releases'), f);
    const badges = [...t.matchAll(/\[!\[[^\]]*\]\(([^)]+)\)/g)].map((m) => m[1] as string);
    assert.ok(badges.length > 0, f);
    for (const b of badges) assert.ok(b.startsWith('https://github.com/ingen63/Woodshed-Player/'), `${f}: ${b}`);
  }
});

it('#145/AK4 screenshots are the existing ones from docs/screenshots', () => {
  for (const f of [en, de]) {
    const images = new Set([...read(f).matchAll(/(?:src|srcset)="([^"]+\.png)"/g)].map((m) => m[1] as string));
    assert.equal([...images].filter((i) => i.startsWith('docs/screenshots/studio-')).length, 6, f);
  }
});

it('#145/AK6 privacy summary links to the policy and the details', () => {
  for (const f of [en, de]) {
    const text = read(f);
    assert.ok(text.includes('https://ingen63.github.io/Woodshed-Player/datenschutz.html'), f);
    assert.ok(text.includes('docs/FUNKTIONEN.md#datenschutz-im-detail'), f);
  }
});

it('#145/AK8 the reference in docs/ keeps features, technique, release and privacy', () => {
  const features = read('docs/FUNKTIONEN.md');
  const development = read('docs/ENTWICKLUNG.md');
  assert.ok(headings(features).includes('Datenschutz im Detail'));
  assert.ok(features.includes('| Abgleich über Google Drive (#54) |'));
  for (const h of ['Release', 'Swift-Altprojekt starten', 'Technik', 'Lizenzen im Detail']) {
    assert.ok(headings(development).includes(h), h);
  }
  for (const f of [en, de]) {
    assert.ok(read(f).includes('docs/FUNKTIONEN.md'), f);
    assert.ok(read(f).includes('docs/ENTWICKLUNG.md'), f);
  }
});

it('#145/AK11 every relative link and image points to an existing file', () => {
  for (const f of [en, de, 'docs/FUNKTIONEN.md', 'docs/ENTWICKLUNG.md']) {
    const dir = dirname(join(repoRoot, f));
    for (const target of relativeTargets(read(f))) assert.ok(existsSync(join(dir, target)), `${f} → ${target}`);
  }
});
