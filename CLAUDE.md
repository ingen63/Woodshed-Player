# Arbeitsanleitung für Claude Code

Woodshed Player ist ein Übe-Player für Musiker (Bibliothek, Tempo ohne Tonhöhenänderung, Loops, Metronom, Aufnahme, Abgleich zwischen Geräten). Die App ist Tauri 2 mit TypeScript und Svelte 5 (`apps/woodshed/`, Logik in `packages/`) auf dem C++-Audio-Kern (`packages/audio-core/`); Release-Pakete und Web-App kommen seit M11 (#178) aus ihr. **Laufender Plan:** `docs/UMBAUPLAN-TAURI.md` (Schritte M0–M12, Fortschritt in dessen Statustabelle); M12 (Umschalten und Einfrieren der Vorgängerversion) entscheidest Du. Vorgängerversionen im Abschnitt «Geschichte». Architekturentscheide in `docs/adr/`. Überblick in `README.md` (Englisch) und `README.de.md` (Deutsch), Funktionen im Detail in `docs/FUNKTIONEN.md`, Bauen und Release in `docs/ENTWICKLUNG.md`. Lizenz MIT.

## Technik

- **App:** Tauri 2 (`apps/woodshed/`, Rust in `src-tauri/`) mit Svelte 5 und TypeScript für macOS, Windows, Linux und Web (dieselbe Oberfläche im Browser, Vite). iPhone und iPad nutzen die Web-App; eine native iOS-App gibt es nicht (#117). pnpm-Workspace (`packages/*`, `apps/woodshed`, Versionen im Catalog von `pnpm-workspace.yaml`) und Cargo-Workspace (`Cargo.toml`); Vitest, ESLint, Prettier, Stryker, Playwright. Node 26 (`.nvmrc`), pnpm 12 (`packageManager`), Rust 1.99.1 (`rust-toolchain.toml`). Architekturregeln R-A1–R-A5 in `make lint`, Lizenzliste `tools/licenses.json`.
- **Audio-Kern:** C++17 mit CMake (`packages/audio-core/`) und C-API `packages/audio-core/include/wp_core.h`.
  - Nativ (macOS, Windows, Linux) bindet das Tauri-Plugin `packages/tauri-audio/` den Kern an (`build.rs` baut ihn mit CMake); die Kommandozeile ist das Programm `packages/tauri-audio/cli` (`woodshed-player`).
  - Im Web wird der Kern mit Emscripten zu WebAssembly gebaut (`packages/audio-core/web/`, `packages/audio-core/build-wasm/`) und läuft in einem AudioWorklet; JS-Hülle, Worklet und Worker liegen in `packages/audio-web/wasm/` (#170). AAC/M4A dekodiert dort der Browser.
- **Bibliotheken im Kern** (header-only, in `packages/audio-core/third_party/`, Versionen dort im README): miniaudio für Dekodieren und Audiogerät, signalsmith-stretch mit signalsmith-linear für Tempo ohne Tonhöhenänderung.
- **Schriften:** Inter und JetBrains Mono (SIL OFL 1.1, `app/assets/fonts/`).
- **Werkzeuge:** clang-format, clang-tidy, Prettier, ESLint, `svelte-check`, `cargo fmt`, Clippy. Node.js für die WASM-Tests, Python für die Website (`site/`). CI mit GitHub Actions (`.github/workflows/`): `test-quality.yml` für Tests und Qualität, `pages.yml` für Web-App und Website auf GitHub Pages, `release.yml` für die Pakete (`tools/build_tauri.sh`, `tools/package.sh`).
- **Altprojekt:** Swift/SwiftUI mit AVFoundation (`WoodshedPlayer/`), gebaut mit Xcode.

## Sprache

- **Mit Dir, in Commits, Issues und Dokumenten** (`docs/`, `README.de.md`): Deutsch mit «ss» statt «ß», Anrede **«Du»**.
- **`README.md` ist englisch**, `README.de.md` die gleichwertige deutsche Fassung mit denselben Abschnitten; Änderungen kommen im selben Commit in beide.
- **Code ist englisch:** Bezeichner, Kommentare, Testnamen, Log- und Fehlermeldungen im Code. Neuer und geänderter Code wird englisch geschrieben. Bestehende deutsche Kommentare übersetzt Du nur in Zeilen, die Du ohnehin änderst; eine Übersetzung in grossem Stil braucht ein eigenes Issue. Test-Kennungen bleiben `#22/AK2`. Das Swift-Altprojekt bleibt, wie es ist.
- **Die Oberfläche ist mehrsprachig.** Englisch ist Standard- und Rückfallsprache, Deutsch die zweite Sprache. Weitere Sprachen kommen nur über eine zusätzliche Übersetzungsdatei dazu, ohne Codeänderung.
  - Texte für die Oberfläche (Beschriftungen, Menüs, Dialoge, Hilfe, Fehlermeldungen an die Nutzerin oder den Nutzer) schreibst Du nie fest in den Code. Sie stehen in ARB-Dateien unter `app/lib/l10n/` (`app_en.arb` als Vorlage, `app_de.arb`, bis M12 die Quelle); `node tools/arb-to-json.ts` schreibt daraus `packages/i18n/src/generated/`, die App liest sie über `@woodshed/i18n` (`translator(locale).t(key, …)`).
  - Jeder neue Text kommt im selben Commit in **alle** ARB-Dateien. Platzhalter und Mehrzahl schreibst Du im ICU-Format, keine zusammengesetzten Sätze. Zahlen, Zeiten und Grössen formatierst Du nach Gebietsschema (z. B. `1,2 GB` bzw. `1.2 GB`); `mm:ss` bleibt sprachneutral.
  - Die App folgt der Systemsprache. Fehlt sie, gilt Englisch.
  - Tests zur Oberfläche prüfen auf Schlüssel oder setzen die Sprache fest, nie auf zufällig eingestellte Systemsprachen.

## Anforderungen kommen aus GitHub Issues

Jede Änderung hat ein Issue mit **Abnahmekriterien als Häkchen-Liste**; jedes Kriterium bekommt, wo möglich, einen Test. Gibt es kein Issue, zuerst fragen oder eines vorschlagen. Issues werden über die Nummer angesprochen (`#22`). Anlegen, Titel, Labels und Meilensteine: Skill **`issue`**. Abnahmekriterien nach dem Start nicht stillschweigend ändern, sondern kommentieren. Fehlalarme (`false-positive`) und Abgelehntes (`wontfix`) als «not planned» mit Begründung schliessen.

## Ablauf pro Issue

1. **Lesen** (`gh issue view <Nr>`). Unklares nachfragen, nicht still annehmen.
2. **Direkt auf `main`**, keine Feature-Branches, keine Pull Requests. Ein Branch nur für grosse oder riskante Arbeiten und nur mit Deiner Zustimmung.
3. **Umsetzen**, klein und gezielt, nur was im Issue steht. Nebenbaustellen als neues Issue vorschlagen.
4. **Testen**, jedes Abnahmekriterium prüfen und im Bericht nennen, was geprüft ist und was nicht.
   Bei Änderungen an `packages/audio-core/src`, `packages/audio-core/web` oder der Dart-Logik (`app/lib`) läuft vor der Abnahme `make mutants-diff` (Basis `origin/main`, auf die geänderten Dateien beschränkt, siehe «Testumfang»). Jeder nicht erkannte Mutant wird durch einen Test erkannt oder mit Begründung in `tools/mutants-exclude.txt` ausgeschlossen; sonst wird das Issue nicht geschlossen.
   Danach nicht mehr alles neu mutieren: Nach neuen Tests läuft `make mutants-diff` mit `--rerun` (nur die bisher nicht erkannten und neuen Mutanten), nach einem neuen Ausschluss mit `--exclusions-only` (kein Mutant läuft, nur die Ausschlüsse werden neu angewandt).
5. **Commit** im Imperativ oder als Substantiv, ohne Punkt, mit Issue am Ende: `Ziehbare Loop-Marker (#22)`. Kein `Fixes #22`.
   Nach dem Commit, der die Anforderung vollständig umsetzt: `gh issue edit <Nr> --add-label implemented` und Kommentar «Umgesetzt in <Commit>. Abnahme ausstehend.». Teilschritte bekommen das Label nicht. Wird das Issue wieder geöffnet, kommt das Label weg, bis die Nacharbeit committet ist.
6. **Abnahme** machst Du. Claude hakt nichts ab und schliesst nichts.
   **Ausnahme «Prüfe #22»:** Kriterien prüfen (Tests, sonst von Hand), Ergebnis je Kriterium kommentieren, Erfülltes abhaken, schliessen, wenn alles erfüllt ist (sonst offen lassen und den Fehler nennen).
7. **Commit, Push und Version** (Tag) nur auf ausdrückliches Wort. Nie `--force`, nie die Historie umschreiben.

## Bauen und Testen

Ausgaben immer kurz halten (`-quiet`, `--reporter failures-only`, `| tail -30`). Nichts aus `packages/audio-core/third_party/` lesen (u. a. `miniaudio.h`, 4 MB). Teststrategie, Schichten und Testmatrix: `docs/TESTS.md`.

```
make test                  # ctest (Kern), Vitest und cargo test (App), Tests der Werkzeuge und des Hooks
make format-check          # Prettier, cargo fmt und clang-format, ohne Änderungen
make lint                  # ESLint mit R-A1–R-A5, svelte-check, Clippy, C++ mit -Wall -Wextra -Werror, clang-tidy, actionlint
cmake -S packages/audio-core -B packages/audio-core/build -DCMAKE_BUILD_TYPE=Release && cmake --build packages/audio-core/build 2>&1 | tail -20 && ctest --test-dir packages/audio-core/build --output-on-failure
pnpm exec vitest run --silent <datei>                                              # einzelne TypeScript-Tests
cd apps/woodshed && pnpm tauri build --no-bundle                                   # Desktop-App (target/release/woodshed)
pnpm --filter @woodshed/app run build                                              # Web-App (apps/woodshed/dist)
tools/build_tauri.sh macos|windows|linux|web && tools/package.sh <plattform> <tag> <ordner>   # Pakete (#178)
make mutants-diff          # Mutationstests der seit origin/main geänderten Zeilen (Kern mit Mull), vor jeder Abnahme
make test-wasm             # Kern als WASM (Emscripten) unter Node.js, verglichen mit dem nativen Kern
make test-web              # Web-Tests in Chrome: OPFS und WASM-Kern (braucht Emscripten)
make test-ts lint-ts format-check-ts test-rust   # TypeScript und Rust einzeln (auch in test/lint/format-check)
make mutants-ts            # Mutationstests der TypeScript-Logik (Stryker)
make test-e2e              # Playwright gegen den Browser-Build der Svelte-App (#175)
xcodebuild -project WoodshedPlayer.xcodeproj -scheme WoodshedPlayer -destination 'platform=macOS' -quiet test        # Swift-Altprojekt
xcodebuild -project WoodshedPlayer.xcodeproj -scheme WoodshedPlayer -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO -quiet build
tools/hoervergleich.sh <datei.mp3>   # 0,5x/0,25x: neuer Kern gegen AVAudioUnitTimePitch
```

- **Testumfang:** Die Läufe sind lang. Darum läuft nur, was die Änderung betrifft, und jeder volle Lauf einmal je Stand.
  - Während der Arbeit nur die betroffenen Tests (`ctest --test-dir packages/audio-core/build -R <name>`, `pnpm exec vitest run <datei>`, `cargo test -p <crate>`).
  - Vor dem Umsetzungs-Commit einmal `make format-check`, `make lint` und `make test`, dazu je nach geänderten Pfaden:

    | Geändert | Zusätzlich |
    |---|---|
    | `packages/audio-core/` | `make sanitize`, `make test-wasm`; bei Dekodieren, C-API oder Web-API auch `make fuzz` (60 s je Ziel) |
    | `packages/audio-core/src`, `packages/audio-core/web`, `app/lib` ausser `app/lib/ui` | `make mutants-diff MUTANTS_ARGS="--file '<regex der geänderten Dateien>'"` (Zwischenspeicher bleibt an, kein `--fresh`); Wiederholung mit `--rerun` bzw. `--exclusions-only` im selben `MUTANTS_ARGS` |
    | `app/lib/ui`, `app/integration_test` | `make test-ui`; bei Bezug zu iPhone/iPad (Web-App) auch `make test-web` |
    | `app/web`, `*_web.dart`, `packages/audio-core/web`, `packages/audio-web/wasm` | `make test-web`; bei `packages/audio-web/wasm` auch `make test-wasm` |
    | `packages/*` ausser `audio-core`, `apps/woodshed` (TypeScript-Logik) | `make mutants-ts` |
    | nur `docs/`, `README.md`, `README.de.md`, `.github/` | nur `make format-check` und `make lint` (actionlint) |

  - **«Prüfe #Nr»** übernimmt die Ergebnisse des Laufs vor dem Commit, wenn seither nichts geändert ist (derselbe Commit, sauberer Arbeitsbaum), und nennt sie im Kommentar. Neu laufen nur Tests zu Nachbesserungen und Kriterien, die der Lauf nicht abdeckt.
  - Kriterien, die nur auf GitHub prüfbar sind, bleiben offen bis zum nächsten Push mit Lauf; kein Push nur dafür.
- **Hook nach dem Commit** baut und testet die betroffenen Teile selbst. Nur bei Fehlern oder geänderter Logik ohne Tests meldet er sich; dann Fehler beheben bzw. den `test-agent` (Schnellmodus) starten. Testdetails stehen im Agenten.
- Die App wird mit Vitest, `cargo test` und Playwright geprüft, der Kern mit `ctest`; `xcodebuild` nur noch für das Swift-Altprojekt.
- Neuer Code ist formatiert (`make format`) und ohne Warnungen (`make lint`); Ausnahmen nur mit Begründung (`packages/audio-core/.clang-tidy`, `NOLINT(<Prüfung>)`).
- Tests zu Abnahmekriterien nennen Issue und Kriterium (`#22/AK2`). Audio-Logik (Tempo, Loop-Grenzen, Seek, `mm:ss`) und Bibliothek (`library.json`, Sortierung, Ordner) brauchen Unit-Tests, Oberfläche nur, wo sinnvoll. Tests berühren nie die echte Bibliothek.
- **Tests nie still abschwächen.** Neue Tests sind frei. Bestehende nicht: keine Assertion löschen oder auskommentieren, keine Toleranz vergrössern, kein neues `skip`/`only`/`DISABLED_`, keinen Testfall und keine Golden-Datei löschen oder ändern. Ist das fachlich richtig (Funktion entfällt, Kriterium geändert), braucht der Commit die Zeile `Test: #Nr Begründung`; der Hook `.claude/hooks/test_weakening.py` prüft das nach jedem Commit. Scheint ein Test falsch: anhalten und als Haltepunkt ins Issue schreiben, nicht den Code um den Test biegen.

## Regeln

- **Kein Netzwerk** in der App ausser für beschlossene Funktionen mit eigenem Issue. Ausnahme (`docs/KONZEPT-SYNC.md`): Netzwerkzugriff nur für den Abgleich und nur nach ausdrücklicher Wahl: zu Google Drive nach Anmeldung, oder zu gekoppelten Geräten, mit Verbindungsaufbau über öffentliche Relays und STUN-Server. Dazu das Laden der Web-App selbst (GitHub Pages). Ohne Konto und ohne Kopplung keine Verbindung. Kein Tracking.
- **Keine privaten Daten** in Code, Tests, Issues, Commits, Screenshots (keine echten Namen, E-Mails, Titel oder Künstler). Commits mit der GitHub-noreply-Adresse.
- **Keine fremden Audiodateien.** Testaudio erzeugen (Sinus, Klicks) oder CC0 mit Quelle.
- **Lizenzen:** nur MIT-verträglich (MIT, BSD, Apache-2.0, Public Domain/MIT-0), keine GPL/AGPL. Ausnahme: LGPL für den MP3-Encoder des Exports (#141), nur dynamisch gebunden und austauschbar, mit Lizenztext und Quellenangabe im Repo. Ausnahme unter Linux (#60, #178): WebKitGTK, GTK und libsoup (WebView von Tauri) als Systembibliotheken, nur dynamisch, nie im Paket, mit Hinweis in den Lizenzangaben (`apps/woodshed/src-tauri/linux/SYSTEM-LIBRARIES.txt`); den Token-Speicher (#161) erreicht die App über D-Bus. Schriften zusätzlich unter SIL OFL 1.1 (unverändert einbinden, Lizenztext und Copyright-Hinweis ins Repo). Neue Abhängigkeiten nur nach Rückfrage.
- Audio und Oberfläche trennen: Audio in `packages/audio-core/` (angebunden über `packages/audio-web` und `packages/tauri-audio`, R-A2), Fachlogik ohne Oberfläche in `packages/storage`, `packages/sync` und `apps/woodshed/src/lib/domain` (R-A1), Darstellung in `apps/woodshed/src/ui` (Swift: `Audio/`, `Model/`, `Views/`).
- `docs/FUNKTIONEN.md` (Funktionstabelle, Datenschutz im Detail) im selben Zug nachführen, wenn sich Verhalten oder Begriffe ändern; `README.md` und `README.de.md` dazu, wenn es den Überblick betrifft (Funktionen, Plattformen, Installation, Datenschutz kurz).
- Jede Änderung muss auf macOS und Web bauen; Änderungen am Kern auch als WASM. Windows und Linux (x64, #60) bauen nur in GitHub Actions (Job `tauri` in `test-quality.yml`, nächtlich oder von Hand mit `desktop=true`, und im Release). Die Web-App nimmt überall das Mikrofon auf, auch auf iPhone und iPad (#157), die App unter Windows und Linux ebenfalls (#162, mit «Scharf»). Systemton, MP3-Export und `record` der Kommandozeile bleiben Mac-only (Windows und Linux: `play`, #60).

## Geschichte

Woodshed Player begann als SwiftUI-App (`WoodshedPlayer/`, oben «Altprojekt»). Version 1.0 war eine Flutter-App (`app/`, Plan `docs/UMBAUPLAN-FLUTTER.md`) mit dem C++-Kern über das FFI-Plugin `app/packages/wp_core/` (`dart:ffi`). Bis zum Umschalten (M12) wird sie weiter gebaut und getestet (`make test`, `test-quality.yml` mit den Jobs `windows` und `linux`) und bekommt nur Fehlerbehebungen; danach wird sie eingefroren (Tag `flutter-final`). Bis dahin gilt für sie:

- Dart-Pakete in `app/pubspec.yaml`, Version dort und in `app/lib/app/app_info.dart` gleich `apps/woodshed/package.json`. Werkzeuge `dart format` und `flutter analyze` (in `make format-check` und `make lint`). Die ARB-Dateien erzeugt Flutter `gen-l10n` zu `AppLocalizations`.
- Bauen und Testen:
  ```
  cd app && flutter analyze --no-pub && flutter test --reporter failures-only
  cd app && flutter build macos --debug
  cd app && flutter build web --release --no-wasm-dry-run
  ```
  `make mutants-diff` mutiert auch die Dart-Logik; `make test-ui` prüft die Oberfläche mit echtem Kern; `make test-sync-cross` den Abgleich zwischen ihr und der neuen App.
- Unter Linux nutzt sie GTK und libsecret als Systembibliotheken (`app/linux/SYSTEM-LIBRARIES.txt`).
