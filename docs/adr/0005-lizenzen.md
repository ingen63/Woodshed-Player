# ADR 0005: Nur MIT-verträgliche Lizenzen; LAME dynamisch

- **Status:** Angenommen (gesammelt am 02.12.2026, freigegeben am 03.12.2026)
- **Quelle:** `CLAUDE.md` (Lizenzen), #119, #141, #60, #161

## Kontext

Woodshed ist MIT-lizenziert und öffentlich.

## Entscheid

Nur MIT, BSD, Apache-2.0, Public Domain/MIT-0; keine GPL/AGPL. Ausnahmen: LAME (LGPL) nur dynamisch und austauschbar; unter Linux GTK und libsecret als Systembibliotheken; Schriften unter SIL OFL 1.1.

## Folgen

Jede neue Abhängigkeit nur nach Rückfrage.

## Prüfung

`app/test/core_licenses_test.dart` (Lizenzhinweise der Kern-Bibliotheken, #119). **Vorgeschlagen:** Lizenzprüfung aller Abhängigkeiten (pub, ab M2 pnpm und Cargo) gegen eine Liste erlaubter Lizenzen (R-A3).
