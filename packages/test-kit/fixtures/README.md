# Fixtures für den Umbau auf Tauri

Testdaten aus Schritt M0 von `docs/UMBAUPLAN-TAURI.md` (#167/AK6). Der neue Stack muss sie so lesen wie die
Flutter-App (Invariante 1, Schritt M5). Alle Titel, Namen und IDs sind erfunden, das Audio ist erzeugt.

| Ordner | Inhalt | Herkunft |
|---|---|---|
| `library/` | `library.json` je Formatversion: `library_swift_legacy.json`, `library_swift.json` (Format 1 der Swift-App), `library_v2_36.json`, `library_v2.json` (Format 2) | Kopien der Golden-Dateien aus `app/test/golden/` (#10/AK5); ein Test prüft, dass sie Byte für Byte gleich bleiben |
| `opfs/WoodshedPlayer/` | Abbild des Speichers der Web-App in OPFS (Ordner `WoodshedPlayer`): `library.json`, `device.json`, `Tracks/<SHA-256>.wav` (Sinus 440 Hz und Klicks 120 BPM, 8 kHz mono) | von der Bibliothek der App geschrieben, Dauer vom Test als 1 s gesetzt |

Prüfung und Neuerzeugung (nur bei gewollter Formatänderung):

```sh
cd app && flutter test test/migration_fixtures_test.dart
cd app && WP_UPDATE_FIXTURES=1 flutter test test/migration_fixtures_test.dart
```

Das OPFS-Abbild entspricht auf dem Desktop dem Ordner `<Datenordner>/WoodshedPlayer/` (`docs/MIGRATION-INVENTAR.md`).
