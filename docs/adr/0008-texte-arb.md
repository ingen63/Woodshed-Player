# ADR 0008: Oberfläche mehrsprachig, Englisch als Rückfall

- **Status:** Angenommen (gesammelt am 02.12.2026, freigegeben am 03.12.2026)
- **Quelle:** `CLAUDE.md` (Sprache)

## Kontext

Weitere Sprachen sollen ohne Codeänderung dazukommen.

## Entscheid

Texte nur in Übersetzungsdateien (heute ARB unter `app/lib/l10n/`, ab dem Umbau ICU-JSON in `packages/i18n/`), jeder neue Text in allen Dateien, ICU-Format.

## Folgen

Tests prüfen auf Schlüssel oder setzen die Sprache fest.

## Prüfung

`gen-l10n` und `app/tool/pseudo_l10n.dart`. **Vorgeschlagen:** Prüfung, dass alle Übersetzungsdateien dieselben Schlüssel haben.
