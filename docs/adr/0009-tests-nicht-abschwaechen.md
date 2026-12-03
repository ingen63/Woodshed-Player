# ADR 0009: Bestehende Tests nur mit Begründung abschwächen

- **Status:** Angenommen (gesammelt am 02.12.2026, freigegeben am 03.12.2026)
- **Quelle:** `CLAUDE.md` (Bauen und Testen), Analyse vom 01.12.2026 (Baustein B), #180

## Kontext

Beim Umbau werden 548 Abnahmekriterien in neue Tests übertragen; dabei droht, Tests still anzugleichen.

## Entscheid

Gelöschte oder auskommentierte Assertions, weniger Testfälle, neue `skip`/`only`/`DISABLED_`, grössere Toleranzen und geänderte Golden-Dateien brauchen die Commit-Zeile `Test: #Nr Begründung`.

## Folgen

Ein Commit ohne Zeile wird vom Hook gestoppt.

## Prüfung

Hook `test_weakening.py` im Plugin `dev-agents` (Marktplatz `projekte`, mit eigenen Tests); Konfiguration `.claude/dev-agents/test_weakening.json`, geprüft mit `make dev-agents-config` (in `make test-tools`).
