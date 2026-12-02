# ADR 0006: Kein Netzwerk ausser Sync und Laden der Web-App

- **Status:** Vorgeschlagen (gesammelt am 02.12.2026)
- **Quelle:** `CLAUDE.md` (Regeln), `docs/KONZEPT-SYNC.md`, #41

## Kontext

Datenschutz ist Teil des Versprechens («private by design»).

## Entscheid

Netzwerk nur für den Abgleich nach ausdrücklicher Wahl (Google Drive nach Anmeldung, gekoppelte Geräte über Relays und STUN) und zum Laden der Web-App. Kein Tracking.

## Folgen

Neue Netzwerkfunktionen brauchen ein eigenes Issue.

## Prüfung

`app/tool/network_free.dart` mit Test.
