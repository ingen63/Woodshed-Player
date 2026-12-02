#!/usr/bin/env python3
"""Architecture rules of the migration to Tauri (#169, docs/UMBAUPLAN-TAURI.md section 3) that ESLint cannot check;
part of `make lint`. The others (R-A1, R-A2 for TypeScript, R-A4) are ESLint rules (eslint.config.js).

- R-A2: only packages/tauri-audio (and audio-web) build or link the C++ core: no other Cargo.toml, build.rs or
  CMakeLists.txt of the TypeScript/Rust part names packages/audio-core or wp_core.
- R-A3: every dependency of the pnpm and Cargo workspaces has an allowed licence (tools/licenses.json); every direct
  dependency is listed there.
- R-A5: no broad Tauri rights: no «fs:default», no «**» in permissions or scopes, the CSP is set (never null).

    python3 tools/architecture_check.py [--root DIR] [--skip-licenses]

Exit code 1 with one line per violation. Standard library only. Cargo: `cargo metadata` offline for this machine's
platform; with WP_LICENSES_ALL_PLATFORMS=1 (CI) for all platforms, which may download.
"""

import argparse
import glob
import json
import os
import re
import subprocess
import sys
import tomllib

CORE_CLIENTS = ("packages/tauri-audio/", "packages/audio-web/", "packages/audio-core/")
# The spike of M1 (#168) is a throwaway prototype outside the workspaces; it goes with M2's clean-up.
OUTSIDE = ("apps/spike/", "app/", "node_modules/", "target/")


def rel(root, path):
    return os.path.relpath(path, root).replace(os.sep, "/")


def project_files(root, patterns):
    out = []
    for pattern in patterns:
        for p in glob.glob(os.path.join(root, pattern), recursive=True):
            r = rel(root, p)
            if not any(r.startswith(o) or f"/{o}" in r for o in OUTSIDE):
                out.append(p)
    return sorted(set(out))


def check_core_access(root):
    """R-A2 on the Rust/CMake side."""
    errors = []
    for p in project_files(root, ["packages/**/Cargo.toml", "packages/**/build.rs", "packages/**/CMakeLists.txt",
                                  "apps/**/Cargo.toml", "apps/**/build.rs", "apps/**/CMakeLists.txt"]):
        r = rel(root, p)
        if r.startswith(CORE_CLIENTS):
            continue
        text = open(p, encoding="utf-8").read()
        if re.search(r"audio-core|wp_core", text):
            errors.append(f"R-A2: {r} uses the audio core; only tauri-audio and audio-web may")
    return errors


# --- R-A3 ------------------------------------------------------------------------------------------------------------

def spdx_ok(expr, allowed):
    """Whether an SPDX expression (with OR, AND, parentheses, and the old «/» for OR) is allowed."""
    if not expr:
        return False
    expr = expr.replace("/", " OR ")
    tokens = re.findall(r"\(|\)|[A-Za-z0-9.+\-]+(?: WITH [A-Za-z0-9.+\-]+)?", expr)
    pos = 0

    def parse_or():
        nonlocal pos
        value = parse_and()
        while pos < len(tokens) and tokens[pos] == "OR":
            pos += 1
            value = parse_and() or value
        return value

    def parse_and():
        nonlocal pos
        value = parse_atom()
        while pos < len(tokens) and tokens[pos] == "AND":
            pos += 1
            value = parse_atom() and value
        return value

    def parse_atom():
        nonlocal pos
        if pos >= len(tokens):
            return False
        tok = tokens[pos]
        pos += 1
        if tok == "(":
            value = parse_or()
            pos += 1  # «)»
            return value
        return tok in allowed

    value = parse_or()
    return value and pos == len(tokens)


def exception(name, kind, exceptions):
    for key in exceptions:
        k_kind, _, k_name = key.partition(":")
        if k_kind == kind and (k_name == name or (k_name.endswith("*") and name.startswith(k_name[:-1]))):
            return True
    return False


def npm_installed(root):
    """(name, licence) of every installed npm package of the pnpm store in node_modules/.pnpm."""
    out = {}
    store = os.path.join(root, "node_modules", ".pnpm")
    for p in glob.glob(os.path.join(store, "*", "node_modules", "*", "package.json")) + glob.glob(
            os.path.join(store, "*", "node_modules", "@*", "*", "package.json")):
        try:
            d = json.load(open(p, encoding="utf-8"))
        except (OSError, ValueError):
            continue
        lic = d.get("license")
        if isinstance(lic, dict):
            lic = lic.get("type")
        if d.get("name"):
            out[d["name"]] = lic
    return out


def npm_direct(root):
    names = set()
    for p in project_files(root, ["package.json", "packages/*/package.json", "apps/*/package.json"]):
        d = json.load(open(p, encoding="utf-8"))
        for key in ("dependencies", "devDependencies", "optionalDependencies", "peerDependencies"):
            names.update(n for n in d.get(key, {}) if not n.startswith("@woodshed/"))
    return names


def cargo_tomls(root):
    return project_files(root, ["Cargo.toml", "packages/*/Cargo.toml", "apps/*/src-tauri/Cargo.toml"])


def cargo_direct(root):
    names = set()
    for p in cargo_tomls(root):
        t = tomllib.load(open(p, "rb"))
        sections = [t.get("workspace", {}).get("dependencies", {})]
        sections += [t.get(k, {}) for k in ("dependencies", "build-dependencies", "dev-dependencies")]
        for target in t.get("target", {}).values():
            sections += [target.get(k, {}) for k in ("dependencies", "build-dependencies", "dev-dependencies")]
        for sec in sections:
            for name, spec in sec.items():
                if not (isinstance(spec, dict) and "path" in spec):
                    names.add(name)
    return names


def cargo_installed(root):
    """(name, licence) of every third-party crate of the Cargo workspace."""
    if not os.path.exists(os.path.join(root, "Cargo.toml")):
        return {}
    cmd = ["cargo", "metadata", "--format-version", "1"]
    if os.environ.get("WP_LICENSES_ALL_PLATFORMS") != "1":
        host = subprocess.run(["rustc", "-vV"], capture_output=True, text=True, cwd=root).stdout
        triple = re.search(r"^host: (\S+)", host, re.M).group(1)
        cmd += ["--offline", "--filter-platform", triple]
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=root)
    if r.returncode != 0:
        raise RuntimeError(f"cargo metadata failed: {r.stderr.strip()[:300]}")
    m = json.loads(r.stdout)
    used = {n["id"] for n in m["resolve"]["nodes"]}
    return {p["name"]: p["license"] for p in m["packages"] if p["id"] in used and p["source"]}


def check_licenses(root, npm=None, cargo=None):
    """R-A3; [npm] and [cargo] (name → licence) replace the installed packages in tests."""
    lst = json.load(open(os.path.join(root, "tools", "licenses.json"), encoding="utf-8"))
    allowed, direct, exceptions = set(lst["allowed"]), lst["direct"], lst["exceptions"]
    npm = npm_installed(root) if npm is None else npm
    cargo = cargo_installed(root) if cargo is None else cargo
    errors = []
    for kind, declared, installed in (("npm", npm_direct(root), npm), ("cargo", cargo_direct(root), cargo)):
        listed = direct.get(kind, {})
        for name in sorted(declared - set(listed)):
            errors.append(f"R-A3: {kind} dependency {name} is not in tools/licenses.json (ask first, CLAUDE.md)")
        for name, lic in sorted(installed.items()):
            if not spdx_ok(lic, allowed) and not exception(name, kind, exceptions):
                errors.append(f"R-A3: {kind} package {name} has licence {lic or 'none'}, not allowed")
    return errors


# --- R-A5 ------------------------------------------------------------------------------------------------------------

def strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for v in value.values():
            yield from strings(v)
    elif isinstance(value, list):
        for v in value:
            yield from strings(v)


def check_tauri_rights(root):
    errors = []
    for conf in project_files(root, ["apps/*/src-tauri/tauri.conf.json", "packages/*/tauri.conf.json"]):
        r = rel(root, conf)
        security = json.load(open(conf, encoding="utf-8")).get("app", {}).get("security", {})
        if not security.get("csp"):
            errors.append(f"R-A5: {r} has no CSP (app.security.csp must be set, never null)")
    caps = project_files(root, ["apps/*/src-tauri/capabilities/**/*.json", "apps/*/src-tauri/capabilities/**/*.toml",
                                "packages/*/permissions/**/*.json", "packages/*/permissions/**/*.toml"])
    for cap in caps:
        r = rel(root, cap)
        if re.match(r"packages/[^/]+/permissions/schemas/", r):
            continue  # JSON Schema that tauri-plugin generates (#171): it describes the format, it grants nothing
        data = (tomllib.load(open(cap, "rb")) if cap.endswith(".toml") else json.load(open(cap, encoding="utf-8")))
        data = {k: v for k, v in data.items() if k not in ("$schema", "description")} if isinstance(data, dict) else data
        for s in strings(data):
            if s == "fs:default":
                errors.append(f"R-A5: {r} grants fs:default")
            if "**" in s:
                errors.append(f"R-A5: {r} has a «**» scope: {s}")
    return errors


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    ap.add_argument("--skip-licenses", action="store_true")
    args = ap.parse_args()
    errors = check_core_access(args.root) + check_tauri_rights(args.root)
    if not args.skip_licenses:
        errors += check_licenses(args.root)
    for e in errors:
        print(e)
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
