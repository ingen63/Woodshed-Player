"""Tests for .claude/hooks/agent_guard.py (guard of the test agent).

The examples in agent_guard.json check the project's own configuration; the rest checks the
logic in a temporary git repository. Identical in VivaPlan and Woodshed Player.
"""

import importlib.util
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("agent_guard", ROOT / ".claude/hooks/agent_guard.py")
ag = importlib.util.module_from_spec(spec)
sys.modules["agent_guard"] = ag
spec.loader.exec_module(ag)
CFG = ag.load_config()
EX = CFG["examples"]


def run(*args, cwd):
    subprocess.run(args, cwd=cwd, check=True, capture_output=True)


class ConfigExamples(unittest.TestCase):
    def allowed(self, path):
        return ag.matches(path, CFG["write"] + CFG["report"])

    def test_test_paths_writable_without_report(self):
        for p in EX["write"]:
            self.assertTrue(ag.matches(p, CFG["write"]), p)

    def test_production_paths_writable_only_with_report(self):
        for p in EX["report"]:
            self.assertFalse(ag.matches(p, CFG["write"]), p)
            self.assertTrue(ag.matches(p, CFG["report"]), p)

    def test_other_paths_refused(self):
        for p in EX["refused"]:
            self.assertFalse(self.allowed(p), p)

    def test_commands_of_the_agent_description_pass(self):
        for c in EX["commands_ok"]:
            self.assertIsNone(ag.check_command(c, CFG), c)

    def test_dangerous_commands_refused(self):
        for c in EX["commands_refused"]:
            self.assertIsNotNone(ag.check_command(c, CFG), c)


class Segments(unittest.TestCase):
    def test_compound_and_substitution_split(self):
        words = [w[0] for w in ag.segments('X=1 cargo test && echo "$(git rev-parse HEAD)" | tail -3; ls')]
        self.assertEqual(words, ["cargo", "echo", "git", "tail", "ls"])

    def test_unknown_command_in_substitution_refused(self):
        self.assertIsNotNone(ag.check_command('echo "$(curl -s x)"', CFG))

    def test_git_global_option_skipped(self):
        self.assertIsNone(ag.check_command("git -C sub status --short", CFG))
        self.assertIsNotNone(ag.check_command("git -C sub fetch", CFG))


class Hooks(unittest.TestCase):
    def setUp(self):
        self.old = os.getcwd()
        self.tmp = tempfile.TemporaryDirectory()
        self.repo = Path(self.tmp.name)
        run("git", "init", "-q", cwd=self.repo)
        run("git", "config", "user.email", "t@example.org", cwd=self.repo)
        run("git", "config", "user.name", "t", cwd=self.repo)
        (self.repo / "README").write_text("x\n")
        run("git", "add", "README", cwd=self.repo)
        run("git", "commit", "-q", "-m", "start", cwd=self.repo)
        os.chdir(self.repo)
        self.data = {"session_id": "s1", "agent_id": "a1"}

    def tearDown(self):
        os.chdir(self.old)
        self.tmp.cleanup()

    def pre(self, tool, **inp):
        err = io.StringIO()
        with redirect_stderr(err):
            code = ag.pre({**self.data, "tool_name": tool, "tool_input": inp}, CFG)
        return code, err.getvalue()

    def stop(self, active=False):
        out = io.StringIO()
        with redirect_stdout(out):
            ag.stop({**self.data, "stop_hook_active": active}, CFG)
        return json.loads(out.getvalue()) if out.getvalue().strip() else None

    def write(self, rel, text="x\n"):
        p = self.repo / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)

    def test_write_to_test_path_allowed(self):
        self.assertEqual(self.pre("Write", file_path=str(self.repo / EX["write"][0]))[0], 0)

    def test_write_to_production_path_blocked_with_reason(self):
        code, err = self.pre("Edit", file_path=str(self.repo / EX["refused"][0]))
        self.assertEqual(code, 2)
        self.assertIn(EX["refused"][0], err)

    def test_write_outside_repository_blocked(self):
        self.assertEqual(self.pre("Write", file_path="/etc/hosts")[0], 2)

    def test_bash_blocked_with_reason(self):
        code, err = self.pre("Bash", command="git stash")
        self.assertEqual(code, 2)
        self.assertTrue(err)

    def test_stop_passes_when_only_tests_changed(self):
        self.pre("Bash", command="git status")
        self.write(EX["write"][0])
        self.assertIsNone(self.stop())

    def test_stop_blocks_once_for_production_change(self):
        self.pre("Bash", command="git status")
        self.write(EX["report"][0])
        verdict = self.stop()
        self.assertEqual(verdict["decision"], "block")
        self.assertIn(EX["report"][0], verdict["reason"])
        self.assertIn("Bericht", verdict["reason"])
        self.assertIsNone(self.stop(active=True))

    def test_stop_blocks_for_file_outside_written_by_shell(self):
        self.pre("Bash", command="git status")
        self.write(EX["refused"][0])
        verdict = self.stop()
        self.assertIn("nicht committen", verdict["reason"])

    def test_stop_checks_own_commits_and_ignores_older_changes(self):
        self.write(EX["refused"][1])  # dirty before the agent started
        self.pre("Bash", command="git status")
        self.write(EX["report"][0])
        run("git", "add", EX["report"][0], cwd=self.repo)
        run("git", "commit", "-q", "-m", "test(auto): x (abc)", cwd=self.repo)
        verdict = self.stop()
        self.assertIn(EX["report"][0], verdict["reason"])
        self.assertNotIn(EX["refused"][1], verdict["reason"])

    def test_stop_without_baseline_passes(self):
        self.assertIsNone(self.stop())


if __name__ == "__main__":
    unittest.main()
