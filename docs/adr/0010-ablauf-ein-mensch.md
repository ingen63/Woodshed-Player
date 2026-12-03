# ADR 0010: Arbeit direkt auf main, ein Issue je Änderung

- **Status:** Angenommen (gesammelt am 02.12.2026, freigegeben am 03.12.2026)
- **Quelle:** `CLAUDE.md` (Ablauf pro Issue)

## Kontext

Ein Mensch entwickelt mit Claude Code.

## Entscheid

Kein Branch und kein PR ohne Zustimmung; Commit `Titel (#Nr)`; Abnahme durch den Menschen oder auf sein Wort («Prüfe #Nr»); Mutationstests auf dem Diff vor der Abnahme.

## Folgen

Qualität hängt an Hook, Tests und Mutationstests.

## Prüfung

Commit-Format im Hook `after-commit.sh`; `make mutants-diff`.
