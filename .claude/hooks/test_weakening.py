#!/usr/bin/env python3
"""Gate against weakened tests (Claude Code hook, PostToolUse on Bash after `git commit`).

A commit may add tests freely. It must not silently weaken existing ones:

- fewer assertions in test files than before (deleted, commented out),
- fewer test cases (deleted test functions or test files),
- a new skip/ignore/only marker,
- a changed tolerance (a line with a tolerance keyword whose number changed),
- a changed or deleted golden file (only where the project lists golden paths).

An intended weakening is allowed when the commit message contains a line
`Test: #<issue> <reason>`. Without it the hook blocks and tells Claude to stop and report.

Project settings live next to this file in `test_weakening.json`:
  {"tests": ["<regex of test paths>", ...], "golden": ["<regex>", ...], "exclude": ["<regex>", ...]}

Usage:
  hook:        python3 .claude/hooks/test_weakening.py            (JSON from the hook on stdin)
  by hand:     python3 .claude/hooks/test_weakening.py --commit <rev>   (exit 1 on findings)

The same file is used in VivaPlan and Woodshed Player; only the JSON differs.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path

GIT_COMMIT_RE = re.compile(
    r"(^|[;&|(]\s*|\s)git(\s+(-C|-c|--git-dir|--work-tree)\s+\S+|\s+-\S+)*\s+commit(\s|$)"
)
JUSTIFICATION_RE = re.compile(r"^Test:\s*#\d+\s+\S", re.MULTILINE)

# Assertions in Rust, Dart, C++ (incl. the CHECK macros of Woodshed), JS/TS, Python, Swift.
ASSERT_RE = re.compile(
    r"\b(?:assert\w*!?|debug_assert\w*!|prop_assert\w*!|expect(?:Later|Async\w*)?|"
    r"EXPECT_\w+|ASSERT_\w+|REQUIRE\w*|CHECK\w*|XCTAssert\w*|XCTFail|self\.assert\w+|fail)\s*\("
    r"|#(?:expect|require)\s*\(|\bassert\s+[^=(]"
)
# Test cases.
TEST_RE = re.compile(
    r"#\[(?:tokio::|rstest|test_case|wasm_bindgen_)?test\b|\bproptest!\s*\{|"
    r"(?<![\w.])(?:test|testWidgets|it|testGoldens)\s*\(|"
    r"\bTEST(?:_F|_P)?\s*\(|^\s*(?:async\s+)?def\s+test_\w+|\bfunc\s+test\w*\s*\(|@Test\b|"
    r"^\s*static\s+void\s+test_\w+\s*\(|"
    r"\{\s*\"\w+\",(?=\s*\w*\s*(?:\}|$))"  # C++ test table of Woodshed: {"name", function},
)
# New skip / ignore / focus markers.
SKIP_RE = re.compile(
    r"#\[ignore\b|\bskip\s*:\s*(?:true\b|'|\")|"
    r"\b(?:test|it|describe|group)\.(?:skip|only|todo|fixme)\s*\(|\bx(?:it|test|describe|group)\s*\(|"
    r"\bfdescribe\s*\(|@Skip\b|@(?:unittest\.)?skip\w*\b|pytest\.mark\.(?:skip|xfail)|"
    r"GTEST_SKIP|\bDISABLED_\w+|XCTSkip|WILL_FAIL|"
    r"\bsolo\s*:\s*true|\btags\s*:.*\bskip\b"
)
TOLERANCE_RE = re.compile(
    r"toleran|epsilon|\beps\b|\bEPS\b|_NEAR\b|closeTo|approx|abs_diff|max_diff|\bdelta\b|"
    r"\.abs\(\)\s*<|\babs\s*\(.*\)\s*<|"
    r"\bwithin\b|\bmargin\b|\bulps?\b|\brel(?:ative)?_?tol",
    re.IGNORECASE,
)
NUMBER_RE = re.compile(r"(?<![\w.])\d+(?:[._]\d+)*(?:e[-+]?\d+)?")
COMMENT_RE = re.compile(r"^\s*(?://|#(?=\s|#|$)|/\*|\*|--|<!--)")


@dataclass
class FileDiff:
    path: str
    status: str = "M"  # A, M, D, R
    removed: list[str] = field(default_factory=list)
    added: list[str] = field(default_factory=list)


def git(*args: str, cwd: Path) -> str:
    return subprocess.run(
        ["git", *args], cwd=cwd, check=True, capture_output=True, text=True, errors="replace"
    ).stdout


def parse_diff(text: str) -> list[FileDiff]:
    files: list[FileDiff] = []
    cur: FileDiff | None = None
    for line in text.splitlines():
        if line.startswith("diff --git "):
            m = re.match(r"diff --git a/(.*) b/(.*)$", line)
            cur = FileDiff(path=m.group(2) if m else line)
            files.append(cur)
        elif cur is None:
            continue
        elif line.startswith("new file mode"):
            cur.status = "A"
        elif line.startswith("deleted file mode"):
            cur.status = "D"
        elif line.startswith("rename to "):
            cur.status = "R"
        elif line.startswith("+++ ") or line.startswith("--- "):
            if line.startswith("--- a/") and cur.status == "D":
                cur.path = line[6:]
        elif line.startswith("+"):
            cur.added.append(line[1:])
        elif line.startswith("-"):
            cur.removed.append(line[1:])
    return files


DOUBLE_QUOTED_RE = re.compile(r'"(?:[^"\\\n]|\\.)*"')
SINGLE_QUOTED_RE = re.compile(r"'(?:[^'\\\n]|\\.)*'")


def strip_strings(line: str) -> str:
    """Empties string literals, so markers or assertions inside test data do not count.

    `skip: 'reason'` keeps its quotes (`skip: ''`) and still counts as a marker. Single quotes are
    left alone when the line looks like Rust (lifetimes such as `&'a str`).
    """
    line = DOUBLE_QUOTED_RE.sub('""', line)
    if not re.search(r"&'\w|<'\w|'\w+\s*[,>:]", line):
        line = SINGLE_QUOTED_RE.sub("''", line)
    return line


def code_lines(lines: list[str]) -> list[str]:
    return [strip_strings(l) for l in lines if l.strip() and not COMMENT_RE.match(l)]


def count(regex: re.Pattern[str], lines: list[str]) -> int:
    return sum(len(regex.findall(l)) for l in code_lines(lines))


def tolerance(line: str) -> float | None:
    """The tolerance of a line: the last number after the tolerance keyword or `.abs() <`.

    `(x - 105.0).abs() < 1e-9` → 1e-9, `CHECK_NEAR(a, 0.5, 1e-3)` → 1e-3, `const TOL: f64 = 1e-6` → 1e-6.
    A changed expected value before the keyword is therefore no tolerance change.
    """
    m = TOLERANCE_RE.search(line)
    if not m:
        return None
    nums = NUMBER_RE.findall(line[m.end():])
    if not nums:
        return None
    try:
        return float(nums[-1].replace("_", ""))
    except ValueError:
        return None


def matches_any(path: str, patterns: list[str]) -> bool:
    return any(re.search(p, path) for p in patterns)


def find_weakenings(
    files: list[FileDiff], tests: list[str], golden: list[str], exclude: list[str] | None = None
) -> list[str]:
    findings: list[str] = []
    exclude = exclude or []
    test_files = [f for f in files if matches_any(f.path, tests) and not matches_any(f.path, exclude)]
    golden_files = [f for f in files if golden and matches_any(f.path, golden)]
    test_files = [f for f in test_files if f not in golden_files]

    removed_asserts = sum(count(ASSERT_RE, f.removed) for f in test_files)
    added_asserts = sum(count(ASSERT_RE, f.added) for f in test_files)
    if removed_asserts > added_asserts:
        where = ", ".join(
            f.path for f in test_files if count(ASSERT_RE, f.removed) > count(ASSERT_RE, f.added)
        )
        findings.append(
            f"{removed_asserts - added_asserts} Assertion(en) weniger in Testdateien ({where})"
        )

    removed_tests = sum(count(TEST_RE, f.removed) for f in test_files)
    added_tests = sum(count(TEST_RE, f.added) for f in test_files)
    if removed_tests > added_tests:
        findings.append(f"{removed_tests - added_tests} Testfall/Testfälle weniger")

    for f in test_files:
        if f.status == "D":
            findings.append(f"Testdatei gelöscht: {f.path}")
        skips = [l.strip() for l in code_lines(f.added) if SKIP_RE.search(l)]
        old = {l.strip() for l in f.removed}
        skips = [s for s in skips if s not in old]
        for s in skips[:3]:
            findings.append(f"neuer Skip-/Ignore-/Only-Marker in {f.path}: {s[:100]}")
        before = [t for l in code_lines(f.removed) if (t := tolerance(l)) is not None]
        after = [(t, l) for l in code_lines(f.added) if (t := tolerance(l)) is not None]
        if before and after:
            widest, line = max(after)
            if widest > max(before):
                findings.append(
                    f"Toleranz vergrössert in {f.path} ({max(before):g} → {widest:g}): {line.strip()[:100]}"
                )

    for f in golden_files:
        if f.status in ("M", "D", "R") and (f.removed or f.status == "D"):
            findings.append(f"Golden-Datei geändert oder gelöscht: {f.path}")
    return findings


@dataclass
class Config:
    tests: list[str]
    golden: list[str]
    exclude: list[str]


def load_config(here: Path) -> Config:
    cfg = json.loads((here / "test_weakening.json").read_text(encoding="utf-8"))
    return Config(list(cfg.get("tests", [])), list(cfg.get("golden", [])), list(cfg.get("exclude", [])))


def check_commit(repo: Path, rev: str, cfg: Config) -> tuple[list[str], bool]:
    msg = git("log", "-1", "--format=%B", rev, cwd=repo)
    diff = git("show", "--format=", "-M", "-U0", "--no-color", "--no-ext-diff", rev, cwd=repo)
    findings = find_weakenings(parse_diff(diff), cfg.tests, cfg.golden, cfg.exclude)
    return findings, bool(JUSTIFICATION_RE.search(msg))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--commit", help="check this revision and print findings (no hook JSON)")
    ap.add_argument("--repo", default=None, help="repository (default: CLAUDE_PROJECT_DIR or cwd)")
    ap.add_argument("--config-dir", default=None, help="folder with test_weakening.json")
    args = ap.parse_args()

    repo = Path(args.repo or os.environ.get("CLAUDE_PROJECT_DIR") or ".").resolve()
    cfg = load_config(Path(args.config_dir or Path(__file__).resolve().parent))

    if args.commit:
        findings, justified = check_commit(repo, args.commit, cfg)
        for f in findings:
            print(f)
        if findings and justified:
            print("begründet durch Zeile «Test: #Nr …»")
        return 1 if findings and not justified else 0

    try:
        event = json.load(sys.stdin)
    except json.JSONDecodeError:
        return 0
    cmd = (event.get("tool_input") or {}).get("command") or ""
    if not GIT_COMMIT_RE.search(cmd):
        return 0
    try:
        sha = git("rev-parse", "--short", "HEAD", cwd=repo).strip()
        state = repo / ".git" / "test-weakening.last"
        if state.exists() and state.read_text().strip() == sha:
            return 0
        state.write_text(sha)
        findings, justified = check_commit(repo, "HEAD", cfg)
    except (subprocess.CalledProcessError, OSError):
        return 0
    if not findings:
        return 0
    listed = "\n".join(f"- {f}" for f in findings)
    if justified:
        out = {
            "hookSpecificOutput": {
                "hookEventName": "PostToolUse",
                "additionalContext": f"Commit {sha} schwächt Tests ab, begründet mit «Test:»-Zeile:\n{listed}",
            }
        }
    else:
        out = {
            "decision": "block",
            "reason": (
                f"Commit {sha} schwächt bestehende Tests ab, ohne Zeile «Test: #Nr Begründung» "
                f"in der Commit-Nachricht:\n{listed}\n"
                "Tests nicht um den Code biegen. War die Abschwächung unbeabsichtigt: in einem neuen Commit "
                "wiederherstellen. Ist sie fachlich richtig (Anforderung geändert, Test war falsch): anhalten, "
                "die Begründung als Haltepunkt ins Issue schreiben und dem Menschen melden. Keinen Amend, "
                "die Historie nicht umschreiben. Ein Fehlalarm der Prüfung: ebenfalls melden."
            ),
        }
    print(json.dumps(out, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
