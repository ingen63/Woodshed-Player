#!/usr/bin/env python3
"""Parity list for the migration to Tauri (#167, docs/UMBAUPLAN-TAURI.md, step M0).

Writes docs/MIGRATION-PARITAET.md: one row per acceptance criterion `#Nr/AKn` from the GitHub issues and from the
test sources, plus one row per feature of the Flutter app in docs/FUNKTIONEN.md.

    python3 tools/migration_parity.py                      # fetches the issues with gh
    python3 tools/migration_parity.py --issues issues.json  # from `gh issue list --state all --json ...`
    python3 tools/migration_parity.py --check               # offline: the list still matches tests and features

Columns «Neuer Test» and «Status» of an existing file are kept for rows that exist again, so the list can be
regenerated while the migration fills it.
"""

import argparse
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "MIGRATION-PARITAET.md")

# Where tests live. Comments in production code that mention a criterion are not tests.
TEST_SOURCES = [
    ("app/test", re.compile(r"\.dart$")),
    ("app/integration_test", re.compile(r"\.dart$")),
    ("app/tool", re.compile(r"_test\.dart$")),
    ("packages/audio-core/tests", re.compile(r"\.(cpp|hpp|h|mm|cmake|txt)$")),
    ("packages/audio-core/web", re.compile(r"test.*\.(mjs|js|html)$")),
    ("packages/audio-web/wasm", re.compile(r"test.*\.(mjs|js|html)$")),
    ("tools", re.compile(r"^(smoke_.*|ios_sim_test)\.sh$")),
    (".claude/hooks", re.compile(r"test.*")),
]
CRITERION = re.compile(r"#(\d+)/AK(\d+)\b")
CHECKBOX = re.compile(r"^\s*- \[([ xX])\]\s*(.*)$")
LEADING_AK = re.compile(r"^\**\s*AK(\d+)\b\**\s*[:.]?\s*\**\s*")

# Issues of the migration itself are not part of the parity.
MIGRATION_ISSUES = range(167, 180)

# Decided by hand (#167, 02.12.2026): criteria the heuristics cannot place.
DECIDED = {
    (3, 21): "entfällt (E3)",  # native iOS app; the web app on the iPhone: #158
    (18, 1): "entfällt (E3)",  # native iOS app; the web app on the lock screen: #39
    (99, 1): "entfällt (E3)",  # smoke test on the iOS simulator
    (155, 5): "entfällt (E3)",  # iOS smoke test in the nightly run
    (52, 2): "Issue offen",  # sign-in of the web app on the iPhone, not the native app
    (52, 3): "Issue offen",
    (117, 3): "entfällt (#117)",  # iOS removed from CI; nothing to carry over
    (117, 4): "entfällt (#117)",  # iOS removed from the hook; nothing to carry over
    (44, 3): "bleibt (Kern)",  # name of the aggregate device: the recorder of the core (#176)
}

# Step and target package per area of a test.
TARGETS = {
    "core": ("audio-core", "M2"),
    "web-core": ("audio-web", "M3"),
    "native-core": ("tauri-audio", "M4"),
    "platform": ("platform", "M5"),
    "storage": ("storage", "M6"),
    "domain": ("apps/woodshed (domain)", "M6"),
    "i18n": ("i18n", "M7"),
    "ui": ("apps/woodshed (UI)", "M8"),
    "integration": ("apps/woodshed (Integration)", "M9"),
    "sync": ("sync", "M10"),
    "release": ("Release und Doku", "M11"),
    "repo": ("Werkzeuge und CI", "M2"),
}

PLATFORM_NAMES = re.compile(
    r"file_platform|platform_|keychain|secret_store|media_session|wake_lock|file_drop|drop|install_hint|file_store|"
    r"storage|document_language|audio_session"
)
INTEGRATION_NAMES = re.compile(
    r"command|cli|recording|recorder|armed|system_audio|export|menu|shortcut|keep_app|single_instance|smoke|"
    r"device_change|interruption"
)
RELEASE_NAMES = re.compile(r"release|readme|changelog|help_test|license|about|screenshots|command_line_script")
REPO_NAMES = re.compile(
    r"hook|coverage|mutants|network_free|slow_tests|clean_tmp|ios_sim|test_quality|workflow|web_start_check|ci_"
)


def area_of(path):
    """The area of the new stack a test file belongs to."""
    name = os.path.basename(path)
    if path.startswith("packages/audio-core/tests"):
        return "core"
    if path.startswith(("packages/audio-core/web", "packages/audio-web")) or "/web/wp_core" in path or "web_core" in name or "wasm" in name:
        return "web-core"
    if path.startswith(("tools/", ".claude/")):
        return "integration" if name.startswith("smoke_") else "repo"
    if path.startswith("app/integration_test"):
        return "ui"
    if path.startswith("app/tool"):
        if RELEASE_NAMES.search(name):
            return "release"
        return "repo"
    if REPO_NAMES.search(name):
        return "repo"
    if RELEASE_NAMES.search(name):
        return "release"
    imports = {}
    try:
        with open(os.path.join(ROOT, path), encoding="utf-8") as f:
            for m in re.finditer(r"package:woodshed_player/(\w+)/(\w+)", f.read()):
                imports[m.group(1)] = imports.get(m.group(1), 0) + 1
    except OSError:
        pass
    if "sync" in name or imports and max(imports, key=imports.get) == "sync":
        return "sync"
    if "l10n" in name or "locale" in name or "language" in name and "document" not in name:
        return "i18n"
    if INTEGRATION_NAMES.search(name):
        return "integration"
    if PLATFORM_NAMES.search(name):
        return "platform"
    if "audio_core" in name or "wp_core" in name or "ffi" in name:
        return "native-core"
    top = max(imports, key=imports.get) if imports else ""
    return {
        "library": "storage",
        "player": "domain",
        "metronome": "domain",
        "ui": "ui",
        "l10n": "i18n",
        "app": "domain",
    }.get(top, "ui" if path.startswith("app/test") else "repo")


# Area decided by hand (#170, 02.12.2026): criteria whose tests reach into the web core but that belong to
# another step.
AREA_DECIDED = {
    (13, 2): "integration",  # rules for the integration tests, not the web core
    (13, 4): "release",  # nightly builds and tests on all platforms (CI)
    (116, 8): "sync",  # the trimmed title on other devices
    (120, 6): "ui",  # the trim dialog with listening, question and loops
    # #172 (M5, 02.12.2026): criteria whose tests share a file with the platform but test the library, the views or
    # the wiring of the app; the platform itself (FileStore, picker, drop, Wake Lock, Media Session) is tested in M5.
    (35, 2): "storage",  # a track by its SHA-256, stored once (import of the library)
    (35, 3): "storage",  # picked files stay in the library after a reload
    (35, 4): "storage",  # the path as device-local information of the library
    (36, 3): "storage",  # migration of an old library.json
    (35, 5): "ui",  # persistence asked once there are tracks, usage in the footer of the library
    (43, 4): "ui",  # sizes in the footer by locale
    (84, 4): "repo",  # no Dropbox in the repository (text check)
    (95, 1): "repo",  # tests wait for a state (rule for the tests)
    (109, 1): "integration",  # Wake Lock while a track plays (link to the player, M9)
    (109, 2): "integration",
    (109, 3): "integration",
    (109, 4): "integration",
    (121, 1): "integration",  # dragging files into the window (M9)
    (121, 2): "integration",
    (121, 3): "integration",
    (121, 4): "integration",
    (121, 5): "integration",
    (144, 3): "integration",  # lang of <html> follows the language of the app
    (157, 7): "integration",  # a recording ends when the app goes to the background
}


AREA_ORDER = ["core", "web-core", "native-core", "platform", "storage", "domain", "i18n", "ui", "integration",
              "sync", "release", "repo"]


def test_index():
    """Criterion -> sorted list of test files that name it."""
    found = {}
    for base, pattern in TEST_SOURCES:
        top = os.path.join(ROOT, base)
        for dirpath, dirnames, filenames in os.walk(top):
            dirnames[:] = [d for d in dirnames if d not in ("build", "third_party", "node_modules", ".dart_tool")]
            for fn in filenames:
                if not pattern.search(fn):
                    continue
                path = os.path.relpath(os.path.join(dirpath, fn), ROOT)
                try:
                    with open(os.path.join(dirpath, fn), encoding="utf-8") as f:
                        text = f.read()
                except (OSError, UnicodeDecodeError):
                    continue
                for m in CRITERION.finditer(text):
                    found.setdefault((int(m.group(1)), int(m.group(2))), set()).add(path)
    return {k: sorted(v) for k, v in found.items()}


def removed_by_e3():
    """Criteria whose only tests went away with the native iOS app (#117, decision E3)."""
    rev = subprocess.run(["git", "log", "--format=%H", "-1", "--grep", r"(#117)$", "--", "app/ios"],
                         cwd=ROOT, capture_output=True, text=True).stdout.strip()
    if not rev:
        return set()
    before = subprocess.run(["git", "grep", "-oE", r"#[0-9]+/AK[0-9]+", f"{rev}~1", "--", *[b for b, _ in TEST_SOURCES]],
                            cwd=ROOT, capture_output=True, text=True).stdout
    ids = set()
    for line in before.splitlines():
        _, path, match = line.split(":", 2)
        if not is_test_file(path):
            continue
        m = CRITERION.match(match)
        ids.add((int(m.group(1)), int(m.group(2))))
    return ids


def is_test_file(path):
    return any(path.startswith(base + "/") and pattern.search(os.path.basename(path)) for base, pattern in TEST_SOURCES)


def load_issues(path):
    if path:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    out = subprocess.run(
        ["gh", "issue", "list", "--state", "all", "--limit", "1000", "--json",
         "number,title,state,stateReason,body"],
        cwd=ROOT, check=True, capture_output=True, text=True).stdout
    return json.loads(out)


def criteria_of(issue):
    """[(ak, checked, text)] in the order of the issue; AKn from the label or the position."""
    result = []
    for line in (issue.get("body") or "").splitlines():
        m = CHECKBOX.match(line)
        if not m:
            continue
        text = m.group(2)
        lead = LEADING_AK.match(text)
        ak = int(lead.group(1)) if lead else len(result) + 1
        if lead:
            text = text[lead.end():]
        result.append((ak, m.group(1) != " ", text))
    return result


def short(text, limit=90):
    text = re.sub(r"\*\*|`|\[(.*?)\]\([^)]*\)", lambda m: m.group(1) or "", text)
    text = re.sub(r"\s+", " ", text).replace("|", "/").strip()
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


IOS_ONLY = re.compile(r"\b(iOS|iPhone|iPad)\b")
NOT_IOS = re.compile(r"Web-App|PWA|Browser|Safari|macOS|Mac\b|Desktop|Windows|Linux|Android", re.I)


def status_of(issue, checked, tests, text, gone):
    decided = DECIDED.get((issue["number"], issue.get("_ak")))
    if decided:
        return decided
    if issue["state"] == "CLOSED" and issue.get("stateReason") == "NOT_PLANNED":
        return "entfällt (verworfen)"
    if not tests and gone:
        return "entfällt (E3)"
    if tests and all(t.startswith("packages/audio-core/") for t in tests):
        return "bleibt (Kern)"
    native_ios_tests = tests and all("ios" in t for t in tests)
    if IOS_ONLY.search(text) and not NOT_IOS.search(text) and (not tests or native_ios_tests):
        return "prüfen (E3?)"
    if issue["state"] == "OPEN" and not checked:
        return "Issue offen" if not tests else "offen"
    return "offen" if tests else "ohne Test"


def existing_rows():
    """Kept columns of rows that exist already: id -> (new test, status)."""
    kept = {}
    if not os.path.exists(OUT):
        return kept
    with open(OUT, encoding="utf-8") as f:
        for line in f:
            m = re.match(r"^\| (#\d+/AK\d+) \|", line)
            if m:
                cells = [c.strip() for c in line.strip().strip("|").split("|")]
                kept[m.group(1)] = (cells[4], cells[5])
    return kept


# Feature rows of docs/FUNKTIONEN.md (Flutter app): platforms and target step. Keys are the start of the first cell.
FEATURES = {
    "Plattformen": ("alle", "M11"),
    "Web-App (#41)": ("Web", "M9, M11"),
    "Web-App am Handy (#39)": ("Web (iPhone, iPad, Android)", "M9"),
    "Bereiche (#115)": ("alle", "M8"),
    "Player (#115)": ("alle", "M6, M8"),
    "Üben und Metronom (#115)": ("alle", "M6, M8"),
    "Grössen": ("alle", "M8"),
    "Wellenform": ("alle", "M4, M3, M8"),
    "Loop": ("alle", "M6, M8"),
    "Tempo": ("alle", "M6, M8"),
    "Kürzel-Badges": ("alle mit Tastatur", "M8"),
    "Hilfe und Tastenkürzel (#148)": ("alle", "M8"),
    "Bibliothek": ("alle", "M5, M6, M8, M9"),
    "Mehrere Titel auswählen (#122)": ("alle", "M8"),
    "Playlists (#114)": ("alle", "M6, M8"),
    "Anfang und Ende abschneiden (#116, M4A #120)": ("alle", "M4, M3, M8"),
    "Export als MP3 (nur Mac, #141)": ("macOS", "M4, M9"),
    "Metronom": ("alle", "M6, M8"),
    "Automatische Tempo-Steigerung": ("alle", "M6, M8"),
    "Steigerung nach Durchgängen": ("alle", "M6, M8"),
    "Gerätewechsel": ("alle", "M9"),
    "Aufnahme (Mac, Windows, Linux und Web-App)": ("macOS, Windows, Linux, Web", "M4, M3, M9"),
    "Scharfe Aufnahme beim Üben": ("macOS, Windows, Linux, Web", "M8, M9"),
    "Kommandozeile (#140": ("macOS; Windows und Linux nur `play`", "M9"),
    "Darstellung": ("alle", "M8"),
    "Bibliothek und Datenformat (#36)": ("alle", "M5, M6"),
    "Abgleich zwischen Geräten (#37, #53)": ("alle", "M10"),
    "Abgleich über Google Drive (#54)": ("macOS, Windows, Linux, Web", "M10"),
    "Sprache": ("alle", "M7"),
    "Über Woodshed Player (#50)": ("alle", "M8, M9"),
    "Build im Fenstertitel": ("alle", "M8"),
}


def feature_rows():
    """Rows of the feature tables of the app in docs/FUNKTIONEN.md (#178: the section of the Tauri app)."""
    with open(os.path.join(ROOT, "docs", "FUNKTIONEN.md"), encoding="utf-8") as f:
        text = f.read()
    start = text.index("## App (`apps/woodshed/`)")
    end = text.index("\n## ", start + 1)
    rows = []
    for line in text[start:end].splitlines():
        if not line.startswith("| ") or line.startswith("| ---") or line.startswith("| Funktion |"):
            continue
        first = line.strip("|").split("|")[0].strip()
        if first.startswith("!["):
            continue  # screenshot table
        if first.startswith("Desktop ("):
            continue
        rows.append(first)
    return rows


def feature_target(name):
    for key, value in FEATURES.items():
        if name.startswith(key):
            return value
    return ("?", "?")


def check(path=OUT):
    """Problems of the parity list against the test sources and docs/FUNKTIONEN.md (#167/AK2, AK3); [] if none."""
    problems = []
    with open(path, encoding="utf-8") as f:
        text = f.read()
    stated = re.search(r"- Kriterien: \*\*(\d+)\*\*", text)
    rows = re.findall(r"^\| (#\d+/AK\d+) \|", text, flags=re.M)
    if not stated or int(stated.group(1)) != len(rows):
        problems.append(f"{len(rows)} rows, but the list states {stated.group(1) if stated else 'no number'}")
    seen = set()
    for key in rows:
        if key in seen:
            problems.append(f"{key} twice")
        seen.add(key)
    for (number, ak), files in sorted(test_index().items()):
        if number in MIGRATION_ISSUES or all(f.startswith("app/tool/report/") for f in files) and number >= 900:
            continue
        if f"#{number}/AK{ak}" not in seen:
            problems.append(f"#{number}/AK{ak} is named in {files[0]} but missing in the list "
                            "(regenerate: python3 tools/migration_parity.py)")
    for key in re.findall(r"^\| (#\d+/AK\d+) \|.*\| prüfen \(E3\?\) \|$", text, flags=re.M):
        problems.append(f"{key} is still «prüfen (E3?)»: decide it in DECIDED of tools/migration_parity.py")
    section = text[text.index("## Funktionen"):] if "## Funktionen" in text else ""
    listed = {line.strip("|").split("|")[0].strip() for line in section.splitlines() if line.startswith("| ")}
    for name in feature_rows():
        if name.replace("|", "/") not in listed:
            problems.append(f"feature «{name[:40]}» missing in the list")
        if feature_target(name) == ("?", "?"):
            problems.append(f"feature «{name[:40]}» has no target step in tools/migration_parity.py")
    return problems


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--issues", help="JSON of `gh issue list --state all --json number,title,state,stateReason,body`")
    parser.add_argument("--check", action="store_true", help="only check the list, offline")
    args = parser.parse_args()
    if args.check:
        problems = check()
        for p in problems:
            print(p, file=sys.stderr)
        sys.exit(1 if problems else 0)

    issues = {i["number"]: i for i in load_issues(args.issues) if i["number"] not in MIGRATION_ISSUES}
    tests = test_index()
    e3 = removed_by_e3()
    kept = existing_rows()

    rows = []
    for number in sorted(issues):
        issue = issues[number]
        for ak, checked, text in criteria_of(issue):
            issue["_ak"] = ak
            files = tests.pop((number, ak), [])
            area = AREA_DECIDED.get((number, ak)) or min((area_of(f) for f in files), key=AREA_ORDER.index,
                                                         default=None)
            rows.append((number, ak, short(text), files, area, status_of(issue, checked, files, text, (number, ak) in e3)))
    for (number, ak), files in sorted(tests.items()):
        if number in MIGRATION_ISSUES:
            continue
        if number not in issues and all(f.startswith("app/tool/report/") for f in files):
            continue  # made-up issue numbers in the tests of the report tool
        # Named in a test, but the issue has no such criterion (or the issue is unknown).
        area = min((area_of(f) for f in files), key=AREA_ORDER.index)
        title = "Issue unbekannt" if number not in issues else "Kriterium fehlt im Issue"
        rows.append((number, ak, f"({title})", files, area, "unklar"))

    # Kept columns; a status set by hand during the migration wins over the computed one.
    for i, (number, ak, text, files, area, status) in enumerate(rows):
        new_test, old_status = kept.get(f"#{number}/AK{ak}", ("", ""))
        if old_status and old_status not in ("offen", "ohne Test", "prüfen (E3?)", "Issue offen", "unklar",
                                             "entfällt (verworfen)", "entfällt (E3)",
                                             "entfällt (#117)"):
            status = old_status
        rows[i] = (number, ak, text, files, area, status, new_test)

    counts = {}
    for row in rows:
        counts[row[5]] = counts.get(row[5], 0) + 1
    tested = sum(1 for r in rows if r[3])

    out = []
    out.append("# Paritätsliste: Flutter-App → Tauri\n")
    out.append(
        "Erzeugt mit `python3 tools/migration_parity.py` (#167, `docs/UMBAUPLAN-TAURI.md`, Schritt M0). Die Spalten "
        "«Neuer Test» und «Status» bleiben beim erneuten Erzeugen erhalten. Kriterien der Umbau-Issues #167–#179 "
        "stehen nicht in der Liste.\n")
    out.append("## Zahlen\n")
    out.append(f"- Kriterien: **{len(rows)}** (Zeilen der Tabelle «Kriterien»)")
    out.append(f"- davon mit Test im heutigen Stack: {tested}")
    for status in sorted(counts):
        out.append(f"- Status «{status}»: {counts[status]}")
    out.append("")
    out.append("## Status\n")
    out.append("| Status | Bedeutung |")
    out.append("|---|---|")
    out.append("| offen | Test im heutigen Stack, neuer Test fehlt noch |")
    out.append("| ohne Test | Kriterium ohne automatischen Test; im neuen Stack «von Hand geprüft» oder neuer Test |")
    out.append("| bleibt (Kern) | nur Tests des C++-Kerns; sie ziehen mit dem Kern um (M2) und gelten unverändert |")
    out.append("| entfällt (E3) | Test fiel mit der nativen iOS-App weg (#117, Entscheid E3) |")
    out.append("| entfällt (#117) | Aufräumen der iOS-App in CI und Hook; im neuen Stack nichts zu übertragen |")
    out.append("| prüfen (E3?) | betrifft wohl nur die native iOS-App; entfällt nach E3, wenn bestätigt |")
    out.append("| entfällt (verworfen) | Issue als «not planned» geschlossen |")
    out.append("| Issue offen | Issue noch offen, Kriterium nicht erfüllt |")
    out.append("| unklar | Kennung im Test, aber ohne passendes Kriterium im Issue |")
    out.append("| neu geprüft / von Hand geprüft / entfällt / Abweichung | gesetzt während M3–M12 |")
    out.append("| bleibt (Werkzeug) | Test von Repo, Werkzeug, Workflow oder Doku (z. B. `app/tool/`, "
               "`test_quality_workflow_test.dart`), kein Verhalten der App; läuft weiter, Umzug mit #185 |")
    out.append("| bleibt (Repo) | Prozess, Werkzeug, CI, Doku oder Machbarkeitstest, unabhängig von der App |")
    out.append("| entfällt (Vorgängerversion) | betrifft nur Swift, Flutter oder die native iOS-App (Build, Testwerkzeug, "
               "Bindung) |")
    out.append("| entfällt (Issue offen) | Issue noch offen, auch die Vorgängerversion erfüllt es nicht; kommt mit dem "
               "Issue in die App |")
    out.append("| von Hand prüfen | Prüfung von Hand durch Dich steht aus (Gerät oder Berechtigung, die Claude nicht hat) |")
    out.append("| offen (CI) | braucht einen Rauchtest der Tauri-App unter Windows und Linux in CI |")
    out.append("")
    out.append("## Kriterien\n")
    out.append("| Kriterium | Kurztext | Heutiger Test | Zielpaket (Schritt) | Neuer Test | Status |")
    out.append("|---|---|---|---|---|---|")
    for number, ak, text, files, area, status, new_test in rows:
        key = f"#{number}/AK{ak}"
        shown = ", ".join(f"`{f}`" for f in files[:3]) + (f" +{len(files) - 3}" if len(files) > 3 else "")
        target = "{} ({})".format(*TARGETS[area]) if area else ""
        out.append(f"| {key} | {text} | {shown} | {target} | {new_test} | {status} |")
    out.append("")
    out.append("## Funktionen\n")
    out.append("Je Zeile der Funktionstabellen der Flutter-App in `docs/FUNKTIONEN.md`.\n")
    out.append("| Funktion | Plattformen | Zielschritt |")
    out.append("|---|---|---|")
    for name in feature_rows():
        platforms, step = feature_target(name)
        out.append(f"| {name.replace('|', '/')} | {platforms} | {step} |")
    out.append("")
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("\n".join(out))
    print(f"{os.path.relpath(OUT, ROOT)}: {len(rows)} criteria, {tested} with a test", file=sys.stderr)


if __name__ == "__main__":
    main()
