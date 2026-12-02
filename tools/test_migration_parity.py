"""Tests of the parity list of the migration to Tauri (#167, tools/migration_parity.py).

Run: python3 -m unittest tools/test_migration_parity.py
"""

import importlib.util
import os
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("migration_parity", ROOT / "tools" / "migration_parity.py")
mp = importlib.util.module_from_spec(spec)
sys.modules["migration_parity"] = mp
spec.loader.exec_module(mp)


class ParityListTest(unittest.TestCase):
    def test_ak2_list_matches_tests_and_count(self):
        """#167/AK2: one row per criterion, the stated number equals the rows, every test ID is listed."""
        self.assertEqual(mp.check(), [])

    def test_ak3_every_feature_has_platforms_and_step(self):
        """#167/AK3: every feature row of docs/FUNKTIONEN.md has platforms and a target step."""
        for name in mp.feature_rows():
            platforms, step = mp.feature_target(name)
            self.assertNotEqual(step, "?", name)
            self.assertNotEqual(platforms, "?", name)

    def _check_modified(self, change):
        text = Path(mp.OUT).read_text(encoding="utf-8")
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "list.md")
            Path(path).write_text(change(text), encoding="utf-8")
            return mp.check(path)

    def test_ak2_missing_row_is_found(self):
        """#167/AK2: a criterion named in a test but missing in the list is reported."""
        key = next(f"#{n}/AK{a}" for (n, a) in mp.test_index())
        lines = [l for l in Path(mp.OUT).read_text(encoding="utf-8").splitlines() if l.startswith(f"| {key} |")]
        self.assertEqual(len(lines), 1)
        problems = self._check_modified(lambda t: t.replace(lines[0] + "\n", ""))
        self.assertTrue(any(key in p and "missing" in p for p in problems), problems)
        self.assertTrue(any("rows, but the list states" in p for p in problems), problems)

    def test_ak2_duplicate_row_is_found(self):
        """#167/AK2: a row listed twice is reported."""
        def dup(text):
            line = next(l for l in text.splitlines() if l.startswith("| #"))
            return text.replace(line, line + "\n" + line, 1)
        self.assertTrue(any("twice" in p for p in self._check_modified(dup)))

    def test_ak2_undecided_ios_criterion_is_found(self):
        """#167/AK2: a criterion still marked «prüfen (E3?)» is reported; iOS-only ones must be decided."""
        def undecided(text):
            line = next(l for l in text.splitlines() if l.startswith("| #3/AK21 |"))
            return text.replace(line, line.rsplit("|", 2)[0] + "| prüfen (E3?) |")
        self.assertTrue(any("#3/AK21" in p and "E3?" in p for p in self._check_modified(undecided)))

    def test_ak2_decided_ios_criteria(self):
        """#167/AK2: the criteria only of the native iOS app are «entfällt (E3)»."""
        text = Path(mp.OUT).read_text(encoding="utf-8")
        for key in ["#3/AK21", "#18/AK1", "#99/AK1", "#155/AK5"]:
            row = next(l for l in text.splitlines() if l.startswith(f"| {key} |"))
            self.assertTrue(row.endswith("| entfällt (E3) |"), row)

    def test_170_ak4_area_decided_by_hand(self):
        """#170/AK4: criteria that only share a test file with the web core go to their own step."""
        text = Path(mp.OUT).read_text(encoding="utf-8")
        for (number, ak), area in mp.AREA_DECIDED.items():
            row = next(l for l in text.splitlines() if l.startswith(f"| #{number}/AK{ak} |"))
            self.assertIn("| {} ({}) |".format(*mp.TARGETS[area]), row)
        open_m3 = [l for l in text.splitlines() if "| audio-web (M3) |" in l and l.endswith("| offen |")]
        self.assertEqual(open_m3, [])

    def test_172_platform_rows_decided(self):
        """#172 (M5): no criterion of the platform stays open; the others went to their own step."""
        text = Path(mp.OUT).read_text(encoding="utf-8")
        open_m5 = [l for l in text.splitlines() if "| platform (M5) |" in l and l.endswith("| offen |")]
        self.assertEqual(open_m5, [])

    def test_criteria_numbered_by_label_or_position(self):
        """#167/AK1: AKn comes from the label at the start or from the position in the list."""
        issue = {"body": "**Abnahmekriterien**\n- [ ] erstes\n- [x] zweites\n"}
        self.assertEqual(mp.criteria_of(issue), [(1, False, "erstes"), (2, True, "zweites")])
        issue = {"body": "## Abnahmekriterien\n- [ ] AK1: eins\n- [ ] **AK2** zwei\n"}
        self.assertEqual([c[0] for c in mp.criteria_of(issue)], [1, 2])
        self.assertEqual(mp.criteria_of(issue)[0][2], "eins")


if __name__ == "__main__":
    unittest.main()
