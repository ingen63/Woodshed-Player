# ADR 0004: iPhone und iPad nur als Web-App

- **Status:** Angenommen (02.12.2026, `docs/UMBAUPLAN-TAURI.md`)
- **Quelle:** `docs/UMBAUPLAN-TAURI.md` E3, `docs/VORSCHLAG-OHNE-IOS-APP.md`, `docs/PLAN-WEB-UND-SYNC.md`; Voraussetzung #32 (geschlossen); Umsetzung #117 (offen)

## Kontext

Die native iOS-App kostet Hook-Zeit und rund 220 macOS-Minuten CI im Monat; der Machbarkeitstest #32 der Web-App auf dem iPhone hat bestanden.

## Entscheid

Keine native App für iPhone und iPad; sie nutzen die PWA. Tauri iOS nur, falls die PWA nicht reicht.

## Folgen

Mit #117 sind `app/ios/`, der iOS-Teil des FFI-Plugins, der iOS-Build in Hook und CI und der Rauchtest auf dem Simulator entfernt; Doku nachgeführt. Das Swift-Altprojekt bleibt.

## Prüfung

`app/test/test_quality_workflow_test.dart`, Test «#117 no native iOS app»: kein `app/ios/`, kein iOS-Build in Workflow und Hook, kein `make test-ios`.
