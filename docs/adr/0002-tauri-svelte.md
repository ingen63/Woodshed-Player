# ADR 0002: Oberfläche in TypeScript mit Svelte 5, Hüllen Tauri 2 und Browser

- **Status:** Angenommen (02.12.2026, `docs/UMBAUPLAN-TAURI.md`)
- **Quelle:** `docs/UMBAUPLAN-TAURI.md` E1; `Backing Track Anything/local/Analyse-Gemeinsamer-Stack.md` (privat, nicht veröffentlicht)

## Kontext

Woodshed und Djangolizer sollen dieselbe Technik nutzen; Flutter verliert bei Web, Sandbox und Testbarkeit durch Agenten.

## Entscheid

Eine Oberfläche in TypeScript mit Svelte 5; Tauri 2 für macOS, Windows, Linux, PWA für Web, iPhone, iPad und Android. Ersetzt den Entscheid für Flutter (`docs/UMBAUPLAN-FLUTTER.md`) ab M12.

## Folgen

Bis M12 laufen Flutter-App und neue App nebeneinander; die Flutter-App bekommt nur Fehlerbehebungen.

## Prüfung

Architekturregeln R-A1 bis R-A5 als ESLint-Regeln bzw. Skript (Umbau M2).
