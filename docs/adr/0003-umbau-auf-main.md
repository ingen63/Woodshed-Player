# ADR 0003: Umbau auf main neben der Flutter-App

- **Status:** Angenommen (02.12.2026, `docs/UMBAUPLAN-TAURI.md`)
- **Quelle:** `docs/UMBAUPLAN-TAURI.md` E2

## Kontext

Ein langlebiger Branch würde mit Fehlerbehebungen auseinanderlaufen.

## Entscheid

Neue Ordner (`packages/`, `apps/`) auf `main`; die Flutter-App baut und testet bis M12 unverändert weiter.

## Folgen

`make test` deckt bis M12 alt und neu ab.

## Prüfung

Invariante 4 des Umbauplans: `make test` grün (alt und neu).
