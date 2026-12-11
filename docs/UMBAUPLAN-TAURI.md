# Umbauplan: Woodshed Player von Flutter auf Tauri 2 + TypeScript

Stand: 02.12.2026 · Status: **Entscheide E1–E5 getroffen (02.12.2026), bereit für M0** · Vorgänger: `docs/UMBAUPLAN-FLUTTER.md`

Dieses Dokument ist ein Arbeitsplan für Claude Code. Es wird Schritt für Schritt abgearbeitet; der Fortschritt steht in
der Statustabelle (Abschnitt 7). `CLAUDE.md` gilt weiter, wo dieser Plan nichts anderes sagt.

---

## 1. Ziel

Woodshed Player läuft danach mit **einer** Oberfläche in TypeScript, die in zwei Hüllen steckt: Tauri 2 für macOS,
Windows und Linux, der Browser (PWA auf GitHub Pages) für Web, iPhone, iPad und Android. Der C++-Kern bleibt und wird
zu einem Paket, das auch andere Apps nutzen können. Für Nutzerinnen und Nutzer ändert sich nichts: gleiche Funktionen,
gleicher Klang, bestehende Bibliotheken, Einstellungen und Anmeldungen öffnen ohne Zutun.

Nicht Teil dieses Plans: die Portierung des Kerns nach Rust (später eigener Plan, mit dem C++-Kern als Orakel) und
neue Funktionen. Während des Umbaus kommen keine neuen Funktionen in die Flutter-App ausser Fehlerbehebungen.

## 2. Ist-Stand (02.12.2026, v1.0.1)

| Teil | Stand |
|---|---|
| App | Flutter/Dart in `app/`, ca. 30 000 Zeilen (davon ca. 5 900 erzeugte l10n), Module `app/`, `library/`, `player/`, `metronome/`, `sync/`, `ui/`, `l10n/` |
| Kern | C++17 in `core/`, C-API `core/include/wp_core.h` (Player, Wellenform, Metronom mit Steigerung, Trim inkl. MP4, Aufnahme mit Gate, MP3-Export über LAME per dlopen), Web-Build `core/web/` (Emscripten, AudioWorklet `wp_worklet.js`, `wp_recorder.js`) |
| Anbindung | FFI-Plugin `app/packages/wp_core/`; Plattformkanäle `woodshed/commands`, `woodshed/webauth`, `woodshed/files`, `woodshed/keychain`, `woodshed/dropSmoke` |
| Daten | `library.json` mit Formatversion und Änderungsstempeln (#36), Audiodateien; im Browser in OPFS; Tokens im Schlüsselbund |
| Sync | Sync-Engine, Google Drive (Desktop- und Web-Anmeldung), direkte Verbindung laut `docs/KONZEPT-SYNC*.md` |
| Kommandozeile | Das App-Programm ist zugleich CLI (#140), `command_server.dart`, `core/src/cli*.cpp` |
| Tests | 121 Issues mit 548 Abnahmekriterien in Tests (`#Nr/AKn`), `flutter test`, Integrationstests, ctest, WASM-Vergleich, Fuzz, Sanitizer, Mutationstests, Golden-Dateien |
| CI | `test-quality.yml`, `pages.yml`, `release.yml` |
| Plattformen | macOS, Windows/Linux x64, Web/PWA, iOS nativ (Wegfall vorgeschlagen in `docs/VORSCHLAG-OHNE-IOS-APP.md`) |

## 3. Zielbild

```
Woodshed-Player/                 (dieses Repo wird das öffentliche Plattform-Repo, MIT)
├─ packages/
│  ├─ audio-core/     der heutige core/ (C++, CMake, Tests, third_party), per git mv verschoben
│  ├─ audio-web/      WASM-Build + AudioWorklet + TS-API (aus core/web/)
│  ├─ tauri-audio/    Tauri-Plugin (Rust): baut audio-core über CMake (BP1), Befehle = C-API
│  ├─ platform/       TS-Schnittstelle für Dateien, Geheimnisse, Menüs, Drop, Media Session, Wake Lock;
│  │                  Umsetzungen browser/ (OPFS, File System Access) und tauri/ (fs, dialog, Schlüsselbund)
│  ├─ storage/        Bibliothek, Formatversionen, Migration, Stempel (library.json unverändert)
│  ├─ sync/           Engine, Google Drive, direkte Verbindung
│  ├─ ui-kit/         Komponenten und Design-Tokens aus app/lib/ui/style.dart
│  ├─ i18n/           ICU-Meldungen als JSON (aus den ARB-Dateien), en/de
│  └─ test-kit/       Fixtures, Testaudio-Erzeugung, Audiovergleich mit Toleranz, Playwright-Helfer
├─ apps/
│  └─ woodshed/       Oberfläche (Svelte 5, siehe E1) + src-tauri/
├─ app/               Flutter-App, bis zum Umschalten (Schritt M12) unverändert gebaut und getestet
├─ tools/  docs/  .claude/  .github/
```

**Architekturregeln** (werden als Prüfungen in `make lint` umgesetzt, Schritt M2):

- R-A1: Fachlogik (`storage`, `sync`, `recording`, Logik in `apps/woodshed/src/lib/domain`) importiert weder
  `@tauri-apps/*` noch `window`, `document`, `navigator`, und weder Svelte noch die App (`@woodshed/app`, Pfade nach
  `apps/`, #202).
- R-A2: Nur `audio-web` und `tauri-audio` sprechen den Kern an. Beide erfüllen dieselbe TS-Schnittstelle `AudioCore`.
- R-A3: Keine Abhängigkeit ohne Eintrag in der Lizenzliste; Lizenzen wie in `CLAUDE.md` (MIT-verträglich, LAME LGPL
  nur dynamisch).
- R-A4: Keine Oberflächentexte im Code, alles über `i18n`.
- R-A5: Keine breiten Tauri-Rechte: kein `fs:default`, keine `**`-Scopes, CSP nie `null` (BP4).

Auf dem Desktop läuft der **native** Kern über `tauri-audio` (wie heute über FFI), nicht der WASM-Kern im WebView. Damit
hängt der Desktop nicht von Web-Audio in WebKitGTK oder WebView2 ab.

### 3.1 Prüfung gegen Best Practices (02.12.2026)

Das Zielbild oben ist gegen die gängigen Empfehlungen für Tauri 2, Svelte 5, pnpm/Cargo-Workspaces, Emscripten und
PWA geprüft. Ergebnis: Grundaufbau passt; 13 Punkte sind präzisiert oder geändert. Sie gelten verbindlich für die
Schritte in Abschnitt 6.

| Nr | Thema | Befund | Festlegung |
|---|---|---|---|
| BP1 | Kern-Build aus Rust | `cc` würde den CMake-Build doppelt beschreiben (Quellen, Flags, Plattform-Stubs) | `build.rs` ruft das **vorhandene CMake** über das `cmake`-Crate auf; eine einzige Build-Beschreibung. Bindungen mit **bindgen** aus `wp_core.h` (reine C-API, passt ideal), erzeugt und eingecheckt; ein Test prüft, dass sie zum Header passen |
| BP2 | Plugin-Aufbau | eigenes Layout wäre Wartungslast | `tauri-audio` im Aufbau des offiziellen Plugin-Gerüsts (`tauri plugin new`): Rust-Crate, `guest-js/`, automatisch erzeugte Berechtigungen je Befehl |
| BP3 | Datenstrom Kern → Oberfläche | Tauri-Ereignisse sind laut Doku nicht für niedrige Latenz und hohen Durchsatz gedacht | Position, Pegel, Ladefortschritt über **Tauri Channels** (geordnet, je Befehl); Wellenform als Binärantwort (`tauri::ipc::Response`), nicht als JSON. Ereignisse nur für seltene Zustandswechsel (Gerätewechsel) |
| BP4 | Rechte im WebView | Tauri-Standardrechte sind breiter als nötig | Capabilities je Fenster, nur einzelne Befehle (kein `fs:default`), Dateizugriff nur auf das App-Datenverzeichnis und vom Dialog gewählte Dateien, Asset-Protokoll aus, strenge CSP (nie `null`), `withGlobalTauri: false`. Architekturprüfung R-A5: Build schlägt fehl bei `fs:default`, `**`-Scopes oder `csp: null` |
| BP5 | macOS-Sandbox | Die Flutter-App läuft **mit App Sandbox** (`Release.entitlements`: Sandbox, Mikrofon, vom Nutzer gewählte Dateien, Netzwerk-Client). Ihre Daten liegen deshalb im Container `~/Library/Containers/ch.woodshed-player-app.desktop/` | Die Tauri-App bekommt **denselben Bundle-Identifier und dieselben Entitlements** (`bundle.macOS.entitlements`), damit sie denselben Container nutzt (Invariante 1). M0 prüft, ob die Bibliothek Dateien ausserhalb des Containers über Security-Scoped Bookmarks referenziert; falls ja, braucht M5 eine Umsetzung dafür |
| BP6 | Web: Cross-Origin-Isolation | Der WASM-Kern nutzt Threads (`-pthread`) und damit `SharedArrayBuffer`; GitHub Pages setzt keine eigenen Header, heute setzt `app/web/sw.js` COOP/COEP | `vite-plugin-pwa` im Modus **`injectManifest`** mit eigenem Service Worker, der die COOP/COEP-Logik aus `sw.js` übernimmt; Playwright-Test prüft `crossOriginIsolated === true` nach dem zweiten Laden und den Start ohne Isolation (#41/AK2) |
| BP7 | Kommandozeile | Ein Tauri-GUI-Programm hat unter Windows keine Konsole; heute ist das App-Programm zugleich CLI (#140, #166) | **Eigenes CLI-Programm** aus `core/src/cli*.cpp` neben der App (wie `crates/cli` in VivaPlan), im Paket mitgeliefert; es spricht die laufende App über das heutige Protokoll von `command_server` an. Verhalten und Ausgaben wie heute |
| BP8 | Svelte ohne SvelteKit | Tauri unterstützt kein SSR, SvelteKit bräuchte `adapter-static` und SPA-Modus | **Vite + Svelte 5 ohne SvelteKit** (eine Seite, wenige Ansichten). Zustand mit Runes nur in `apps/woodshed` (`*.svelte.ts`); Fachlogik bleibt reines TS ohne Svelte (R-A1). `svelte-check` gehört zu `make lint` |
| BP9 | Monorepo-Versionen | mehrere `package.json` driften auseinander | **pnpm-Catalogs** für alle gemeinsamen Versionen; `packageManager`-Feld und `.nvmrc`; Lockfiles eingecheckt. Cargo: `[workspace.dependencies]`, `[workspace.lints]`, `rustfmt.toml`, `clippy.toml` und `rust-toolchain.toml` wie in VivaPlan |
| BP10 | Interne Pakete | ein Build-Schritt je Paket verlangsamt und verkompliziert | Interne Pakete exportieren **TypeScript-Quellen** (`exports` auf `src/index.ts`), Vite baut alles in einem Durchgang; `tsc --noEmit` je Paket in `make lint`. Keine TS-Projektreferenzen |
| BP11 | Tests rund um Tauri | WebDriver (`tauri-driver`) gibt es nicht für macOS | Oberfläche: Vitest mit `mockIPC` aus `@tauri-apps/api/mocks` und Playwright gegen den **Browser-Build** mit Fake-Plattform. Rust-Befehle: Tests mit der Mock-Laufzeit von Tauri (`tauri::test`). Echte App: Rauchtest über das CLI (`smoke_app.sh`). `tauri-driver` höchstens später unter Linux in CI |
| BP12 | i18n | Laufzeit-Schlüssel ohne Typen fallen erst beim Ausführen auf | `tools/arb-to-json` erzeugt zusätzlich **TS-Typen der Schlüssel und Platzhalter** (wie `gen-l10n`); ein fehlender Schlüssel ist ein Compilerfehler |
| BP13 | Pakete für Windows und Linux | Tauri bündelt MSI/NSIS bzw. deb/rpm/AppImage, kein `.zip`/`.tar.gz`; Linux braucht WebKitGTK (LGPL, Systembibliothek), Windows WebView2 (in Windows 10/11 enthalten) | M11 liefert wie heute `.zip` und `.tar.gz` (eigener Packschritt aus der Tauri-Ausgabe), damit Anleitung und Nutzer gleich bleiben; zusätzliche Formate (NSIS, AppImage) nur nach Rückfrage. `SYSTEM-LIBRARIES.txt` nennt WebKitGTK |

**Nachtrag zu E5** (freigegeben 02.12.2026, alle MIT, Apache-2.0 oder BSD-3): `svelte-check`, `typescript-eslint`,
`eslint-plugin-svelte`, `prettier-plugin-svelte`, `@stryker-mutator/vitest-runner`; Rust `cmake`, `bindgen` (nur
Build). `cc` entfällt aus E5.

## 4. Invarianten (gelten in jedem Schritt)

1. **Daten bleiben kompatibel.** Eine Bibliothek der Flutter-App öffnet in der neuen App ohne Migration und umgekehrt,
   solange beide parallel laufen. Das gilt für:
   - `library.json` (alle Formatversionen, Stempel, Gerät-ID),
   - den Speicherort auf dem Desktop (gleicher Bundle-Identifier und gleiches Datenverzeichnis),
   - die Ablage in OPFS (gleiche Pfade und Dateinamen) und alle übrigen persistenten Schlüssel im Browser,
   - die Einträge im Schlüsselbund (gleicher Dienst und gleiches Konto, damit keine neue Google-Anmeldung nötig ist),
   - die Web-Adresse `…/Woodshed-Player/app/` (gleicher Origin und gleicher Pfad, sonst sind OPFS-Daten und PWA weg).
2. **Klang bleibt identisch.** Der Kern wird nicht geändert, nur verschoben. Golden-Dateien und der WASM-Vergleich
   bleiben grün.
3. **Jedes Abnahmekriterium `#Nr/AKn`, das heute durch einen Test geprüft wird, hat danach einen Test im neuen Stack
   mit derselben Kennung.** Kriterien ohne Test werden in der Paritätsliste als «von Hand» geführt.
4. **Die Flutter-App bleibt bis M12 grün** (`make test`, CI). Neue Make-Ziele kommen dazu, alte bleiben.
5. **Regeln aus `CLAUDE.md`:** kein Netzwerk ausser Sync und Laden der Web-App, keine privaten Daten, kein fremdes
   Audio, Sprachen, Commit-Form, kein Push und kein Tag ohne ausdrückliches Wort, nie `--force`.
6. **Neue Abhängigkeiten nur nach Rückfrage.** Die vorgesehenen stehen in E5; alles darüber hinaus: anhalten und fragen.

## 5. Entscheide vor dem Start

Claude beginnt mit M0 erst, wenn E1–E5 hier eingetragen sind. Fehlt ein Eintrag: anhalten und fragen.

| Nr | Frage | Empfehlung | Entscheid |
|---|---|---|---|
| E1 | Oberflächen-Framework | **Svelte 5** (wenig Laufzeit, gut lesbar, gut für Claude); Alternative React | **wie empfohlen** (02.12.2026) |
| E2 | Wo wird gebaut? | **auf `main` neben `app/`** (neue Ordner, Flutter läuft weiter, kein langlebiger Branch) | **wie empfohlen** (02.12.2026) |
| E3 | iPhone/iPad | **nur PWA** gemäss `VORSCHLAG-OHNE-IOS-APP.md`, sobald #32 besteht; Tauri iOS nur, falls die PWA nicht reicht | **wie empfohlen** (02.12.2026) |
| E4 | Issues | **ein GitHub-Issue je Schritt M0–M12** mit den Abnahmekriterien aus Abschnitt 6; Claude schreibt die Entwürfe, Du legst sie an oder gibst das Anlegen frei | **wie empfohlen** (02.12.2026) |
| E5 | Abhängigkeiten (alle MIT oder Apache-2.0) | JS: `typescript`, `vite`, `svelte`, `@sveltejs/vite-plugin-svelte`, `@tauri-apps/api`, `@tauri-apps/cli`, `@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-fs`, `intl-messageformat`, `vitest`, `@playwright/test`, `eslint`, `prettier`, `@stryker-mutator/core`, `vite-plugin-pwa` · Rust: `tauri`, `tauri-build`, `tauri-plugin-dialog`, `tauri-plugin-fs`, `tauri-plugin-single-instance`, `keyring`, `cc`, `serde`, `serde_json` | **wie empfohlen** (02.12.2026) |

## 6. Schritte

Jeder Schritt hat **Eingang** (was vorher erledigt sein muss), **Arbeit**, **Abnahme** und, wo nötig, einen
**Stopp** (anhalten und Bericht an Dich, nicht weitermachen). Ein Schritt ist ein Issue; Teilcommits nennen das Issue.

### M0 – Inventar und Paritätsliste

- **Eingang:** E1–E5 entschieden.
- **Arbeit:**
  1. `docs/MIGRATION-PARITAET.md` anlegen. Je Abnahmekriterium `#Nr/AKn` eine Zeile: Issue, Kriterium (Kurztext),
     heutiger Test (Datei), Zielpaket, neuer Test (leer), Status. Quelle: `grep -rhoE '#[0-9]+/AK[0-9]+'` über
     `app/test`, `app/integration_test`, `core/tests`, `core/web` und die Issues (`gh issue list --state all`).
     Kriterien ohne Test kennzeichnen.
  2. Je Zeile der Funktionstabelle in `docs/FUNKTIONEN.md` eine Zeile mit Plattformen und Zielschritt.
  3. **Persistenz-Inventar:** jede Datei, jeder Pfad, jeder Schlüssel, den die App liest oder schreibt (Desktop-
     Datenverzeichnis und Bundle-Identifier, OPFS-Pfade, `localStorage`/IndexedDB-Schlüssel, Schlüsselbund-Dienst und
     -Konto, Dateien von Aufnahme und Export). Mit Fundstelle im Code.
  4. **Schnittstellen-Inventar:** alle Plattformkanäle (Abschnitt 2) mit Methoden und Argumenten, alle Aufrufe der
     C-API aus Dart, alle Tastenkürzel (`shortcut_table.dart`), alle Menüeinträge (`app_menu_bar.dart`).
  5. **Fixtures sichern:** je Formatversion eine `library.json` (synthetisch, ohne private Daten) und ein OPFS-Abbild
     der Web-App als Testdaten nach `packages/test-kit/fixtures/`.
- **Abnahme:** Paritätsliste vollständig (Zahl der Zeilen = Zahl der gefundenen Kriterien), Inventare mit Fundstellen,
  Fixtures laden in der Flutter-App (bestehender Test oder neuer Test in `app/test`).
- **Stopp:** Bericht mit Zahlen und allem, was unklar ist (z. B. Kriterien, deren Test nicht eindeutig ist).

### M1 – Machbarkeit (Go/No-Go)

- **Eingang:** M0.
- **Arbeit:**
  1. Wegwerf-Prototyp unter `apps/spike/` (nicht ausliefern): Tauri-Fenster, das eine Testdatei über `tauri-audio`
     (nur `load`, `play`, `set_rate`, `set_loop`, `position`) abspielt, und dieselbe Seite im Browser über den
     vorhandenen WASM-Kern.
  2. Messen: Startzeit, Reaktionszeit Play bis Ton, Aussetzer bei 0,5× und Loop über 10 Minuten, CPU. macOS lokal,
     Windows und Linux in einem CI-Job (manuell auslösbar).
  3. iPhone-Probe der PWA nach Plan W0 (#32): Ton bei gesperrtem Bildschirm, Speicher-Persistenz, Dateiimport.
- **Abnahme:** `docs/MIGRATION-MESSUNG.md` mit Messwerten je Plattform neben den Werten der Flutter-App.
- **Stopp:** Go/No-Go durch Dich. Bei No-Go endet der Plan hier; `apps/spike/` wird gelöscht.

### M2 – Monorepo-Gerüst

- **Eingang:** M1 Go.
- **Arbeit:**
  1. `pnpm-workspace.yaml`, Wurzel-`package.json`, `Cargo.toml` (Workspace), `tsconfig.base.json`, ESLint und
     Prettier; Node- und pnpm-Version festschreiben.
  2. `core/` per `git mv` nach `packages/audio-core/` verschieben (Historie bleibt), alle Pfade in `Makefile`, CMake,
     FFI-Plugin, Hooks, CI und Doku anpassen. Die Flutter-App baut danach unverändert.
  3. Leere Pakete gemäss Abschnitt 3 mit je einem Platzhaltertest; `apps/woodshed` als leere Tauri-App.
  4. Make-Ziele `test-ts`, `lint-ts`, `format-check-ts`, `test-rust`, `mutants-ts`; `make test`, `make lint` und
     `make format-check` rufen sie mit auf.
  5. Architekturregeln R-A1 bis R-A5 als ESLint-Regeln bzw. Skript in `tools/`, mit je einem Negativtest.
     Versionen über pnpm-Catalogs und Cargo-Workspace (BP9), interne Pakete als TS-Quellen (BP10).
  6. CI: neuer Job `ts` in `test-quality.yml` (Linux, schnell), Tauri-Build für macOS/Windows/Linux im nächtlichen
     Lauf.
  7. `.claude/settings.json`: Sandbox einschalten, Vorlage VivaPlan (ohne Netz, `failIfUnavailable`,
     `allowLocalBinding`, `excludedCommands` für `gh *` und `git push *`), dazu Schreibrecht für pnpm-, Cargo- und
     Flutter-Caches. Solange die Flutter-App mitbaut, scheitern Xcode-Builds und zwei Kern-Tests in der Sandbox
     (Probelauf 02.12.2026); deshalb `allowUnsandboxedCommands: true`: Ein gescheiterter Befehl läuft nach einer
     Rückfrage ausserhalb. Hook `after-commit.sh` und `test-agent` um den TS-Teil ergänzen.
- **Abnahme:** `make test`, `make lint`, `make format-check` grün (alt und neu); CI grün; jede Architekturregel schlägt
  bei einem absichtlichen Verstoss an. In der Sandbox laufen `test-ts`, `lint-ts`, `format-check-ts`, `test-rust`,
  `make format-check` und `make lint` ohne Rückfrage; Netz und `curl` sind gesperrt.

### M3 – `audio-web`

- **Eingang:** M2.
- **Arbeit:** `core/web/` nach `packages/audio-web/` verschieben (WASM-Build bleibt Emscripten). TS-Schnittstelle
  `AudioCore` aus `app/lib/player/audio_core.dart` ableiten und mit `wp_core_web.mjs`/`wp_worklet.js` umsetzen,
  Aufnahme über `wp_recorder.js`. Die Dart-Web-App bindet weiterhin dieselben JS-Dateien ein (neuer Pfad).
- **Abnahme:** `wp_core_web_test.mjs` und `make test-wasm` grün; Vitest-Tests der TS-Schicht; `make test-web` grün;
  alle Kriterien aus `audio_core_web.dart` in der Paritätsliste auf «neu geprüft».

### M4 – `tauri-audio`

- **Eingang:** M2.
- **Arbeit:**
  1. Rust-Crate als Tauri-Plugin im Aufbau von `tauri plugin new` (BP2); `build.rs` baut `audio-core` über das
     vorhandene CMake (BP1), inkl. `.mm` auf macOS und Stubs je Plattform wie heute; Bindungen mit bindgen.
  2. Je Funktion der C-API ein Tauri-Befehl mit eigener Berechtigung; Position, Pegel und Ladefortschritt über
     Channels, Wellenform binär (BP3), Takt wie heute im `player_service.dart`.
  3. TS-Seite in `packages/tauri-audio/js/` erfüllt `AudioCore`.
  4. LAME wie heute per dlopen, als Ressource im Paket (`tools/build-lame.sh`), Lizenzdateien mitliefern.
- **Abnahme:** `cargo test` mit Vergleich gegen ctest-Erwartungswerte; ein gemeinsamer Vertragstest prüft `audio-web`
  und `tauri-audio` mit denselben Fällen (Seek, Loop-Grenzen, Tempo, Metronom-Abstände, Trim); Lizenztest (#119)
  übertragen.

### M5 – `platform`

- **Eingang:** M3, M4.
- **Arbeit:** Schnittstelle aus `file_platform.dart`, `platform_native.dart`, `platform_web.dart`,
  `keychain_store.dart`, `media_session*.dart`, `wake_lock*.dart`, `file_drop.dart`, `install_hint.dart` ableiten.
  Browser-Umsetzung (OPFS mit **identischen Pfaden**, File System Access, `navigator.storage.persist()`), Tauri-
  Umsetzung (fs, dialog, `keyring` mit **identischem Dienst und Konto**, Datenverzeichnis aus M0).
- **Abnahme:** Kompatibilitätstests: Fixtures aus M0 werden in beiden Umsetzungen gelesen und unverändert zurück-
  geschrieben (Byte-Vergleich, wo das Format es erlaubt); ein Token, das die Flutter-App gespeichert hat, wird gelesen
  (Test mit Testdienst, nie mit dem echten Eintrag).

### M6 – Fachlogik (`storage`, Player, Metronom)

- **Eingang:** M5.
- **Arbeit:** Port nach TypeScript, Modul für Modul, Tests zuerst übertragen (gleiche Fälle, gleiche Erwartungswerte,
  gleiche Kennung):
  `library/` (`library.dart`, `track.dart`, `stamps.dart`, `migration.dart`, `folder_tree.dart`, `natural_compare.dart`,
  `metadata.dart`, `id3_tag.dart`, `playback_settings.dart`, `device_settings.dart`, `export_name.dart`) →
  `packages/storage`; `player/play_queue.dart`, `waveform_summary.dart`, `player_service.dart` und `metronome/*`
  ausser Oberfläche → `apps/woodshed/src/lib/domain`. Kein Verhalten ändern, auch keine offensichtlichen Fehler;
  gefundene Fehler als neues Issue.
- **Abnahme:** alle Kriterien dieser Module in der Paritätsliste «neu geprüft»; `mutants-ts` (Stryker) auf den
  portierten Dateien ohne unbeurteilte Mutanten (wie `make mutants-diff`); Golden-Dateien der Bibliothek identisch.

### M7 – `i18n`

- **Eingang:** M2 (parallel zu M3–M6 möglich).
- **Arbeit:** Skript `tools/arb-to-json` wandelt `app_en.arb` und `app_de.arb` in ICU-JSON um (Schlüssel und
  Platzhalter unverändert); Laufzeit mit `intl-messageformat`; Pseudo-Locale wie `pseudo_localizations.dart`.
  Bis M12 bleiben die ARB-Dateien die Quelle, das JSON wird erzeugt und auf Gleichstand geprüft.
- **Abnahme:** Test: jeder Schlüssel in jeder Sprache, gleiche Platzhalter; `l10n_test.dart` und
  `english_dev_texts_test.dart` als Vitest-Tests übertragen.

### M8 – Oberfläche

- **Eingang:** M6, M7.
- **Arbeit:**
  1. Design-Tokens aus `ui/style.dart` als CSS-Variablen in `ui-kit` (hell/dunkel, drei Breiten: < 600, 600–1000,
     > 1000 px).
  2. Bildschirme in dieser Reihenfolge, jeder ein Teilcommit: Bereiche und Startseite (`areas.dart`, `home_page.dart`) →
     Bibliothek (`library_view.dart`, Ordner, Playlists, Mehrfachauswahl, Ziehen) → Player und Zeitachse
     (`player_view.dart`, `timeline.dart`) → Üben und Metronom (`metronome_panel.dart`, Steigerung) → Trim
     (`trim_view.dart`) → Export → Aufnahme-Knopf und «Scharf» (`recording_button.dart`, `armed_switch.dart`) →
     Abgleich-Einstellungen → Hilfe und Tastenkürzel → Über.
  3. Tastenkürzel und Kürzel-Badges aus dem Inventar M0, inkl. der Regel «nur mit Tastatur».
- **Abnahme:** Playwright im Browser gegen eine Fake-Plattform: Rauchtest wie `app_smoke_test.dart`,
  `shortcuts_test.dart`, Pseudo-Locale-Test; Bildvergleich mit den Screenshots in `docs/screenshots/` (drei Breiten,
  hell/dunkel) mit Toleranz, Abweichungen in einer Liste an Dich.
- **Stopp:** nach Bibliothek und Player einmal Screenshots an Dich, bevor die übrigen Bildschirme folgen.

### M9 – Plattform-Integration

- **Eingang:** M8.
- **Arbeit:** App-Menü (macOS) und Fenstermenü, Ziehen von Dateien ins Fenster (Mac, Windows, Linux, Browser),
  Gerätewechsel und Unterbrechungen, Media Session, Wake Lock, «App im Vordergrund halten», einzelne Instanz,
  Kommandozeile als eigenes Programm (BP7; #140, Verhalten und Ausgaben wie heute, Windows/Linux nur `play`),
  Aufnahme (Desktop nativ, Web über `wp_recorder.js`), Systemton und MP3-Export (nur Mac), Installationshinweis der
  PWA, Service Worker (`vite-plugin-pwa`, `injectManifest`, COOP/COEP wie `sw.js`, BP6) mit gleichem Scope;
  macOS-Entitlements wie die Flutter-App (BP5), Capabilities und CSP nach BP4.
- **Abnahme:** Kriterien dieser Funktionen in der Paritätsliste «neu geprüft» oder «von Hand geprüft» mit Datum;
  `tools/smoke_cli.sh` und `tools/smoke_app.sh` laufen gegen die Tauri-App.

### M10 – Sync

- **Eingang:** M6, M9.
- **Arbeit:** `sync_engine.dart`, `cloud_account.dart`, `cloud_provider.dart`, `in_memory_provider.dart`,
  `google_drive_provider.dart`, `google_auth_desktop.dart` (Loopback), `google_auth_web.dart`, `oauth_return.dart`,
  direkte Verbindung → `packages/sync`. Gleiches Dateiformat auf Drive, gleiche Client-IDs.
- **Abnahme:** Sync-Tests übertragen; **Kreuztest:** Flutter-App und neue App gleichen über den In-Memory-Provider
  (automatisch) und einmal über einen Test-Drive-Ordner (von Hand) ab, ohne Konflikte und ohne Datenverlust.
- **Stopp:** vor dem ersten Test gegen das echte Google Drive.

### M11 – Pakete, Release und Doku

- **Eingang:** M9, M10.
- **Arbeit:** `tauri build` für macOS (Signatur und Notarisierung wie heute, ausserhalb der Sandbox), Windows `.zip`,
  Linux `.tar.gz` (Format wie heute, damit die Installationsanleitung gilt); `release.yml` und `pages.yml` auf den
  neuen Build, Web-App unter **derselben** Adresse; `README.md`/`README.de.md`, `FUNKTIONEN.md`, `ENTWICKLUNG.md`,
  `TESTS.md`, `CLAUDE.md` nachführen; `SYSTEM-LIBRARIES.txt` für WebKitGTK statt GTK-Flutter.
  LAME als Ressource im Mac-Paket (`lame/libmp3lame.dylib`, aus `tools/build-lame.sh`; aus #171/AK4 verschoben),
  dazu die Bibliothek `wp_core` des Plugins im Paket.
- **Abnahme:** Release-Workflow im Probelauf (ohne Veröffentlichung) erzeugt alle Pakete; Doku ohne Verweise auf
  Flutter ausser im Abschnitt «Geschichte».

### M12 – Umschalten und Einfrieren

- **Eingang:** M11, Paritätsliste vollständig «neu geprüft» oder «von Hand geprüft».
- **Arbeit:** Bericht mit Paritätsliste, Messwerten (neu gegen Flutter) und offenen Punkten.
- **Stopp:** Du entscheidest über Umschalten und Version (Vorschlag 2.0.0). Erst danach, auf ausdrückliches Wort:
  Pages auf die neue App umstellen, Tag setzen, Flutter-App mit Tag `flutter-final` einfrieren. Das Entfernen von
  `app/` und `WoodshedPlayer/` ist ein eigenes Issue; es prüft auch, ob die Sandbox danach mit
  `allowUnsandboxedCommands: false` auskommt (wie VivaPlan).

## 7. Status

| Schritt | Issue | Stand | Datum |
|---|---|---|---|
| M0 Inventar | #167 | erledigt | 02.12.2026 |
| M1 Machbarkeit | #168 | Go, Abnahme ausstehend | 02.12.2026 |
| M2 Gerüst | #169 | erledigt | 02.12.2026 |
| M3 audio-web | #170 | erledigt | 02.12.2026 |
| M4 tauri-audio | #171 | erledigt | 02.12.2026 |
| M5 platform | #172 | erledigt | 02.12.2026 |
| M6 Fachlogik | #173 | erledigt | 02.12.2026 |
| M7 i18n | #174 | erledigt | 03.12.2026 |
| M8 Oberfläche | #175 | erledigt | 03.12.2026 |
| M9 Integration | #176 | erledigt | 03.12.2026 |
| M10 Sync | #177 | erledigt | 03.12.2026 |
| M11 Release | #178 | erledigt | 03.12.2026 |
| M12 Umschalten | #179 | umgeschaltet (1.1.0, `flutter-final`); offen: 6 Kriterien von Hand, Messung der fertigen App | 03.12.2026 |

Reihenfolge: M0 → M1 → M2 → (M3, M4, M7) → M5 → M6 → M8 → M9 → M10 → M11 → M12. Immer nur ein Schritt gleichzeitig in
Arbeit.

## 8. Grenzfälle

| Fall | Regel |
|---|---|
| Ein portierter Test schlägt fehl, weil die Flutter-App sich anders verhält als das Kriterium | Kriterium gilt (`TESTS.md`: «Die Regeln sind die Referenz»). Abweichung in der Paritätsliste als «Abweichung» markieren und Dir melden, nicht still angleichen |
| Eine Funktion lässt sich in Tauri/Browser nicht gleich umsetzen | anhalten, Varianten nennen; nie eine Funktion still weglassen |
| Ein Kriterium betrifft nur iOS nativ | bei E3 = «nur PWA»: als «entfällt (E3)» markieren |
| Beide Apps laufen gleichzeitig auf einem Gerät | Dateisperre wie heute; Test in M5 |
| Bibliothek mit älterer Formatversion | Migration wie `migration.dart`, Test mit jeder Fixture aus M0 |
| Kern muss für die Anbindung geändert werden | nur additiv (neue Funktion), nie Verhalten ändern; ctest, WASM-Vergleich, Golden grün |
| Sandbox verhindert einen Schritt (Xcode, Signatur, `tauri build`, `gh`, Socket-Tests) | Befehl nennen, nicht umgehen; Ausnahme nur mit Deiner Zustimmung |

## 9. Abnahme des ganzen Umbaus

1. Paritätsliste: jedes Kriterium «neu geprüft», «von Hand geprüft» oder «entfällt» mit Begründung; keine «Abweichung»
   offen.
2. Eine Bibliothek der Flutter-App (Desktop und Web) öffnet ohne Zutun, inkl. Google-Anmeldung.
3. Golden-Dateien, WASM-Vergleich, Hörvergleich (`tools/hoervergleich.sh`) unverändert.
4. Messwerte aus M1 nicht schlechter als die Flutter-App, oder Abweichung von Dir akzeptiert.
5. `make test`, `make lint`, `make format-check`, Mutationstests und CI grün; Architekturregeln aktiv.
6. Bestehende Tests der Flutter-App bleiben bis M12 grün.

## 10. Annahmen dieses Plans

- Das Woodshed-Repo wird selbst das Plattform-Repo; ein separates Repo gibt es nicht.
- Der Desktop nutzt den nativen Kern über ein Tauri-Plugin, nicht WASM im WebView.
- Bundle-Identifier, Datenverzeichnis und Schlüsselbund-Einträge lassen sich in Tauri gleich setzen; M0/M5 prüfen das,
  sonst braucht es eine einmalige Übernahme mit eigenem Test.
