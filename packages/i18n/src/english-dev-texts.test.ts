// #174/AK3, #45/AK5: developer texts (exceptions, logs, check output) in the code of the new stack are English, as
// app/test/english_dev_texts_test.dart checks it for the Flutter app. Scans the string literals of the TypeScript,
// Svelte and Rust sources (packages/*, apps/woodshed, tools/*.ts) for umlauts, «ß» and common German words. UI texts
// live in the ARB files (and the JSON generated from them) and are not scanned; tests and their helpers (*.test.ts,
// testing/) may use German test data, as the Dart tests may.
import { describe, expect, it } from 'vitest';

interface Entry {
  name: string;
  isDirectory(): boolean;
}
interface NodeFs {
  readdirSync(dir: URL, options: { withFileTypes: true }): Entry[];
  readFileSync(path: URL, encoding: 'utf8'): string;
}
const fs = (globalThis as unknown as { process: { getBuiltinModule(name: string): unknown } }).process.getBuiltinModule(
  'node:fs',
) as NodeFs;

const repo = new URL('../../../', import.meta.url);

/** Umlauts and «ß». */
const umlauts = /[äöüÄÖÜß]/;

/** German words that are not English words, matched case-sensitively (so «MIT» stays allowed); as the Dart test. */
const germanWords = new RegExp(
  '\\b(und|oder|nicht|kein|keine|keinen|ist|sind|wird|werden|mit|bei|beim|von|nach|zum|zur|auf|aus|der|das|den|dem|' +
    'ein|eine|einen|noch|statt|ohne|zwischen|danach|alle|erst|bitte|' +
    '[Ff]ehler|FEHLER|[Dd]atei|[Dd]ateien|[Kk]ern|[Gg]eladen|[Ll]aden|[Pp]rüfung|[Pp]rüfungen|AUSNAHME|[Aa]usnahme|' +
    '[Ss]pitze|[Ww]ellenform|[Ee]rwartet|[Bb]estanden|[Ff]ehlt|[Ll]eer|[Ss]tille|[Ss]chlag|[Ss]chläge|[Kk]licks|' +
    '[Uu]nterteilung|[Ss]prung|[Aa]usgabe|[Qq]uelle|[Ww]iedergabe|[Aa]ufnahme|[Dd]auer|[Tt]itel|[Gg]espielt|' +
    '[Ll]ädt|[Ll]äuft|[Ss]tufe|[Pp]egel|[Rr]eferenz|[Rr]eservierungen|[Ee]reignis|[Ll]adefehler|[Ss]ekunde|' +
    '[Aa]bstände|[Dd]urchgänge|[Ww]anduhr|[Pp]lattform|[Mm]usiker|[Ss]pielt|bleibt|genau|letzter|weiter|nachführen|' +
    'angebunden|abgelehnt|[Uu]nverändert|[Ee]rgebnis|[Ww]eg|[Ff]requenz|[Tt]onhöhe|[Bb]ereit)\\b',
);

export function isGerman(text: string): boolean {
  return umlauts.test(text) || germanWords.test(text);
}

/** Literals that are test data or language data on purpose: «file: literal». */
const allowed = new Set<string>([
  // The accent table of the pseudo language (#13/AK7).
  "packages/i18n/src/pseudo.ts: 'ö'",
  "packages/i18n/src/pseudo.ts: 'Ö'",
  // Track names of the demo state, the same as the reference screenshots (app/tool/screenshots_test.dart).
  "apps/woodshed/src/demo/demo-app.ts: 'Übungsband'",
  "apps/woodshed/src/demo/demo-app.ts: 'Etüde in A-Moll'",
  "apps/woodshed/src/demo/demo-app.ts: 'Arpeggio-Übung 14'",
  // Test data of Rust unit tests (#[cfg(test)]): names and tokens with any characters.
  'apps/woodshed/src-tauri/src/platform.rs: "ä.json"',
  'apps/woodshed/src-tauri/src/secrets.rs: "1//test-refresh-token-äöü"',
  // #163/AK2 (#179): names with umlauts in the smoke test of dropping files, as app/lib/app/drop_smoke.dart
  "apps/woodshed/src/lib/app/drop-smoke.ts: 'Ärger öü ß'",
  "apps/woodshed/src/lib/app/drop-smoke.ts: 'Zweite Datei Ä'",
  'apps/woodshed/src-tauri/src/smoke.rs: "Ärger öü ß"',
  'apps/woodshed/src-tauri/src/smoke.rs: "Zweite Datei Ä"',
  'apps/woodshed/src-tauri/src/smoke.rs: "Übungen Café #1 50% v1.2"',
  'apps/woodshed/src-tauri/src/smoke.rs: "Ärger öü ß.wav"',
  'apps/woodshed/src-tauri/src/smoke.rs: "Zweite Datei Ä.WAV"',
]);

const roots = ['packages', 'apps/woodshed', 'tools'];
const extensions = ['.ts', '.svelte', '.js', '.rs'];

function skipped(path: string): boolean {
  return (
    /(^|\/)(node_modules|dist|target|gen|generated|audio-core|fixtures|wasm|testing)(\/|$)/.test(path) ||
    path.endsWith('.test.ts')
  );
}

function files(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(new URL(`${dir}/`, repo), { withFileTypes: true })) {
    const path = `${dir}/${e.name}`;
    if (skipped(path)) continue;
    if (e.isDirectory()) out.push(...files(path));
    else if (extensions.some((x) => path.endsWith(x))) out.push(path);
  }
  return out;
}

/** A string literal with its 1-based line. */
export interface Literal {
  line: number;
  text: string;
}

/** The string literals of `source`, without comments; good enough for TypeScript, Svelte and Rust. */
export function literals(source: string): Literal[] {
  const out: Literal[] = [];
  let line = 1;
  let i = 0;
  const skipTo = (end: string, from: number) => {
    const at = source.indexOf(end, from);
    const stop = at < 0 ? source.length : at + end.length;
    line += source.slice(i, stop).split('\n').length - 1;
    i = stop;
  };
  while (i < source.length) {
    const c = source[i] as string;
    if (c === '\n') {
      line++;
      i++;
    } else if (source.startsWith('//', i)) {
      while (i < source.length && source[i] !== '\n') i++;
    } else if (source.startsWith('/*', i)) {
      skipTo('*/', i + 2);
    } else if (source.startsWith('<!--', i)) {
      skipTo('-->', i + 4);
    } else if (c === '"' || c === "'" || c === '`') {
      const start = i;
      const startLine = line;
      i++;
      let closed = false;
      while (i < source.length) {
        const d = source[i] as string;
        if (d === '\\') i++;
        else if (d === c) {
          closed = true;
          break;
        } else if (d === '\n') {
          if (c !== '`') break; // unterminated: an apostrophe in prose or a Rust lifetime
          line++;
        }
        i++;
      }
      if (closed) {
        i++;
        out.push({ line: startLine, text: source.slice(start, i) });
      }
    } else {
      i++;
    }
  }
  return out;
}

describe('#174/AK3 #45/AK5 English developer texts', () => {
  it('no German string literals in the sources of packages/*, apps/woodshed and tools', () => {
    const hits: string[] = [];
    for (const root of roots) {
      for (const path of files(root)) {
        for (const l of literals(fs.readFileSync(new URL(path, repo), 'utf8'))) {
          if (isGerman(l.text) && !allowed.has(`${path}: ${l.text}`)) hits.push(`${path}:${l.line}: ${l.text}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it('the scanner finds German texts and skips comments', () => {
    expect(isGerman("'Datei nicht lesbar'")).toBe(true);
    expect(isGerman('"%d Prüfungen, %d Fehler"')).toBe(true);
    expect(isGerman("'File not readable'")).toBe(false);
    expect(isGerman("'MIT'")).toBe(false);
    const found = literals(
      "// 'kein Audio'\nconst a = 'no audio'; /* \"Fehler\" */\nb = `x\ny`; it's\n<!-- 'x' -->'z'",
    );
    expect(found).toEqual([
      { line: 2, text: "'no audio'" },
      { line: 3, text: '`x\ny`' },
      { line: 5, text: "'z'" },
    ]);
    expect(literals('\'a\\\'b\' "c\\"d"').map((l) => l.text)).toEqual(["'a\\'b'", '"c\\"d"']);
  });
});
