"""#169/AK5: tests of tools/architecture_check.py; every rule fails on a deliberate violation (negative test).
Run by `make test-tools`: python3 -m unittest -q tools/test_architecture_check.py"""

import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import architecture_check as ac  # noqa: E402

LICENSES = {
    "allowed": ["MIT", "Apache-2.0", "Unicode-3.0"],
    "direct": {"npm": {"vite": "MIT"}, "cargo": {"tauri": "Apache-2.0 OR MIT"}},
    "exceptions": {"cargo:cssparser": "MPL-2.0: decided", "npm:lightningcss*": "MPL-2.0: build tool"},
}


class Repo:
    """A minimal workspace in a temporary folder."""

    def __init__(self):
        self.dir = tempfile.TemporaryDirectory()
        self.root = self.dir.name
        self.write("tools/licenses.json", json.dumps(LICENSES))
        self.write("package.json", json.dumps({"devDependencies": {"vite": "1"}}))
        self.write("Cargo.toml", '[workspace]\nmembers = []\n[workspace.dependencies]\ntauri = "2"\n')
        self.write("apps/woodshed/src-tauri/tauri.conf.json",
                   json.dumps({"app": {"security": {"csp": "default-src 'self'"}}}))
        self.write("apps/woodshed/src-tauri/capabilities/main.json",
                   json.dumps({"identifier": "main", "permissions": ["core:default"]}))

    def write(self, path, text):
        full = os.path.join(self.root, path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w", encoding="utf-8") as f:
            f.write(text)

    def close(self):
        self.dir.cleanup()


class ArchitectureCheckTest(unittest.TestCase):
    def setUp(self):
        self.repo = Repo()
        self.addCleanup(self.repo.close)

    def licenses(self, npm=None, cargo=None):
        return ac.check_licenses(self.repo.root, npm or {"vite": "MIT"}, cargo or {"tauri": "Apache-2.0 OR MIT"})

    def test_clean_workspace_passes(self):
        self.assertEqual(ac.check_core_access(self.repo.root), [])
        self.assertEqual(ac.check_tauri_rights(self.repo.root), [])
        self.assertEqual(self.licenses(), [])

    # R-A2
    def test_ra2_app_linking_the_core_fails(self):
        self.repo.write("apps/woodshed/src-tauri/build.rs", 'println!("cargo:rustc-link-lib=dylib=wp_core");\n')
        self.assertEqual(len(ac.check_core_access(self.repo.root)), 1)

    def test_ra2_tauri_audio_may_link_the_core(self):
        self.repo.write("packages/tauri-audio/build.rs", 'cmake::Config::new("../audio-core");\n')
        self.assertEqual(ac.check_core_access(self.repo.root), [])

    # R-A3
    def test_ra3_unlisted_direct_dependency_fails(self):
        self.repo.write("packages/storage/package.json", json.dumps({"dependencies": {"left-pad": "1"}}))
        errors = self.licenses()
        self.assertEqual(len(errors), 1)
        self.assertIn("left-pad", errors[0])

    def test_ra3_unlisted_cargo_dependency_fails(self):
        self.repo.write("packages/tauri-audio/Cargo.toml", '[package]\nname = "p"\n[dependencies]\nrand = "1"\n')
        self.assertIn("rand", "".join(self.licenses()))

    def test_ra3_disallowed_licence_fails(self):
        errors = self.licenses(npm={"vite": "MIT", "gpl-thing": "GPL-3.0-only"})
        self.assertEqual(len(errors), 1)
        self.assertIn("GPL-3.0-only", errors[0])

    def test_ra3_missing_licence_fails(self):
        self.assertEqual(len(self.licenses(cargo={"tauri": "MIT", "mystery": None})), 1)

    def test_ra3_named_exceptions_pass_others_with_same_licence_fail(self):
        self.assertEqual(self.licenses(cargo={"cssparser": "MPL-2.0"}, npm={"lightningcss-linux-x64": "MPL-2.0"}), [])
        self.assertEqual(len(self.licenses(cargo={"other-mpl": "MPL-2.0"})), 1)

    def test_spdx_expressions(self):
        allowed = {"MIT", "Apache-2.0", "Unicode-3.0"}
        self.assertTrue(ac.spdx_ok("MIT OR Apache-2.0", allowed))
        self.assertTrue(ac.spdx_ok("MIT/Apache-2.0", allowed))
        self.assertTrue(ac.spdx_ok("(MIT OR Apache-2.0) AND Unicode-3.0", allowed))
        self.assertTrue(ac.spdx_ok("MIT OR LGPL-2.1-or-later", allowed))
        self.assertFalse(ac.spdx_ok("MIT AND GPL-2.0", allowed))
        self.assertFalse(ac.spdx_ok("", allowed))
        self.assertFalse(ac.spdx_ok(None, allowed))

    # R-A5
    def test_ra5_fs_default_fails(self):
        self.repo.write("apps/woodshed/src-tauri/capabilities/files.json", json.dumps({"permissions": ["fs:default"]}))
        self.assertEqual(len(ac.check_tauri_rights(self.repo.root)), 1)

    def test_ra5_double_star_scope_fails(self):
        cap = {"permissions": [{"identifier": "fs:allow-read", "allow": [{"path": "$HOME/**"}]}]}
        self.repo.write("apps/woodshed/src-tauri/capabilities/files.json", json.dumps(cap))
        self.assertEqual(len(ac.check_tauri_rights(self.repo.root)), 1)

    def test_ra5_generated_plugin_schema_passes_but_plugin_permissions_count(self):
        """#171: the schema of a plugin's permissions describes scopes («$HOME/**» as an example); it grants nothing."""
        schema = {"definitions": {"Scope": {"description": "e.g. { \"path\": \"$HOME/**\" }"}}}
        self.repo.write("packages/tauri-audio/permissions/schemas/schema.json", json.dumps(schema))
        self.assertEqual(ac.check_tauri_rights(self.repo.root), [])
        self.repo.write("packages/tauri-audio/permissions/files.toml", '[[permission]]\nidentifier = "x"\npath = "$HOME/**"\n')
        self.assertEqual(len(ac.check_tauri_rights(self.repo.root)), 1)

    def test_ra5_null_csp_fails(self):
        self.repo.write("apps/woodshed/src-tauri/tauri.conf.json", json.dumps({"app": {"security": {"csp": None}}}))
        self.assertEqual(len(ac.check_tauri_rights(self.repo.root)), 1)


if __name__ == "__main__":
    unittest.main()
