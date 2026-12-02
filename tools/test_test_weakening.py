"""Tests of the gate against weakened tests (.claude/hooks/test_weakening.py).

Every test builds a small git repository, commits a change and runs the hook as Claude Code does
(JSON on stdin). The same file is used in VivaPlan and Woodshed Player.

Run: python3 -m unittest tools/test_test_weakening.py
"""

import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HOOK = ROOT / ".claude" / "hooks" / "test_weakening.py"

spec = importlib.util.spec_from_file_location("test_weakening", HOOK)
tw = importlib.util.module_from_spec(spec)
sys.modules["test_weakening"] = tw
spec.loader.exec_module(tw)

CONFIG = {
    "tests": ["(^|/)tests?/", "_test\\.dart$", "^e2e/"],
    "golden": ["(^|/)golden/"],
    "exclude": ["\\.json$"],
}

RUST_TEST = """#[test]
fn issue_1_ak1_sum() {
    assert_eq!(sum(1, 2), 3);
    assert!((ratio() - 0.5).abs() < 1e-9);
}
"""


class Repo:
    def __init__(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.repo = self.root / "repo"
        self.repo.mkdir()
        (self.root / "cfg").mkdir()
        (self.root / "cfg" / "test_weakening.json").write_text(json.dumps(CONFIG))
        for args in (["init", "-q"], ["config", "user.email", "t@example.invalid"],
                     ["config", "user.name", "T"], ["config", "commit.gpgsign", "false"]):
            self.git(*args)
        self.write("tests/sum.rs", RUST_TEST)
        self.write("src/lib.rs", "pub fn sum() {}\n")
        self.commit("Start (#1)")

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.repo, check=True, capture_output=True)

    def write(self, path, text):
        p = self.repo / path
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)

    def commit(self, msg):
        self.git("add", "-A")
        self.git("commit", "-q", "-m", msg)

    def hook(self, command="git commit -m x"):
        env = dict(os.environ, CLAUDE_PROJECT_DIR=str(self.repo))
        out = subprocess.run(
            ["python3", str(HOOK), "--config-dir", str(self.root / "cfg")],
            input=json.dumps({"tool_input": {"command": command}}),
            env=env, capture_output=True, text=True, check=True,
        ).stdout
        return json.loads(out) if out.strip() else None

    def close(self):
        self.tmp.cleanup()


class GateTest(unittest.TestCase):
    def setUp(self):
        self.r = Repo()

    def tearDown(self):
        self.r.close()

    def change_test(self, new_text, msg="Change (#2)", path="tests/sum.rs"):
        self.r.write(path, new_text)
        self.r.commit(msg)
        return self.r.hook()

    def assertBlocked(self, out, words):
        self.assertIsNotNone(out)
        self.assertEqual(out.get("decision"), "block")
        self.assertIn(words, out["reason"])

    def test_removed_assertion_blocks(self):
        out = self.change_test(RUST_TEST.replace("    assert_eq!(sum(1, 2), 3);\n", ""))
        self.assertBlocked(out, "Assertion")

    def test_commented_out_assertion_blocks(self):
        out = self.change_test(RUST_TEST.replace("    assert_eq!", "    // assert_eq!"))
        self.assertBlocked(out, "Assertion")

    def test_deleted_test_file_blocks(self):
        (self.r.repo / "tests" / "sum.rs").unlink()
        self.r.commit("Remove (#2)")
        self.assertBlocked(self.r.hook(), "Testdatei gelöscht")

    def test_new_ignore_blocks(self):
        out = self.change_test(RUST_TEST.replace("#[test]\n", "#[test]\n#[ignore]\n"))
        self.assertBlocked(out, "Skip")

    def test_new_dart_skip_and_only_block(self):
        self.r.write("app/test/a_test.dart", "void main() {\n  test('a', () {\n    expect(1, 1);\n  });\n}\n")
        self.r.commit("Dart (#2)")
        self.assertIsNone(self.r.hook())
        out = self.change_test(
            "void main() {\n  test('a', () {\n    expect(1, 1);\n  }, skip: true);\n}\n",
            msg="Skip (#3)", path="app/test/a_test.dart")
        self.assertBlocked(out, "Skip")

    def test_playwright_only_blocks(self):
        self.r.write("e2e/a.spec.js", "test('AK1', async () => {\n  expect(1).toBe(1);\n});\n")
        self.r.commit("E2E (#2)")
        self.r.hook()
        out = self.change_test("test.only('AK1', async () => {\n  expect(1).toBe(1);\n});\n",
                               msg="Only (#3)", path="e2e/a.spec.js")
        self.assertBlocked(out, "Skip")

    def test_wider_tolerance_blocks(self):
        out = self.change_test(RUST_TEST.replace("1e-9", "1e-3"))
        self.assertBlocked(out, "Toleranz")

    def test_changed_expected_value_with_same_tolerance_passes(self):
        self.assertIsNone(self.change_test(RUST_TEST.replace("0.5", "0.25")))

    def test_tighter_tolerance_passes(self):
        self.assertIsNone(self.change_test(RUST_TEST.replace("1e-9", "1e-12")))

    def test_added_test_passes(self):
        extra = "\n#[test]\nfn issue_2_ak1() {\n    assert_eq!(sum(2, 2), 4);\n}\n"
        self.assertIsNone(self.change_test(RUST_TEST + extra))

    def test_changed_assertion_passes(self):
        self.assertIsNone(self.change_test(RUST_TEST.replace("sum(1, 2), 3", "sum(1, 3), 4")))

    def test_moved_test_between_files_passes(self):
        (self.r.repo / "tests" / "sum.rs").unlink()
        self.r.write("tests/other.rs", RUST_TEST)
        self.r.commit("Move (#2)")
        self.assertIsNone(self.r.hook())

    def test_rust_iterator_skip_is_no_marker(self):
        extra = "\n#[test]\nfn t() {\n    let v: Vec<_> = (0..3).skip(1).collect();\n    assert_eq!(v.len(), 2);\n}\n"
        self.assertIsNone(self.change_test(RUST_TEST + extra))

    def test_markers_inside_strings_are_ignored(self):
        extra = ('\n#[test]\nfn t() {\n    let src = "#[ignore] test.only( skip: true";\n'
                 '    assert_eq!(src.len(), 36);\n}\n')
        self.assertIsNone(self.change_test(RUST_TEST + extra))

    def test_dart_skip_with_reason_blocks(self):
        self.r.write("app/test/b_test.dart", "void main() {\n  test('b', () {\n    expect(1, 1);\n  });\n}\n")
        self.r.commit("Dart (#2)")
        self.r.hook()
        out = self.change_test(
            "void main() {\n  test('b', () {\n    expect(1, 1);\n  }, skip: 'later');\n}\n",
            msg="Skip (#3)", path="app/test/b_test.dart")
        self.assertBlocked(out, "Skip")

    def test_rust_ignore_with_reason_blocks(self):
        out = self.change_test(RUST_TEST.replace("#[test]\n", '#[test]\n#[ignore = "slow"]\n'))
        self.assertBlocked(out, "Skip")

    def test_justification_line_allows_and_reports(self):
        out = self.change_test(RUST_TEST.replace("    assert_eq!(sum(1, 2), 3);\n", ""),
                               msg="Change (#2)\n\nTest: #2 Summe ist laut Anforderung entfallen")
        self.assertNotIn("decision", out)
        self.assertIn("begründet", out["hookSpecificOutput"]["additionalContext"])

    def test_changed_golden_file_blocks(self):
        self.r.write("app/test/golden/lib.txt", "a\n")
        self.r.commit("Golden (#2)")
        self.r.hook()
        self.r.write("app/test/golden/lib.txt", "b\n")
        self.r.commit("Golden neu (#3)")
        self.assertBlocked(self.r.hook(), "Golden")

    def test_production_code_only_passes(self):
        self.r.write("src/lib.rs", "pub fn sum() { /* assert!(x) removed */ }\n")
        self.r.commit("Code (#2)")
        self.assertIsNone(self.r.hook())

    def test_other_commands_are_ignored(self):
        self.r.write("tests/sum.rs", "")
        self.r.commit("Empty (#2)")
        self.assertIsNone(self.r.hook(command="git status"))

    def test_same_commit_is_checked_once(self):
        self.change_test(RUST_TEST.replace("    assert_eq!(sum(1, 2), 3);\n", ""))
        self.assertIsNone(self.r.hook())

    def test_excluded_paths_are_ignored(self):
        self.r.write("tests/data.json", '{"assert(": 1}\n')
        self.r.commit("Data (#2)")
        self.r.write("tests/data.json", "{}\n")
        self.r.commit("Data (#3)")
        self.assertIsNone(self.r.hook())


class ProjectConfigTest(unittest.TestCase):
    def test_project_config_is_valid(self):
        cfg = tw.load_config(HOOK.parent)
        self.assertTrue(cfg.tests)
        for p in cfg.tests + cfg.golden + cfg.exclude:
            tw.re.compile(p)

    def test_hook_is_registered(self):
        settings = json.loads((ROOT / ".claude" / "settings.json").read_text())
        commands = [h["command"] for e in settings["hooks"]["PostToolUse"] for h in e["hooks"]]
        self.assertTrue(any("test_weakening.py" in c for c in commands))


if __name__ == "__main__":
    unittest.main()
