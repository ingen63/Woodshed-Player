//! #171/AK1: the checked-in bindings (bindings/wp_core.rs, from tools/gen-bindings.sh) match the C-API
//! (packages/audio-core/include/wp_core.h): the same functions with the same parameters, the same constants. Reads the
//! header as text, so it needs no libclang. A change of the header without new bindings fails here.
use std::collections::BTreeMap;

const HEADER: &str = include_str!("../../audio-core/include/wp_core.h");
const BINDINGS: &str = include_str!("../bindings/wp_core.rs");

/// Removes /* … */ and // comments.
fn without_comments(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(i) = rest.find("/*") {
        out.push_str(&rest[..i]);
        rest = rest[i..].find("*/").map_or("", |j| &rest[i + j + 2..]);
    }
    out.push_str(rest);
    out.lines()
        .map(|l| l.split("//").next().unwrap_or(""))
        .collect::<Vec<_>>()
        .join("\n")
}

/// Last word of a C parameter or declaration («const char *path» → «path»).
fn last_word(s: &str) -> &str {
    s.trim()
        .rsplit(|c: char| !(c.is_alphanumeric() || c == '_'))
        .next()
        .unwrap_or("")
}

/// Functions of the header: name → parameter names.
fn header_functions() -> BTreeMap<String, Vec<String>> {
    let text = without_comments(HEADER);
    let mut out = BTreeMap::new();
    // Declarations start a line with WP_API (the macro itself is defined with #define).
    for decl in text.split("\nWP_API ").skip(1) {
        let decl = &decl[..decl.find(';').expect("declaration ends with ;")];
        let open = decl.find('(').expect("function");
        let name = last_word(&decl[..open]).to_string();
        let params = &decl[open + 1..decl.rfind(')').unwrap()];
        let params: Vec<String> = if params.trim() == "void" || params.trim().is_empty() {
            Vec::new()
        } else {
            params.split(',').map(|p| last_word(p).to_string()).collect()
        };
        out.insert(name, params);
    }
    out
}

/// Functions of the bindings: name → parameter names.
fn binding_functions() -> BTreeMap<String, Vec<String>> {
    let mut out = BTreeMap::new();
    for part in BINDINGS.split("pub fn ").skip(1) {
        let open = part.find('(').unwrap();
        let name = part[..open].trim().to_string();
        let params = &part[open + 1..part.find(')').unwrap()];
        let params: Vec<String> = params
            .split(',')
            .filter_map(|p| p.split_once(':').map(|(n, _)| n.trim().to_string()))
            .collect();
        out.insert(name, params);
    }
    out
}

/// Integer and float constants (#define WP_… value) of the header.
fn header_constants() -> BTreeMap<String, f64> {
    without_comments(HEADER)
        .lines()
        .filter_map(|l| l.trim().strip_prefix("#define "))
        .filter_map(|l| {
            let mut it = l.split_whitespace();
            let (name, value) = (it.next()?, it.next()?);
            let value = value.trim_start_matches('(').trim_end_matches(')').parse().ok()?;
            name.starts_with("WP_").then(|| (name.to_string(), value))
        })
        .collect()
}

fn binding_constants() -> BTreeMap<String, f64> {
    BINDINGS
        .lines()
        .filter_map(|l| l.trim().strip_prefix("pub const "))
        .filter_map(|l| {
            let (name, rest) = l.split_once(':')?;
            let value = rest.split_once('=')?.1.trim().trim_end_matches(';');
            Some((name.trim().to_string(), value.parse().ok()?))
        })
        .collect()
}

#[test]
fn functions_match_the_header() {
    let header = header_functions();
    assert!(header.len() >= 50, "{} functions read from the header", header.len());
    assert_eq!(binding_functions(), header, "regenerate: tools/gen-bindings.sh");
}

#[test]
fn constants_match_the_header() {
    let header = header_constants();
    assert!(header.contains_key("WP_ERR_FILE_UNWRITABLE") && header.contains_key("WP_TRIM_MIN_SECONDS"));
    assert_eq!(binding_constants(), header, "regenerate: tools/gen-bindings.sh");
}

/// #171/AK2: every function of the C-API has its command, or a reason why another one covers it.
#[test]
fn every_function_has_a_command() {
    let commands: Vec<String> = tauri_plugin_audio::COMMANDS.iter().map(|c| format!("wp_{c}")).collect();
    for name in header_functions().keys() {
        let internal = tauri_plugin_audio::INTERNAL.iter().any(|(f, _)| f == name);
        assert!(
            commands.contains(name) != internal,
            "{name}: a command or internal, not both or neither"
        );
    }
    for c in &commands {
        assert!(
            c == "wp_subscribe" || c == "wp_mp3_cancel" || header_functions().contains_key(c),
            "{c}"
        );
    }
}

/// The parser itself: a declaration over two lines with comments.
#[test]
fn reads_declarations() {
    assert_eq!(last_word("const char *path"), "path");
    assert_eq!(without_comments("a /* b */ c // d\ne"), "a  c \ne");
    assert_eq!(
        header_functions()["wp_metro_set_ramp"],
        ["p", "enabled", "start_bpm", "target_bpm", "step_bpm", "every_bars"]
    );
    assert_eq!(header_functions()["wp_create"], Vec::<String>::new());
}
