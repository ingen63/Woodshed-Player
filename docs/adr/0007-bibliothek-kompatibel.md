# ADR 0007: Format der Bibliothek bleibt kompatibel

- **Status:** Angenommen (gesammelt am 02.12.2026, freigegeben am 03.12.2026)
- **Quelle:** #36, `docs/UMBAUPLAN-TAURI.md` (Invariante 1)

## Kontext

Nutzer haben Bibliotheken in `library.json` und OPFS.

## Entscheid

`library.json` hat eine Formatversion und Änderungsstempel; neue Fassungen öffnen alte Bibliotheken ohne Zutun, auch nach dem Umbau.

## Folgen

Formatänderungen brauchen eine Migration und Golden-Dateien.

## Prüfung

Golden-Dateien `app/test/golden/library_*.json` mit Tests.
