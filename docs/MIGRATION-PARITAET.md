# Paritätsliste: Flutter-App → Tauri

Erzeugt mit `python3 tools/migration_parity.py` (#167, `docs/UMBAUPLAN-TAURI.md`, Schritt M0). Die Spalten «Neuer Test» und «Status» bleiben beim erneuten Erzeugen erhalten. Kriterien der Umbau-Issues #167–#179 stehen nicht in der Liste.

## Zahlen

- Kriterien: **1010** (Zeilen der Tabelle «Kriterien»)
- davon mit Test im heutigen Stack: 594
- Status «Issue offen»: 44
- Status «bleibt (Kern)»: 80
- Status «entfällt»: 4
- Status «entfällt (#117)»: 2
- Status «entfällt (E3)»: 8
- Status «entfällt (verworfen)»: 31
- Status «neu geprüft»: 327
- Status «offen»: 175
- Status «ohne Test»: 331
- Status «von Hand geprüft»: 8

## Status

| Status | Bedeutung |
|---|---|
| offen | Test im heutigen Stack, neuer Test fehlt noch |
| ohne Test | Kriterium ohne automatischen Test; im neuen Stack «von Hand geprüft» oder neuer Test |
| bleibt (Kern) | nur Tests des C++-Kerns; sie ziehen mit dem Kern um (M2) und gelten unverändert |
| entfällt (E3) | Test fiel mit der nativen iOS-App weg (#117, Entscheid E3) |
| entfällt (#117) | Aufräumen der iOS-App in CI und Hook; im neuen Stack nichts zu übertragen |
| prüfen (E3?) | betrifft wohl nur die native iOS-App; entfällt nach E3, wenn bestätigt |
| entfällt (verworfen) | Issue als «not planned» geschlossen |
| Issue offen | Issue noch offen, Kriterium nicht erfüllt |
| unklar | Kennung im Test, aber ohne passendes Kriterium im Issue |
| neu geprüft / von Hand geprüft / entfällt / Abweichung | gesetzt während M3–M12 |

## Kriterien

| Kriterium | Kurztext | Heutiger Test | Zielpaket (Schritt) | Neuer Test | Status |
|---|---|---|---|---|---|
| #1/AK1 | CLAUDE.md beschreibt Sprache (Deutsch, «ss», Anrede «Du»), Issue-Ablauf, Commit-Format, T… |  |  |  | ohne Test |
| #1/AK2 | Die Issue-ID entspricht der GitHub-Nummer (#22 → FEA-22); tools/issue-id.sh new legt Issu… |  |  |  | ohne Test |
| #1/AK3 | Nach einem Commit prüft der Hook das Format FEA-22 Text (#22) und startet bei Code-Änderu… |  |  |  | ohne Test |
| #1/AK4 | Skills issue und clean-up sind vorhanden; der clean-up löscht nur nach Bestätigung. |  |  |  | ohne Test |
| #1/AK5 | Issue-Vorlagen für Funktion und Fehler sowie die Labels und Meilensteine aus CLAUDE.md ex… |  |  |  | ohne Test |
| #2/AK1 | xcodebuild -project WoodshedPlayer.xcodeproj -scheme WoodshedPlayer -destination 'platfor… |  |  |  | ohne Test |
| #2/AK2 | Erste Tests prüfen das Zeitformat mm:ss (Parsen, Formatieren, ungültige Eingaben) und die… |  |  |  | ohne Test |
| #2/AK3 | Ein Test liest eine library.json im alten Format [Track] und im neuen Format {folders, tr… |  |  |  | ohne Test |
| #2/AK4 | Testaudio wird im Test erzeugt (z. B. Sinuston), keine fremden Audiodateien im Repo. |  |  |  | ohne Test |
| #2/AK5 | Der test-agent verwendet das Testziel (Beschreibung in CLAUDE.md nachgeführt). |  |  |  | ohne Test |
| #3/AK1 | Startwerte: 120 BPM, 4/4, Viertel, Lautstärke 70 %, Metronom gestoppt. | `app/test/metronome_test.dart`, `core/tests/metronome_tests.cpp` | audio-core (M2) |  | offen |
| #3/AK2 | Tempo 20–300 BPM, ganzzahlig; Werte ausserhalb werden auf die Grenze gesetzt. | `app/test/metronome_test.dart`, `core/tests/metronome_tests.cpp` | audio-core (M2) |  | offen |
| #3/AK3 | Tempo ±1 per Knopf; gedrückt halten wiederholt den Schritt (nach ca. 0,4 s, dann laufend). | `app/test/metronome_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/metronome.test.ts` | neu geprüft |
| #3/AK4 | Tastatur: M startet/stoppt das Metronom, T ist Tap-Tempo, ↑/↓ ändern das Tempo um ±1, mit… | `app/test/metronome_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/shortcuts.spec.ts` (M, T, ↑/↓, ⇧) | neu geprüft |
| #3/AK5 | Tap-Tempo: ab 2 Taps wird das Tempo aus dem Mittel der Abstände der letzten bis zu 5 Taps… | `app/test/metronome_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/metronome.test.ts` | neu geprüft |
| #3/AK6 | Taktarten 4/4, 3/4, 2/4, 6/8. | `core/tests/metronome_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #3/AK7 | Die 1 jedes Takts ist hörbar betont; bei 6/8 hat Schlag 4 einen schwächeren Nebenakzent. | `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #3/AK8 | Unterteilungen Viertel, Achtel, Triolen, Sechzehntel (1, 2, 3, 4 Klicks pro Schlag); Zwis… | `core/tests/metronome_tests.cpp`, `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #3/AK9 | Bei 120 BPM liegen die Schlag-Klicks genau 0,5 s auseinander (sample-genau, ohne Drift üb… | `core/tests/metronome_tests.cpp`, `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #3/AK10 | Wechsel von Taktart oder Unterteilung während des Spielens wirkt sofort; liegt der aktuel… | `core/tests/metronome_tests.cpp`, `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #3/AK11 | Start/Stop per Knopf und Taste M; Start beginnt immer mit Takt 1, Schlag 1. | `core/tests/metronome_tests.cpp`, `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #3/AK12 | Lautstärke 0–100 %, getrennt von der Titel-Lautstärke, Änderung ohne Knacken. | `core/tests/metronome_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #3/AK13 | Einstellbar: Start-BPM und Ziel-BPM (je 20–300, Standard 100 → 150), Schritt +1/+2/+5/+10… | `app/test/metronome_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/metronome.test.ts` | neu geprüft |
| #3/AK14 | Einschalten im gestoppten Zustand setzt das Tempo auf Start-BPM; jeder Start setzt es ern… | `app/test/metronome_test.dart`, `core/tests/metronome_tests.cpp` | audio-core (M2) |  | offen |
| #3/AK15 | Das Tempo ändert sich nur an Taktgrenzen, alle N Takte um den Schritt, ohne über das Ziel… | `core/tests/metronome_tests.cpp`, `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #3/AK16 | Endlosschleife: Ist das Ziel erreicht, bleibt es N Takte, danach geht es zurück auf Start… | `core/tests/metronome_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #3/AK17 | Absteigend (Ziel < Start) funktioniert ebenso als Schleife; Start = Ziel hält das Tempo. | `core/tests/metronome_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #3/AK18 | Ausschalten während des Spielens lässt das aktuelle Tempo stehen. | `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #3/AK19 | Funktioniert mit allen Unterteilungen und mit 6/8. | `core/tests/metronome_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #3/AK20 | Das Metronom läuft ohne geladenen Titel; mit Titel laufen beide gleichzeitig, unabhängig… | `app/test/metronome_test.dart`, `app/test/pwa_test.dart`, `core/tests/reference_tests.cpp` | audio-core (M2) |  | offen |
| #3/AK21 | iPhone/iPad: Klicks sind auch bei eingeschaltetem Stummschalter hörbar; der Bildschirm bl… |  |  |  | entfällt (E3) |
| #3/AK22 | Nach Rückkehr aus dem Hintergrund läuft das Metronom weiter, ohne aufgestaute Klicks nach… |  |  |  | ohne Test |
| #3/AK23 | Tempo, Taktart, Unterteilung, Lautstärke und die Einstellungen der automatischen Steigeru… | `app/test/metronome_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/metronome.test.ts` | neu geprüft |
| #4/AK1 | Aufnahme starten/stoppen per Knopf; während der Aufnahme sind Dauer und Pegel sichtbar. | `app/test/recording_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/desktop-recording.test.ts`, `apps/woodshed/src/lib/app/recording-controller.test.ts`, `packages/tauri-audio/js/tauri-recorder.test.ts` | neu geprüft |
| #4/AK2 | Aufgenommen wird der Systemton (Core Audio Process Tap, ab macOS 14.2), nicht das Mikrofo… |  |  |  | ohne Test |
| #4/AK3 | Beim ersten Mal fragt macOS nach der Berechtigung; wird sie verweigert, erklärt die App,… | `app/test/recording_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/recording-controller.test.ts` | neu geprüft |
| #4/AK4 | Nach dem Stopp liegt die Aufnahme als neuer Titel in der Bibliothek (Name aus Datum und U… | `app/test/recording_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/recording-controller.test.ts` | neu geprüft |
| #4/AK5 | Der eigene Woodshed-Player-Ton wird nicht doppelt aufgenommen (oder es ist dokumentiert,… |  |  |  | ohne Test |
| #4/AK6 | Auf iPhone/iPad ist die Funktion nicht sichtbar. | `app/integration_test/app_smoke_test.dart`, `app/test/recording_test.dart` | apps/woodshed (UI) (M8) | überholt durch #157: die Web-App nimmt auch auf iPhone und iPad auf (Aufnahme-Port in M9) | entfällt |
| #5/AK1 | Der Umbauplan liegt im Repo unter docs/UMBAUPLAN-FLUTTER.md. |  |  |  | ohne Test |
| #5/AK2 | Ein Prototyp spielt eine MP3 auf macOS und iOS ab. |  |  |  | ohne Test |
| #5/AK3 | Tempo 0,1×–2× ohne Tonhöhenänderung; Hörvergleich mit der Swift-App bei 0,5× und 0,25× is… | `core/tests/engine_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #5/AK4 | Loop A–B läuft lückenlos (keine hörbare Lücke, Übergang im Test sample-genau). | `core/tests/engine_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #5/AK5 | Ergebnis mit Empfehlung (weiter wie geplant / Ausweichlösung) als Kommentar in diesem Iss… |  |  |  | ohne Test |
| #6/AK1 | Das Icon ist eigenständig gestaltet (kein Notensymbol auf blauem Verlauf wie bei Apple Mu… | `app/test/app_icon_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src-tauri/src/main.rs` | neu geprüft |
| #6/AK2 | Alle Grössen für macOS und iOS sind im Asset-Katalog vorhanden und in hell und dunkel gut… | `app/test/app_icon_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src-tauri/src/main.rs` | neu geprüft |
| #6/AK3 | Die Rechte am Icon sind geklärt (selbst erstellt oder mit passender Lizenz, Quelle dokume… | `app/test/app_icon_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src-tauri/src/main.rs` | neu geprüft |
| #7/AK1 | docs/TESTS.md beschreibt den Grundsatz (die Regeln aus README und Issues sind die Referen… |  |  |  | ohne Test |
| #7/AK2 | Formatierung: dart format für app/ und clang-format für core/; eine Prüfung ohne Änderung… |  |  |  | ohne Test |
| #7/AK3 | Warnungen sind Fehler: flutter analyze (mit strengen Analyseregeln) und Compiler-Warnunge… |  |  |  | ohne Test |
| #7/AK4 | Makefile mit test, format, format-check, lint, coverage, coverage-diff, mutants, fuzz, re… |  |  |  | ohne Test |
| #7/AK5 | CLAUDE.md und .claude/agents/test-agent.md beschreiben flutter test und ctest statt xcode… |  |  |  | ohne Test |
| #7/AK6 | QA-Abgleich: Die Testmatrix ist gegen die bestehenden Tests (app/test/, app/integration_t… |  |  |  | ohne Test |
| #7/AK7 | Der Hook nach dem Commit (.claude/hooks/after-commit.sh) hat eigene Tests in einem gestel… | `app/test/english_dev_texts_test.dart`, `app/tool/after_commit_hook_test.dart` | apps/woodshed (UI) (M8) | Werkzeug; der Hook zieht in M12 auf den neuen Stack um | offen |
| #8/AK1 | Zeilenabdeckung getrennt gemessen für den C++-Kern (core/, llvm-cov) und die Dart-Logik (… | `app/tool/coverage_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #8/AK2 | Die Schwelle (80 %) steht nur in tools/coverage-min; Hook und Workflow lesen sie dort. Je… | `app/tool/coverage_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #8/AK3 | make coverage-diff zeigt den Anteil der geänderten Zeilen, die Tests ausführen, mit den n… | `app/tool/coverage_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #8/AK4 | Ein pre-push-Hook (tools/git-hooks/pre-push, core.hooksPath) bricht den Push ab, wenn ein… | `app/tool/pre_push_hook_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #8/AK5 | Die Abdeckung wird nicht durch Ausschlüsse beschönigt; Ausnahmen stehen mit Begründung in… |  |  |  | ohne Test |
| #8/AK6 | coverage-diff und der pre-push-Hook haben eigene Tests mit gestellten Eingaben (Abdeckung… | `app/tool/coverage_test.dart`, `app/tool/pre_push_hook_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #9/AK1 | Testaudio wird im Test erzeugt (Sinus, Rampe mit fortlaufenden Sample-Werten, Stille); ke… | `app/tool/report/report_test.dart`, `core/tests/reference_api_coverage.cmake`, `core/tests/reference_tests.cpp` | audio-core (M2) |  | offen |
| #9/AK2 | Loop-Naht: Bei einem Loop A–B folgt auf das letzte Sample vor B genau das Sample bei A, o… | `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #9/AK3 | Seek und Pause: Nach Seek auf t beginnt die Ausgabe beim Sample round(t × Abtastrate); Pa… | `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #9/AK4 | Tempo: Bei Rate r ist die Ausgabelänge Eingabelänge / r (Toleranz 1 %) für r = 0,1 / 0,5… | `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #9/AK5 | Metronom: Bei 120 BPM und 44,1 kHz liegen die Klicks genau 22 050 Samples auseinander, oh… | `core/tests/golden/metronome_positions.txt`, `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #9/AK6 | Die Fälle nennen ihr Issue und Kriterium (#3/AKn beim Metronom, sonst #9/AKn). |  |  |  | ohne Test |
| #9/AK7 | Vertrag nativ ↔ Web: Dieselben Referenzfälle laufen auch gegen den WASM-Kern (#33/#34) un… | `app/test/core_build_flags_test.dart`, `core/tests/reference.cmake`, `core/tests/reference_api_coverage.cmake` +1 | audio-core (M2) |  | offen |
| #10/AK1 | Zufallstests mit festem, ausgegebenem Startwert (wiederholbar), Fallzahl einstellbar (sch… | `app/test/property/library_property_test.dart`, `app/test/property/player_property_test.dart`, `app/test/property/property.dart` +1 | storage (M6) | `apps/woodshed/src/lib/domain/player-property.test.ts`, `packages/storage/src/library-property.test.ts` | neu geprüft |
| #10/AK2 | Ein gefundener Fehlfall wird als fester Regressionsfall eingecheckt und läuft danach bei… | `app/test/property/library_property_test.dart`, `core/tests/fuzz/replay_main.cpp` | audio-core (M2) |  | offen |
| #10/AK3 | Robustheit: verfälschte library.json (Typwechsel, fehlende Felder, falsche Verweise, abge… | `app/test/property/corrupt.dart`, `app/test/property/library_files_property_test.dart`, `core/tests/player_tests.cpp` | audio-core (M2) |  | offen |
| #10/AK4 | Fuzzing (libFuzzer) für den C++-Kern: Decoder auf rohe Bytes und eine Befehlsfolge über d… | `app/test/test_quality_workflow_test.dart`, `core/tests/engine_tests.cpp`, `core/tests/fuzz/fuzz.cmake` +4 | audio-core (M2) |  | offen |
| #10/AK5 | Golden-Dateien: Musterdateien jeder Version von library.json (einschliesslich der Swift-A… | `app/test/golden/make_golden_v2.dart`, `app/test/golden_files_test.dart`, `app/test/migration_fixtures_test.dart` | storage (M6) | `packages/storage/src/golden-files.test.ts` | neu geprüft |
| #10/AK6 | Abgleich (#37): Zufallstests mit ausgegebenem Startwert und einstellbarer Fallzahl erzeug… | `app/test/property/sync_property_test.dart` | sync (M10) | `packages/sync/src/sync-property.test.ts` | neu geprüft |
| #10/AK7 | Robustheit Abgleich: verfälschte oder abgeschnittene Sync-Dateien aus der Cloud (fremde V… | `app/test/cloud_state_message_test.dart`, `app/test/property/sync_property_test.dart`, `app/test/sync_rules_test.dart` | sync (M10) | `packages/storage/src/library-device.test.ts`, `packages/sync/src/sync-property.test.ts`, `packages/sync/src/sync-rules.test.ts` | neu geprüft |
| #10/AK8 | Migration idempotent: Ein zweites Nachführen einer bereits nachgeführten library.json änd… | `app/test/property/library_files_property_test.dart` | storage (M6) | `packages/storage/src/library-files-property.test.ts` | neu geprüft |
| #10/AK9 | Das Fuzzing des Kerns läuft mit ASan und UBSan (#57). |  |  |  | ohne Test |
| #11/AK1 | Mutationstests für den C++-Kern (z. B. Mull) und die Dart-Logik; make mutants (voll) und… | `app/test/test_quality_workflow_test.dart`, `app/tool/mutants_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #11/AK2 | Jeder nicht erkannte Mutant wird mit einem Test getötet oder mit Begründung ausgeschlosse… | `app/tool/mutants_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #11/AK3 | Laufzeit begrenzt (Zeitlimit je Mutant, Testauswahl dokumentiert), Ergebnisse in local/ (… | `app/tool/mutants_test.dart`, `core/tests/mutants/mutant_switch.cpp` | audio-core (M2) |  | offen |
| #11/AK4 | Speichergrenze je Testprozess und begrenzte Parallelität: Ein Mutant mit Endlosschleife o… | `app/tool/mutants_test.dart`, `core/tests/mutants/memory_guard.cpp`, `core/tests/mutants/selftest.cpp` +1 | audio-core (M2) |  | offen |
| #11/AK5 | Der test-agent lässt im Vollmodus (vor dem Push) mutants-diff laufen und meldet verbleibe… | `app/tool/mutants_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #11/AK6 | Werkzeuge, Grenzen und offene Mutanten sind in docs/TESTS.md beschrieben; die Werkzeugwah… |  |  |  | ohne Test |
| #12/AK1 | make report erzeugt local/test-quality/report/index.html aus den vorhandenen Ergebnissen… | `app/tool/report/report_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #12/AK2 | Schichten mit Status erfüllt / Hinweis / nicht erfüllt / keine Daten nach den Regeln aus… | `app/tool/report/report_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #12/AK3 | Tests werden über #nn/AKn den Kriterien zugeordnet: im Testnamen, im Kommentar oder im Ti… | `app/test/english_dev_texts_test.dart`, `app/tool/report/report_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/*.spec.ts` und Vitest tragen #Nr/AKn im Testnamen; Bericht-Werkzeug folgt in M12 | offen |
| #12/AK4 | Ein Verlauf vergleicht die Kennzahlen mit der vorherigen Version. | `app/tool/report/report_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #12/AK5 | Fehlende Daten erscheinen als «keine Daten», nicht als Fehler; das Werkzeug hat eigene Te… | `app/tool/report/report_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #13/AK1 | Oberflächentests mit Flutter integration_test: Rauchtest (Start, Import einer erzeugten A… | `app/integration_test/app_smoke_test.dart`, `app/integration_test/shortcuts_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/shortcuts.spec.ts`, `apps/woodshed/e2e/smoke.spec.ts` | neu geprüft |
| #13/AK2 | Regeln aus VivaPlan: auf Zustände warten, nie auf Zeit (keine festen Wartezeiten); keine… | `app/integration_test/app_smoke_test.dart`, `app/integration_test/shortcuts_test.dart`, `app/integration_test/ui_helpers.dart` +3 | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/smoke.test.ts` (wartet auf Zustände) | neu geprüft |
| #13/AK3 | Workflow test-quality.yml: bei jedem Push mit Code-Änderung Format, Lint, Tests und Abdec… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #13/AK4 | Plattformen: nächtlich zusätzlich Windows- und Linux-Build und die Tests von Kern und Dar… | `app/test/test_quality_workflow_test.dart`, `app/test/web/web_core_test.dart`, `app/test/web/web_storage_test.dart` | Release und Doku (M11) |  | offen |
| #13/AK5 | Rauchtest der gebauten App (macOS nächtlich, später alle Desktop-Ziele): Start ohne Fenst… | `app/test/smoke_test.dart`, `tools/smoke_app.sh` | apps/woodshed (Integration) (M9) | `apps/woodshed/src-tauri/src/main.rs`, `apps/woodshed/src-tauri/src/smoke.rs`, `apps/woodshed/src/lib/app/smoke.test.ts` | neu geprüft |
| #13/AK6 | Windows-Pfade (Laufwerk, Backslash, UNC, Umlaute) in Bibliothek und Import sind getestet,… |  |  |  | ohne Test |
| #13/AK7 | Ein Oberflächentest mit Pseudo-Sprache (verlängerte, markierte Texte) prüft, dass nichts… | `app/integration_test/pseudo.dart`, `app/integration_test/pseudo_locale_test.dart`, `app/integration_test/pseudo_localizations.dart` +2 | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/pseudo.spec.ts`, `packages/i18n/src/pseudo.test.ts` | neu geprüft |
| #13/AK8 | Nächtliche Jobs laufen nur nach einem neuen Commit, von Hand mit nightly=true alle zusamm… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #13/AK9 | Die Zusammenfassung des Laufs zeigt Abdeckung, coverage-diff und die Übersichtsseite als… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #13/AK10 | Der Verbrauch an macOS-Minuten pro Monat ist geschätzt und in docs/TESTS.md festgehalten… |  |  |  | ohne Test |
| #14/AK1 | Steuerbefehle (Play, Pause, Seek, Tempo, Loop, Lautstärke) erreichen den Audio-Thread übe… | `core/tests/engine_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #14/AK2 | wp_load meldet Fehler mit Code und Text (Datei fehlt, Format unbekannt, Gerät nicht verfü… | `core/tests/player_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #14/AK3 | Laden blockiert die Oberfläche nicht (Dekodieren im Hintergrund, Fortschritt bzw. Abschlu… | `core/tests/player_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #14/AK4 | Verhalten bei Gerätewechsel (z. B. Kopfhörer ab) ist festgelegt und getestet: Wiedergabe… | `core/tests/device_tests.cpp`, `core/tests/player_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #14/AK5 | Tests für Laden (WAV/FLAC/MP3 aus erzeugtem Testaudio), Dateiende, Seek, Loop-Grenzen und… | `core/tests/player_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #14/AK6 | Builds für macOS und iOS; CMake-Konfiguration für Windows, Linux und Android vorhanden (B… |  |  |  | ohne Test |
| #15/AK1 | Ein PlayerService hält den Zustand (Titel, Position, Dauer, spielt/pausiert, Tempo, Loop,… | `app/test/player_service_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/player-service.test.ts` | neu geprüft |
| #15/AK2 | Die Position wird etwa 30-mal pro Sekunde aktualisiert, nur solange etwas läuft. | `app/test/player_service_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/player-service.test.ts` | neu geprüft |
| #15/AK3 | Die FFI-Bindungen decken die ganze C-API ab; Fehlercodes werden zu verständlichen deutsch… | `app/test/ffi_coverage_test.dart`, `app/test/player_service_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/player-service.test.ts` | neu geprüft |
| #15/AK4 | Der PlayerService lässt sich in Dart-Tests ohne Audiogerät prüfen (austauschbare Kern-Sch… |  |  |  | ohne Test |
| #16/AK1 | Track, Folder und PlaybackSettings (Tempo, Loop, an/aus) pro Datei wie in der Swift-App. | `app/test/library_rules_test.dart`, `app/test/library_test.dart` | storage (M6) | `packages/storage/src/library-rules.test.ts`, `packages/storage/src/library.test.ts` | neu geprüft |
| #16/AK2 | library.json im gleichen Format {folders, tracks}; das alte Format [Track] wird gelesen. | `app/test/library_test.dart` | storage (M6) | `packages/storage/src/library.test.ts` | neu geprüft |
| #16/AK3 | Die bestehende Bibliothek der Swift-App lässt sich einmalig übernehmen (Dateien und Einst… |  |  |  | ohne Test |
| #16/AK4 | Import kopiert Dateien in den App-Ordner und liest Titel, Künstler, Album und Cover. | `app/test/library_rules_test.dart`, `app/test/library_test.dart`, `app/test/metadata_test.dart` +1 | audio-core (M2) |  | offen |
| #16/AK5 | Sortierung alphabetisch, nach Hinzufügedatum und eigene Reihenfolge; Ordner anlegen, umbe… | `app/test/library_rules_test.dart`, `app/test/library_test.dart`, `app/test/support_rules_test.dart` | storage (M6) | `packages/storage/src/library-rules.test.ts`, `packages/storage/src/library.test.ts` | neu geprüft |
| #16/AK6 | Unit-Tests für Lesen/Schreiben, altes Format, fehlende Dateien, Sortierung und Ordner; Go… | `app/test/library_rules_test.dart` | storage (M6) | `packages/storage/src/library-rules.test.ts` | neu geprüft |
| #17/AK1 | Liste mit Ordnern, Drag & Drop zum Sortieren und zum Verschieben in Ordner, Kontextmenüs. | `app/test/home_page_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #17/AK2 | Player: Cover, Titel, Play/Pause, ±15 s, Fortschrittsbalken, Lautstärke. | `app/test/home_page_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #17/AK3 | Tempo: Schalter, Regler in 0,05er-Schritten, Schnellwahl 0,5/0,7/0,8/0,9/1,0/1,1. | `app/test/home_page_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #17/AK4 | Loop: Schalter, mm:ss-Felder, «Aktuelle Position», ziehbare Marker. | `app/test/home_page_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #17/AK5 | Tastatur auf dem Desktop: Leertaste, S, E, ←/→; Dateien in die Liste ziehen. | `app/test/home_page_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/shortcuts.spec.ts`, `apps/woodshed/src/lib/app/file-drop.test.ts`, `apps/woodshed/src/lib/ui/drop-hit.test.ts` | neu geprüft |
| #17/AK6 | Layout: Desktop und iPad zweispaltig, iPhone und Android-Phone einspaltig mit Navigation. | `app/test/home_page_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #17/AK7 | Rauchtest der Oberfläche mit integration_test (Start, Datei laden, Play/Pause). | `app/integration_test/app_smoke_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/smoke.spec.ts` | neu geprüft |
| #18/AK1 | iOS: Wiedergabe im Hintergrund, Audio-Session, Sperrbildschirm und Kopfhörertasten. |  |  |  | entfällt (E3) |
| #18/AK2 | Android: Foreground-Service für Hintergrundwiedergabe, Medien-Benachrichtigung. |  |  |  | ohne Test |
| #18/AK3 | Desktop: Menüs, Fenstergrösse wird gemerkt, Mediatasten. |  |  |  | ohne Test |
| #18/AK4 | «Öffnen mit» bzw. Teilen auf iOS und Android importiert Dateien in die Bibliothek. |  |  |  | ohne Test |
| #19/AK1 | Akzentfarbe wie in der alten App (sRGB 0 / 0,478 / 0,870, das Systemblau) für Schalter, R… |  |  |  | ohne Test |
| #19/AK2 | Hintergrund des Player-Bereichs: Verlauf der Akzentfarbe von oben links (Deckkraft 30 %)… |  |  |  | ohne Test |
| #19/AK3 | Inhalte stehen in Karten mit 18 pt Innenabstand und 18 pt Eckradius auf halbtransparentem… |  |  |  | ohne Test |
| #19/AK4 | Reihenfolge der Karten im Reiter «Player»: Titel mit Wiedergabe, Geschwindigkeit, Loop, d… | `app/test/player_view_test.dart` | apps/woodshed (UI) (M8) | Bildvergleich `apps/woodshed/e2e/compare.mjs` (Reihenfolge der Karten wie Flutter, 03.12.2026) | von Hand geprüft |
| #19/AK5 | Titelkarte: Lautstärke oben rechts als dunkle Kapsel (Regler weiss, Lautsprechersymbol je… | `app/test/player_view_test.dart` | apps/woodshed (UI) (M8) | Bildvergleich `apps/woodshed/e2e/compare.mjs` (03.12.2026) | von Hand geprüft |
| #19/AK6 | Wiedergabeleiste als dunkle, abgerundete Leiste (Eckradius 24 pt, Schwarz 60 %) mit weiss… | `app/test/player_view_input_test.dart`, `app/test/player_view_test.dart` | apps/woodshed (UI) (M8) | Bildvergleich `apps/woodshed/e2e/compare.mjs` (03.12.2026) | von Hand geprüft |
| #19/AK7 | Ist der Loop an, ist sein Bereich im Fortschrittsbalken orange hervorgehoben, mit orangen… | `app/test/player_view_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #19/AK8 | Geschwindigkeit: Karte mit Schalter und Überschrift «Geschwindigkeit» mit Tachosymbol, Re… | `app/test/player_view_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #19/AK9 | Loop: Karte mit Schalter und Überschrift «Loop» mit Wiederholsymbol, Zeilen «Anfang» und… | `app/test/player_view_input_test.dart`, `app/test/player_view_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #19/AK10 | Ohne geladenen Titel zeigt der Player-Reiter einen Hinweis mit Notensymbol «Kein Titel au… | `app/test/player_view_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #19/AK11 | Hinweistexte unter den Karten in kleiner, grauer Schrift wie in der alten App, Zahlen mit… |  |  |  | ohne Test |
| #19/AK12 | Hell- und Dunkelmodus folgen dem System; Texte und Karten bleiben in beiden lesbar. | `app/test/player_view_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` (#31), Bildvergleich hell/dunkel (03.12.2026) | neu geprüft |
| #19/AK13 | Der Metronom-Reiter verwendet dieselben Karten, Farben und den Hintergrund. |  |  |  | ohne Test |
| #19/AK14 | Die Bezeichnung «Prototyp» verschwindet aus dem Fenstertitel. |  |  |  | ohne Test |
| #19/AK15 | Bestehende Tests bleiben grün; ein Widget-Test prüft Kartenreihenfolge, Abblenden bei aus… |  |  |  | ohne Test |
| #20/AK1 | Issue-Titel sind kurz und ohne Präfix, z. B. «Ziehbare Loop-Marker»; die Art steht im Lab… |  |  |  | ohne Test |
| #20/AK2 | Commits: Titel im Imperativ oder als Substantiv mit Verweis auf das Issue, z. B. Ziehbare… |  |  |  | ohne Test |
| #20/AK3 | Tests, die ein Abnahmekriterium belegen, heissen #22/AK2 statt FEA-22/AK2; bestehende Tes… |  |  |  | ohne Test |
| #20/AK4 | CLAUDE.md, die Issue-Vorlagen, der Skill issue, der Hook nach dem Commit und der test-age… |  |  |  | ohne Test |
| #20/AK5 | tools/issue-id.sh ist entfernt, ebenso seine Freigabe in .claude/settings.json. |  |  |  | ohne Test |
| #20/AK6 | Bestehende Issues (offen und geschlossen) haben kein Präfix mehr im Titel. Alte Commits b… |  |  |  | ohne Test |
| #21/AK1 | Auf macOS gibt es keinen Menüpunkt und keinen Knopf «Swift-Bibliothek übernehmen» (oder ä… |  |  |  | ohne Test |
| #21/AK2 | Der Code dafür ist entfernt (Dart: importLegacyLibrary, importSwiftLibrary, pickLegacyLib… |  |  |  | ohne Test |
| #21/AK3 | README und Hilfe erwähnen die Übernahme nicht mehr. |  |  |  | ohne Test |
| #21/AK4 | Bestehende library.json der Flutter-App wird weiterhin unverändert gelesen. | `app/test/library_test.dart` | storage (M6) | `packages/storage/src/library.test.ts` | neu geprüft |
| #21/AK5 | App baut auf macOS und iOS, flutter analyze ohne Befund, alle Tests grün. |  |  |  | ohne Test |
| #22/AK1 | Eine oder mehrere Audiodateien aus dem Finder auf das Fenster ziehen fügt sie der Bibliot… |  |  |  | ohne Test |
| #22/AK2 | Nicht unterstützte Dateien werden übergangen, ohne Absturz. |  |  |  | ohne Test |
| #22/AK3 | Ein Test deckt die Übergabe der Pfade vom nativen Teil an den Import ab (Regressionstest). | `app/test/app_controller_test.dart` | apps/woodshed (Integration) (M9) | `packages/platform/src/tauri/tauri.test.ts`, `apps/woodshed/src-tauri/src/platform.rs` | neu geprüft |
| #23/AK1 | Neben dem Ein/Aus-Schalter der Auto-Steigerung gibt es einen Umschalter «Takte» / «Zeit».… | `app/test/metronome_test.dart`, `core/tests/metronome_tests.cpp` | audio-core (M2) |  | offen |
| #23/AK2 | «Takte» verhält sich genau wie bisher (bestehende Tests bleiben grün). | `app/test/metronome_test.dart`, `core/tests/metronome_tests.cpp` | audio-core (M2) |  | offen |
| #23/AK3 | Bei «Zeit» zeigt die Leiste nur Start, Ziel und Dauer. | `app/test/metronome_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #23/AK4 | Die Dauer ist in ganzen Minuten von 1 bis 60 einstellbar, Standard 4. | `app/test/metronome_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/metronome.test.ts` | neu geprüft |
| #23/AK5 | Das Tempo ändert sich in Schritten von 1 BPM, gleichmässig über die Dauer verteilt: bei S… | `core/tests/metronome_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #23/AK6 | Das Tempo wechselt nur am Taktanfang. Jede Stufe weicht höchstens einen Takt von ihrem Id… | `core/tests/metronome_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #23/AK7 | Nach Ablauf der Dauer springt das Tempo auf Start zurück, und die Steigerung läuft erneut. | `core/tests/metronome_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #23/AK8 | Absteigend geht ebenfalls: Start 120, Ziel 100 senkt das Tempo in 1-BPM-Schritten. | `core/tests/metronome_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #23/AK9 | Sonderfall Start = Ziel: Das Tempo bleibt konstant, kein Fehler. | `core/tests/metronome_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #23/AK10 | Modus und Dauer bleiben nach einem Neustart erhalten wie die übrigen Metronom-Einstellung… | `app/test/metronome_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/metronome.test.ts` | neu geprüft |
| #24/AK1 | Für importierte und aufgenommene Stücke gibt es eine Bearbeiten-Aktion (z. B. Kontextmenü… | `app/test/track_edit_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #24/AK2 | Nach Bestätigen zeigen Bibliothek und Player den neuen Titel/Artist; Abbrechen ändert nic… | `app/test/track_edit_test.dart` | storage (M6) | `packages/storage/src/library-files.test.ts` | neu geprüft |
| #24/AK3 | Die Änderung steht in library.json und bleibt nach Neustart erhalten | `app/test/track_edit_test.dart` | storage (M6) | `packages/storage/src/library-files.test.ts` | neu geprüft |
| #24/AK4 | Die Audiodatei und ihre eingebetteten Tags werden nicht verändert | `app/test/track_edit_test.dart` | storage (M6) | `packages/storage/src/library-files.test.ts` | neu geprüft |
| #24/AK5 | Leerer Titel ist nicht erlaubt (Bestätigen gesperrt oder Dateiname als Rückfall); Artist… | `app/test/track_edit_test.dart` | storage (M6) | `packages/storage/src/library-files.test.ts` | neu geprüft |
| #24/AK6 | Die Sortierung der Bibliothek nach Titel/Artist berücksichtigt die neuen Werte | `app/test/track_edit_test.dart` | storage (M6) | `packages/storage/src/library-files.test.ts` | neu geprüft |
| #24/AK7 | Unit-Test für Ändern, Speichern und Neuladen (ohne echte Bibliothek) |  |  |  | ohne Test |
| #25/AK1 | flutter build apk --debug baut ohne Fehler; der C++-Kern (wp_core) ist als FFI-Plugin für… |  |  |  | entfällt (verworfen) |
| #25/AK2 | Wiedergabe läuft weiter, wenn die App in den Hintergrund geht oder der Bildschirm gesperr… |  |  |  | entfällt (verworfen) |
| #25/AK3 | Eine Medien-Benachrichtigung zeigt den aktuellen Titel und schaltet Wiedergabe/Pause; Kop… |  |  |  | entfällt (verworfen) |
| #25/AK4 | «Teilen» bzw. «Öffnen mit» einer Audiodatei aus einer anderen App übernimmt sie in die Bi… |  |  |  | entfällt (verworfen) |
| #26/AK1 | Es gibt eine Vergleichsseite mit 9 Mockups: jede Richtung (A, B, C) in den drei Grössen D… |  |  |  | ohne Test |
| #26/AK2 | Jedes Mockup zeigt den Übe-Bildschirm mit Loop-Bereich (Start/Ende), Tempo (z. B. 0,75×),… |  |  |  | ohne Test |
| #26/AK3 | Jedes Mockup zeigt die Tempo-Steigerung als sichtbare Stufen (z. B. 60 % → 100 %) mit der… |  |  |  | ohne Test |
| #26/AK4 | Desktop und Tablet zeigen die Bibliothek (Seitenleiste bzw. einblendbar); Phone zeigt, wi… |  |  |  | ohne Test |
| #26/AK5 | Mindestens eine Desktop-Ansicht zeigt die Fensterleiste mit macOS-Knöpfen (links) und ein… |  |  |  | ohne Test |
| #26/AK6 | Der Aufnahme-Knopf erscheint in den Desktop-Mockups und fehlt in den Phone-/Tablet-Mockup… |  |  |  | ohne Test |
| #26/AK7 | Jede Richtung hat Hell- und Dunkelmodus (Umschalter auf der Seite genügt) |  |  |  | ohne Test |
| #26/AK8 | Zu jeder Richtung stehen Farbpalette, Schrift, Stärken und Risiken auf der Seite |  |  |  | ohne Test |
| #26/AK9 | Die Plattformregeln (Cmd/Ctrl, Fensterknöpfe, Zurück-Geste, Haptik, Aufnahme je Plattform… |  |  |  | ohne Test |
| #26/AK10 | Keine privaten Daten: Songtitel und Künstler sind erfunden |  |  |  | ohne Test |
| #27/AK1 | Die Lizenzregel in CLAUDE.md erlaubt Schriften zusätzlich unter SIL OFL 1.1; Code bleibt… |  |  |  | ohne Test |
| #27/AK2 | Zu Inter und JetBrains Mono liegen im Repo der OFL-Lizenztext und der Copyright-Hinweis,… |  |  |  | ohne Test |
| #27/AK3 | Die Schriften werden unverändert eingebunden (kein Subsetting, keine Umbenennung), sonst… |  |  |  | ohne Test |
| #27/AK4 | In der Lizenzseite der App (showLicensePage) erscheinen beide Schriften mit vollem Lizenz… | `app/test/font_licenses_test.dart` | Release und Doku (M11) |  | offen |
| #27/AK5 | README.md nennt die Schriften und ihre Lizenz im Abschnitt «Lizenz». |  |  |  | ohne Test |
| #27/AK6 | Die App baut weiterhin auf macOS und iOS. |  |  |  | ohne Test |
| #28/AK1 | Die C-API (wp_core.h) liefert für einen Zeitbereich [Start, Ende] und eine Anzahl N genau… | `core/tests/player_tests.cpp`, `core/tests/waveform_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #28/AK2 | Ein erzeugter Sinus mit Amplitude 0,5 ergibt in jedem Abschnitt Maximum ≈ 0,5 und Minimum… | `core/tests/waveform_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #28/AK3 | Stille ergibt in allen Abschnitten 0 | `core/tests/waveform_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #28/AK4 | Ein Bereich ausserhalb des Titels oder mit Start ≥ Ende liefert einen Fehlercode und kein… | `core/tests/waveform_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #28/AK5 | Die Übersicht (z. B. 1000 Werte) für einen 5-Minuten-Titel ist auf dem Mac in unter 200 m… | `core/tests/waveform_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #28/AK6 | Die Dart-Anbindung (wp_core) stellt die Funktion bereit und hat einen Test | `app/test/wp_waveform_ffi_test.dart` | tauri-audio (M4) | `packages/tauri-audio/tests/waveform.rs` | neu geprüft |
| #28/AK7 | Baut und testet auf macOS und iOS |  |  |  | ohne Test |
| #29/AK1 | Einstellbar sind Startstufe, Zielstufe, Schrittweite (in %) und Durchgänge pro Stufe; Sta… | `app/test/loop_ramp_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/lib/domain/loop-ramp.test.ts` | neu geprüft |
| #29/AK2 | Ein Durchgang zählt, wenn die Wiedergabe das Loop-Ende erreicht und zum Loop-Start spring… | `core/tests/engine_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #29/AK3 | Nach der eingestellten Zahl Durchgänge steigt die Geschwindigkeit um eine Stufe, der Zähl… | `app/test/loop_ramp_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/lib/domain/loop-ramp.test.ts` | neu geprüft |
| #29/AK4 | Bei Erreichen der Zielstufe bleibt die Geschwindigkeit dort, der Zähler läuft weiter | `app/test/loop_ramp_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/lib/domain/loop-ramp.test.ts` | neu geprüft |
| #29/AK5 | Ändern der Loop-Grenzen oder der Geschwindigkeit von Hand setzt den Zähler auf 0 zurück,… | `app/test/loop_ramp_test.dart`, `app/test/player_service_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/loop-ramp.test.ts`, `apps/woodshed/src/lib/domain/player-service.test.ts` | neu geprüft |
| #29/AK6 | Ausgeschaltet verhält sich die Wiedergabe wie bisher |  |  |  | ohne Test |
| #29/AK7 | Einstellungen werden pro Titel gespeichert und beim nächsten Öffnen wiederhergestellt (li… | `app/test/library_test.dart`, `app/test/loop_ramp_test.dart` | storage (M6) | `apps/woodshed/src/lib/domain/loop-ramp.test.ts`, `packages/storage/src/library.test.ts` | neu geprüft |
| #29/AK8 | Stufe und Durchgänge (z. B. «75 % · 7 von 10») sind in der Oberfläche sichtbar | `app/test/loop_ramp_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts`, `apps/woodshed/src/lib/domain/loop-ramp.test.ts`, `apps/woodshed/src/lib/domain/player-service.test.ts` | neu geprüft |
| #29/AK9 | Unit-Tests für Zählen, Stufenwechsel, Zielstufe und Zurücksetzen |  |  |  | ohne Test |
| #30/AK1 | Farben, Schriftgrössen und Abstände sind an einer Stelle definiert (Theme), keine Farbwer… | `app/test/studio_design_test.dart` | apps/woodshed (UI) (M8) | `packages/ui-kit/src/tokens.test.ts` | neu geprüft |
| #30/AK2 | Dunkel: Hintergrund #121214, Karten #1C1C1F, Rahmen #2C2C30, Loop/Playhead Bernstein #FF9… | `app/test/studio_design_test.dart` | apps/woodshed (UI) (M8) | `packages/ui-kit/src/tokens.test.ts` | neu geprüft |
| #30/AK3 | Inter und JetBrains Mono werden mitgeliefert (SIL OFL 1.1, Lizenztexte im Repo); Zeiten,… | `app/test/studio_design_test.dart` | apps/woodshed (UI) (M8) | Schriften aus `app/assets/fonts/` in `apps/woodshed/src/app.css`, Lizenztexte im Repo (03.12.2026) | von Hand geprüft |
| #30/AK4 | Nach Fensterbreite: Desktop (> 1000 px) mit fester Bibliothek links und drei Modulen nebe… | `app/test/player_view_test.dart`, `app/test/studio_design_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #30/AK5 | Eine Breitenänderung des Fensters über eine Grenze wechselt das Layout ohne Verlust von W… | `app/test/studio_design_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #30/AK6 | Loop-Bereich mit ziehbaren Markern S und E (wie #22) und Anzeige «Start → Ende» in mm:ss.d | `app/test/studio_design_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #30/AK7 | Tempo-Anzeige ist das grösste Zahlenelement; Schnellwahl 0,5 / 0,75 / 0,8 / 1,0 | `app/test/studio_design_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #30/AK8 | Touch-Ziele auf Tablet und Phone mindestens 44 × 44 pt (iOS) bzw. 48 × 48 dp (Android) | `app/test/studio_design_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts`, `apps/woodshed/src/lib/ui/ui-texts.test.ts` | neu geprüft |
| #30/AK9 | Kürzel-Badges nur, wenn eine Tastatur da ist; ⌘ auf macOS, Ctrl auf Windows und Linux | `app/test/studio_design_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #30/AK10 | Aufnahme-Knopf nur auf macOS, Windows und Linux; auf iPhone/iPad und Android nicht sichtb… | `app/test/studio_design_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/lib/ui/recording-texts.test.ts` | neu geprüft |
| #30/AK11 | Wellenform mit Übersicht und Ausschnitt, sobald es die Wellenform-Daten gibt (eigenes Iss… | `app/test/studio_design_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #30/AK12 | Stufenleiter und Durchgangszähler, sobald es die Tempo-Steigerung gibt (eigenes Issue) | `app/test/studio_design_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #30/AK13 | Bestehende Oberflächentests laufen weiter; neuer Rauchtest je Grösse (Desktop, Tablet, Ph… | `app/integration_test/app_smoke_test.dart`, `app/test/studio_design_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts`, `apps/woodshed/e2e/smoke.spec.ts` | neu geprüft |
| #30/AK14 | README (Funktionstabelle, Screenshots ohne private Daten) nachgeführt |  |  |  | ohne Test |
| #30/AK15 | Baut auf macOS und iOS |  |  |  | ohne Test |
| #31/AK1 | In der Oberfläche gibt es eine Auswahl mit drei Werten: System, Hell, Dunkel. | `app/test/appearance_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #31/AK2 | «Hell» zeigt die App hell, «Dunkel» dunkel, unabhängig von der Systemeinstellung; der Wec… | `app/test/appearance_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #31/AK3 | «System» folgt der Systemeinstellung, auch wenn sie bei laufender App wechselt. | `app/test/appearance_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #31/AK4 | Die Auswahl bleibt nach einem Neustart erhalten. | `app/test/appearance_test.dart` | apps/woodshed (UI) (M8) | `packages/storage/src/library-files.test.ts` (#149), `packages/storage/src/data-model.test.ts` | neu geprüft |
| #31/AK5 | Ohne gespeicherte Auswahl (Erststart) und bei unlesbarem oder unbekanntem gespeichertem W… | `app/test/appearance_test.dart` | apps/woodshed (UI) (M8) | `packages/storage/src/library-files.test.ts` (#149/AK2) | neu geprüft |
| #31/AK6 | Die Speicherung berührt in Tests nie die echten Einstellungen oder die Bibliothek. | `app/test/appearance_test.dart` | apps/woodshed (UI) (M8) | `packages/storage/src/library-files.test.ts` (nur Speicher im Arbeitsspeicher) | neu geprüft |
| #31/AK7 | Unit-Test für Speichern, Laden und Standardwert der Auswahl. | `app/test/appearance_test.dart` | apps/woodshed (UI) (M8) | `packages/storage/src/library-files.test.ts` (#149/AK1–AK4) | neu geprüft |
| #31/AK8 | README (Funktionstabelle) ist nachgeführt. |  |  |  | ohne Test |
| #32/AK1 | Audio spielt bei gesperrtem Bildschirm weiter (iPhone und Android). |  |  |  | ohne Test |
| #32/AK2 | Audio spielt bei aktivem Stummschalter des iPhones. |  |  |  | ohne Test |
| #32/AK3 | Tempo 0,5x und 0,25x klingen ohne Knackser, ein Loop ist lückenlos, die Metronom-Abweichu… | `core/web/w0_test.mjs` | audio-web (M3) |  | bleibt (Kern) |
| #32/AK4 | 500 MB im Origin Private File System sind nach 7 Tagen in der installierten PWA noch vorh… |  |  |  | ohne Test |
| #32/AK5 | SharedArrayBuffer ist auf iOS Safari und Android Chrome auf der Testseite (GitHub Pages)… |  |  |  | ohne Test |
| #32/AK6 | Das Ergebnis je Punkt steht in docs/PLAN-WEB-UND-SYNC.md mit Go/No-Go. |  |  |  | ohne Test |
| #33/AK1 | Ein Emscripten-Ziel in core/ baut ohne Fehler. |  |  |  | ohne Test |
| #33/AK2 | Die ctest-Fälle (Tempo, Loop-Grenzen, Seek) laufen gegen das WASM-Ziel und liefern diesel… | `core/web/wp_core_web_test.mjs` | audio-web (M3) | `packages/audio-web/wasm/wp_core_web_test.mjs` | bleibt (Kern) |
| #33/AK3 | MP3, WAV und FLAC werden dekodiert. | `core/tests/player_tests.cpp`, `core/web/wp_core_web_test.mjs` | audio-core (M2) | `packages/audio-web/wasm/wp_core_web_test.mjs` | bleibt (Kern) |
| #33/AK4 | AAC/M4A wird über die Browser-Dekodierung zu PCM gewandelt und abgespielt. | `core/tests/player_tests.cpp`, `core/web/wp_core_web_test.mjs` | audio-core (M2) | `packages/audio-web/wasm/wp_core_web_test.mjs` | bleibt (Kern) |
| #33/AK5 | Der native Build und seine Tests bleiben unverändert grün. |  |  |  | ohne Test |
| #34/AK1 | AudioCore hat zwei Implementierungen (FFI und Web) per bedingtem Import. | `app/test/web_binding_test.dart` | apps/woodshed (Integration) (M9) | `packages/tauri-audio/js/tauri-audio-core.test.ts`, `packages/audio-web/src/web-audio-core.test.ts` | neu geprüft |
| #34/AK2 | flutter build web baut ohne Fehler. |  |  |  | ohne Test |
| #34/AK3 | Wiedergabe, Tempo, Loop, Seek, Metronom, Wellenform und Pegel funktionieren im Browser. | `app/test/web_binding_test.dart` | apps/woodshed (Integration) (M9) | `packages/audio-web/src/web-audio-core.test.ts`, `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #34/AK4 | Die Desktop-Builds und ihre Tests bleiben unverändert grün. |  |  |  | ohne Test |
| #35/AK1 | FileStore gibt es für Dateisystem (Desktop) und OPFS (Web). | `app/test/file_store_test.dart` | platform (M5) | `packages/platform/src/testing/file-store-suite.ts` (OPFS, Tauri, Speicher), `apps/woodshed/src-tauri/src/files.rs` | neu geprüft |
| #35/AK2 | Ein Titel wird über den SHA-256 seines Inhalts identifiziert; dieselbe Datei wird nur ein… | `app/test/file_store_test.dart` | storage (M6) | `packages/storage/src/library-files.test.ts` | neu geprüft |
| #35/AK3 | Im Web fügt die Dateiauswahl Titel zur Bibliothek hinzu. | `app/test/file_store_test.dart` | storage (M6) | `packages/storage/src/library-files.test.ts` | neu geprüft |
| #35/AK4 | Auf dem Desktop bleibt der Pfad als gerätelokale Zusatzinfo; bestehende Bibliotheken öffn… | `app/test/file_store_test.dart` | storage (M6) | `packages/storage/src/library-files.test.ts` | neu geprüft |
| #35/AK5 | navigator.storage.persist() wird angefragt, der Speicherverbrauch wird angezeigt. | `app/test/file_store_test.dart` | apps/woodshed (UI) (M8) | `packages/platform/src/browser/opfs-file-store.test.ts` | neu geprüft |
| #36/AK1 | Jedes geteilte Feld trägt einen Stempel aus Zeit, Zähler und Gerät-ID; je Feld gewinnt de… | `app/test/data_model_test.dart`, `app/test/library_rules_test.dart`, `app/test/stamps_test.dart` +1 | storage (M6) | `packages/storage/src/data-model.test.ts`, `packages/storage/src/library-rules.test.ts`, `packages/storage/src/stamps.test.ts`, `packages/storage/src/track.test.ts` | neu geprüft |
| #36/AK2 | Gelöschte Titel und Ordner bleiben 90 Tage als Grabstein; eine jüngere Änderung belebt si… | `app/test/data_model_test.dart`, `app/test/stamps_test.dart` | storage (M6) | `packages/storage/src/data-model.test.ts`, `packages/storage/src/stamps.test.ts` | neu geprüft |
| #36/AK3 | Ein bestehendes library.json wird verlustfrei ins neue Format überführt, mit Sicherungsko… | `app/test/data_model_test.dart`, `app/test/file_store_test.dart`, `app/test/migration_rules_test.dart` +1 | storage (M6) | `packages/storage/src/data-model.test.ts`, `packages/storage/src/migration.test.ts`, `packages/storage/src/track.test.ts` | neu geprüft |
| #36/AK4 | Das Format hat eine Versionsnummer; eine neuere Version wird von einer älteren App nicht… | `app/test/data_model_test.dart` | storage (M6) | `packages/storage/src/data-model.test.ts`, `packages/storage/src/trim.test.ts` | neu geprüft |
| #36/AK5 | Geteilte und gerätelokale Einstellungen sind getrennt. | `app/test/appearance_test.dart`, `app/test/data_model_test.dart`, `app/test/support_rules_test.dart` | storage (M6) | `packages/storage/src/data-model.test.ts` | neu geprüft |
| #37/AK1 | Zusammenführen ist unabhängig von der Eingabereihenfolge und idempotent (auch mit zufälli… | `app/test/sync_test.dart` | sync (M10) | `packages/sync/src/sync-engine.test.ts` | neu geprüft |
| #37/AK2 | Ohne Konto gibt es keine Netzanfrage (NoSync). | `app/test/sync_app_test.dart`, `app/test/sync_test.dart`, `app/test/test_quality_workflow_test.dart` | sync (M10) | `packages/sync/src/cloud-account.test.ts` | neu geprüft |
| #37/AK3 | Offline-Änderungen werden in eine Warteschlange gelegt und nach einem Abbruch wiederholt. | `app/test/sync_rules_test.dart`, `app/test/sync_test.dart` | sync (M10) | `packages/sync/src/sync-engine.test.ts`, `packages/sync/src/sync-mutation-cases.test.ts`, `packages/sync/src/sync-rules.test.ts` | neu geprüft |
| #37/AK4 | Loops werden elementweise zusammengeführt, nicht als Ganzes. | `app/test/sync_test.dart`, `app/test/track_rules_test.dart` | storage (M6) | `packages/storage/src/track.test.ts` | neu geprüft |
| #37/AK5 | Der Schalter «nicht hochladen» pro Titel und «synchronisieren» pro Ordner wirken; Metadat… | `app/test/app_controller_rules_test.dart`, `app/test/library_rules_test.dart`, `app/test/sync_app_test.dart` +2 | storage (M6) | `packages/storage/src/library-rules.test.ts` | neu geprüft |
| #37/AK6 | Vor jedem Schreiben von state.json bleiben die letzten 5 Stände unter backup/ erhalten. | `app/test/sync_test.dart` | sync (M10) | `packages/sync/src/sync-engine.test.ts` | neu geprüft |
| #37/AK7 | Die Tests laufen gegen einen InMemoryProvider. | `app/test/support_rules_test.dart`, `app/test/sync_test.dart` | sync (M10) | `packages/sync/src/sync-engine.test.ts`, `packages/sync/src/sync-mutation-cases.test.ts` | neu geprüft |
| #38/AK1 | Je Anbieter: Anmeldung per OAuth mit PKCE (Desktop im Systembrowser, Web per Weiterleitun… |  |  |  | entfällt (verworfen) |
| #38/AK2 | Die Zugriffsrechte sind auf den App-Ordner beschränkt (Google drive.appdata, Dropbox App-… |  |  |  | entfällt (verworfen) |
| #38/AK3 | Grosse Dateien werden in Blöcken übertragen und nach einem Abbruch fortgesetzt. |  |  |  | entfällt (verworfen) |
| #38/AK4 | Ein abgelaufenes Token wird erneuert oder die Neuanmeldung angeboten. |  |  |  | entfällt (verworfen) |
| #38/AK5 | Tokens liegen auf dem Desktop im Schlüsselbund bzw. Credential Store, im Web in IndexedDB. |  |  |  | entfällt (verworfen) |
| #38/AK6 | Die Tests laufen mit aufgezeichneten Antworten, nie gegen echte Konten. |  |  |  | entfällt (verworfen) |
| #39/AK1 | Manifest, Icons und Service Worker sind vorhanden; die App startet offline. | `app/test/pwa_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/sw/shell.test.ts` | neu geprüft |
| #39/AK2 | Sperrbildschirm und Kopfhörertasten steuern Wiedergabe und Pause über die Media Session. | `app/test/pwa_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/lib/app/media-session-link.test.ts` | neu geprüft |
| #39/AK3 | Die Cache-Obergrenze (Standard 2 GB) ist einstellbar, die ältesten Titel werden zuerst en… | `app/test/app_controller_test.dart`, `app/test/pwa_test.dart` | sync (M10) | `apps/woodshed/src/lib/app/app-controller.test.ts`, `packages/storage/src/library-device.test.ts`, `packages/storage/src/library-mutation-cases.test.ts` +1 | neu geprüft |
| #39/AK4 | Titel nur in der Cloud sind als solche erkennbar und werden bei Bedarf geladen. | `app/test/app_controller_test.dart`, `app/test/pwa_test.dart` | sync (M10) | `apps/woodshed/src/lib/app/app-controller-rules.test.ts`, `packages/storage/src/library-device.test.ts`, `packages/storage/src/library-mutation-cases.test.ts` | neu geprüft |
| #39/AK5 | Der Aufnahme-Knopf ist nie sichtbar. | `app/test/pwa_test.dart` | apps/woodshed (UI) (M8) | `packages/platform/src/browser/media-session.test.ts` | neu geprüft |
| #39/AK6 | iOS zeigt einen Hinweis «Zum Home-Bildschirm». | `app/test/pwa_test.dart` | apps/woodshed (UI) (M8) | `packages/platform/src/install-hint.test.ts` | neu geprüft |
| #40/AK1 | Anbieter wählen, anmelden und abmelden. |  |  |  | entfällt (verworfen) |
| #40/AK2 | Beim ersten Anmelden gibt es auf dem Desktop eine Ordnerauswahl mit Grösse und freiem Kon… |  |  |  | entfällt (verworfen) |
| #40/AK3 | Anzeige von Status, letztem Abgleich und Fehlern; Knopf «Jetzt abgleichen». |  |  |  | entfällt (verworfen) |
| #40/AK4 | Ein Sicherungsstand lässt sich wiederherstellen. |  |  |  | entfällt (verworfen) |
| #40/AK5 | Abmelden entfernt die Tokens, lässt alle lokalen Daten stehen und beendet jeden Netzverke… |  |  |  | entfällt (verworfen) |
| #41/AK1 | Eine GitHub-Action baut die Web-App, führt die Tests aus und veröffentlicht bei einem Tag… | `app/test/web_hosting_test.dart` | apps/woodshed (UI) (M8) | Workflow der Web-App folgt in M12 | offen |
| #41/AK2 | Die Header COOP/COEP sind wirksam (SharedArrayBuffer verfügbar). | `app/test/web_hosting_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/isolation.spec.ts`, `apps/woodshed/src/boot/isolation.test.ts`, `apps/woodshed/src/sw/shell.test.ts` | neu geprüft |
| #41/AK3 | README.md (Funktionstabelle, Datenschutz) enthält Plattformen, Cloud und Hosting. | `app/test/web_hosting_test.dart` | apps/woodshed (UI) (M8) | Doku, wird in M12 nachgeführt | offen |
| #41/AK4 | UMBAUPLAN-FLUTTER.md ist angepasst (Zieltabelle, Phase 6, Android). | `app/test/web_hosting_test.dart` | apps/woodshed (UI) (M8) | Doku, wird in M12 nachgeführt | offen |
| #41/AK5 | CLAUDE.md enthält die Ausnahme zur Regel «Kein Netzwerk». | `app/test/web_hosting_test.dart` | apps/woodshed (UI) (M8) | CLAUDE.md enthält die Ausnahme weiterhin (03.12.2026) | von Hand geprüft |
| #41/AK6 | Das Repo ist vor der Veröffentlichung auf private Daten geprüft. |  |  |  | ohne Test |
| #42/AK1 | Läuft das Metronom (120 BPM) und wird eine erzeugte WAV-Datei von 3 Minuten geladen, blei… | `core/tests/player_tests.cpp`, `core/web/wp_core_web_test.mjs` | audio-core (M2) | `packages/audio-web/wasm/wp_core_web_test.mjs` | bleibt (Kern) |
| #42/AK2 | Dasselbe gilt für eine laufende Wiedergabe: Während des Ladens eines anderen Titels läuft… | `core/web/wp_core_web_test.mjs` | audio-web (M3) | `packages/audio-web/wasm/wp_core_web_test.mjs` | bleibt (Kern) |
| #42/AK3 | MP3, WAV, FLAC und M4A laden im Browser weiterhin, ein Fehler beim Laden lässt den bisher… | `core/web/wp_core_web_test.mjs` | audio-web (M3) | `packages/audio-web/wasm/wp_core_web_test.mjs` | bleibt (Kern) |
| #42/AK4 | Im Browser nennen die Hinweistexte ohne Titel (Player und leere Bibliothek) die Dateiausw… | `app/test/l10n_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #42/AK5 | Nach dem Import im Browser zeigt die Titelliste die Dauer des Titels (z. B. 0:06 bei eine… | `app/test/app_controller_test.dart`, `app/test/library_rules_test.dart` | storage (M6) | `packages/storage/src/library-rules.test.ts` | neu geprüft |
| #42/AK6 | Die Desktop-Builds und ihre Tests bleiben grün. |  |  |  | ohne Test |
| #43/AK1 | flutter_localizations und gen-l10n sind eingerichtet (app/l10n.yaml, app/lib/l10n/app_en.… | `app/test/l10n_test.dart` | i18n (M7) | `packages/i18n/src/l10n.test.ts` | neu geprüft |
| #43/AK2 | Alle Oberflächentexte der Flutter-App (Beschriftungen, Menüs, Dialoge, Hilfe, Fehlermeldu… | `app/test/l10n_test.dart` | apps/woodshed (UI) (M8) | `tools/eslint/rules.test.js` (R-A4: keine Oberflächentexte im Code), `make lint-ts` | neu geprüft |
| #43/AK3 | Die App folgt der Systemsprache: Deutsch → deutsche Oberfläche, Englisch → englische; ein… | `app/test/l10n_test.dart` | i18n (M7) | `packages/i18n/src/l10n.test.ts` | neu geprüft |
| #43/AK4 | Zahlen und Grössen sind nach Gebietsschema formatiert (z. B. 1,2 GB auf Deutsch, 1.2 GB a… | `app/test/file_store_test.dart`, `app/test/l10n_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/lib/ui/ui-texts.test.ts` (#43/AK4 Speicherzeile), `packages/i18n/src/l10n.test.ts` | neu geprüft |
| #43/AK5 | Ein Test prüft, dass jeder Schlüssel in allen ARB-Dateien vorkommt, und rendert die Oberf… | `app/test/l10n_test.dart` | i18n (M7) | `packages/i18n/src/l10n.test.ts`, `packages/i18n/src/arb.test.ts` | neu geprüft |
| #43/AK6 | Die README ist nachgeführt. |  |  |  | ohne Test |
| #44/AK1 | Jeder Fehlerfall der Aufnahme hat einen eigenen Fehlercode in der C-API (wp_core.h); die… | `app/test/ffi_coverage_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #44/AK2 | Bei englischer Oberfläche enthält keine Aufnahme-Meldung deutschen Text, bei deutscher ke… | `app/test/recording_messages_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/ui/recording-texts.test.ts` | neu geprüft |
| #44/AK3 | Das Aggregate-Device heisst sprachneutral (z. B. «Woodshed Player Recording» oder nur «Wo… | `app/test/recording_messages_test.dart` | apps/woodshed (Integration) (M9) | Name des Aggregate-Device im Kern | bleibt (Kern) |
| #44/AK4 | Ein Test prüft, dass jeder Aufnahme-Fehlercode in Deutsch und Englisch einen eigenen Text… | `app/test/recording_messages_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/ui/recording-texts.test.ts` | neu geprüft |
| #44/AK5 | wp_rec_error bleibt als englischer Text für Logs erhalten oder entfällt; die Oberfläche n… | `app/test/recording_messages_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/ui/recording-texts.test.ts`, `packages/i18n/src/english-dev-texts.test.ts` | neu geprüft |
| #45/AK1 | Dart-Exceptions sind englisch: app/lib/library/library.dart (kein lesbares Audio), app/li… |  |  |  | ohne Test |
| #45/AK2 | Die Fehlertexte des Kerns wp_error_message (core/src/player_core.cpp) und core/web/wp_cor… |  |  |  | ohne Test |
| #45/AK3 | Ausgaben der Werkzeuge und Prüfungen sind englisch: core/tools/wp_render.cpp, app/tool/bu… | `app/test/english_dev_texts_test.dart` | i18n (M7) | `packages/i18n/src/english-dev-texts.test.ts` | neu geprüft |
| #45/AK4 | Die Beschreibung der App in app/pubspec.yaml und app/web/index.html ist englisch (Standar… |  |  |  | ohne Test |
| #45/AK5 | Eine Suche nach deutschen Wörtern und Umlauten in Stringliteralen unter app/lib, app/pack… | `app/test/english_dev_texts_test.dart`, `app/tool/release_test.dart` | i18n (M7) | `packages/i18n/src/english-dev-texts.test.ts` | neu geprüft |
| #46/AK1 | wp_error_message liefert für jeden Code WP_OK und WP_ERR_* einen englischen Text. Der Kom… | `core/tests/player_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #46/AK2 | Die WpException-Texte in wp_core.dart sind englisch. | `app/test/core_error_texts_test.dart` | apps/woodshed (UI) (M8) | `packages/i18n/src/english-dev-texts.test.ts` | neu geprüft |
| #46/AK3 | Die Oberfläche zeigt weder wp_error_message noch WpException.message an. Fehler, die Nutz… | `app/test/core_error_texts_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/lib/ui/ui-texts.test.ts` (jeder Ladefehler hat seinen Text) | neu geprüft |
| #47/AK1 | Der Aufnahme-Knopf in app/tool/screenshots_test.dart holt seine Beschriftung über AppLoca… |  |  |  | ohne Test |
| #47/AK2 | Die Screenshots entstehen mit einer fest eingestellten Sprache (Englisch, die Standardspr… | `app/tool/screenshots_test.dart` | Release und Doku (M11) |  | offen |
| #47/AK3 | cd app && flutter test tool/screenshots_test.dart --update-goldens läuft durch, die Bilde… |  |  |  | ohne Test |
| #47/AK4 | Die erfundenen Demo-Titel und -Künstler (z. B. «Übungsband», «Etüde in A-Moll») bleiben a… |  |  |  | ohne Test |
| #48/AK1 | Fünf SVG-Dateien liegen in app/assets/icons/concepts/: icon_1_waveform_loop.svg bis icon_… |  |  |  | ohne Test |
| #48/AK2 | Alle wichtigen Elemente liegen in der zentralen 80%-Zone (102 bis 922 px) |  |  |  | ohne Test |
| #48/AK3 | Farben stammen nur aus der genannten Palette |  |  |  | ohne Test |
| #48/AK4 | Konzept 1: vertikale Balken in #2C2C30, das mittlere Drittel in #FF9F0A, links und rechts… |  |  |  | ohne Test |
| #48/AK5 | Konzept 2: vier Fader-Schlitze mit Kappen in Bernstein und Cyan, deren Positionen ein W b… |  |  |  | ohne Test |
| #48/AK6 | Konzept 3: Play-Dreieck aus Lamellen; der Abstand wächst nach rechts, die Farbe läuft von… |  |  |  | ohne Test |
| #48/AK7 | Konzept 4: Pultdach-Linie mit stroke-width 28 in Bernstein, Pendel mit Gewicht in Cyan |  |  |  | ohne Test |
| #48/AK8 | Konzept 5: Drehregler #1C1C1F mit geriffeltem Rand, Marke ca. 8 Uhr, LED-Kranz von 7 bis… |  |  |  | ohne Test |
| #48/AK9 | app/assets/icons/preview.html zeigt alle fünf Icons in 1024, 128, 64 und 32 px sowie als… |  |  |  | ohne Test |
| #48/AK10 | app/tool/generate_icons.sh erzeugt aus einer SVG-Vorlage (Standard: Konzept 1) die Icons… |  |  |  | ohne Test |
| #48/AK11 | Das Skript braucht nur Werkzeuge, die auf macOS vorhanden sind (rsvg-convert oder sips/ic… |  |  |  | ohne Test |
| #48/AK12 | Prüfung: alle SVGs sind wohlgeformt (xmllint), das Skript läuft auf macOS durch, flutter… |  |  |  | ohne Test |
| #49/AK1 | Mit Systemsprache Englisch (oder einer Sprache ohne Übersetzung) zeigt der Dialog einen e… |  |  |  | ohne Test |
| #49/AK2 | Mit Systemsprache Deutsch zeigt der Dialog einen deutschen Text (Anrede «Du», «ss» statt… |  |  |  | ohne Test |
| #49/AK3 | Beide Texte beschreiben die Funktion als Übungsmitschnitt (App-Store-Richtlinie 5.2.3): e… | `app/test/permission_texts_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src-tauri/src/main.rs` | neu geprüft |
| #49/AK4 | Eine weitere Sprache kommt nur über eine zusätzliche Übersetzungsdatei dazu, ohne Codeänd… | `app/test/permission_texts_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src-tauri/src/main.rs` | neu geprüft |
| #49/AK5 | Ein Test prüft, dass der Schlüssel in der Standardsprache und in jeder Übersetzung vorhan… | `app/test/permission_texts_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src-tauri/src/main.rs` | neu geprüft |
| #49/AK6 | flutter build macos --debug und flutter build ios --simulator --debug sind grün. |  |  |  | ohne Test |
| #50/AK1 | Datenschutzerklärung und Nutzungsbedingungen sind als HTML unter einer eigenen Domain ohn… | `app/test/about_test.dart` | Release und Doku (M11) |  | offen |
| #50/AK2 | Die Domain ist in der Google Search Console verifiziert (Nachweis im Kommentar) |  |  |  | ohne Test |
| #50/AK3 | Die Platzhalter in beiden Texten sind ausgefüllt, keine eckigen Klammern mehr | `app/test/about_test.dart` | Release und Doku (M11) |  | offen |
| #50/AK4 | Eine rechtliche Prüfung ist erfolgt, das Ergebnis steht im Kommentar |  |  |  | ohne Test |
| #50/AK5 | Die README verlinkt beide Seiten im Abschnitt Datenschutz |  |  |  | ohne Test |
| #50/AK6 | Die App enthält einen Link zu beiden Seiten, die Texte stehen in allen ARB-Dateien | `app/test/about_test.dart`, `app/test/fakes.dart`, `app/test/menu_bar_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts`, `apps/woodshed/src/lib/app/app-controller.test.ts`, `packages/platform/src/browser/browser-platform.test.ts` +1 | neu geprüft |
| #50/AK7 | Beide Links liefern beim Abruf HTTP 200 |  |  |  | ohne Test |
| #50/AK8 | Startseite, Datenschutzlink und Nutzungsbedingungen sind in der OAuth-Konsole eingetragen… |  |  |  | ohne Test |
| #51/AK1 | Ein Befehl (z. B. tools/aufnahmetest.sh) baut ein kleines Messprogramm mit dem Kern und s… |  |  |  | Issue offen |
| #51/AK2 | Das Programm spielt einen erzeugten Ton im eigenen Prozess über den Kern (z. B. 1000 Hz)… |  |  |  | Issue offen |
| #51/AK3 | Am Ende steht je Ton der gemessene Pegel in dBFS und ein klares «bestanden» oder «nicht b… |  |  |  | Issue offen |
| #51/AK4 | Kommt nur Stille an, meldet das Werkzeug «keine Berechtigung oder kein Ton» und nennt den… |  |  |  | Issue offen |
| #51/AK5 | Optional mit Tempo 0,5: Der Mitschnitt wird mit dem Kern gerendert; die Dauer verdoppelt… |  |  |  | Issue offen |
| #51/AK6 | Das Werkzeug läuft nicht in ctest, flutter test oder im Hook nach dem Commit; es ist in C… |  |  |  | Issue offen |
| #52/AK1 | P1: In der installierten Web-App auf dem iPhone klappt die Anmeldung bei Google und Micro… |  |  |  | Issue offen |
| #52/AK2 | P2: Über 7 Tage ist dokumentiert, wie oft Google auf dem iPhone ein Tippen verlangt. |  |  |  | Issue offen |
| #52/AK3 | P3: Für OneDrive auf dem iPhone ist dokumentiert, ob die Erneuerung nach 24 h ohne Eingab… |  |  |  | Issue offen |
| #52/AK4 | P4: Dokumentiert, ob es den App-Ordner (approot) bei einem Geschäftskonto gibt. |  |  |  | Issue offen |
| #52/AK5 | K0: Die sieben Prüfpunkte aus docs/KONZEPT-SYNC-OHNE-REGISTRIERUNG.md haben je ein Ergebn… |  |  |  | Issue offen |
| #52/AK6 | Die Ergebnisse stehen als Tabelle in docs/KONZEPT-SYNC.md, mit Go oder No-Go je Weg (Goog… |  |  |  | Issue offen |
| #52/AK7 | Verwendet werden nur Testkonten und erzeugtes Testaudio. |  |  |  | Issue offen |
| #53/AK1 | Ein Gerät schreibt nur devices/<eigene-id>.json, nie die Datei eines anderen Geräts. | `app/test/sync_devices_test.dart` | sync (M10) | `packages/sync/src/sync-devices.test.ts` | neu geprüft |
| #53/AK2 | Zwei und drei Geräte ändern gleichzeitig; danach haben alle denselben Stand, unabhängig v… | `app/test/sync_devices_test.dart` | sync (M10) | `packages/sync/src/sync-devices.test.ts` | neu geprüft |
| #53/AK3 | Der Abgleich funktioniert mit einem Speicher ohne bedingtes Schreiben. | `app/test/sync_devices_test.dart` | sync (M10) | `packages/sync/src/sync-devices.test.ts` | neu geprüft |
| #53/AK4 | Brücke: A gleicht nur mit Quelle X ab, C nur mit B, B mit beiden; eine Änderung auf C kom… | `app/test/sync_devices_test.dart` | sync (M10) | `packages/sync/src/sync-devices.test.ts`, `packages/sync/src/sync-mutation-cases.test.ts` | neu geprüft |
| #53/AK5 | Eine unlesbare Gerätedatei oder Audio mit falschem Hash erzeugt keinen Fehler und wird sp… | `app/test/property/sync_property_test.dart`, `app/test/sync_devices_test.dart`, `app/test/sync_rules_test.dart` | sync (M10) | `packages/sync/src/sync-devices.test.ts`, `packages/sync/src/sync-property.test.ts`, `packages/sync/src/sync-rules.test.ts` | neu geprüft |
| #53/AK6 | Eine Konfliktkopie einer Gerätedatei wird gelesen, zusammengeführt und entfernt. | `app/test/sync_devices_test.dart` | sync (M10) | `packages/sync/src/sync-devices.test.ts`, `packages/sync/src/sync-mutation-cases.test.ts` | neu geprüft |
| #53/AK7 | Die letzten 5 eigenen Stände liegen unter backup/<geraet-id>/. | `app/test/sync_test.dart` | sync (M10) | `packages/sync/src/sync-engine.test.ts` | neu geprüft |
| #53/AK8 | Eine Gerätedatei, die 180 Tage nicht geschrieben wurde, wird ohne Datenverlust entfernt. | `app/test/sync_devices_test.dart` | sync (M10) | `packages/sync/src/sync-devices.test.ts` | neu geprüft |
| #53/AK9 | format.json mit höherer Version: kein Schreiben, Meldung «App aktualisieren». Fremde Bibl… | `app/test/sync_devices_test.dart` | sync (M10) | `packages/sync/src/sync-devices.test.ts`, `packages/sync/src/sync-mutation-cases.test.ts` | neu geprüft |
| #53/AK10 | Ohne gewählten Abgleich bleibt es bei NoSync (Tests aus #37 weiterhin grün). | `app/test/sync_devices_test.dart` | sync (M10) | `packages/sync/src/cloud-account.test.ts`, `packages/sync/src/sync-devices.test.ts` | neu geprüft |
| #54/AK1 | Anmeldung per OAuth mit PKCE: Desktop im Systembrowser mit dauerhafter Anmeldung (Token i… | `app/test/app_start_test.dart`, `app/test/google_drive_details_test.dart`, `app/test/google_drive_test.dart` +2 | sync (M10) | `apps/woodshed/src-tauri/src/loopback.rs`, `apps/woodshed/src-tauri/src/web_auth.rs`, `packages/platform/src/browser/idb-secret-store.test.ts` +4 | neu geprüft |
| #54/AK2 | Das erste Gerät legt den Ordner WoodshedPlayer an; ein weiteres Gerät mit demselben Konto… | `app/test/google_drive_test.dart` | sync (M10) | `packages/sync/src/google/google-drive-provider.test.ts`, `packages/sync/src/google/google-sync.test.ts` | neu geprüft |
| #54/AK3 | Auflisten, Lesen, Schreiben, Löschen und Kontingent funktionieren mit dem Layout aus #53… | `app/test/google_drive_details_test.dart`, `app/test/google_drive_test.dart`, `app/test/http_transport_io_test.dart` | sync (M10) | `packages/sync/src/google/google-drive-provider.test.ts`, `packages/sync/src/google/google-sync.test.ts` | neu geprüft |
| #54/AK4 | Grosse Dateien werden in Blöcken hochgeladen und nach einem Abbruch fortgesetzt. | `app/test/google_drive_details_test.dart`, `app/test/google_drive_test.dart` | sync (M10) | `packages/sync/src/google/google-drive-provider.test.ts` | neu geprüft |
| #54/AK5 | Ein abgelaufenes Token wird still erneuert; gelingt das nicht, erscheint ein Hinweis zur… | `app/test/app_start_test.dart`, `app/test/google_drive_test.dart`, `app/test/http_transport_io_test.dart` +1 | sync (M10) | `apps/woodshed/src/lib/app/app-controller-rules.test.ts`, `apps/woodshed/src/lib/app/app-controller.test.ts`, `packages/sync/src/google/google-auth-desktop.test.ts` +3 | neu geprüft |
| #54/AK6 | Ohne gewählten Abgleich entsteht keine Verbindung zu Google (Test). | `app/test/google_drive_test.dart`, `app/test/sync_app_test.dart` | sync (M10) | `packages/sync/src/google/google-sync.test.ts` | neu geprüft |
| #54/AK7 | Oberfläche: In den Einstellungen lässt sich Google Drive wählen, anmelden und abmelden. | `app/test/device_settings_test.dart`, `app/test/google_drive_details_test.dart`, `app/test/sync_settings_test.dart` | storage (M6) | `packages/storage/src/device-settings.test.ts` | neu geprüft |
| #54/AK8 | Oberfläche: Anzeige von Status, letztem Abgleich je Gerät und Fehlern; Knopf «Jetzt abgle… | `app/test/google_drive_details_test.dart`, `app/test/sync_settings_test.dart` | sync (M10) | `apps/woodshed/src/lib/ui/sync-settings.test.ts`, `packages/sync/src/cloud-account.test.ts`, `packages/sync/src/google/google-sync.test.ts` | neu geprüft |
| #54/AK9 | Oberfläche: Ein Sicherungsstand lässt sich wiederherstellen. | `app/test/google_drive_details_test.dart`, `app/test/sync_settings_test.dart` | sync (M10) | `packages/storage/src/library-device.test.ts`, `packages/storage/src/library-mutation-cases.test.ts`, `packages/sync/src/cloud-account.test.ts` +1 | neu geprüft |
| #54/AK10 | Oberfläche: Beim ersten Anmelden auf dem Desktop gibt es eine Auswahl der zu synchronisie… | `app/test/sync_settings_test.dart` | sync (M10) | `apps/woodshed/src/lib/ui/sync-settings.test.ts`, `packages/storage/src/library-device.test.ts`, `packages/sync/src/cloud-account.test.ts` | neu geprüft |
| #54/AK11 | Abmelden entfernt die Tokens, lässt alle lokalen Daten stehen und beendet jeden Netzverke… | `app/test/google_drive_details_test.dart`, `app/test/google_drive_test.dart`, `app/test/http_transport_io_test.dart` +1 | sync (M10) | `packages/sync/src/cloud-account.test.ts`, `packages/sync/src/google/google-auth-desktop.test.ts`, `packages/sync/src/google/google-auth-web.test.ts` +2 | neu geprüft |
| #54/AK12 | Alle neuen Texte stehen in allen ARB-Dateien. | `app/test/sync_settings_test.dart` | sync (M10) | `packages/i18n/src/l10n.test.ts` (jeder Schlüssel in jeder Sprache) | neu geprüft |
| #54/AK13 | Die Tests laufen mit aufgezeichneten Antworten, nie gegen echte Konten. | `app/test/google_drive_test.dart`, `app/test/google_fakes.dart` | sync (M10) | `packages/sync/src/google/google-sync.test.ts`, `packages/sync/src/google/http-transport.test.ts` | neu geprüft |
| #55/AK1 | Anmeldung per OAuth mit PKCE: Desktop im Systembrowser mit dauerhafter Anmeldung, Web per… |  |  |  | entfällt (verworfen) |
| #55/AK2 | Auflisten, Lesen, Schreiben, Löschen und Kontingent funktionieren mit dem Layout aus #53. |  |  |  | entfällt (verworfen) |
| #55/AK3 | Grosse Dateien werden über Upload-Sitzungen übertragen und nach einem Abbruch fortgesetzt. |  |  |  | entfällt (verworfen) |
| #55/AK4 | Im Web wird die nach 24 h nötige Erneuerung beim Start der App erledigt, nie während der… |  |  |  | entfällt (verworfen) |
| #55/AK5 | Geschäftskonten: nach dem Ergebnis von #52 (P4) unterstützt oder mit verständlicher Meldu… |  |  |  | entfällt (verworfen) |
| #55/AK6 | Ohne gewählten Abgleich entsteht keine Verbindung zu Microsoft (Test). |  |  |  | entfällt (verworfen) |
| #55/AK7 | Oberfläche: OneDrive ist in den Einstellungen wählbar, wie Google Drive in #54. |  |  |  | entfällt (verworfen) |
| #55/AK8 | Wechsel des Speicherorts (z. B. Google Drive → OneDrive): Der vollständige Stand samt Aud… |  |  |  | entfällt (verworfen) |
| #55/AK9 | Eine Bibliothek hat nie zwei Cloud-Anbieter gleichzeitig. |  |  |  | entfällt (verworfen) |
| #55/AK10 | Alle neuen Texte stehen in allen ARB-Dateien. |  |  |  | entfällt (verworfen) |
| #55/AK11 | Die Tests laufen mit aufgezeichneten Antworten, nie gegen echte Konten. |  |  |  | entfällt (verworfen) |
| #56/AK1 | Koppeln: Ein Gerät zeigt einen QR-Code und dieselbe Information als Wortfolge; das andere… |  |  |  | Issue offen |
| #56/AK2 | Sind zwei gekoppelte Geräte gleichzeitig offen und online, gleichen sie sich ohne Zutun a… |  |  |  | Issue offen |
| #56/AK3 | Bibliotheksdaten fliessen nur direkt und verschlüsselt zwischen den Geräten; die Relays e… |  |  |  | Issue offen |
| #56/AK4 | Die Liste der Relays steht in einer Konfigurationsdatei und lässt sich ohne Codeänderung… |  |  |  | Issue offen |
| #56/AK5 | Audio wird mit übertragen (ausser «nicht hochladen» und Ordnern ohne «synchronisieren»),… |  |  |  | Issue offen |
| #56/AK6 | Während einer Übertragung bleibt der Bildschirm des Handys an. |  |  |  | Issue offen |
| #56/AK7 | Ein gekoppeltes Gerät mit Cloud gibt Änderungen eines Geräts ohne Konto an die Cloud weit… |  |  |  | Issue offen |
| #56/AK8 | Ohne Kopplung entsteht keine Verbindung zu Relays oder STUN-Servern (Test). |  |  |  | Issue offen |
| #56/AK9 | Oberfläche: Geräteliste mit Status «verbunden» bzw. «zuletzt abgeglichen vor …», Entkoppe… |  |  |  | Issue offen |
| #56/AK10 | Kommt keine Verbindung zustande, nennt die App das verständlich (z. B. «im selben WLAN er… |  |  |  | Issue offen |
| #56/AK11 | Alle neuen Texte stehen in allen ARB-Dateien. |  |  |  | Issue offen |
| #56/AK12 | Tests: zwei Engines im selben Prozess über einen Treffpunkt im Speicher, Abbruch und Fort… |  |  |  | Issue offen |
| #57/AK1 | make sanitize baut und testet den Kern mit AddressSanitizer und UndefinedBehaviorSanitize… | `app/test/test_quality_workflow_test.dart`, `core/tests/sanitizer/selftest.cpp` | audio-core (M2) |  | offen |
| #57/AK2 | Ein ThreadSanitizer-Lauf der Kerntests steuert Wiedergabe, Seek, Tempo und Loop aus einem… | `app/test/test_quality_workflow_test.dart`, `core/tests/engine_tests.cpp`, `core/tests/player_tests.cpp` | audio-core (M2) |  | offen |
| #57/AK3 | Die Audio-Referenzfälle (#9) und Golden-Dateien laufen in Debug und in Release mit dersel… |  |  |  | ohne Test |
| #57/AK4 | Im Render-Pfad (Callback) gibt es keine Speicheranforderung und keine blockierende Sperre… | `core/tests/realtime_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #57/AK5 | Das Fuzzing des Kerns (#10) läuft mit ASan und UBSan. |  |  |  | ohne Test |
| #57/AK6 | Unterdrückungen von Sanitizer-Meldungen gibt es nur mit Begründung; Läufe und Ausnahmen s… |  |  |  | ohne Test |
| #58/AK1 | Nur die Anbietermodule des Cloud-Sync (#38) importieren package:http oder öffnen Verbindu… | `app/tool/network_free_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #58/AK2 | Eine Sperrliste prüft app/pubspec.lock auf Pakete für Analyse, Absturzberichte, Werbung o… | `app/tool/network_free_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #58/AK3 | Der C++-Kern enthält keine Netzwerkaufrufe (socket, connect, getaddrinfo, curl_*) in core… | `app/tool/network_free_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #58/AK4 | Die Web-App hat eine Content-Security-Policy; connect-src enthält nur 'self' und die API-… | `app/tool/network_free_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #58/AK5 | Ohne Konto entsteht kein HttpClient (Test aus #37) und bleibt Teil dieser Prüfung. | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #58/AK6 | Die Prüfskripte haben eigene Tests mit gestellten Eingaben (Treffer, kein Treffer, erlaub… | `app/test/test_quality_workflow_test.dart`, `app/tool/network_free_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #59/AK1 | Time-Stretch: Die Rechenzeit je Puffer (512 Frames, 44,1 kHz, Stereo) wird im Release-Bui… | `core/tests/bench_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #59/AK2 | Lange Datei: Ein erzeugtes Stereo-Signal von 60 Minuten wird geladen, die Wellenform bere… | `core/tests/bench_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #59/AK3 | Bibliothek mit 10'000 erfundenen Titeln in 500 Ordnern: Laden, Sortieren und Speichern da… |  |  |  | ohne Test |
| #59/AK4 | Jeder Testprozess hat eine Speichergrenze, damit ein Fehler den Rechner nicht lahmlegt. | `core/tests/bench_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #59/AK5 | Die Messungen laufen nächtlich im Workflow, nicht bei jedem Push; Messwerte mit Rechner u… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #60/AK1 | app/ hat die Ziele windows/ und linux/; das FFI-Plugin wp_core baut den C++-Kern für beid… |  |  |  | ohne Test |
| #60/AK2 | flutter build windows und flutter build linux laufen nächtlich im Workflow test-quality.y… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #60/AK3 | Rauchtest der gebauten App unter Windows und Linux (Linux in xvfb): Start, erzeugte Testd… | `app/test/command_line_test.dart` | apps/woodshed (Integration) (M9) | Rauchtest unter Windows und Linux folgt in M11 | offen |
| #60/AK4 | Windows-Pfade (Laufwerk, Backslash, UNC, Umlaute) in Bibliothek und Import sind getestet,… | `app/test/windows_paths_test.dart`, `core/tests/capi_tests.cpp` | audio-core (M2) |  | offen |
| #61/AK1 | Dart-Logik: Jeder offene Mutant in metadata.dart (93), library.dart (66), sync_engine.dar… |  |  |  | ohne Test |
| #61/AK2 | Übrige Dart-Dateien aus der Liste in docs/TESTS.md «Mutationstests (#11)» (u. a. app_cont… |  |  |  | ohne Test |
| #61/AK3 | C++-Kern (player.cpp 17, player_core.cpp 6, wp_core_web.cpp 4, engine.cpp 2): Jeder Mutan… | `app/tool/mutants_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #61/AK4 | Ausschlüsse stehen mit Begründung in tools/mutants-exclude.txt. Ausschlüsse ohne Begründu… |  |  |  | ohne Test |
| #61/AK5 | Am Produktivcode wird nur dort etwas geändert, wo ein Mutant einen echten Fehler zeigt. J… |  |  |  | ohne Test |
| #61/AK6 | Ein voller Lauf von make mutants meldet keinen offenen Mutanten mehr. Die Liste in docs/T… |  |  |  | ohne Test |
| #62/AK1 | Die Ursache ist gefunden, und beide Tests warten auf Zustände statt auf Zeit (Regel aus #… |  |  |  | ohne Test |
| #62/AK2 | 20 volle Läufe von flutter test hintereinander, davon einige unter Last, sind grün. |  |  |  | ohne Test |
| #62/AK3 | Es ist entschieden und in docs/TESTS.md festgehalten, ob ein globales retry in dart_test.… |  |  |  | ohne Test |
| #62/AK4 | Die Einträge in «Gefundene Fehler» nennen den Regressionstest. |  |  |  | ohne Test |
| #63/AK1 | Der Selbsttest erkennt den Wettlauf auch unter Last zuverlässig, z. B. mit fest synchroni… |  |  |  | ohne Test |
| #63/AK2 | 20 Läufe unter Last sind grün. |  |  |  | ohne Test |
| #64/AK1 | actionlint (MIT) wird als Entwicklerwerkzeug installiert, und seine Version ist dokumenti… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #64/AK2 | make lint prüft alle Dateien in .github/workflows/ mit actionlint; ein Fund lässt make li… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #64/AK3 | Der Linux-Job checks in test-quality.yml führt dieselbe Prüfung aus. | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #64/AK4 | Gegenprobe: Ein absichtlicher Fehler im Workflow wird gemeldet. | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #65/AK1 | Bei einer beschädigten state.json bietet die App an, den letzten gültigen Stand aus backu… |  |  |  | ohne Test |
| #65/AK2 | Lokale Daten gehen dabei nie verloren. |  |  |  | ohne Test |
| #65/AK3 | Die Meldung und die Auswahl stehen in allen ARB-Dateien. |  |  |  | ohne Test |
| #65/AK4 | Zufalls- und Robustheitstests (#10) decken beide Wege ab. |  |  |  | ohne Test |
| #66/AK1 | fuzz_capi rendert pro Eingabe nur so viel, wie für die Befehlsfolge nötig ist. |  |  |  | ohne Test |
| #66/AK2 | Der Durchsatz vorher und nachher ist in docs/TESTS.md festgehalten (Eingaben pro Minute,… |  |  |  | ohne Test |
| #66/AK3 | Die Befehle der C-API werden weiterhin alle erreicht; der Startkorpus bleibt gültig. |  |  |  | ohne Test |
| #67/AK1 | Der Startkorpus der Fuzz-Ziele (Decoder und C-API-Befehlsfolge) läuft auch gegen den WASM… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #67/AK2 | Der Lauf ist Teil von make test-wasm oder eines eigenen Make-Ziels und läuft nächtlich im… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #67/AK3 | Neue Funde aus dem nativen Fuzzing kommen automatisch mit in diesen Lauf. |  |  |  | ohne Test |
| #68/AK1 | Die testbaren Teile der Aufnahme (WAV-Kopf, Pegel, Ringpuffer) sind aus recorder_mac.mm i… | `core/tests/recorder_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #68/AK2 | Diese Teile haben Unit-Tests, die ohne Audiogerät laufen. | `core/tests/recorder_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #68/AK3 | Das Verhalten der Aufnahme bleibt gleich; Build und Tests laufen auf macOS und iOS. |  |  |  | ohne Test |
| #68/AK4 | Die gemessene Abdeckung des Kerns steht in docs/TESTS.md. |  |  |  | ohne Test |
| #69/AK1 | Bei Änderungen unter app/tool/ oder tools/git-hooks/ startet der Hook die Werkzeugtests (… |  |  |  | ohne Test |
| #69/AK2 | app/tool/after_commit_hook_test.dart prüft beide Auslöser. | `app/tool/after_commit_hook_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #70/AK1 | Das erwartete Verhalten ist festgelegt und in docs/TESTS.md beschrieben, z. B. der nächst… |  |  |  | ohne Test |
| #70/AK2 | Ein Referenzfall im Offline-Rendering (core/tests/reference_tests.cpp) prüft die Klickpos… | `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #70/AK3 | Betonung und Nebenakzent liegen danach an den berechneten Positionen. | `core/tests/metronome_tests.cpp`, `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #71/AK1 | Die Dropbox-Hosts sind aus connect-src in app/web/index.html entfernt. | `app/tool/network_free_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #71/AK2 | Die Vorgabeliste in app/tool/network_free.dart und die Begründung in docs/TESTS.md sind a… |  |  |  | ohne Test |
| #71/AK3 | make network-free ist grün. |  |  |  | ohne Test |
| #72/AK1 | Die Web-App lädt ohne 404 und ohne Konsolenfehler, offline wie online. |  |  |  | ohne Test |
| #72/AK2 | Die Schrift wird lokal mitgeliefert oder die Anfrage entfällt; es gibt keine Anfrage an f… | `app/tool/web_start_check_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #72/AK3 | Ein Test oder make test-web prüft, dass beim Start keine Anfrage scheitert. | `app/tool/web_start_check_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #73/AK1 | Nach einem Seek in der Pause zeigt die Anzeige die neue Position, auch wenn das Gerät ver… | `app/test/player_service_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/player-service.test.ts` | neu geprüft |
| #73/AK2 | Ein Unit-Test mit verzögertem Ersatzkern belegt das, ohne feste Wartezeiten. |  |  |  | ohne Test |
| #73/AK3 | Der Eintrag in «Gefundene Fehler» nennt den Regressionstest. |  |  |  | ohne Test |
| #74/AK1 | Nach mindestens einer Woche mit Läufen von test-quality.yml sind die echten Laufzeiten je… |  |  |  | Issue offen |
| #74/AK2 | Die Monatsschätzung für macOS- und Linux-Minuten ist damit neu berechnet. |  |  |  | ohne Test |
| #74/AK3 | Jobs, die deutlich länger laufen als geschätzt, sind genannt. |  |  |  | ohne Test |
| #75/AK1 | Lange Titel werden mit weniger Spitzenspeicher geladen, z. B. indem nach 5 Minuten einmal… | `core/tests/bench_tests.cpp`, `core/tests/player_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #75/AK2 | Der Leistungstest aus #59 zeigt eine Spitze von höchstens dem 1,2-fachen der Samples. Die… | `core/tests/bench_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #75/AK3 | Dateien mit falscher Längenangabe im Kopf laden weiterhin korrekt; Robustheitstests und F… | `core/tests/player_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #76/AK1 | Der Kern weist Sampleraten unter einer festgelegten Untergrenze ab, z. B. 8000 Hz, beim L… | `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #76/AK2 | Ein Test prüft die Grenze und den Wert knapp darunter, nativ und im WASM-Kern. | `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #76/AK3 | Der Eintrag in «Gefundene Fehler» nennt den Regressionstest. |  |  |  | ohne Test |
| #77/AK1 | test-quality.yml führt bei jedem Push mit Änderung in core/ zuerst die nativen reference_… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #77/AK2 | Eine Abweichung über 1e-6 oder eine Funktion ohne Referenzfall lässt den Job scheitern. | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #77/AK3 | test_quality_workflow_test.dart prüft den Job und die Reihenfolge. |  |  |  | ohne Test |
| #78/AK1 | Beide Tests warten auf einen Zustand statt mit einer festen Zahl kurzer Pausen (z. B. mit… | `app/test/home_page_test.dart`, `app/test/recording_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/lib/ui/ui-test-rules.test.ts` | neu geprüft |
| #78/AK2 | Kein Widget-Test unter app/test/ wartet mehr in einer Future.delayed-Schleife mit fester… | `app/test/ui_test_rules_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/lib/ui/ui-test-rules.test.ts` | neu geprüft |
| #78/AK3 | Mehrere volle Läufe von flutter test unter Last sind grün. |  |  |  | ohne Test |
| #78/AK4 | docs/TESTS.md nennt den Fall unter «Gefundene Fehler» mit Regressionstest. |  |  |  | ohne Test |
| #79/AK1 | Job web und pages.yml installieren Emscripten in der Version aus EMSDK_VERSION, kein Work… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #79/AK2 | Die Version steht an einer Stelle je Workflow und stimmt in beiden Workflows und in docs/… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #79/AK3 | Ein Test (test_quality_workflow_test.dart bzw. web_hosting_test.dart) schlägt fehl, wenn… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #80/AK1 | docs/TESTS.md nennt für contract die gemessene Dauer je Lauf (emsdk, nativ, WASM) aus min… |  |  |  | ohne Test |
| #80/AK2 | Minuten im Monat und die Linux-Summe sind mit diesem Wert nachgerechnet. |  |  |  | ohne Test |
| #81/AK1 | Die Engine nimmt beim Konfigurieren und beim Setzen eines Titels keine Samplerate unter 8… | `core/tests/engine_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #81/AK2 | Das Metronom nimmt keine Samplerate unter 8000 Hz an. Beispiel: 1 Hz, gestartet, Rendern… | `core/tests/metronome_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #81/AK3 | Die Untergrenze ist im Kern nur an einer Stelle festgelegt; Engine, Metronom und Player n… | `core/tests/engine_tests.cpp`, `core/tests/metronome_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #81/AK4 | Unit-Tests prüfen Engine und Metronom je mit 8000 Hz (unverändert) und 7999 Hz bzw. 1 Hz… | `core/tests/engine_tests.cpp`, `core/tests/metronome_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #81/AK5 | Das Verhalten des Players aus #76 bleibt unverändert (Referenzfall «#76/AK1 #76/AK2 sampl… |  |  |  | ohne Test |
| #82/AK1 | Ein Titel mit CJK-Zeichen und einer mit Emoji führen in der Web-App zu keinem 404 und kei… | `app/tool/web_start_check_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #82/AK2 | Es gibt keine Anfrage an fremde Hosts; CSP und make network-free (#58) gelten weiter. | `app/tool/web_start_check_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #82/AK3 | Wie solche Zeichen dargestellt werden (mitgelieferte Schrift, Ersatzzeichen), ist in READ… |  |  |  | ohne Test |
| #82/AK4 | Ein Test prüft den Fall, z. B. als Erweiterung von make test-web-start. | `app/tool/web_start_check_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #83/AK1 | Der Job web ruft flutter build web genau einmal auf. | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #83/AK2 | Der Job prüft weiter, dass die Web-App im Release-Modus baut (bisheriger Schritt) und ohn… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #83/AK3 | make test-web und make test-web-start funktionieren lokal weiter wie in docs/TESTS.md bes… |  |  |  | ohne Test |
| #83/AK4 | make lint (actionlint) ist grün. |  |  |  | ohne Test |
| #84/AK1 | Der Kommentar in app/lib/sync/cloud_provider.dart nennt Dropbox nicht mehr als kommenden… |  |  |  | ohne Test |
| #84/AK2 | docs/PLAN-WEB-UND-SYNC.md führt Dropbox nicht mehr als Anbieter, Alternative oder Registr… |  |  |  | ohne Test |
| #84/AK3 | Begründende Erwähnungen in docs/KONZEPT-*.md bleiben unverändert. |  |  |  | ohne Test |
| #84/AK4 | Ausser in docs/KONZEPT-*.md, im Streichungshinweis im Plan, im Hinweis zu #71 in docs/TES… | `app/test/no_dropbox_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #85/AK1 | Jede oben genannte Funktion wird vom Fuzzing mit beliebigen Argumenten aufgerufen, auch N… |  |  |  | ohne Test |
| #85/AK2 | Für jede Funktion gibt es Invarianten (dokumentierte Fehlercodes, endliche Werte, keine S… |  |  |  | ohne Test |
| #85/AK3 | Der Startkorpus erreicht jede neue Funktion; der Wiederholungstest im Build (fuzz_*_repla… |  |  |  | ohne Test |
| #85/AK4 | Der Durchsatz von fuzz_capi fällt nicht unter den Stand von #66 (Median rund 3000 Eingabe… |  |  |  | ohne Test |
| #85/AK5 | make fuzz läuft 60 s je Ziel ohne Fund. |  |  |  | ohne Test |
| #86/AK1 | Ein Test schlägt fehl, wenn eine von fuzz_capi aufgerufene Funktion der C-API vom Startko… | `core/tests/fuzz/fuzz.cmake` | audio-core (M2) |  | bleibt (Kern) |
| #86/AK2 | Der Test läuft in jedem Build mit ctest, also ohne libFuzzer und ohne Homebrew-Clang. |  |  |  | ohne Test |
| #86/AK3 | Ein absichtlich entfernter Befehl im Korpus lässt den Test fehlschlagen (einmal von Hand… |  |  |  | ohne Test |
| #86/AK4 | docs/TESTS.md beschreibt den Test. |  |  |  | ohne Test |
| #87/AK1 | Ein Bericht liegt unter local/test-quality/analyse-<JJJJ-MM-TT>.md vor, auf Deutsch, mit… |  |  |  | ohne Test |
| #87/AK2 | Der Bericht hat eine Architekturübersicht mit Modulen und Datenflüssen (Dart ↔ FFI ↔ Kern… |  |  |  | ohne Test |
| #87/AK3 | Jede fachliche Anforderung hat eine Quelle (Issue und AK, README-Zeile oder Code-Stelle);… |  |  |  | ohne Test |
| #87/AK4 | Die Risk-Based Test Matrix bewertet jede Anforderung mit Severity, Occurrence und Detecta… |  |  |  | ohne Test |
| #87/AK5 | Die RTM ordnet jeder Anforderung vorhandene Tests (Datei und Fall) oder «nicht getestet»… |  |  |  | ohne Test |
| #87/AK6 | Die RTM nennt Abnahmekriterien geschlossener Issues ohne Test mit #Nr/AKn-Kennung und Tes… |  |  |  | ohne Test |
| #87/AK7 | RTM und Risk-Based Test Matrix stehen im Bericht vor der Analyse der vorhandenen Tests |  |  |  | ohne Test |
| #87/AK8 | Jede Bewertung und jede Lücke verweist auf konkrete Stellen (datei:zeile); Aussagen ohne… |  |  |  | ohne Test |
| #87/AK9 | Die Gesamtbewertung vergibt 0–100 Punkte je für Testqualität, Testabdeckung, Risikoredukt… |  |  |  | ohne Test |
| #87/AK10 | Die Roadmap ordnet jede Empfehlung P0–P3 zu, mit Nutzen, Risiko bei Nichtumsetzung, Aufwa… |  |  |  | ohne Test |
| #87/AK11 | Mindestens fünf konkrete neue Testfälle sind beschrieben, je mit Datei, Eingabe und herge… |  |  |  | ohne Test |
| #87/AK12 | Bei der Analyse wird kein Code geändert, nichts committet und nichts aus core/third_party… |  |  |  | ohne Test |
| #88/AK1 | Hat make fuzz einen Fund, laufen die Eingaben aus core/build-fuzz/artifacts/<ziel>/ trotz… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #88/AK2 | Das Ergebnis je Eingabe (Fund unter WASM ja/nein) steht im Protokoll und im Artefakt des… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #88/AK3 | Der Job bleibt rot, solange der native Fund besteht. | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #89/AK1 | contract und fuzz nutzen eine zwischengespeicherte emsdk-Installation in EMSDK_VERSION; d… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #89/AK2 | Ändert sich EMSDK_VERSION, wird neu installiert. | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #89/AK3 | Bei einem Treffer im Zwischenspeicher dauert der Emscripten-Schritt unter 1 min (im Laufp… |  |  |  | ohne Test |
| #89/AK4 | test_quality_workflow_test.dart prüft es, actionlint bleibt grün. | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #90/AK1 | Solange der Abgleich wegen einer beschädigten state.json wartet, zeigt die Statusanzeige… |  |  |  | entfällt (verworfen) |
| #90/AK2 | Von dort lassen sich beide Wege aus #65 starten: «Sicherung wiederherstellen» (vorgeschla… |  |  |  | entfällt (verworfen) |
| #90/AK3 | Nach einer erfolgreichen Reparatur oder wenn die Datei anderswo repariert wurde, verschwi… |  |  |  | entfällt (verworfen) |
| #90/AK4 | «Jetzt abgleichen» bei weiterhin beschädigter Datei zeigt keine zweite Meldung, sondern d… |  |  |  | entfällt (verworfen) |
| #90/AK5 | Alle neuen Texte stehen in allen ARB-Dateien. |  |  |  | entfällt (verworfen) |
| #91/AK1 | Ein beschädigter oder abgeschnittener id3 -Chunk in WAV verwirft die aus LIST/INFO gelese… | `app/test/metadata_test.dart` | storage (M6) | `packages/storage/src/metadata.test.ts` | neu geprüft |
| #91/AK2 | Ein beschädigter letzter Block in FLAC verwirft die aus früheren Blöcken gelesenen Felder… | `app/test/metadata_test.dart` | storage (M6) | `packages/storage/src/metadata.test.ts` | neu geprüft |
| #91/AK3 | Je Fall ein Regressionstest in app/test/metadata_test.dart; der Fund steht in docs/TESTS.… |  |  |  | ohne Test |
| #91/AK4 | Die Ausschlüsse zu diesen Stellen in tools/mutants-exclude.txt sind überprüft (entfernt o… |  |  |  | ohne Test |
| #92/AK1 | Der Test wartet auf Zustände oder läuft mit einer Testuhr (z. B. testWidgets), nie eine f… | `app/test/sync_test.dart` | sync (M10) | `packages/sync/src/sync-engine.test.ts` | neu geprüft |
| #92/AK2 | Die übrigen Tests in sync_test.dart sind auf feste Wartezeiten durchgesehen; gefundene si… |  |  |  | ohne Test |
| #92/AK3 | Der Test besteht wiederholt unter Last (z. B. 20 Läufe neben einem Mutationslauf). |  |  |  | ohne Test |
| #93/AK1 | make test-wasm läuft lokal und im Workflow ohne Abbruch durch. |  |  |  | ohne Test |
| #93/AK2 | Der Fall «Lade-Thread ohne Speicher» bleibt nativ geprüft. Im WASM-Kern ist er entweder a… | `core/tests/player_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #93/AK3 | Der Abschnitt «Mutationstests (#11)» in docs/TESTS.md bleibt ohne offenen Mutanten. |  |  |  | ohne Test |
| #94/AK1 | Die Ursache der Abweichung ist gefunden und in docs/TESTS.md «Gefundene Fehler» beschrieb… |  |  |  | ohne Test |
| #94/AK2 | Die Tempo-Fälle des Vertrags laufen im Workflow unter Linux mit der Toleranz aus #77 grün… | `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #94/AK3 | Die Länge der Ausgabe bei 2,0× stimmt zwischen nativem Kern und WASM-Kern überein. | `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #95/AK1 | Jede genannte Stelle, die auf ein Ergebnis wartet, wartet auf einen Zustand (eventually/w… | `app/test/appearance_test.dart`, `app/test/file_store_test.dart`, `app/test/library_rules_test.dart` +1 | Werkzeuge und CI (M2) |  | offen |
| #95/AK2 | Jede verbleibende feste Pause unter app/test/ (ausser Duration.zero) prüft, dass etwas au… | `app/test/library_rules_test.dart`, `app/test/sync_app_test.dart`, `app/test/ui_test_rules_test.dart` | storage (M6) | `packages/storage/src/library-rules.test.ts` | neu geprüft |
| #95/AK3 | Ein Test prüft, dass unter app/test/ keine feste Echtzeit-Pause ohne diese Begründung ste… | `app/test/ui_test_rules_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/lib/ui/ui-test-rules.test.ts` | neu geprüft |
| #95/AK4 | Mehrere volle Läufe von flutter test unter Last sind grün. |  |  |  | ohne Test |
| #95/AK5 | docs/TESTS.md nennt den Fall unter «Gefundene Fehler» mit Regressionstest. |  |  |  | ohne Test |
| #96/AK1 | Ein beschädigtes ID3v2-Tag vor FLAC-Daten verwirft die Felder aus den FLAC-Blöcken nicht. | `app/test/metadata_test.dart` | storage (M6) | `packages/storage/src/metadata.test.ts` | neu geprüft |
| #96/AK2 | Ein beschädigtes ID3v2-Tag am Anfang einer MP3 verwirft die Felder aus dem ID3v1-Tag nich… | `app/test/metadata_test.dart` | storage (M6) | `packages/storage/src/metadata.test.ts` | neu geprüft |
| #96/AK3 | Felder aus Frames vor der beschädigten Stelle im ID3v2-Tag bleiben erhalten. | `app/test/metadata_test.dart` | storage (M6) | `packages/storage/src/metadata.test.ts` | neu geprüft |
| #96/AK4 | Je Fall ein Regressionstest in app/test/metadata_test.dart; der Fund steht in docs/TESTS.… |  |  |  | ohne Test |
| #97/AK1 | Der Kern hat eine Obergrenze der Abtastrate (WP_MAX_SAMPLE_RATE = 192 000 Hz), an einer e… | `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #97/AK2 | Über der Grenze melden Player, Laden, Dekodieren und Wandeln in eine Spur (Ziel- und Quel… | `core/tests/player_tests.cpp`, `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #97/AK3 | Referenzfall nativ und im WASM-Kern prüft 192 000 Hz (angenommen), 192 001 Hz und INT_MAX… | `core/tests/reference_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #97/AK4 | fuzz_capi darf danach Dekodieren und Wandeln mit jeder Rate bis INT_MAX ohne die Hilfsbeg… |  |  |  | ohne Test |
| #97/AK5 | docs/TESTS.md (Fuzzing #85, «Gefundene Fehler») und die Kommentare in wp_core.h/wp_core_w… |  |  |  | ohne Test |
| #97/AK6 | Die App legt das Ausgabegerät (nativ, wp_create) und den AudioContext (Web) mit höchstens… | `app/test/ffi_coverage_test.dart`, `app/test/web/web_core_test.dart`, `core/tests/device_tests.cpp` +1 | audio-core (M2) | `packages/audio-web/src/web-audio-core.test.ts` (Web; nativ: M4) | neu geprüft |
| #97/AK7 | Der Text loadUnsupportedSampleRate nennt den unterstützten Bereich 8–192 kHz statt «zu ni… | `app/test/player_service_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/player-service.test.ts` | neu geprüft |
| #98/AK1 | Das Verhalten für Einträge eines Geräts, das länger als 90 Tage nicht abgeglichen hat, is… |  |  |  | ohne Test |
| #98/AK2 | Unit-Test mit fester Uhr nach dem Beispiel oben: Nach dem Zusammenführen ist X nicht lebe… | `app/test/property/sync_property_test.dart`, `app/test/stamps_test.dart` | storage (M6) | `packages/storage/src/stamps.test.ts` | neu geprüft |
| #98/AK3 | Dasselbe für Ordner. | `app/test/stamps_test.dart` | storage (M6) | `packages/storage/src/stamps.test.ts` | neu geprüft |
| #98/AK4 | Ein erneuter Import derselben Audiodatei nach dem Horizont belebt den Titel weiterhin. | `app/test/property/sync_property_test.dart`, `app/test/stamps_test.dart` | storage (M6) | `packages/storage/src/stamps.test.ts` | neu geprüft |
| #98/AK5 | Die Zufallstests des Abgleichs enthalten Zeitsprünge über 90 Tage und Geräte, die so lang… | `app/test/property/sync_property_test.dart` | sync (M10) | `packages/sync/src/sync-property.test.ts` | neu geprüft |
| #98/AK6 | Der Fund steht in docs/TESTS.md unter «Gefundene Fehler» mit Regressionstest. |  |  |  | ohne Test |
| #99/AK1 | Der Rauchtest mit echtem Kern (app/integration_test/app_smoke_test.dart: Start, Import ei… |  |  |  | entfällt (E3) |
| #99/AK2 | Ein Make-Ziel startet ihn lokal (Simulator wird bei Bedarf gestartet); ohne Audiogerät gi… |  |  |  | entfällt (E3) |
| #99/AK3 | Der nächtliche Workflow führt ihn aus; test_quality_workflow_test.dart prüft den Schritt. |  |  |  | entfällt (E3) |
| #99/AK4 | Die Aufnahme ist im iOS-Lauf nicht sichtbar (#4/AK6), geprüft im selben Lauf. | `app/integration_test/app_smoke_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/smoke.spec.ts` | neu geprüft |
| #99/AK5 | docs/TESTS.md (Testmatrix «Plattformen») nennt den Lauf und was auf dem Simulator nicht p… |  |  |  | ohne Test |
| #100/AK1 | Ein Test vergleicht für jede WP_API-Funktion Rückgabetyp und Parametertypen aus wp_core.h… | `app/test/ffi_coverage_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #100/AK2 | Gegenprobe: In einer Kopie des Bindungstexts wird bei wp_set_volume Float durch Double er… | `app/test/ffi_coverage_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #100/AK3 | Ein Typ im Header, den die Zuordnung nicht kennt, lässt den Test mit Namen der Funktion s… | `app/test/ffi_coverage_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #100/AK4 | Der Test läuft in flutter test ohne gebauten Kern (nur Textvergleich) und nennt #15/AK3. |  |  |  | ohne Test |
| #101/AK1 | Unter TSan bauen player_tests und bench_tests ohne Linkerfehler. |  |  |  | ohne Test |
| #101/AK2 | Der Job «TSan (core)» ist in einem nächtlichen oder manuell gestarteten Lauf (workflow_di… |  |  |  | ohne Test |
| #101/AK3 | Die Speichertests aus #61 laufen in den übrigen Builds (normal, ASan/UBSan) weiterhin. |  |  |  | ohne Test |
| #102/AK1 | Die Ursache ist belegt (z. B. erzeugter Code oder Testausgabe) und im Issue kommentiert. |  |  |  | ohne Test |
| #102/AK2 | Der Test prüft das Adressraum-Limit tatsächlich: Er schlägt fehl, wenn das Limit nicht ge… |  |  |  | ohne Test |
| #102/AK3 | Der Job «Performance and load tests (#59)» ist in einem nächtlichen oder manuell gestarte… |  |  |  | ohne Test |
| #103/AK1 | Bei einem gescheiterten Vorlauf zeigt der Job die Ausgabe des Tests. | `app/tool/mutants_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #103/AK2 | Die Ursache ist belegt und im Issue kommentiert. |  |  |  | ohne Test |
| #103/AK3 | Der Mull-Vorlauf von player_tests ist grün. |  |  |  | ohne Test |
| #103/AK4 | Der Job «Mutation tests of the changed lines (#11)» ist in einem nächtlichen oder manuell… |  |  |  | ohne Test |
| #104/AK1 | Das Verhalten für Titel und Ordner eines Geräts, das zum ersten Mal abgleicht, ist festge… |  |  |  | ohne Test |
| #104/AK2 | Unit-Test mit fester Uhr nach dem Beispiel oben: Nach dem ersten Abgleich von B ist Y auf… | `app/test/stamps_test.dart`, `app/test/sync_test.dart` | storage (M6) | `packages/storage/src/stamps.test.ts` | neu geprüft |
| #104/AK3 | Dasselbe für Ordner. | `app/test/stamps_test.dart`, `app/test/sync_test.dart` | storage (M6) | `packages/storage/src/stamps.test.ts` | neu geprüft |
| #104/AK4 | Die Tests aus #98 (#98/AK2 bis AK5) bleiben grün: Gelöschte Titel und Ordner kommen bei e… | `app/test/sync_test.dart` | sync (M10) | `packages/sync/src/sync-engine.test.ts` | neu geprüft |
| #104/AK5 | Die Zufallstests des Abgleichs (app/test/property/sync_property_test.dart) enthalten Gerä… | `app/test/property/sync_property_test.dart` | sync (M10) | `packages/sync/src/sync-property.test.ts` | neu geprüft |
| #104/AK6 | Der Fund steht in docs/TESTS.md unter «Gefundene Fehler» mit Regressionstest. |  |  |  | ohne Test |
| #105/AK1 | Die Ursache ist mit vollständigem ASan-Bericht (Funktion, Zeile) belegt und im Issue komm… |  |  |  | ohne Test |
| #105/AK2 | Der Fehler ist behoben; die Eingabe läuft als Regression im Fuzz-Korpus (fuzz_capi_replay… | `core/tests/capi_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #105/AK3 | Bei einem Fund zeigt der Job den ASan-Bericht mit Stack im Protokoll (nicht nur den Schat… |  |  |  | ohne Test |
| #105/AK4 | Der Job «Fuzzing» ist in einem nächtlichen oder manuell gestarteten Lauf grün. |  |  |  | ohne Test |
| #105/AK5 | Der Fund steht in docs/TESTS.md unter «Gefundene Fehler» mit Regressionstest. |  |  |  | ohne Test |
| #106/AK1 | Die Ursache ist belegt und im Issue kommentiert (Test oder App). |  |  |  | ohne Test |
| #106/AK2 | Ist es ein Fehler der App: Pause behält die erreichte Position, mit Regressionstest. Ist… | `app/integration_test/app_smoke_test.dart`, `app/test/player_service_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/player-service.test.ts` | neu geprüft |
| #106/AK3 | Der Schritt «UI tests» und der Rauchtest der gebauten App sind in einem nächtlichen oder… |  |  |  | ohne Test |
| #107/AK1 | Unit-Test mit fester Uhr: Gerät B hat abgeglichen, ist 91 Tage offline und importiert in… | `app/test/sync_test.dart` | sync (M10) | `packages/sync/src/sync-engine.test.ts` | neu geprüft |
| #107/AK2 | Antwort «Behalten»: Y bleibt auf B mit Audiodatei und kommt auf A und in die Cloud. X kom… | `app/test/sync_test.dart` | sync (M10) | `apps/woodshed/src/lib/ui/ui-glue.test.ts`, `packages/sync/src/sync-engine.test.ts` | neu geprüft |
| #107/AK3 | Antwort «Entfernen»: Y ist auf B gelöscht, samt Audiodatei, wie bisher. | `app/test/sync_test.dart` | sync (M10) | `packages/sync/src/sync-engine.test.ts` | neu geprüft |
| #107/AK4 | Dasselbe für Ordner (behalten oder entfernen; Titel darin bleiben in jedem Fall erhalten,… | `app/test/sync_test.dart` | sync (M10) | `packages/sync/src/sync-engine.test.ts` | neu geprüft |
| #107/AK5 | Bleibt die Frage unbeantwortet (App geschlossen, abgebrochen, Gerät wieder offline), geht… | `app/test/sync_test.dart` | sync (M10) | `packages/sync/src/sync-engine.test.ts` | neu geprüft |
| #107/AK6 | Ein Abgleich, bei dem nichts verloren ginge, fragt nicht (kein Dialog bei gewöhnlichem Ab… | `app/test/sync_test.dart` | sync (M10) | `packages/sync/src/sync-engine.test.ts` | neu geprüft |
| #107/AK7 | Die Frage nennt die Zahl und die Namen der betroffenen Einträge (Mehrzahl im ICU-Format)… | `app/test/sync_app_test.dart` | sync (M10) | `apps/woodshed/src/lib/ui/ui-texts.test.ts` | neu geprüft |
| #107/AK8 | Die Zufallstests des Abgleichs (app/test/property/sync_property_test.dart) beantworten di… | `app/test/property/sync_property_test.dart` | sync (M10) | `packages/sync/src/sync-property.test.ts` | neu geprüft |
| #107/AK9 | docs/PLAN-WEB-UND-SYNC.md (Abschnitt Bereinigungs-Horizont, «Folge») und README.md beschr… |  |  |  | ohne Test |
| #108/AK1 | Jeder der 6 Mutanten wird von einem Test erkannt oder ist mit Begründung in tools/mutants… | `app/test/sync_test.dart`, `core/tests/device_tests.cpp` | audio-core (M2) |  | offen |
| #108/AK2 | Die neuen Tests nennen dieses Issue und das Kriterium. |  |  |  | ohne Test |
| #108/AK3 | dart app/tool/mutants_run.dart --part core --base 07aafb7 meldet keinen nicht erkannten M… |  |  |  | ohne Test |
| #109/AK1 | Während ein Titel spielt, bleibt der Bildschirm an (Screen Wake Lock API). | `app/test/wake_lock_test.dart`, `app/test/web/web_wake_lock_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/wake-lock-link.test.ts` | neu geprüft |
| #109/AK2 | Bei Pause, Stopp und Titelende wird die Sperre freigegeben; danach gilt die Sperrzeit des… | `app/test/wake_lock_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/wake-lock-link.test.ts` | neu geprüft |
| #109/AK3 | Wird die App in den Hintergrund geschickt und kommt bei laufender Wiedergabe zurück, wird… | `app/test/wake_lock_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/wake-lock-link.test.ts` | neu geprüft |
| #109/AK4 | Browser ohne Wake Lock API: Die Wiedergabe funktioniert unverändert, es erscheint keine F… | `app/test/wake_lock_test.dart`, `app/test/web/web_wake_lock_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/wake-lock-link.test.ts` | neu geprüft |
| #109/AK5 | Desktop und die nativen Apps (macOS, iOS) bleiben unverändert. |  |  |  | ohne Test |
| #109/AK6 | Kein Netzwerkzugriff; README (Funktionstabelle) nachgeführt. |  |  |  | ohne Test |
| #110/AK1 | Nach dem Schliessen erscheint der Hinweis auch nach einem Neuladen oder Neustart der Web-… | `app/test/pwa_test.dart` | apps/woodshed (UI) (M8) | `packages/storage/src/library-device.test.ts` | neu geprüft |
| #110/AK2 | Die Wahl gilt nur für dieses Gerät und diesen Browser und wird nicht abgeglichen. | `app/test/pwa_test.dart` | apps/woodshed (UI) (M8) | `packages/storage/src/library-device.test.ts`, `packages/storage/src/device-settings.test.ts` | neu geprüft |
| #110/AK3 | Solange der Hinweis nicht geschlossen wurde, verhält er sich wie bisher (iPhone/iPad im B… | `app/test/pwa_test.dart` | apps/woodshed (UI) (M8) | `packages/platform/src/install-hint.test.ts` | neu geprüft |
| #110/AK4 | Lässt sich die Wahl nicht speichern (z. B. privates Surfen), erscheint der Hinweis wie bi… | `app/test/pwa_test.dart` | apps/woodshed (UI) (M8) | `packages/platform/src/install-hint.test.ts`, `packages/storage/src/library-device.test.ts` | neu geprüft |
| #110/AK5 | Desktop und die nativen Apps bleiben unverändert. | `app/test/pwa_test.dart` | apps/woodshed (UI) (M8) | `packages/platform/src/install-hint.test.ts` | neu geprüft |
| #111/AK1 | Kein Reparatur-Dialog mehr; repairCloudState, CloudStateRepair und CloudRepairResult gibt… | `app/test/cloud_state_message_test.dart` | sync (M10) | — (im neuen Stack nie vorhanden: weder Dialog noch repairCloudState) | von Hand geprüft |
| #111/AK2 | Die Meldungen CloudStateUnreadable, Restored, Overwritten, ReadableAgain, NoBackup und Re… | `app/test/cloud_state_message_test.dart` | sync (M10) | — (im neuen Stack nie vorhanden: keine dieser Meldungen) | von Hand geprüft |
| #111/AK3 | cloudStateTooNew («App aktualisieren») bleibt und wird weiter gezeigt | `app/test/cloud_state_message_test.dart` | sync (M10) | `apps/woodshed/src/lib/ui/ui-texts.test.ts`, `apps/woodshed/src/lib/app/app-controller.test.ts` | neu geprüft |
| #111/AK4 | make test und make lint grün; Tests zu #65 entfernt oder angepasst |  |  |  | ohne Test |
| #111/AK5 | README und docs/TESTS.md nachgeführt |  |  |  | ohne Test |
| #112/AK1 | Die Ursache ist gefunden und im Kommentar beschrieben (welcher Test oder welcher Teil hän… |  |  |  | ohne Test |
| #112/AK2 | make test-web läuft lokal durch und hängt nicht |  |  |  | ohne Test |
| #112/AK3 | Ein Test, der hängt, bricht nach einer festen Zeit mit einer Fehlermeldung ab, statt den… |  |  |  | ohne Test |
| #112/AK4 | Alle Actions in .github/workflows/ laufen auf Versionen ohne Node.js 20; ein Lauf zeigt d… |  |  |  | ohne Test |
| #112/AK5 | Der Lauf von «Test quality» und «Pages» nach dem nächsten Push ist grün |  |  |  | ohne Test |
| #113/AK1 | Am Mac lässt sich als Quelle der Aufnahme *Mikrofon* oder *Systemton* wählen; das Mikrofo… | `app/test/recording_source_test.dart`, `app/test/recording_test.dart`, `core/tests/recorder_tests.cpp` | audio-core (M2) |  | offen |
| #113/AK2 | Eine Mikrofon-Aufnahme startet und stoppt mit demselben Knopf wie heute; der Knopf zeigt… | `app/test/recording_test.dart`, `core/tests/recorder_tests.cpp` | audio-core (M2) |  | offen |
| #113/AK3 | Nach dem Stopp liegt die Aufnahme als MP3 in der Bibliothek, benannt nach Datum und Uhrze… | `app/test/recording_test.dart`, `core/tests/recorder_tests.cpp` | audio-core (M2) |  | offen |
| #113/AK4 | Beim ersten Mal fragt das System nach der Mikrofon-Berechtigung; wird sie verweigert, erk… | `app/test/fakes.dart`, `app/test/permission_texts_test.dart`, `app/test/recording_source_test.dart` +2 | audio-core (M2) |  | offen |
| #113/AK5 | Eine Aufnahme von 10 s mit erzeugtem Testsignal ergibt eine gültige MP3 von 10 s (± 0,1 s… | `core/tests/recorder_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #113/AK6 | Auf iPhone/iPad und im Browser ist die Mikrofon-Aufnahme nicht sichtbar | `app/test/recording_test.dart` | apps/woodshed (Integration) (M9) | Aufnahme im Browser seit #157 | entfällt |
| #113/AK7 | README (Funktionstabelle, Datenschutz) nennt die Mikrofon-Aufnahme |  |  |  | ohne Test |
| #114/AK1 | Eine Playlist lässt sich anlegen, umbenennen und löschen; beim Löschen bleiben die Titel… | `app/test/playlist_test.dart`, `app/test/playlist_view_test.dart` | apps/woodshed (domain) (M6) | `packages/storage/src/playlist.test.ts` | neu geprüft |
| #114/AK2 | Titel lassen sich einer Playlist hinzufügen (Kontextmenü und Ziehen) und aus ihr entferne… | `app/test/playlist_test.dart`, `app/test/playlist_view_test.dart` | apps/woodshed (domain) (M6) | `packages/storage/src/playlist.test.ts` | neu geprüft |
| #114/AK3 | Derselbe Titel kann in mehreren Playlists und mehrfach in einer Playlist stehen | `app/test/playlist_test.dart` | sync (M10) | `packages/storage/src/playlist.test.ts` | neu geprüft |
| #114/AK4 | Die Reihenfolge in einer Playlist lässt sich durch Ziehen ändern und bleibt nach einem Ne… | `app/test/playlist_test.dart`, `app/test/playlist_view_test.dart` | apps/woodshed (domain) (M6) | `packages/storage/src/playlist.test.ts` | neu geprüft |
| #114/AK5 | Wird eine Playlist abgespielt, folgt am Ende eines Titels automatisch der nächste; nach d… | `app/test/playlist_playback_test.dart`, `app/test/playlist_view_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/player-playback.test.ts` | neu geprüft |
| #114/AK6 | Ist bei einem Titel ein Loop aktiv, wiederholt er den Loop statt weiterzugehen | `app/test/playlist_playback_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/player-playback.test.ts` | neu geprüft |
| #114/AK7 | Wird ein Titel aus der Bibliothek gelöscht, verschwindet er aus allen Playlists | `app/test/playlist_test.dart`, `app/test/property/library_property_test.dart`, `app/test/property/sync_property_test.dart` | storage (M6) | `packages/storage/src/library-property.test.ts`, `packages/storage/src/playlist.test.ts` | neu geprüft |
| #114/AK8 | Playlists stehen in library.json; geteilte Playlists werden wie Ordner zwischen Geräten a… | `app/test/playlist_test.dart` | sync (M10) | `packages/storage/src/playlist.test.ts` | neu geprüft |
| #114/AK9 | Je Playlist lässt sich wählen: «Auf allen Geräten» (wird mit den gekoppelten Geräten abge… | `app/test/playlist_playback_test.dart`, `app/test/playlist_test.dart`, `app/test/playlist_view_test.dart` | apps/woodshed (domain) (M6) | `packages/storage/src/playlist.test.ts` | neu geprüft |
| #114/AK10 | Eine Playlist «Nur auf diesem Gerät» erscheint auf keinem anderen Gerät; wird sie wieder… | `app/test/playlist_test.dart`, `app/test/property/sync_property_test.dart` | sync (M10) | `packages/storage/src/library-mutation-cases.test.ts`, `packages/sync/src/sync-property.test.ts` | neu geprüft |
| #114/AK11 | Die Bibliothek zeigt je Playlist, ob sie geteilt ist (Symbol Wolke bzw. Gerät) |  |  |  | ohne Test |
| #114/AK12 | README (Funktionstabelle) beschreibt Playlists |  |  |  | ohne Test |
| #115/AK1 | Auf Desktop, Tablet und Phone lässt sich jederzeit zwischen Player, Üben und Metronom wec… | `app/test/areas_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #115/AK2 | Der Player zeigt Titel, Play/Pause, Springen, Position und Lautstärke, aber keine Übe-Mod… | `app/test/areas_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #115/AK3 | Ein Wechsel des Bereichs unterbricht weder die Wiedergabe noch das Metronom und ändert Po… | `app/test/areas_controller_test.dart`, `app/test/areas_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts`, `apps/woodshed/src/lib/app/areas-controller.test.ts` | neu geprüft |
| #115/AK4 | Der Bereich Metronom bietet alle Einstellungen des heutigen Metronom-Moduls | `app/test/areas_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #115/AK5 | Der Bereich Üben zeigt kein Metronom-Modul mehr; das Metronom gibt es nur im Bereich Metr… | `app/test/areas_test.dart`, `app/test/studio_design_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #115/AK6 | Titel und Metronom laufen weiterhin nicht gleichzeitig (Start des einen pausiert den ande… | `app/test/areas_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #115/AK7 | Nach einem Neustart öffnet die App den zuletzt gewählten Bereich | `app/test/areas_controller_test.dart`, `app/test/areas_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/lib/app/areas-controller.test.ts`, `packages/storage/src/library-device.test.ts` | neu geprüft |
| #115/AK8 | Der Player bietet Zufall, Zurück, Play/Pause, Weiter und Wiederholen mit den Stufen aus,… | `app/test/areas_controller_test.dart`, `app/test/areas_test.dart`, `app/test/play_queue_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/play-queue.test.ts` | neu geprüft |
| #115/AK9 | Zurück springt zum Anfang des Titels, in den ersten 3 s zum vorherigen Titel; Weiter spri… | `app/test/areas_controller_test.dart`, `app/test/areas_test.dart`, `app/test/play_queue_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/play-queue.test.ts` | neu geprüft |
| #115/AK10 | Mit Zufall werden die Titel der Liste in zufälliger Reihenfolge gespielt, jeder einmal je… | `app/test/areas_controller_test.dart`, `app/test/play_queue_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/play-queue.test.ts` | neu geprüft |
| #115/AK11 | Im Bereich Player gelten die Tastenkürzel aus der Tabelle oben; in Üben und Metronom gelt… | `app/integration_test/shortcuts_test.dart`, `app/test/areas_test.dart`, `app/test/player_service_test.dart` | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/player-service.test.ts` | neu geprüft |
| #115/AK12 | Pause im Bereich Üben hält an und setzt die Position auf den Loop-Start, ohne aktiven Loo… | `app/integration_test/app_smoke_test.dart`, `app/integration_test/shortcuts_test.dart`, `app/test/areas_test.dart` +1 | apps/woodshed (domain) (M6) | `apps/woodshed/src/lib/domain/player-service.test.ts` | neu geprüft |
| #115/AK13 | Pause im Bereich Metronom hält an und setzt eine aktive Steigerung auf ihr Start-Tempo zu… | `app/test/areas_controller_test.dart`, `app/test/areas_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #115/AK14 | Alle neuen Texte stehen in den ARB-Dateien (Englisch, Deutsch) | `app/test/areas_test.dart` | apps/woodshed (UI) (M8) | `packages/i18n/src/*.test.ts` (jeder Schlüssel in jeder Sprache) | neu geprüft |
| #115/AK15 | README (Funktionstabelle, Grössen) beschreibt die drei Bereiche | `app/test/areas_test.dart` | apps/woodshed (UI) (M8) | README beschreibt die drei Bereiche weiterhin (03.12.2026) | von Hand geprüft |
| #116/AK1 | Über das Kontextmenü eines Titels öffnet *Anfang und Ende abschneiden* eine Ansicht mit W… | `app/test/trim_view_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts`, `apps/woodshed/src/lib/app/trim-recording.test.ts`, `apps/woodshed/src/lib/ui/library-menus.test.ts` +1 | neu geprüft |
| #116/AK2 | Der Bereich zwischen den Grenzen lässt sich vor dem Kürzen probehören | `app/test/trim_test.dart`, `app/test/trim_view_test.dart` | storage (M6) | `apps/woodshed/src/lib/domain/domain-rules.test.ts`, `apps/woodshed/src/lib/domain/player-playback.test.ts` | neu geprüft |
| #116/AK3 | Vor dem Kürzen fragt die App nach, mit dem Hinweis, dass es nicht rückgängig zu machen is… | `app/test/trim_view_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #116/AK4 | Nach dem Kürzen beginnt und endet der Titel an den gewählten Stellen (Abweichung höchsten… | `app/test/web/web_core_test.dart`, `app/test/wp_trim_ffi_test.dart`, `core/tests/reference_tests.cpp` +2 | audio-core (M2) | `packages/audio-web/src/web-audio-core.test.ts` (Web; nativ: M4) | neu geprüft |
| #116/AK5 | Titel, Artist, Ordner, Playlists und Tempo bleiben erhalten | `app/test/trim_test.dart` | sync (M10) | `packages/storage/src/trim.test.ts` | neu geprüft |
| #116/AK6 | Loops werden um den abgeschnittenen Anfang verschoben, sodass sie dieselbe Stelle im Stüc… | `app/test/trim_test.dart` | sync (M10) | `packages/storage/src/track.test.ts`, `packages/storage/src/trim.test.ts` | neu geprüft |
| #116/AK7 | Der verbleibende Bereich muss mindestens 1 s lang sein, das Ende liegt immer nach dem Anf… | `app/test/trim_test.dart`, `app/test/trim_view_test.dart`, `app/test/wp_trim_ffi_test.dart` +2 | audio-core (M2) |  | offen |
| #116/AK8 | Mit Abgleich erscheint auf anderen Geräten der gekürzte Titel anstelle des alten, nicht a… | `app/test/property/sync_property_test.dart`, `app/test/trim_test.dart`, `app/test/web/web_core_test.dart` | sync (M10) | `packages/storage/src/trim.test.ts`, `packages/sync/src/sync-property.test.ts` | neu geprüft |
| #116/AK9 | Schlägt das Kürzen fehl (z. B. kein Speicherplatz), bleibt der Titel unverändert und ein… | `app/test/fakes.dart`, `app/test/trim_test.dart`, `app/test/trim_view_test.dart` | storage (M6) | `packages/storage/src/trim.test.ts` | neu geprüft |
| #116/AK10 | README (Funktionstabelle) beschreibt das Abschneiden |  |  |  | ohne Test |
| #117/AK1 | app/ios/ und app/packages/wp_core/ios/ sind entfernt, ebenso der Zweig Platform.isIOS in… |  |  |  | Issue offen |
| #117/AK2 | make test-ios und tools/ios_sim_test.sh sind entfernt. make help nennt test-ios nicht meh… |  |  |  | Issue offen |
| #117/AK3 | .github/workflows/test-quality.yml enthält keinen iOS-Build und keinen Lauf auf dem iOS-S… |  |  |  | entfällt (#117) |
| #117/AK4 | Der Hook nach dem Commit (.claude/hooks/after-commit.sh) baut bei Änderungen an Kern oder… |  |  |  | entfällt (#117) |
| #117/AK5 | Die Web-App auf iPhone und iPad verhält sich unverändert: Touch-Ziele von 44 pt, Hinweis… |  |  |  | Issue offen |
| #117/AK6 | README.md, CLAUDE.md, docs/UMBAUPLAN-FLUTTER.md (Ziel, Tabelle, Phasen 6 und 9), docs/TES… |  |  |  | Issue offen |
| #117/AK7 | make format-check, make lint und make test sind grün. |  |  |  | Issue offen |
| #118/AK1 | Nach dem Stopp liegt eine Systemton-Aufnahme als FLAC in der Bibliothek, benannt nach Dat… | `app/test/recording_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/recording-controller.test.ts` | neu geprüft |
| #118/AK2 | Eine Aufnahme von 10 s mit erzeugtem Testsignal ergibt eine gültige FLAC-Datei von 10 s (… | `core/tests/recorder_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #118/AK3 | Eine Systemton-Aufnahme von 60 s mit erzeugtem Testsignal ist höchstens halb so gross wie… | `core/tests/recorder_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #118/AK4 | Der eigene Ton von Woodshed Player bleibt ausgenommen, Hinweise bei Stille und Fehlern bl… |  |  |  | ohne Test |
| #118/AK5 | Bestehende WAV-Aufnahmen in der Bibliothek bleiben unverändert abspielbar | `app/test/recording_test.dart`, `core/tests/recorder_tests.cpp` | audio-core (M2) |  | offen |
| #118/AK6 | README (Funktionstabelle) nennt FLAC für beide Quellen |  |  |  | ohne Test |
| #119/AK1 | Die Lizenzseite enthält je einen Eintrag für libFLAC, Signalsmith Stretch, Signalsmith Li… | `app/test/core_licenses_test.dart` | Release und Doku (M11) |  | offen |
| #119/AK2 | Die Einträge erscheinen auf macOS, iPhone/iPad und im Browser, soweit die Bibliothek dort… | `app/test/core_licenses_test.dart` | Release und Doku (M11) |  | offen |
| #119/AK3 | Ein Test schlägt fehl, wenn eine Bibliothek in core/third_party/README.md steht, aber kei… | `app/test/core_licenses_test.dart` | Release und Doku (M11) |  | offen |
| #119/AK4 | README nennt die Lizenzseite als Ort der Lizenzhinweise der Kern-Bibliotheken |  |  |  | ohne Test |
| #120/AK1 | *Anfang und Ende abschneiden …* ist bei M4A/MP4-Titeln (AAC und ALAC) verfügbar; der Hinw… | `app/test/trim_test.dart`, `app/test/trim_view_test.dart` | storage (M6) | `packages/storage/src/trim.test.ts` | neu geprüft |
| #120/AK2 | Nach dem Kürzen beginnt und endet der Titel an den gewählten Stellen (Abweichung höchsten… | `app/test/web/web_core_test.dart`, `app/test/wp_trim_ffi_test.dart`, `core/tests/trim_mp4_tests.cpp` | audio-core (M2) | `packages/audio-web/src/web-audio-core.test.ts` (Web; nativ: M4) | neu geprüft |
| #120/AK3 | Die Metadaten (Titel, Artist, Album, Cover) in der Datei bleiben erhalten | `core/tests/trim_mp4_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #120/AK4 | Das Kürzen geht nativ (macOS, iPhone/iPad) und im Browser gleich, obwohl dort der Browser… | `app/test/web/web_core_test.dart`, `app/test/wp_trim_ffi_test.dart`, `core/tests/reference_tests.cpp` +2 | audio-core (M2) | `packages/audio-web/src/web-audio-core.test.ts` (Web; nativ: M4) | neu geprüft |
| #120/AK5 | Ist die Datei beschädigt oder nicht kürzbar (z. B. mehrere Audiospuren, fragmentiertes MP… | `app/test/trim_test.dart`, `core/tests/trim_mp4_tests.cpp` | audio-core (M2) |  | offen |
| #120/AK6 | Alle übrigen Abnahmekriterien von #116 (Probehören, Rückfrage, Loops, mindestens 1 s, Abg… | `app/test/trim_test.dart`, `app/test/web/web_core_test.dart` | apps/woodshed (UI) (M8) | `packages/storage/src/trim.test.ts` | neu geprüft |
| #120/AK7 | README (Funktionstabelle) nennt M4A beim Abschneiden |  |  |  | ohne Test |
| #121/AK1 | Auf eine Playlist gezogene Dateien sind danach in der Bibliothek und in der Playlist an d… | `app/test/file_drop_test.dart`, `app/test/file_drop_view_test.dart`, `app/test/web/web_file_drop_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/file-drop.test.ts` | neu geprüft |
| #121/AK2 | Ist ein Titel schon in der Bibliothek, wird keine zweite Datei gespeichert; der vorhanden… | `app/test/file_drop_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/file-drop.test.ts` | neu geprüft |
| #121/AK3 | Auf einen Ordner gezogene Dateien landen in diesem Ordner | `app/test/file_drop_test.dart`, `app/test/file_drop_view_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/file-drop.test.ts` | neu geprüft |
| #121/AK4 | Die Playlist bzw. der Ordner als Ziel wird beim Ziehen hervorgehoben, wie beim Ziehen von… | `app/test/file_drop_test.dart`, `app/test/web/web_file_drop_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/file-drop.test.ts` | neu geprüft |
| #121/AK5 | Nicht unterstützte oder beschädigte Dateien werden wie beim normalen Import gemeldet; die… | `app/test/file_drop_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/file-drop.test.ts` | neu geprüft |
| #122/AK1 | Auf dem Mac und im Browser wählt ⌘- bzw. Strg-Klick einzelne Titel aus oder ab, ⇧-Klick e… | `app/test/selection_view_test.dart`, `app/test/track_selection_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts`, `apps/woodshed/src/lib/app/track-selection.test.ts` | neu geprüft |
| #122/AK2 | Auf iPhone/iPad startet langes Drücken oder «Auswählen» einen Auswahlmodus mit Häkchen | `app/test/selection_view_test.dart`, `app/test/track_selection_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts`, `apps/woodshed/src/lib/app/track-selection.test.ts` | neu geprüft |
| #122/AK3 | Ausgewählte Titel lassen sich gemeinsam auf eine Playlist ziehen oder über das Kontextmen… | `app/test/selection_view_test.dart`, `app/test/track_selection_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/lib/app/track-selection.test.ts`, `apps/woodshed/src/lib/ui/ui-texts.test.ts`, `packages/storage/src/library-mutation-cases.test.ts` | neu geprüft |
| #122/AK4 | Ausgewählte Titel lassen sich gemeinsam in einen Ordner ziehen oder über das Kontextmenü… | `app/test/selection_view_test.dart`, `app/test/track_selection_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/lib/ui/library-drop.test.ts`, `packages/storage/src/library-mutation-cases.test.ts` | neu geprüft |
| #122/AK5 | «Löschen» für mehrere Titel fragt einmal nach und nennt die Anzahl (ICU-Mehrzahl) | `app/test/selection_view_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #122/AK6 | Escape oder ein Klick auf eine leere Fläche hebt die Auswahl auf | `app/test/selection_view_test.dart`, `app/test/track_selection_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts`, `apps/woodshed/src/lib/app/track-selection.test.ts` | neu geprüft |
| #122/AK7 | Alle neuen Texte stehen in allen ARB-Dateien | `app/test/selection_view_test.dart` | apps/woodshed (UI) (M8) | `packages/i18n/src/*.test.ts` (jeder Schlüssel in jeder Sprache) | neu geprüft |
| #122/AK8 | Die Entf- bzw. Rücktaste löscht die ausgewählten Titel, mit derselben Rückfrage wie «Lösc… | `app/test/selection_view_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #123/AK1 | Beim ersten Öffnen des Player-Bereichs ist der Abschnitt «Bibliothek» eingeklappt, die Pl… | `app/integration_test/app_smoke_test.dart`, `app/test/library_section_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #123/AK2 | Ein Klick auf den Abschnitt klappt ihn auf und wieder zu | `app/test/library_section_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts`, `packages/storage/src/library-device.test.ts` | neu geprüft |
| #123/AK3 | Der Zustand bleibt je Gerät nach einem Neustart erhalten | `app/test/library_section_test.dart` | apps/woodshed (UI) (M8) | `packages/storage/src/device-settings.test.ts` (libraryOpen je Gerät) | neu geprüft |
| #123/AK4 | Der gerade spielende Titel bleibt erreichbar, auch wenn die Bibliothek eingeklappt ist (ü… | `app/test/library_section_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #123/AK5 | Auf die eingeklappte Bibliothek lassen sich weiterhin Titel ziehen | `app/test/library_section_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/lib/ui/drop-hit.test.ts` | neu geprüft |
| #124/AK1 | Das Kontextmenü der Playlist bietet «Sortieren nach» mit denselben Kriterien wie die Bibl… | `app/test/playlist_sort_test.dart`, `app/test/playlist_view_test.dart` | apps/woodshed (domain) (M6) | `packages/storage/src/playlist-sort.test.ts` | neu geprüft |
| #124/AK2 | Nach dem Sortieren stehen die Titel in der gewählten Reihenfolge (auch mehrfach enthalten… | `app/test/playlist_sort_test.dart` | sync (M10) | `packages/storage/src/playlist-sort.test.ts` | neu geprüft |
| #124/AK3 | Die Reihenfolge lässt sich danach weiter durch Ziehen ändern | `app/test/playlist_sort_test.dart`, `app/test/playlist_view_test.dart` | apps/woodshed (domain) (M6) | `packages/storage/src/playlist-sort.test.ts` | neu geprüft |
| #124/AK4 | Eine geteilte Playlist erscheint nach dem Abgleich auf den anderen Geräten in derselben R… | `app/test/playlist_sort_test.dart` | sync (M10) | `packages/storage/src/playlist-sort.test.ts` | neu geprüft |
| #124/AK5 | Spielt gerade ein Titel der Playlist, läuft er weiter; danach folgt der nächste Titel nac… | `app/test/playlist_playback_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/lib/app/playlist-playback.test.ts` | neu geprüft |
| #124/AK6 | Alle neuen Texte stehen in allen ARB-Dateien |  |  |  | ohne Test |
| #125/AK1 | Jeder bedingt laufende Test (Dart und C++) meldet beim Überspringen einen Grund in der Te… |  |  |  | ohne Test |
| #125/AK2 | Eine Umgebungsvariable je Ressource (z. B. WP_MACOS_CORE_REQUIRED, WP_AUDIO_DEVICE_REQUIR… | `app/test/required_resource_test.dart`, `core/tests/capi_tests.cpp` | audio-core (M2) |  | offen |
| #125/AK3 | Ein Test prüft, dass bei gesetzter Pflicht und fehlender Ressource ein Fehler entsteht, u… | `app/test/required_resource_test.dart` | apps/woodshed (UI) (M8) | übersprungene Tests in CI: Playwright mit `forbidOnly`; Prüfung in CI folgt in M12 | offen |
| #125/AK4 | Die Jobs in test-quality.yml, die die Ressource haben, setzen die Variable auf 1; die FFI… | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #125/AK5 | docs/TESTS.md listet die Variablen, die betroffenen Tests und die Jobs, die sie setzen. | `app/test/test_quality_workflow_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #126/AK1 | .claude/agents/test-agent.md enthält die drei Angaben als Pflicht vor jedem neuen Test. |  |  |  | ohne Test |
| #126/AK2 | Die Anleitung nennt, was kein eigener Test wird: Code, der sich durch Lesen prüfen lässt… |  |  |  | ohne Test |
| #126/AK3 | Ausgenommen bleiben Tests zu Abnahmekriterien (#22/AK2), Regressionstests zu gefundenen F… |  |  |  | ohne Test |
| #126/AK4 | Der Bericht des Agenten nennt je neuem Test die geschützte Regel und die Änderung, die ih… |  |  |  | ohne Test |
| #126/AK5 | docs/TESTS.md beschreibt die Regel (Abschnitt «Grundsatz» oder neuer Abschnitt «Testquali… |  |  |  | ohne Test |
| #127/AK1 | Jeder Eintrag in regressions.json hat einen benannten Test, der die verkleinerte Eingabe… |  |  |  | ohne Test |
| #127/AK2 | Jede Datei in core/tests/fuzz/regressions/ mit einem echten Fund hat einen benannten Test… |  |  |  | ohne Test |
| #127/AK3 | Ein Eintrag ohne gefundenen Fehler (z. B. ein falsch formulierter Test) ist mit Begründun… |  |  |  | ohne Test |
| #127/AK4 | docs/TESTS.md (Schicht 3 und 4, Abschnitt «Gefundene Fehler») und .claude/agents/test-age… |  |  |  | ohne Test |
| #127/AK5 | regressions.json und die Fuzz-Regressionen bleiben eingecheckt und laufen weiter, gelten… |  |  |  | ohne Test |
| #128/AK1 | Die zehn langsamsten Dart-Tests (app/test/, Debug wie in CI) sind gemessen und mit Dauer… |  |  |  | ohne Test |
| #128/AK2 | Grenzen sind festgelegt, getrennt für Logik-Tests und Widget-Tests (Vorschlag: 0,1 s bzw.… |  |  |  | ohne Test |
| #128/AK3 | Ein Werkzeug unter tools/ liest die Laufzeiten aus der JSON-Ausgabe von flutter test (die… | `app/tool/slow_tests_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #128/AK4 | Das Werkzeug hat eigene Tests mit gestellten JSON-Dateien: Test unter der Grenze, darüber… | `app/tool/slow_tests_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #128/AK5 | Der Befund erscheint in der Zusammenfassung von test-quality.yml und auf der Übersichtsse… | `app/tool/report/report_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #128/AK6 | Die heute zu langsamen Tests sind schneller oder begründet; die Liste steht im Issue. |  |  |  | ohne Test |
| #129/AK1 | Am Rand zwischen Seitenleiste und Player erscheint beim Darüberfahren der Cursor zum Ände… | `app/test/sidebar_width_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #129/AK2 | Die Breite bleibt zwischen einem Minimum (Titel und Symbole lesbar) und einem Maximum (de… | `app/test/sidebar_width_test.dart`, `app/test/window_size_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts`, `apps/woodshed/src/lib/app/track-selection.test.ts` | neu geprüft |
| #129/AK3 | Die gewählte Breite bleibt je Gerät nach einem Neustart erhalten | `app/test/device_settings_test.dart`, `app/test/sidebar_width_test.dart` | storage (M6) | `packages/storage/src/device-settings.test.ts` | neu geprüft |
| #129/AK4 | Ein Doppelklick auf den Rand stellt die Standardbreite wieder her | `app/test/sidebar_width_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts`, `packages/storage/src/library-device.test.ts` | neu geprüft |
| #129/AK5 | Auf dem iPad geht dasselbe durch Ziehen mit dem Finger, sofern die Seitenleiste dort nebe… | `app/test/sidebar_width_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #130/AK1 | Beim ersten Start (ohne gespeicherte Fenstergrösse) sind in den Bereichen Player, Üben un… | `app/test/window_size_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #130/AK2 | Das Fenster passt auf den Bildschirm; auf einem kleinen Bildschirm (z. B. 1280 × 800) wir… |  |  |  | ohne Test |
| #130/AK3 | Eine Mindestgrösse verhindert, dass das Fenster so klein gezogen wird, dass Bedienelement… | `app/test/window_size_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/boot/start-appearance.test.ts` | neu geprüft |
| #130/AK4 | Eine geänderte Fenstergrösse bleibt nach einem Neustart erhalten |  |  |  | ohne Test |
| #130/AK5 | Ein Test prüft die drei Bereiche bei der Standardgrösse auf Überlauf | `app/test/window_size_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #131/AK1 | Googles Antwort im Fragment wird übernommen, auch wenn das Google-Modul erst nach dem ers… | `app/test/web/oauth_return_web_test.dart` | sync (M10) | `packages/sync/src/google/oauth-return.test.ts`, `packages/sync/src/google/google-auth-web.test.ts` | neu geprüft |
| #131/AK2 | Nach der Übernahme steht das Token weder in der Seitenadresse noch im Verlauf (Test). | `app/test/oauth_return_test.dart`, `app/test/web/oauth_return_web_test.dart` | sync (M10) | `packages/sync/src/google/oauth-return.test.ts` | neu geprüft |
| #131/AK3 | Eine Antwort mit fremdem oder fehlendem state wird weiterhin verworfen (Test). | `app/test/web/oauth_return_web_test.dart` | sync (M10) | `packages/sync/src/google/google-auth-web.test.ts` | neu geprüft |
| #131/AK4 | Von Hand: In der Web-App auf dem iPhone (Home-Bildschirm) und im Desktop-Browser bleibt d… |  |  |  | ohne Test |
| #132/AK1 | Jedes Testprogramm unter core/tests/ legt seine Dateien in einem eigenen temporären Ordne… |  |  |  | ohne Test |
| #132/AK2 | capi_tests und capi_null_backend_tests laufen parallel 30 Mal hintereinander grün (ctest… |  |  |  | ohne Test |
| #132/AK3 | Der volle Lauf der Kerntests (ctest -j 4 in core/build-asan) ist 10 Mal hintereinander gr… |  |  |  | ohne Test |
| #132/AK4 | docs/TESTS.md nennt den Fall im Abschnitt «Wackelnde Tests» und unter «Gefundene Fehler». |  |  |  | ohne Test |
| #133/AK1 | Am Desktop (Fenster breiter als 1000 pt) sind bei 1010 × 650 pt alle Bedienelemente des M… | `app/test/window_size_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #133/AK2 | Bei der Standardgrösse (1200 × 880 pt) gilt dasselbe weiterhin | `app/test/window_size_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #133/AK3 | Auf Tablet und Phone bleibt das Metronom wie heute (scrollbar, eine bzw. zwei Spalten) | `app/test/window_size_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #133/AK4 | Mit eingeschalteter und ausgeschalteter Steigerung ändert sich die Höhe nicht so, dass et… | `app/test/window_size_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #133/AK5 | Ein Test prüft den Bereich Metronom bei Mindestgrösse auf Scrollen und Überlauf | `app/test/window_size_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #134/AK1 | Die Ursache ist benannt (z. B. Zustand der Sondertasten auf dem echten Mac, wenn die App… |  |  |  | ohne Test |
| #134/AK2 | Der Test besteht 10 Läufe nacheinander, auch wenn die App nicht in den Vordergrund kommt |  |  |  | ohne Test |
| #134/AK3 | Der Test prüft weiterhin ⌥S und ⌥R (keine Abschwächung) |  |  |  | ohne Test |
| #135/AK1 | Der Titel «Bibliothek» ist bei jeder Breite der Seitenleiste von 260 bis 480 pt mindesten… | `app/test/window_size_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #135/AK2 | Alle Funktionen der fünf Knöpfe bleiben bei jeder dieser Breiten erreichbar, ohne Überlauf | `app/test/window_size_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #135/AK3 | Knöpfe am iPad bleiben mindestens 44 × 44 pt gross | `app/test/window_size_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #136/AK1 | Die Ursache ist benannt (welcher Schritt einen Loop mit Anfang ≥ Ende erzeugt oder durchl… |  |  |  | ohne Test |
| #136/AK2 | Nach jeder Änderung und nach dem Kürzen gilt für jeden Loop 0 ≤ Anfang < Ende ≤ Dauer; ei… | `app/test/property/library_property_test.dart`, `app/test/trim_test.dart` | storage (M6) | `packages/storage/src/library-property.test.ts`, `packages/storage/src/track.test.ts`, `packages/storage/src/trim.test.ts` | neu geprüft |
| #136/AK3 | Beide Fallseeds stehen in test/property/regressions.json, je mit benanntem Regressionstes… |  |  |  | ohne Test |
| #136/AK4 | Der Zufallstest besteht mit Lauf-Seed 45159576773 und 3000 Fällen |  |  |  | ohne Test |
| #137/AK1 | Die Ursache ist benannt (welche Folge zu verschiedenen Ständen führt und warum) |  |  |  | ohne Test |
| #137/AK2 | Alle Geräte haben nach dem letzten Abgleich denselben Stand | `app/test/property/sync_property_test.dart` | sync (M10) | `packages/sync/src/sync-property.test.ts` | neu geprüft |
| #137/AK3 | Der Fallseed steht in test/property/regressions.json mit benanntem Regressionstest (#127) |  |  |  | ohne Test |
| #137/AK4 | Der Zufallstest besteht mit Lauf-Seed 45159576773 und 900 Fällen |  |  |  | ohne Test |
| #138/AK1 | Geklärt ist, warum CI andere Mutanten erzeugt oder erkennt als lokal (Plattform, Mull-Ver… | `app/tool/mutants_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #138/AK2 | Jeder der 15 Mutanten ist durch einen Test erkannt oder mit Begründung so ausgenommen, da… | `app/test/google_drive_details_test.dart`, `core/tests/trim_tests.cpp` | audio-core (M2) |  | offen |
| #138/AK3 | Die Zeitüberschreitungen der Dart-Mutanten sind untersucht; der Job bleibt unter seiner Z… | `app/tool/mutants_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #138/AK4 | Der nächste nächtliche Lauf nach der Umsetzung ist im Job «Mutation tests» grün |  |  |  | ohne Test |
| #139/AK1 | Ein Push eines Tags v* erzeugt einen Release-Entwurf mit diesem Tag und den Paketen macOS… | `app/tool/release_test.dart` | Release und Doku (M11) |  | offen |
| #139/AK2 | Die Dateinamen enthalten App-Name, Version und Plattform (z. B. WoodshedPlayer-0.9.0-maco… | `app/tool/release_test.dart` | Release und Doku (M11) |  | offen |
| #139/AK3 | Jedes Paket enthält die Lizenz und die Lizenzhinweise (MIT, Schriften, Kern-Bibliotheken,… | `app/tool/release_test.dart` | Release und Doku (M11) |  | offen |
| #139/AK4 | Der Dialog «Über Woodshed Player» zeigt in jedem Paket Version und Tag des Release | `app/tool/release_test.dart` | Release und Doku (M11) |  | offen |
| #139/AK5 | Release Notes: CHANGELOG.md (Deutsch) ist massgebend, CHANGELOG.en.md übersetzt jede Vers… | `app/tool/release_test.dart` | Release und Doku (M11) |  | offen |
| #139/AK6 | Ein Werkzeug (tools/changelog) prüft, dass beide Sprachen dieselben Versionen, Abschnitte… | `app/tool/release_test.dart` | Release und Doku (M11) |  | offen |
| #139/AK7 | Fehlt die Version des Tags in einer Sprache, bricht der Workflow vor dem Paketbau ab und… | `app/tool/release_test.dart` | Release und Doku (M11) |  | offen |
| #139/AK8 | Die Beschreibung des Release-Entwurfs kommt aus dem Werkzeug (Englisch offen, Deutsch auf… | `app/tool/release_test.dart` | Release und Doku (M11) |  | offen |
| #139/AK9 | Die bisherigen Versionen 0.8.0 bis 0.8.2 stehen nachträglich in beiden Dateien | `app/tool/release_test.dart` | Release und Doku (M11) |  | offen |
| #139/AK10 | Schlägt ein Plattform-Build fehl, entsteht kein Release-Entwurf; der Lauf ist rot und nen… | `app/tool/release_test.dart` | Release und Doku (M11) |  | offen |
| #139/AK11 | Das README beschreibt im Abschnitt «Installation», wo die Pakete liegen und wie man die u… | `app/tool/release_test.dart` | Release und Doku (M11) |  | offen |
| #139/AK12 | Der Workflow nutzt nur kostenlose GitHub-Runner und keine neuen Secrets | `app/tool/release_test.dart` | Release und Doku (M11) |  | offen |
| #140/AK1 | woodshed play --title "<Titel>" --artist "<Artist>" lädt den passenden Titel der Biblioth… | `app/test/command_line_test.dart`, `core/tests/cli_tests.cpp` | audio-core (M2) |  | offen |
| #140/AK2 | --artist ist optional. Ohne ihn genügt der Titel, solange er eindeutig ist. | `app/test/command_line_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/command-line.test.ts` | neu geprüft |
| #140/AK3 | Passt kein Titel, gibt der Befehl eine Fehlermeldung aus, endet mit einem Exit-Code ungle… | `app/test/command_line_test.dart`, `core/tests/cli_tests.cpp` | audio-core (M2) |  | offen |
| #140/AK4 | Passen mehrere Titel, nennt der Befehl die Treffer mit Titel und Artist, endet mit einem… | `app/test/command_line_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/command-line.test.ts` | neu geprüft |
| #140/AK5 | woodshed record --title "<Titel>" --artist "<Artist>" macht die Aufnahme scharf. Der Befe… | `app/test/command_line_test.dart`, `app/test/recording_controller_test.dart`, `app/test/recording_test.dart` +1 | audio-core (M2) |  | offen |
| #140/AK6 | Die Quelle wählt --source system/mic. Ohne Angabe gilt die zuletzt in der App gewählte Qu… | `app/test/command_line_test.dart`, `app/test/recording_controller_test.dart`, `core/tests/cli_tests.cpp` | audio-core (M2) |  | offen |
| #140/AK7 | Im Zustand «scharf» nimmt die App den Ton der Quelle laufend auf, speichert aber nichts,… | `core/tests/sound_gate_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #140/AK8 | Sobald der Pegel die Schwelle überschreitet, beginnt die Aufnahme. Die gespeicherte Datei… | `core/tests/sound_gate_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #140/AK9 | Bleibt der Pegel 5 s ununterbrochen unter der Schwelle, endet die Aufnahme von selbst. Di… | `app/test/recording_controller_test.dart`, `core/tests/sound_gate_tests.cpp` | audio-core (M2) |  | offen |
| #140/AK10 | Pausen unter 5 s beenden die Aufnahme nicht. Ein Beispiel: Ton 2 s, Stille 4 s, Ton 2 s e… | `core/tests/sound_gate_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #140/AK11 | Die Pausendauer lässt sich mit --silence <Sekunden> ändern, die Schwelle mit --threshold… | `app/test/command_line_test.dart`, `core/tests/capi_tests.cpp`, `core/tests/sound_gate_tests.cpp` | audio-core (M2) |  | offen |
| #140/AK12 | Die fertige Aufnahme liegt als neuer Titel in der Bibliothek, mit dem mitgegebenen Titel… | `app/test/command_line_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/command-line.test.ts` | neu geprüft |
| #140/AK13 | --year <Jahr> schreibt das Jahr in die Metadaten des neuen Titels (vierstellig, z. B. 193… |  |  |  | ohne Test |
| #140/AK14 | Der Befehl wartet bis zum Ende der Aufnahme und gibt dann Titel, Dauer und den Exit-Code… | `app/test/command_line_test.dart`, `app/test/recording_controller_test.dart`, `core/tests/cli_tests.cpp` | audio-core (M2) |  | offen |
| #140/AK15 | Ctrl-C im Zustand «scharf» bricht ab, ohne einen Titel anzulegen. Ctrl-C während der Aufn… | `app/test/command_line_test.dart`, `app/test/recording_controller_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/command-line.test.ts`, `apps/woodshed/src/lib/app/recording-controller.test.ts` | neu geprüft |
| #140/AK16 | Fehlt die Berechtigung für Systemton oder Mikrofon, nennt der Befehl die Stelle in den Sy… | `app/test/command_line_test.dart`, `core/tests/cli_tests.cpp`, `tools/smoke_cli.sh` | audio-core (M2) |  | offen |
| #140/AK17 | Die Befehle funktionieren bei laufender und bei geschlossener App. Ist die App geschlosse… | `app/test/command_line_test.dart`, `app/test/recording_controller_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/command-line.test.ts`, `apps/woodshed/src/lib/app/recording-controller.test.ts` | neu geprüft |
| #140/AK18 | Läuft schon eine Aufnahme, lehnt record mit einer Meldung ab. | `app/test/command_line_script_test.dart`, `core/tests/cli_tests.cpp` | audio-core (M2) |  | offen |
| #140/AK19 | woodshed --help und woodshed <Befehl> --help beschreiben Befehle und Optionen. | `app/tool/network_free_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #140/AK20 | Der Befehl öffnet keine Netzwerkverbindung, er steuert nur die App lokal. | `core/tests/sound_gate_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #140/AK21 | Unit-Tests mit erzeugtem Audio (Sinus und Stille) prüfen den Start 1 s vor dem ersten Ton… |  |  |  | ohne Test |
| #140/AK22 | Die README (Funktionstabelle) beschreibt die Kommandozeile, auch wie man sie installiert. |  |  |  | ohne Test |
| #141/AK1 | Ein Titel hat das Metadatum «Jahr» (vierstellig oder leer). Es steht in library.json und… | `app/test/library_year_test.dart`, `app/test/year_test.dart` | storage (M6) | `packages/storage/src/library-year.test.ts`, `packages/storage/src/track.test.ts` | neu geprüft |
| #141/AK2 | Beim Import liest die App das Jahr aus dem Tag: bei MP3 aus ID3v2.3 TYER bzw. ID3v2.4 TDR… | `app/test/library_year_test.dart`, `app/test/year_test.dart` | storage (M6) | `packages/storage/src/library-year.test.ts`, `packages/storage/src/metadata.test.ts` | neu geprüft |
| #141/AK3 | Titel, die schon in der Bibliothek liegen, bekommen das Jahr einmal aus ihrer Datei nachg… | `app/test/library_year_test.dart`, `app/test/year_test.dart` | storage (M6) | `packages/storage/src/device-settings.test.ts`, `packages/storage/src/library-year.test.ts` | neu geprüft |
| #141/AK4 | Sind ein oder mehrere Titel ausgewählt, bietet das Kontextmenü «Exportieren …» an. Danach… | `app/test/export_test.dart`, `app/test/export_view_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/ui/export-flow.test.ts`, `apps/woodshed/src/lib/ui/library-menus.test.ts` | neu geprüft |
| #141/AK5 | Der Dateiname ist «Titel - Artist - Jahr.mp3». Fehlt Artist oder Jahr, fällt der Teil mit… | `app/test/export_test.dart` | apps/woodshed (Integration) (M9) | `packages/storage/src/export-name.test.ts` | neu geprüft |
| #141/AK6 | Zeichen, die in Dateinamen nicht erlaubt sind (/, :), werden durch - ersetzt. Leerzeichen… |  |  |  | ohne Test |
| #141/AK7 | Gibt es den Namen im Zielordner schon, oder kommt er im selben Export zweimal vor, wird «… | `app/test/export_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/mp3-exporter.test.ts`, `packages/storage/src/export-name.test.ts` | neu geprüft |
| #141/AK8 | Die MP3-Datei trägt Titel, Artist, Album und Jahr als ID3v2-Tag, so weit sie gesetzt sind. | `app/test/export_test.dart`, `core/tests/mp3_export_tests.cpp` | audio-core (M2) |  | offen |
| #141/AK9 | Ist der Titel schon eine MP3-Datei, wird der Ton unverändert übernommen, ohne neue Kodier… | `app/test/export_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/mp3-exporter.test.ts`, `packages/storage/src/id3-tag.test.ts` | neu geprüft |
| #141/AK10 | Andere Formate (WAV, FLAC, M4A, Aufnahmen) werden als MP3 mit mindestens 192 kbit/s und 4… | `app/test/export_test.dart`, `app/test/mp3_ffi_test.dart`, `core/tests/mp3_export_tests.cpp` | audio-core (M2) |  | offen |
| #141/AK11 | Exportiert wird die Originaldatei: Tempo, Loop und Kürzung aus der App werden nicht angew… | `app/test/export_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/mp3-exporter.test.ts` | neu geprüft |
| #141/AK12 | Bei mehreren Titeln zeigt die App den Fortschritt (n von m), und der Export lässt sich ab… | `app/test/export_test.dart`, `app/test/export_view_test.dart`, `app/test/mp3_ffi_test.dart` +1 | audio-core (M2) |  | offen |
| #141/AK13 | Am Ende meldet die App, wie viele Titel exportiert wurden. Ein Titel, der scheitert, wird… | `app/test/export_test.dart`, `app/test/export_view_test.dart`, `core/tests/mp3_export_tests.cpp` | audio-core (M2) |  | offen |
| #141/AK14 | Ein Titel, der nur in der Cloud liegt, wird für den Export zuerst geladen. Gelingt das ni… | `app/test/export_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/mp3-exporter.test.ts` | neu geprüft |
| #141/AK15 | Die MP3-Bibliothek liegt nicht als Binärdatei im Repo. Ein Skript im Repo baut sie aus de… |  |  |  | ohne Test |
| #141/AK16 | Die App lädt die Bibliothek erst beim Export. Fehlt sie, startet die App normal, und der… | `app/test/mp3_ffi_test.dart`, `core/tests/mp3_export_tests.cpp` | audio-core (M2) |  | offen |
| #141/AK17 | Lizenztext, Version und Quelle der Bibliothek stehen im Repo und in den Hinweisen der App. | `app/test/core_licenses_test.dart` | Release und Doku (M11) |  | offen |
| #141/AK18 | Unit-Tests prüfen den Dateinamen (alle vier Fälle, unerlaubte Zeichen, Nummern bei Doppel… |  |  |  | ohne Test |
| #141/AK19 | Die README (Funktionstabelle) beschreibt den Export und das Jahr. |  |  |  | ohne Test |
| #142/AK1 | make mutants-diff mit MUTANTS_JOBS=4 scheitert nicht mehr an gleichzeitig gebauten Native… | `app/tool/mutants_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #142/AK2 | Scheitert ein Basislauf trotzdem an etwas anderem als einem Test (Flutter-Werkzeug, Datei… | `app/tool/mutants_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #142/AK3 | Ein Test in app/tool/mutants_test.dart deckt die Änderung ab. |  |  |  | ohne Test |
| #142/AK4 | docs/TESTS.md beschreibt das Verhalten, falls sich der Ablauf für den Nutzer ändert. |  |  |  | ohne Test |
| #143/AK1 | Zwei gleichnamige Titel ohne Ordner und im selben Ordner werden beide angezeigt, ohne Feh… | `app/test/same_names_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #143/AK2 | Zwei gleichnamige Titel erscheinen beide im Suchergebnis, ohne Fehler. | `app/test/same_names_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #143/AK3 | Zwei gleichnamige Ordner werden beide mit ihren Titeln angezeigt, ohne Fehler. | `app/test/same_names_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #143/AK4 | Zwei gleichnamige, aufgeklappte Playlists werden beide mit ihren Einträgen angezeigt, ohn… | `app/test/same_names_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/e2e/parity.spec.ts` | neu geprüft |
| #143/AK5 | Auswahl, Auf- und Zuklappen und Ziehen verhalten sich wie bisher (bestehende Tests grün). |  |  |  | ohne Test |
| #144/AK1 | Bei deutscher Systemsprache ist die Menüleiste unter macOS deutsch (App-Menü, Bearbeiten,… | `app/test/fakes.dart`, `app/test/menu_bar_test.dart`, `app/test/support_rules_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src-tauri/src/desktop.rs`, `apps/woodshed/src/lib/ui/app-menu-bar.test.ts`, `packages/platform/src/tauri/tauri.test.ts` | neu geprüft |
| #144/AK2 | app/ios/Runner/Info.plist nennt en und de als unterstützte Sprachen. Ein Test prüft, dass… | `app/test/l10n_test.dart` | platform (M9) | `apps/woodshed/src/boot/start-appearance.test.ts` | neu geprüft |
| #144/AK3 | In der Web-App entspricht das Attribut lang von <html> der angezeigten Sprache der App. | `app/test/l10n_test.dart`, `app/test/web/document_language_web_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/e2e/document-language.spec.ts` | neu geprüft |
| #144/AK4 | Der Test gegen feste Oberflächentexte prüft alle Dart-Dateien unter app/lib, ausser den e… | `app/test/l10n_test.dart` | apps/woodshed (UI) (M8) | `tools/eslint/rules.test.js` (R-A4 über alle Oberflächendateien), `make lint-ts` | neu geprüft |
| #144/AK5 | README.md nennt bei der Sprache, dass auch die Menüleiste und die Rückfragen des Systems… |  |  |  | ohne Test |
| #145/AK1 | README.md ist englisch, README.de.md deutsch. Beide verweisen ganz oben aufeinander (z. B… | `app/test/readme_test.dart` | Release und Doku (M11) |  | offen |
| #145/AK2 | Beide haben dieselben Abschnitte in derselben Reihenfolge: Kurzbeschreibung, Screenshots,… | `app/test/readme_test.dart` | Release und Doku (M11) |  | offen |
| #145/AK3 | Oben stehen App-Icon, Name, ein Satz zum Zweck, Links zur Web-App und zu den Releases sow… | `app/test/readme_test.dart` | Release und Doku (M11) |  | offen |
| #145/AK4 | Die Screenshots sind die bestehenden aus docs/screenshots/ (hell und dunkel, Desktop, Tab… | `app/test/readme_test.dart` | Release und Doku (M11) |  | offen |
| #145/AK5 | «Installation» nennt die Pakete (WoodshedPlayer-<Version>-macos.dmg, WoodshedPlayer-<Vers… |  |  |  | ohne Test |
| #145/AK6 | «Datenschutz» fasst zusammen: lokal, kein Konto nötig, kein Tracking, Netzwerk nur für de… | `app/test/readme_test.dart` | Release und Doku (M11) |  | offen |
| #145/AK7 | Die deutsche Fassung folgt den Sprachregeln aus CLAUDE.md («ss», Anrede «Du»). |  |  |  | ohne Test |
| #145/AK8 | Funktionstabelle, Kommandozeile im Detail, Technik, Release-Ablauf, Starten des Swift-Alt… | `app/test/readme_test.dart` | Release und Doku (M11) |  | offen |
| #145/AK9 | Die Tests, die bisher Text in README.md prüfen (#115/AK15, #139/AK11, #140/AK18 und AK21)… |  |  |  | ohne Test |
| #145/AK10 | CLAUDE.md nennt, wo Funktionstabelle und Datenschutz nachzuführen sind und dass README.md… |  |  |  | ohne Test |
| #145/AK11 | Alle relativen Links und Bilder in beiden READMEs und den neuen Dateien unter docs/ zeige… | `app/test/readme_test.dart` | Release und Doku (M11) |  | offen |
| #145/AK12 | make format-check und make lint laufen ohne Fehler. |  |  |  | ohne Test |
| #146/AK1 | Im Kontextmenü eines Ordners gibt es *Neuer Unterordner*; der neue Ordner liegt im gewähl… | `app/test/subfolders_test.dart`, `app/test/subfolders_view_test.dart` | storage (M6) | `packages/storage/src/subfolders.test.ts` | neu geprüft |
| #146/AK2 | Unterordner werden eingerückt unter ihrem Ordner angezeigt und lassen sich einzeln auf- u… | `app/test/subfolders_model_test.dart`, `app/test/subfolders_test.dart`, `app/test/subfolders_view_test.dart` | storage (M6) | `packages/storage/src/device-settings.test.ts`, `packages/storage/src/subfolders.test.ts` | neu geprüft |
| #146/AK3 | Ein Ordner lässt sich per Ziehen (am iPhone: lange drücken) in einen anderen Ordner oder… | `app/test/subfolders_test.dart`, `app/test/subfolders_view_test.dart` | storage (M6) | `packages/storage/src/subfolders.test.ts` | neu geprüft |
| #146/AK4 | Ein Ordner lässt sich nicht in sich selbst oder in einen seiner Unterordner verschieben (… | `app/test/subfolders_test.dart`, `app/test/subfolders_view_test.dart` | storage (M6) | `packages/storage/src/subfolders.test.ts` | neu geprüft |
| #146/AK5 | *Löschen* eines Ordners mit Unterordnern nennt in der Rückfrage die Zahl der betroffenen… | `app/test/subfolders_test.dart`, `app/test/subfolders_view_test.dart` | storage (M6) | `packages/storage/src/subfolders.test.ts` | neu geprüft |
| #146/AK6 | Gleichnamige Ordner in verschiedenen Elternordnern sind erlaubt und führen zu keinem Abst… | `app/test/subfolders_test.dart`, `app/test/subfolders_view_test.dart` | storage (M6) | `packages/storage/src/subfolders.test.ts` | neu geprüft |
| #146/AK7 | Eine bestehende library.json ohne Unterordner wird unverändert gelesen; alle bisherigen O… | `app/test/subfolders_model_test.dart`, `app/test/subfolders_test.dart` | storage (M6) | `packages/storage/src/subfolders.test.ts`, `packages/storage/src/track.test.ts` | neu geprüft |
| #146/AK8 | Der Abgleich (Drive und gekoppelte Geräte) überträgt die Ordnerstruktur; gleichzeitiges V… |  |  |  | ohne Test |
| #146/AK9 | Unit-Tests für Baum, Verschieben, Zyklusschutz, Löschen und Lesen alter Dateien | `app/test/subfolders_test.dart` | storage (M6) | `packages/storage/src/folder-tree.test.ts` | neu geprüft |
| #146/AK10 | docs/FUNKTIONEN.md nachgeführt |  |  |  | ohne Test |
| #147/AK1 | In den Bereichen *Üben* und *Metronom* gibt es einen Schalter «Scharf» (nur Mac; auf iPho… | `app/test/armed_switch_test.dart`, `app/test/practice_recording_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/practice-recording.test.ts` | neu geprüft |
| #147/AK2 | Ist der Schalter an, startet eine Aufnahme, sobald der Mikrofonpegel die Schwelle übersch… | `app/test/practice_recording_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/practice-recording.test.ts` | neu geprüft |
| #147/AK3 | Eine Aufnahme endet von selbst, wenn der Pegel die eingestellte Stille-Dauer lang ununter… | `app/test/practice_recording_test.dart`, `core/tests/sound_gate_tests.cpp` | audio-core (M2) |  | offen |
| #147/AK4 | Die Leertaste wirkt wie bisher als Play/Pause des Bereichs und beendet zugleich eine lauf… | `app/test/armed_switch_test.dart`, `app/test/practice_recording_test.dart`, `core/tests/sound_gate_tests.cpp` | audio-core (M2) |  | offen |
| #147/AK5 | Nach dem Ende einer Aufnahme bleibt der Schalter an; der nächste Ton über der Schwelle st… | `app/test/practice_recording_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/practice-recording.test.ts` | neu geprüft |
| #147/AK6 | Ausschalten des Schalters beendet und speichert eine laufende Aufnahme; ohne laufende Auf… | `app/test/armed_switch_test.dart`, `app/test/practice_recording_test.dart`, `core/tests/sound_gate_tests.cpp` | audio-core (M2) |  | offen |
| #147/AK7 | Jede Aufnahme wird als FLAC wie bisher gespeichert und liegt als Titel in der Bibliothek… | `app/test/practice_recording_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/practice-recording.test.ts`, `apps/woodshed/src/lib/app/recording-controller.test.ts`, `packages/storage/src/subfolders.test.ts` | neu geprüft |
| #147/AK8 | Name der Aufnahme: im Bereich *Üben* mit geladenem Titel «<Titel> <HH:MM:SS>» (Startzeit)… | `app/test/practice_recording_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/practice-recording.test.ts`, `apps/woodshed/src/lib/app/recording-controller.test.ts` | neu geprüft |
| #147/AK9 | Schwelle (−60 bis 0 dBFS, Standard −30 dBFS) und Stille-Dauer (1 bis 30 s, Standard 5 s)… | `app/test/armed_switch_test.dart`, `app/test/device_settings_test.dart`, `app/test/practice_recording_test.dart` | storage (M6) | `packages/storage/src/device-settings.test.ts` | neu geprüft |
| #147/AK10 | Der Schalter zeigt unterscheidbar «scharf» und «nimmt auf», dazu Pegel und während der Au… | `app/test/armed_switch_test.dart`, `app/test/practice_recording_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/practice-recording.test.ts`, `apps/woodshed/src/lib/ui/recording-texts.test.ts` | neu geprüft |
| #147/AK11 | Während der Schalter an ist, sind der Aufnahme-Knopf und woodshed record gesperrt (mit Hi… | `app/test/armed_switch_test.dart`, `app/test/practice_recording_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/command-line.test.ts`, `apps/woodshed/src/lib/app/practice-recording.test.ts`, `apps/woodshed/src/lib/app/recording-controller.test.ts`, `apps/woodshed/src/lib/ui/recording-texts.test.ts` | neu geprüft |
| #147/AK12 | Ist der Mikrofonzugriff verweigert, geht der Schalter wieder aus und ein Hinweis nennt *S… | `app/test/armed_switch_test.dart`, `app/test/practice_recording_test.dart`, `app/test/recording_desktop_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/practice-recording.test.ts`, `apps/woodshed/src/lib/app/recording-controller.test.ts`, `apps/woodshed/src/lib/ui/recording-texts.test.ts` | neu geprüft |
| #147/AK13 | Unit-Tests für Start mit Vorlauf, Ende nach Stille mit Nachlauf 1 s, Ende per Leertaste,… |  |  |  | ohne Test |
| #147/AK14 | Alle neuen Texte in allen ARB-Dateien; docs/FUNKTIONEN.md (Funktionen und Datenschutz) un… |  |  |  | ohne Test |
| #148/AK1 | Das Menü «Hilfe» am Mac enthält *Woodshed Player-Hilfe* (⌘?) und *Tastenkürzel*; das Such… | `app/test/help_test.dart` | Release und Doku (M11) |  | offen |
| #148/AK2 | Auf iPhone/iPad und im Web (ohne Menüleiste) sind Hilfe und Tastenkürzel über einen sicht… | `app/test/help_test.dart` | Release und Doku (M11) |  | offen |
| #148/AK3 | Die Taste ? öffnet die Tastenkürzel, ausser beim Tippen in einem Textfeld | `app/test/help_test.dart` | Release und Doku (M11) |  | offen |
| #148/AK4 | Bereiche Player, Üben und Metronom und der Wechsel dazwischen | `app/test/help_test.dart` | Release und Doku (M11) |  | offen |
| #148/AK5 | Player: Steuerung mit Zufall, Zurück, Weiter, Wiederholen, Lautstärke |  |  |  | ohne Test |
| #148/AK6 | Bibliothek: Titel hinzufügen (auch per Ziehen), Ordner, Sortierung, Suchen, Titel und Art… |  |  |  | ohne Test |
| #148/AK7 | Üben: Wellenform, Loop mit S/E-Markern, Tempo ohne Tonhöhenänderung, Anfang und Ende absc… |  |  |  | ohne Test |
| #148/AK8 | Metronom: Taktart, Unterteilung, Tap-Tempo, automatische Tempo-Steigerung (nach Zeit und… |  |  |  | ohne Test |
| #148/AK9 | Abgleich: zwischen gekoppelten Geräten und über Google Drive, mit dem Hinweis, dass ohne… |  |  |  | ohne Test |
| #148/AK10 | Darstellung (Hell, Dunkel, System) und Sprache (folgt dem System) |  |  |  | ohne Test |
| #148/AK11 | Nur am Mac: Aufnahme (Systemton, Mikrofon), Export als MP3, Kommandozeile woodshed |  |  |  | ohne Test |
| #148/AK12 | Nur im Web: Installieren auf dem Home-Bildschirm, Start ohne Verbindung, Audio-Cache |  |  |  | ohne Test |
| #148/AK13 | Abschnitte zu Funktionen, die es auf der Plattform nicht gibt, erscheinen dort nicht | `app/test/help_test.dart` | Release und Doku (M11) |  | offen |
| #148/AK14 | Die Übersicht zeigt alle Kürzel, nach Bereich gruppiert, mit ⌘ auf macOS und iPad, sonst… | `app/test/help_test.dart` | Release und Doku (M11) |  | offen |
| #148/AK15 | Ein Test schlägt fehl, wenn ein in der App wirksames Kürzel in der Übersicht fehlt oder d… | `app/test/help_test.dart` | Release und Doku (M11) |  | offen |
| #148/AK16 | Alle Texte der Hilfe und der Übersicht stehen in den ARB-Dateien; die Hilfe ist in jeder… | `app/test/help_test.dart` | Release und Doku (M11) |  | offen |
| #148/AK17 | Die Hilfe erscheint in der Sprache der Oberfläche; fehlt die Systemsprache, englisch | `app/test/help_test.dart` | Release und Doku (M11) |  | offen |
| #148/AK18 | Die Hilfe braucht kein Netzwerk; es wird nichts nachgeladen | `app/test/help_test.dart` | Release und Doku (M11) |  | offen |
| #148/AK19 | Widget-Tests mit fest gesetzter Sprache: Menüeinträge vorhanden, Hilfe und Übersicht öffn… |  |  |  | ohne Test |
| #148/AK20 | docs/FUNKTIONEN.md und beide READMEs nachgeführt; dabei fehlt heute in der Zeile «Üben un… | `app/test/help_test.dart` | Release und Doku (M11) |  | offen |
| #149/AK1 | Ohne gespeicherte Darstellung (erster Start, neue Bibliothek) startet die App in *Dunkel*… | `app/test/appearance_parse_test.dart`, `app/test/appearance_test.dart` | storage (M6) | `packages/storage/src/library-files.test.ts` | neu geprüft |
| #149/AK2 | Ist der gespeicherte Wert unlesbar oder unbekannt, gilt *Dunkel* (bisher *System*) | `app/test/appearance_parse_test.dart`, `app/test/appearance_test.dart` | storage (M6) | `packages/storage/src/library-files.test.ts` | neu geprüft |
| #149/AK3 | Eine gewählte Darstellung (*System*, *Hell* oder *Dunkel*) bleibt nach einem Neustart erh… | `app/test/appearance_parse_test.dart`, `app/test/appearance_test.dart` | storage (M6) | `packages/storage/src/library-files.test.ts` | neu geprüft |
| #149/AK4 | Bestehende Bibliotheken behalten ihren gespeicherten Wert; auch ein gespeichertes *System… | `app/test/appearance_parse_test.dart`, `app/test/appearance_test.dart` | storage (M6) | `packages/storage/src/library-files.test.ts` | neu geprüft |
| #149/AK5 | Beim Start der App ist kein heller Zwischenzustand zu sehen, solange *Dunkel* gilt (Fenst… | `app/test/appearance_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/boot/start-appearance.test.ts` | neu geprüft |
| #149/AK6 | Unit-Tests für Standardwert, unlesbaren Wert und gespeicherte Wahl |  |  |  | ohne Test |
| #149/AK7 | docs/FUNKTIONEN.md (Zeile «Darstellung») nachgeführt |  |  |  | ohne Test |
| #150/AK1 | Die Ursache ist gefunden und im Issue beschrieben |  |  |  | ohne Test |
| #150/AK2 | MenuBarTests laufen zehnmal hintereinander grün (z. B. mit .serialized für die Suite oder… |  |  |  | ohne Test |
| #150/AK3 | Die Prüfungen von #144/AK1 und #148/AK1 bleiben unverändert erhalten |  |  |  | ohne Test |
| #151/AK1 | Läuft die App als Test-Host der RunnerTests, startet der Dart-Teil nicht. Es gibt keinen… | `app/test/test_host_test.dart` | apps/woodshed (Integration) (M9) | kein Swift-Test-Host in Tauri | entfällt |
| #151/AK2 | Ein Lauf der RunnerTests zeigt keine Abfrage für Schlüsselbund oder Mikrofon, auch nicht… |  |  |  | ohne Test |
| #151/AK3 | Alle bestehenden RunnerTests laufen grün, auch die Tests, die das Hauptfenster brauchen (… |  |  |  | ohne Test |
| #151/AK4 | Ein Test prüft, dass die App im Test-Host-Modus läuft und der Dart-Teil nicht gestartet i… |  |  |  | ohne Test |
| #151/AK5 | Ohne Test-Host startet die App wie bisher (Release-Build, Rauchtest tools/smoke_app.sh). | `app/test/test_host_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/smoke.test.ts`, `apps/woodshed/src-tauri/src/smoke.rs`, `tools/smoke_app.sh` | neu geprüft |
| #152/AK1 | Bei *Dunkel* ist die Titelleiste dunkel, bei *Hell* hell, jeweils unabhängig von der Syst… | `app/test/appearance_test.dart` | apps/woodshed (UI) (M8) | `packages/platform/src/tauri/tauri.test.ts`, `apps/woodshed/src/lib/app/app-controller.test.ts` | neu geprüft |
| #152/AK2 | Bei *System* folgt die Titelleiste der Systemeinstellung, auch bei laufender App | `app/test/appearance_test.dart` | apps/woodshed (UI) (M8) | `packages/platform/src/tauri/tauri.test.ts`, `apps/woodshed/src/lib/app/app-controller.test.ts` | neu geprüft |
| #152/AK3 | Ein Wechsel der Darstellung in der App gilt sofort auch für die Titelleiste | `app/test/appearance_test.dart` | apps/woodshed (UI) (M8) | `packages/platform/src/tauri/tauri.test.ts`, `apps/woodshed/src/lib/app/app-controller.test.ts` | neu geprüft |
| #152/AK4 | Beim Start ist die Titelleiste dunkel, bis die gespeicherte Wahl geladen ist (wie der Fen… | `app/test/appearance_test.dart` | apps/woodshed (UI) (M8) | `apps/woodshed/src/boot/start-appearance.test.ts` | neu geprüft |
| #152/AK5 | Tests (Swift-RunnerTests bzw. Flutter) für die Zuordnung Darstellung → Titelleiste | `app/test/appearance_test.dart` | apps/woodshed (UI) (M8) | `packages/platform/src/tauri/tauri.test.ts`, `apps/woodshed/src/lib/app/app-controller.test.ts` | neu geprüft |
| #153/AK1 | Der Mutationsjob der Nacht baut LAME und läuft mit WP_LAME_REQUIRED=1; fehlt LAME, schlag… |  |  |  | ohne Test |
| #153/AK2 | Die Mutanten in mp3_export.cpp werden erkannt (lokal mit LAME, Basis b7bf119). |  |  |  | ohne Test |
| #153/AK3 | Ein Test erkennt den fehlenden removeListener in command_line.dart; die Mutanten in metad… | `app/test/command_line_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/command-line.test.ts` | neu geprüft |
| #153/AK4 | Der iOS-Rauchtest hat eine eigene Zeitgrenze; ein Hänger lässt nur diesen Schritt scheite… |  |  |  | ohne Test |
| #153/AK5 | Der nächste Nachtlauf nach dem Push ist im Mutationsjob grün (auf GitHub prüfbar). |  |  |  | ohne Test |
| #154/AK1 | declarationsOnly erkennt einzeilige typedef-Zeilen (auch mit Record- oder Funktionstyp) a… | `app/tool/coverage_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #154/AK2 | Eine Datei mit typedef neben Code gilt weiterhin nicht als reine Deklaration. | `app/tool/coverage_test.dart` | Werkzeuge und CI (M2) |  | offen |
| #154/AK3 | Test in app/tool/coverage_test.dart (#154/AK1, #154/AK2). |  |  |  | ohne Test |
| #154/AK4 | Die Abdeckungsprüfung auf dem aktuellen Stand ist grün. |  |  |  | ohne Test |
| #155/AK1 | Hängt der iOS-Rauchtest, beendet ihn tools/ios_sim_test.sh nach einer eigenen Zeitgrenze,… |  |  |  | entfällt (E3) |
| #155/AK2 | Bei Ablauf der Zeitgrenze stehen im Job-Log der Zustand des Simulators (installierte und… |  |  |  | entfällt (E3) |
| #155/AK3 | Die Ursache des Hängers auf GitHub ist im Issue beschrieben und behoben. |  |  |  | ohne Test |
| #155/AK4 | Lokal bleibt make test-ios grün, mit und ohne WP_AUDIO_BACKEND=null. |  |  |  | ohne Test |
| #155/AK5 | Zwei Nachtläufe nacheinander sind im iOS-Rauchtest grün (auf GitHub prüfbar). |  |  |  | entfällt (E3) |
| #156/AK1 | Im Popover von «Scharf» gibt es die Einstellung «Nach einer Aufnahme ausschalten»; Standa… | `app/test/armed_switch_test.dart`, `app/test/device_settings_test.dart`, `app/test/practice_recording_test.dart` | storage (M6) | `packages/storage/src/device-settings.test.ts` | neu geprüft |
| #156/AK2 | Ist sie an: Endet eine Aufnahme (Stille oder Leertaste), wird sie wie bisher gespeichert… | `app/test/armed_switch_test.dart`, `app/test/practice_recording_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/practice-recording.test.ts` | neu geprüft |
| #156/AK3 | Ist sie aus: Verhalten wie #147/AK5, drei Spielphasen ergeben drei Aufnahmen | `app/test/practice_recording_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/practice-recording.test.ts` | neu geprüft |
| #156/AK4 | Wird die Einstellung geändert, während eine Aufnahme läuft, gilt der neue Wert für deren… | `app/test/practice_recording_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/practice-recording.test.ts` | neu geprüft |
| #156/AK5 | Unit-Tests für beide Einstellungen, Standardwert und Speicherung pro Gerät |  |  |  | ohne Test |
| #156/AK6 | Neue Texte in allen ARB-Dateien; Hilfe und docs/FUNKTIONEN.md nachgeführt |  |  |  | ohne Test |
| #157/AK1 | Im Browser gibt es den Aufnahme-Knopf mit der einzigen Quelle Mikrofon; das Quellenmenü f… | `app/test/pwa_test.dart`, `app/test/recording_test.dart`, `app/test/studio_design_test.dart` +1 | apps/woodshed (UI) (M8) | `apps/woodshed/src/lib/ui/recording-texts.test.ts` | neu geprüft |
| #157/AK2 | Die Aufnahme nimmt das Mikrofon ohne Echo-Unterdrückung, Rauschunterdrückung und automati… | `app/test/web/web_recorder_test.dart`, `core/tests/stream_recorder_tests.cpp` | audio-core (M2) |  | offen |
| #157/AK3 | Nach dem Stopp liegt die Aufnahme als FLAC-Titel in der Bibliothek (OPFS), benannt wie am… | `app/test/web/web_recorder_test.dart`, `core/tests/stream_recorder_tests.cpp` | audio-core (M2) |  | offen |
| #157/AK4 | «Scharf» gibt es in *Üben* und *Metronom* mit demselben Verhalten wie am Mac: Start über… | `app/test/web/web_recorder_test.dart`, `core/tests/stream_recorder_tests.cpp` | audio-core (M2) |  | offen |
| #157/AK5 | Erkennung von Ton und Stille ist derselbe Kern-Code wie nativ (sound_gate, als WASM); ein… | `app/test/web/web_recorder_test.dart`, `core/tests/reference_tests.cpp`, `core/web/wp_core_web_test.mjs` | audio-core (M2) |  | offen |
| #157/AK6 | Verweigert der Browser das Mikrofon, startet nichts bzw. «Scharf» geht aus, und ein Hinwe… | `app/test/web/web_recorder_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/web-recording.test.ts`, `apps/woodshed/src/lib/ui/recording-texts.test.ts` | neu geprüft |
| #157/AK7 | Geht die App in den Hintergrund oder wird der Bildschirm gesperrt, endet eine laufende Au… | `app/test/armed_switch_test.dart`, `app/test/practice_recording_test.dart`, `app/test/recording_controller_test.dart` +3 | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/practice-recording.test.ts`, `apps/woodshed/src/lib/app/recording-controller.test.ts`, `apps/woodshed/src/lib/app/wake-lock-link.test.ts`, `apps/woodshed/src/lib/app/web-recording.test.ts`, `apps/woodshed/src/lib/ui/recording-texts.test.ts` | neu geprüft |
| #157/AK8 | Reicht der Speicher (OPFS-Kontingent) nicht, endet die Aufnahme mit dem bis dahin Aufgeno… | `app/test/practice_recording_test.dart`, `app/test/recording_controller_test.dart`, `app/test/recording_test.dart` +2 | audio-core (M2) |  | offen |
| #157/AK9 | Die App greift aufs Mikrofon nur während einer Aufnahme oder bei eingeschaltetem «Scharf»… | `app/test/web/web_recorder_test.dart` | apps/woodshed (Integration) (M9) | `apps/woodshed/src/lib/app/web-recording.test.ts` | neu geprüft |
| #157/AK10 | Neue Texte in allen ARB-Dateien; Hilfe (Abschnitt Aufnahme auch im Browser), docs/FUNKTIO… |  |  |  | ohne Test |
| #157/AK11 | Von Hand geprüft in Chrome (macOS), Safari (iPhone, auch als installierte App) und Chrome… |  |  |  | ohne Test |
| #158/AK1 | Die Web-App setzt vor dem ersten Ton die Audio-Sitzung auf Wiedergabe (navigator.audioSes… |  |  |  | ohne Test |
| #158/AK2 | Auf dem iPhone mit Stumm-Modus sind Player und Metronom in der Web-App hörbar, in Safari… |  |  |  | ohne Test |
| #158/AK3 | Auf macOS (Safari, Chrome) und anderen Browsern bleibt die Wiedergabe unverändert (besteh… |  |  |  | ohne Test |
| #158/AK4 | Ein Web-Test (make test-web) prüft, dass die Audio-Sitzung gesetzt wird, wenn die API da… | `app/test/web/web_audio_session_test.dart` | platform (M5) | `packages/audio-web/src/types.test.ts` (M3) | neu geprüft |
| #158/AK5 | docs/FUNKTIONEN.md nennt das Verhalten beim Stumm-Schalter. |  |  |  | ohne Test |
| #159/AK1 | overviewIsFast schlägt unter paralleler Last nicht mehr zufällig fehl (z. B. Grenze relat… | `core/tests/waveform_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #159/AK2 | Die Prüfung erkennt weiter einen echten Rückschritt (z. B. eine zehnfach langsamere Berec… | `core/tests/waveform_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #160/AK1 | README.md (englisch) ist neu geschrieben und stellt den Stand 1.0 werbewirksam dar: klare… |  |  |  | ohne Test |
| #160/AK2 | Die Angaben stimmen mit docs/FUNKTIONEN.md überein (keine Funktion, die es nicht gibt; Ma… |  |  |  | ohne Test |
| #160/AK3 | Der Abschnitt «Installation» bleibt inhaltlich erhalten (Tests #139/AK11 grün) |  |  |  | ohne Test |
| #160/AK4 | CHANGELOG.md und CHANGELOG.en.md haben einen Eintrag «Version 1.0.0», der alle Versionen… |  |  |  | ohne Test |
| #160/AK5 | Version 1.0.0 in app/pubspec.yaml und app/lib/app/app_info.dart; python3 tools/changelog.… |  |  |  | ohne Test |
| #160/AK6 | Tag v1.0.0 gepusht; Release-Workflow und Pages grün, Release-Entwurf «Woodshed Player 1.0… |  |  |  | ohne Test |
| #161/AK1 | Anmeldung bei Google unter Windows und Linux über das System-Browserfenster mit Rückleitu… | `app/test/google_windows_linux_test.dart` | sync (M10) | `packages/sync/src/google/google-auth.test.ts` | neu geprüft |
| #161/AK2 | Das Token liegt unter Windows in der Anmeldeinformationsverwaltung, unter Linux über libs… | `app/test/google_windows_linux_test.dart`, `app/test/sync_settings_test.dart` | sync (M10) | `apps/woodshed/src-tauri/src/secrets.rs`, `packages/platform/src/tauri/tauri.test.ts`, `packages/sync/src/google/google-auth-desktop.test.ts` | neu geprüft |
| #161/AK3 | Abgleich, Abmelden und Konflikte verhalten sich wie am Mac (bestehende Tests der Abgleich… |  |  |  | ohne Test |
| #161/AK4 | docs/FUNKTIONEN.md (Abgleich, Datenschutz) und beide READMEs nachgeführt; neue Texte in a… |  |  |  | ohne Test |
| #161/AK5 | Von Hand geprüft unter Windows und Linux: anmelden, abgleichen mit einem zweiten Gerät, a… | `app/test/google_windows_linux_test.dart`, `app/test/smoke_test.dart` | apps/woodshed (Integration) (M9) | Abgleich unter Windows und Linux folgt in M10/M11 | offen |
| #162/AK1 | Aufnahme-Knopf mit der Quelle Mikrofon und der Schalter «Scharf» in *Üben* und *Metronom*… | `core/tests/recorder_desktop_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #162/AK2 | Aufnahme über den C++-Kern (miniaudio, WASAPI bzw. PulseAudio/ALSA) als FLAC mit 24 Bit,… | `core/tests/recorder_desktop_tests.cpp` | audio-core (M2) |  | bleibt (Kern) |
| #162/AK3 | Verweigert das System das Mikrofon (Windows-Datenschutzeinstellung), startet nichts und e… | `app/test/recording_desktop_test.dart`, `core/tests/recorder_desktop_tests.cpp` | audio-core (M2) |  | offen |
| #162/AK4 | Tests der Aufnahme mit künstlichem Eingang laufen unter Windows und Linux in CI | `app/test/recording_desktop_test.dart`, `app/test/recording_smoke_test.dart`, `core/tests/recorder_desktop_tests.cpp` | audio-core (M2) |  | offen |
| #162/AK5 | docs/FUNKTIONEN.md, beide READMEs, die Hilfe und die Regel in CLAUDE.md zur Aufnahme nach… | `app/test/recording_desktop_test.dart` | apps/woodshed (Integration) (M9) | Doku folgt in M12 | offen |
| #162/AK6 | Von Hand geprüft unter Windows und Linux: Aufnahme, «Scharf» mit drei Spielphasen, verwei… | `app/test/recording_smoke_test.dart` | apps/woodshed (Integration) (M9) | Aufnahme unter Windows und Linux folgt in M11 | offen |
| #163/AK1 | Unter Windows und Linux lassen sich Audiodateien aus dem Dateimanager ins Fenster ziehen;… | `app/test/drop_smoke_test.dart` | apps/woodshed (Integration) (M9) | Ziehen unter Windows und Linux folgt in M11 | offen |
| #163/AK2 | Pfade mit Laufwerk, Backslash, UNC und Umlauten funktionieren (Tests unter Windows) | `app/test/drop_smoke_test.dart`, `app/test/english_dev_texts_test.dart` | apps/woodshed (UI) (M8) | Pfade unter Windows folgt in M11 | offen |
| #163/AK3 | docs/FUNKTIONEN.md nachgeführt |  |  |  | ohne Test |
| #164/AK1 | Mit einem Windows- oder Linux-Paket aus dem Release-Workflow klappt die Anmeldung bei Goo… |  |  |  | Issue offen |
| #164/AK2 | Kein Secret im Repository; falls der Workflow eins braucht, ist #139/AK12 begründet angep… | `app/tool/release_test.dart` | Release und Doku (M11) |  | offen |
| #164/AK3 | docs/ENTWICKLUNG.md beschreibt, woher der Build das Secret nimmt | `app/tool/release_test.dart` | Release und Doku (M11) |  | offen |
| #165/AK1 | shortcuts_test.dart läuft unter macOS grün (make test-ui) |  |  |  | ohne Test |
| #165/AK2 | keepAppInFront kommt ohne gesetzten lifecycleState aus, mit Test | `app/test/keep_app_in_front_test.dart` | apps/woodshed (Integration) (M9) | keepAppInFront gibt es nur in Flutter | entfällt |
| #166/AK1 | Unter Windows und Linux beschreibt die Hilfe den Befehl dieser Plattform und nur play | `app/test/help_test.dart` | Release und Doku (M11) |  | offen |
| #166/AK2 | Neue Texte in allen ARB-Dateien, Test mit festgesetzter Plattform | `app/test/help_test.dart` | Release und Doku (M11) |  | offen |
| #166/AK3 | docs/FUNKTIONEN.md (Hilfe) nachgeführt |  |  |  | ohne Test |
| #180/AK1 | Ein Hook nach git commit (.claude/hooks/test_weakening.py, Testpfade in test_weakening.js… |  |  |  | Issue offen |
| #180/AK2 | Die Testpfade decken Dart, C++, die Web-Tests und die Pfade nach dem Umbau (packages/, ap… |  |  |  | Issue offen |
| #180/AK3 | Über die letzten 300 Commits meldet der Hook höchstens Fälle, die die Regel tatsächlich v… |  |  |  | Issue offen |
| #180/AK4 | CLAUDE.md und test-agent nennen die Regel und die Zeile Test:. |  |  |  | Issue offen |
| #180/AK5 | docs/adr/ enthält die Entscheide mit Quelle und Prüfung; E1–E3 aus dem Umbauplan mit Stat… |  |  |  | Issue offen |
| #180/AK6 | Freigabe der vorgeschlagenen ADRs durch den Menschen. |  |  |  | Issue offen |
| #180/AK7 | make test-tools, make format-check und make lint sind grün. |  |  |  | Issue offen |
| #181/AK1 | Die Einleitung von CLAUDE.md nennt docs/UMBAUPLAN-TAURI.md als laufenden Plan, docs/adr/… |  |  |  | Issue offen |
| #181/AK2 | docs/UMBAUPLAN-TAURI.md ist eingecheckt. |  |  |  | Issue offen |
| #181/AK3 | docs/UMBAUPLAN-FLUTTER.md hat den Status «umgesetzt bis v1.0.1; ersetzt durch UMBAUPLAN-T… |  |  |  | Issue offen |
| #181/AK4 | check_refs.py (Skill drift-pruefung) meldet für CLAUDE.md nichts. |  |  |  | Issue offen |
| #181/AK5 | make format-check und make lint sind grün. |  |  |  | Issue offen |

## Funktionen

Je Zeile der Funktionstabellen der Flutter-App in `docs/FUNKTIONEN.md`.

| Funktion | Plattformen | Zielschritt |
|---|---|---|
| Plattformen | alle | M11 |
| Web-App (#41) | Web | M9, M11 |
| Web-App am Handy (#39) | Web (iPhone, iPad, Android) | M9 |
| Bereiche (#115) | alle | M8 |
| Player (#115) | alle | M6, M8 |
| Üben und Metronom (#115) | alle | M6, M8 |
| Grössen | alle | M8 |
| Wellenform | alle | M4, M3, M8 |
| Loop | alle | M6, M8 |
| Tempo | alle | M6, M8 |
| Kürzel-Badges | alle mit Tastatur | M8 |
| Hilfe und Tastenkürzel (#148) | alle | M8 |
| Bibliothek | alle | M5, M6, M8, M9 |
| Mehrere Titel auswählen (#122) | alle | M8 |
| Playlists (#114) | alle | M6, M8 |
| Anfang und Ende abschneiden (#116, M4A #120) | alle | M4, M3, M8 |
| Export als MP3 (nur Mac, #141) | macOS | M4, M9 |
| Metronom | alle | M6, M8 |
| Automatische Tempo-Steigerung | alle | M6, M8 |
| Steigerung nach Durchgängen | alle | M6, M8 |
| Gerätewechsel | alle | M9 |
| Aufnahme (Mac, Windows, Linux und Web-App) | macOS, Windows, Linux, Web | M4, M3, M9 |
| Scharfe Aufnahme beim Üben (Mac, Windows, Linux und Web-App, #147, #156, #157, #162) | macOS, Windows, Linux, Web | M8, M9 |
| Kommandozeile (#140; Windows und Linux nur `play`, #60) | macOS; Windows und Linux nur `play` | M9 |
| Darstellung | alle | M8 |
| Bibliothek und Datenformat (#36) | alle | M5, M6, M8, M9 |
| Abgleich zwischen Geräten (#37, #53) | alle | M10 |
| Abgleich über Google Drive (#54) | macOS, Windows, Linux, Web | M10 |
| Sprache | alle | M7 |
| Über Woodshed Player (#50) | alle | M8, M9 |
| Build im Fenstertitel | alle | M8 |
