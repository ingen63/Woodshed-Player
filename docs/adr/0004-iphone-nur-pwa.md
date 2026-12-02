# ADR 0004: iPhone und iPad nur als Web-App

- **Status:** Angenommen (02.12.2026, `docs/UMBAUPLAN-TAURI.md`)
- **Quelle:** `docs/UMBAUPLAN-TAURI.md` E3, `docs/VORSCHLAG-OHNE-IOS-APP.md`, `docs/PLAN-WEB-UND-SYNC.md`; Voraussetzung #32 (geschlossen); Umsetzung #117 (offen)

## Kontext

Die native iOS-App kostet Hook-Zeit und rund 220 macOS-Minuten CI im Monat; der Machbarkeitstest #32 der Web-App auf dem iPhone hat bestanden.

## Entscheid

Keine native App für iPhone und iPad; sie nutzen die PWA. Tauri iOS nur, falls die PWA nicht reicht.

## Folgen

Bis #117 umgesetzt ist, widersprechen Code (`app/ios/`), Hook, CI, `CLAUDE.md` und `docs/UMBAUPLAN-FLUTTER.md` diesem Entscheid.

## Prüfung

**Vorgeschlagen** (mit #117): Test, dass `app/ios/` fehlt und der Workflow keinen iOS-Build enthält.
