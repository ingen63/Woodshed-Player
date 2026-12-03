#!/usr/bin/env python3
"""Guard for the test agent, used as hooks in its frontmatter (.claude/agents/*.md).

  agent_guard.py pre   PreToolUse: Write/Edit only in allowed paths, Bash only with allowed commands.
                       Blocks with exit code 2 and the reason on stderr (the agent reads it).
  agent_guard.py stop  Stop of the agent (SubagentStop): compares with the state at its first tool call.
                       Files outside the allowed paths, or production files the agent may touch only
                       with a reason, block the stop once with a request to report them.

Configuration in agent_guard.json next to this script:
  write     regexes of repository paths the agent may write (tests, test modules)
  report    regexes of paths it may write only with a reason in its report (production code, build files)
  commands  allowed first words of a command
  git, gh   allowed subcommands (prefixes of the arguments)
  deny      regexes that are refused anywhere in a command

The command check is a seat belt, not a sandbox: python3 or make can still write anywhere,
which the stop check catches afterwards.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shlex
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load_config() -> dict:
    return json.loads((HERE / "agent_guard.json").read_text(encoding="utf-8"))


def repo_root() -> Path:
    out = subprocess.run(["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True)
    return Path(out.stdout.strip() or os.getcwd())


def git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=repo_root(), capture_output=True, text=True).stdout


def matches(path: str, patterns: list[str]) -> bool:
    return any(re.search(p, path) for p in patterns)


def rel_path(file_path: str) -> str:
    root = repo_root().resolve()
    p = Path(file_path)
    if not p.is_absolute():
        p = Path(os.getcwd()) / p
    try:
        return str(p.resolve().relative_to(root))
    except ValueError:
        return str(p)  # outside the repository: never allowed


# --- commands -------------------------------------------------------------------------

ASSIGNMENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*=")


def split_parts(command: str) -> list[str]:
    """Split at ;, |, ||, &&, newlines, ( ) outside quotes and at $( and backticks outside single quotes."""
    parts, cur, quote, i = [], [], None, 0
    while i < len(command):
        c = command[i]
        two = command[i:i + 2]
        if quote == "'":
            if c == "'":
                quote = None
            cur.append(c)
        elif two == "$(" or c == "`":
            parts.append("".join(cur)); cur = []
            i += 2 if two == "$(" else 1
            continue
        elif quote == '"':
            if c == '"':
                quote = None
            cur.append(c)
        elif c in "'\"":
            quote = c
            cur.append(c)
        elif two in ("&&", "||"):
            parts.append("".join(cur)); cur = []
            i += 2
            continue
        elif c in ";|\n()":
            parts.append("".join(cur)); cur = []
        else:
            cur.append(c)
        i += 1
    parts.append("".join(cur))
    return parts


def segments(command: str) -> list[list[str]]:
    """Split a shell command into simple commands, each as a list of words."""
    result = []
    for part in split_parts(command):
        part = part.strip()
        if not part or re.fullmatch(r"[\"'\s]*", part):  # remains of quotes around a substitution
            continue
        try:
            words = shlex.split(part, comments=True)
        except ValueError:
            words = part.split()
        while words and ASSIGNMENT.match(words[0]):
            words = words[1:]
        # redirections like 2>&1 or >file are not commands
        words = [w for w in words if not re.match(r"^\d*[<>&]", w)]
        if words:
            result.append(words)
    return result


def check_command(command: str, cfg: dict) -> str | None:
    for pattern in cfg.get("deny", []):
        if re.search(pattern, command):
            return f"Für den Test-Agenten verboten: {command.strip()[:120]}"
    for words in segments(command):
        name = os.path.basename(words[0])
        if name not in cfg["commands"]:
            return (f"«{name}» steht nicht auf der Freigabeliste des Test-Agenten "
                    f"({', '.join(sorted(cfg['commands']))}).")
        if name in ("git", "gh") and name in cfg:
            rest = words[1:]
            while rest and rest[0].startswith("-"):  # global options such as -C <dir>
                rest = rest[2:] if rest[0] in ("-C", "-c", "-R", "--repo") else rest[1:]
            args = " ".join(rest)
            if not any(args == p or args.startswith(p + " ") for p in cfg[name]):
                return f"«{name} {args[:60]}» ist für den Test-Agenten nicht freigegeben (erlaubt: {', '.join(cfg[name])})."
    return None


# --- state ----------------------------------------------------------------------------

def state_file(data: dict) -> Path:
    key = data.get("agent_id") or data.get("session_id") or "unknown"
    name = hashlib.sha1(str(key).encode()).hexdigest()[:16]
    d = Path(git("rev-parse", "--absolute-git-dir").strip() or ".git") / "agent-guard"
    d.mkdir(parents=True, exist_ok=True)
    return d / f"{name}.json"


def dirty_paths() -> set[str]:
    paths = set()
    for line in git("status", "--porcelain", "--untracked-files=all").splitlines():
        p = line[3:]
        if " -> " in p:
            p = p.split(" -> ", 1)[1]
        paths.add(p.strip('"'))
    return paths


def save_baseline(data: dict) -> None:
    f = state_file(data)
    if not f.exists():
        f.write_text(json.dumps({"head": git("rev-parse", "HEAD").strip(),
                                 "dirty": sorted(dirty_paths())}), encoding="utf-8")


def changed_since(base: dict) -> set[str]:
    files = dirty_paths() - set(base["dirty"])
    for sha in git("rev-list", f"{base['head']}..HEAD").split():
        subject = git("log", "-1", "--format=%s", sha).strip()
        if subject.startswith("test(auto)"):
            files |= set(git("show", "--format=", "--name-only", sha).split("\n")) - {""}
    return files


# --- hooks ----------------------------------------------------------------------------

def pre(data: dict, cfg: dict) -> int:
    save_baseline(data)
    tool = data.get("tool_name", "")
    inp = data.get("tool_input", {}) or {}
    reason = None
    if tool in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        path = rel_path(inp.get("file_path") or inp.get("notebook_path") or "")
        if not matches(path, cfg["write"] + cfg.get("report", [])):
            reason = (f"Der Test-Agent schreibt nur Testdateien; «{path}» gehört nicht dazu. "
                      "Fehler im Produktivcode melden statt ändern.")
    elif tool == "Bash":
        reason = check_command(inp.get("command", ""), cfg)
    if reason:
        print(reason, file=sys.stderr)
        return 2
    return 0


def stop(data: dict, cfg: dict) -> int:
    f = state_file(data)
    if not f.exists():
        return 0
    base = json.loads(f.read_text(encoding="utf-8"))
    files = sorted(changed_since(base))
    outside = [p for p in files if not matches(p, cfg["write"] + cfg.get("report", []))]
    report = [p for p in files if p not in outside and not matches(p, cfg["write"])]
    if data.get("stop_hook_active") or not (outside or report):
        f.unlink(missing_ok=True)
        return 0
    if outside:
        reason = ("Ausserhalb der Testpfade geändert: " + ", ".join(outside) + ". Diese Dateien nicht committen; "
                  "ist es schon geschehen, im Bericht als Abweichung mit Ursache nennen. Nichts zurücksetzen.")
    else:
        reason = ("Produktiv- oder Build-Dateien geändert: " + ", ".join(report) + ". Nenne jede im Bericht mit "
                  "Grund (z. B. verhaltenserhaltende Auslagerung zur Testbarkeit, Testprogramm eingetragen).")
    print(json.dumps({"decision": "block", "reason": reason}))
    return 0


def main() -> int:
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    try:
        data = json.load(sys.stdin)
    except ValueError:
        data = {}
    cfg = load_config()
    if mode == "pre":
        return pre(data, cfg)
    if mode == "stop":
        return stop(data, cfg)
    print("Aufruf: agent_guard.py pre|stop", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
