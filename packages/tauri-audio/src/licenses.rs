//! #119, #171/AK4: licence texts of the libraries in the core and of LAME (#141), for the licence page of the app.
//! The core libraries are compiled in from packages/audio-core/third_party/ (verbatim); LAME is a resource of the
//! app, its text names version, source and the replaceable file.

/// A library with its licence text.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
pub struct License {
    /// Name on the licence page.
    pub name: &'static str,
    /// Folder in packages/audio-core/third_party/; empty for LAME.
    pub folder: &'static str,
    pub text: &'static str,
}

/// The libraries built into the core, on every platform.
pub const CORE: &[License] = &[
    License {
        name: "miniaudio",
        folder: "miniaudio",
        text: include_str!("../../audio-core/third_party/miniaudio/LICENSE"),
    },
    License {
        name: "Signalsmith Stretch",
        folder: "signalsmith-stretch",
        text: include_str!("../../audio-core/third_party/signalsmith-stretch/LICENSE.txt"),
    },
    License {
        name: "Signalsmith Linear",
        folder: "signalsmith-linear",
        text: include_str!("../../audio-core/third_party/signalsmith-linear/LICENSE.txt"),
    },
    License {
        name: "libFLAC",
        folder: "flac",
        text: include_str!("../../audio-core/third_party/flac/COPYING.Xiph"),
    },
];

/// LAME (LGPL, #141), only where the app carries it (macOS).
pub const LAME: License = License {
    name: "LAME",
    folder: "",
    text: include_str!("../licenses/LAME.txt"),
};

#[cfg(test)]
mod tests {
    use super::*;

    const ROOT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../..");

    /// Library folders in the table of packages/audio-core/third_party/README.md (rows like «| `flac/` | …»).
    fn readme_folders() -> Vec<String> {
        let readme = std::fs::read_to_string(format!("{ROOT}/packages/audio-core/third_party/README.md")).unwrap();
        readme
            .lines()
            .filter_map(|l| l.strip_prefix("| `"))
            .filter_map(|l| l.split_once("/`").map(|(folder, _)| folder.to_string()))
            .collect()
    }

    /// #119/AK1 (ported, #171/AK4): every library of the core has its full licence text with copyright notice.
    #[test]
    fn every_core_library_has_its_license() {
        let folders: Vec<&str> = CORE.iter().map(|l| l.folder).collect();
        assert_eq!(folders, readme_folders());
        let names: Vec<&str> = CORE.iter().map(|l| l.name).collect();
        assert_eq!(
            names,
            ["miniaudio", "Signalsmith Stretch", "Signalsmith Linear", "libFLAC"]
        );
        for l in CORE {
            assert!(l.text.len() > 500, "{}", l.name);
            assert!(
                l.text.contains("Copyright") || l.text.contains("copyright"),
                "{}",
                l.name
            );
        }
    }

    /// #141/AK17 (ported, #171/AK4): LAME with version, source and checksum as tools/build-lame.sh builds it, the
    /// replaceable file as the Tauri app carries it, and the LGPL text.
    #[test]
    fn lame_license_matches_the_build() {
        let script = std::fs::read_to_string(format!("{ROOT}/tools/build-lame.sh")).unwrap();
        let value = |name: &str| -> String {
            script
                .lines()
                .find_map(|l| l.strip_prefix(&format!("{name}=")))
                .unwrap()
                .trim()
                .to_string()
        };
        let text = LAME.text;
        assert!(text.starts_with(&format!("LAME {} (libmp3lame)", value("VERSION"))));
        assert!(text.contains(&format!("SHA-256: {}", value("SHA256"))));
        assert!(text.contains(&format!("lame-{}.tar.gz", value("VERSION"))));
        assert!(text.contains(&format!(
            "Contents/Resources/{}",
            crate::LAME_RESOURCE.replace(".so", ".dylib")
        )));
        assert!(text.contains("GNU LIBRARY GENERAL PUBLIC LICENSE"));
        assert!(text.contains("Copyright"));
    }

    /// #119/AK2 (ported, #171/AK4): the core libraries are in the build of the plugin (the CMake of the core).
    #[test]
    fn core_libraries_are_built() {
        let cmake = std::fs::read_to_string(format!("{ROOT}/packages/audio-core/CMakeLists.txt")).unwrap();
        for l in CORE {
            assert!(
                cmake.contains(&format!("third_party/{}", l.folder))
                    || cmake.contains(&format!("THIRD_PARTY}}/{}", l.folder)),
                "{}",
                l.folder
            );
        }
    }
}
