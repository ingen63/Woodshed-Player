# Architekturentscheide (ADR)

Kurze Entscheide mit Kontext, Folgen und **Prüfung**. Ein Entscheid ohne maschinelle Prüfung nennt eine vorgeschlagene. Die Skill `drift-pruefung` vergleicht diese Entscheide mit `CLAUDE.md`, den übrigen Dokumenten und dem Code.

- **Status:** «Vorgeschlagen» = aus Doku und Issues gesammelt, noch nicht freigegeben; «Angenommen» = vom Menschen freigegeben; «Ersetzt durch NNNN».
- Neuer Entscheid: nächste Nummer, gleiche Gliederung. Bestehende ADRs nicht umschreiben, sondern durch einen neuen ersetzen.
- Fehlt eine Begründung in den Quellen, steht das so da. Sie wird nicht erfunden.

| Nr | Entscheid | Status | Prüfung |
|---|---|---|---|
| [0001](0001-cpp-audio-kern.md) | Audio-Kern in C++ mit C-API, im Web als WASM | Vorgeschlagen | `make test-wasm`, ctest |
| [0002](0002-tauri-svelte.md) | Oberfläche in TypeScript mit Svelte 5, Hüllen Tauri 2 und Browser | Angenommen | ab M2: R-A1–R-A5 |
| [0003](0003-umbau-auf-main.md) | Umbau auf main neben der Flutter-App | Angenommen | `make test` |
| [0004](0004-iphone-nur-pwa.md) | iPhone und iPad nur als Web-App | Angenommen | Test «#117 no native iOS app» |
| [0005](0005-lizenzen.md) | Nur MIT-verträgliche Lizenzen; LAME dynamisch | Vorgeschlagen | teilweise (#119) |
| [0006](0006-kein-netzwerk.md) | Kein Netzwerk ausser Sync und Laden der Web-App | Vorgeschlagen | `network_free.dart` |
| [0007](0007-bibliothek-kompatibel.md) | Format der Bibliothek bleibt kompatibel | Vorgeschlagen | Golden `library_*.json` |
| [0008](0008-texte-arb.md) | Oberfläche mehrsprachig, Englisch als Rückfall | Vorgeschlagen | teilweise |
| [0009](0009-tests-nicht-abschwaechen.md) | Bestehende Tests nur mit Begründung abschwächen | Vorgeschlagen | Hook `test_weakening.py` |
| [0010](0010-ablauf-ein-mensch.md) | Arbeit direkt auf main, ein Issue je Änderung | Vorgeschlagen | Hook, `make mutants-diff` |
