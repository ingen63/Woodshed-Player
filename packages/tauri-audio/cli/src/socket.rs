//! #140 (#176): the socket file of the command line, the same for the app (apps/woodshed/src-tauri/src/cli.rs includes this file)
//! and its program (main.rs), as the runners of the Flutter app name it: in the container of the app on macOS
//! (AppDelegate.swift), in the runtime folder on Linux (files_channel.cc), in the data folder on Windows
//! (command_line.cpp).
use std::path::PathBuf;

/// The bundle identifier of the app (tauri.conf.json, as the Flutter app).
pub const IDENTIFIER: &str = "ch.woodshed-player-app.desktop";

/// Longest path of a Unix domain socket (sun_path of macOS, 104 bytes with the closing zero).
pub const MAX_SOCKET_PATH: usize = 103;

/// An environment variable; absent or empty is none.
pub type Env<'a> = &'a dyn Fn(&str) -> Option<String>;

fn var(env: Env, key: &str) -> Option<String> {
    env(key).filter(|v| !v.is_empty())
}

/// macOS: `wp-cli.sock` in the container of the app. A sandboxed process has the container as its home already; the
/// program started from a shell has the user's home.
pub fn mac_socket(env: Env) -> Option<PathBuf> {
    let home = PathBuf::from(var(env, "HOME")?);
    let data = if home.to_string_lossy().contains("/Library/Containers/") {
        home
    } else {
        home.join("Library/Containers").join(IDENTIFIER).join("Data")
    };
    Some(data.join("wp-cli.sock"))
}

/// Linux: the private runtime folder (short), otherwise the data folder of the app.
pub fn linux_socket(env: Env) -> Option<PathBuf> {
    if let Some(runtime) = var(env, "XDG_RUNTIME_DIR").filter(|r| r.starts_with('/')) {
        return Some(PathBuf::from(runtime).join("woodshed-player-cli.sock"));
    }
    let data = match var(env, "XDG_DATA_HOME").filter(|d| d.starts_with('/')) {
        Some(d) => PathBuf::from(d),
        None => PathBuf::from(var(env, "HOME")?).join(".local/share"),
    };
    Some(data.join("WoodshedPlayer").join("wp-cli.sock"))
}

/// Windows: in the data folder of the app.
pub fn windows_socket(env: Env) -> Option<PathBuf> {
    Some(
        PathBuf::from(var(env, "LOCALAPPDATA")?)
            .join("WoodshedPlayer")
            .join("wp-cli.sock"),
    )
}

/// The socket file on this system; none without the variables it is made of.
pub fn socket_path(env: Env) -> Option<PathBuf> {
    if cfg!(target_os = "macos") {
        mac_socket(env)
    } else if cfg!(windows) {
        windows_socket(env)
    } else {
        linux_socket(env)
    }
}

/// The variables of this process.
pub fn process_env(key: &str) -> Option<String> {
    std::env::var(key).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn env(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let map: HashMap<String, String> = pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        move |k| map.get(k).cloned()
    }

    /// #140: the container of the app, from the shell and from inside the sandbox the same file.
    #[test]
    fn macos_in_the_container() {
        let shell = env(&[("HOME", "/Users/u")]);
        let want = PathBuf::from("/Users/u/Library/Containers/ch.woodshed-player-app.desktop/Data/wp-cli.sock");
        assert_eq!(mac_socket(&shell), Some(want.clone()));
        let sandboxed = env(&[(
            "HOME",
            "/Users/u/Library/Containers/ch.woodshed-player-app.desktop/Data",
        )]);
        assert_eq!(mac_socket(&sandboxed), Some(want));
        assert_eq!(mac_socket(&env(&[])), None);
        assert_eq!(mac_socket(&env(&[("HOME", "")])), None);
    }

    /// #60: the runtime folder, else the data folder, as files_channel.cc.
    #[test]
    fn linux_runtime_or_data_folder() {
        assert_eq!(
            linux_socket(&env(&[("XDG_RUNTIME_DIR", "/run/user/1000"), ("HOME", "/home/u")])),
            Some(PathBuf::from("/run/user/1000/woodshed-player-cli.sock"))
        );
        assert_eq!(
            linux_socket(&env(&[
                ("XDG_RUNTIME_DIR", "rel"),
                ("XDG_DATA_HOME", "/d"),
                ("HOME", "/home/u")
            ])),
            Some(PathBuf::from("/d/WoodshedPlayer/wp-cli.sock"))
        );
        assert_eq!(
            linux_socket(&env(&[("XDG_DATA_HOME", "rel"), ("HOME", "/home/u")])),
            Some(PathBuf::from("/home/u/.local/share/WoodshedPlayer/wp-cli.sock"))
        );
        assert_eq!(linux_socket(&env(&[])), None);
    }

    #[test]
    fn windows_data_folder() {
        assert_eq!(
            windows_socket(&env(&[("LOCALAPPDATA", r"C:\Users\u\AppData\Local")])),
            Some(
                PathBuf::from(r"C:\Users\u\AppData\Local")
                    .join("WoodshedPlayer")
                    .join("wp-cli.sock")
            )
        );
        assert_eq!(windows_socket(&env(&[])), None);
    }

    #[test]
    fn this_system() {
        let e = env(&[("HOME", "/h"), ("LOCALAPPDATA", "/l"), ("XDG_RUNTIME_DIR", "/r")]);
        let p = socket_path(&e).unwrap();
        assert!(p.to_string_lossy().ends_with(".sock"));
        assert!(p.to_string_lossy().len() <= MAX_SOCKET_PATH);
        assert_eq!(process_env("WP_NO_SUCH_VARIABLE_140"), None);
    }
}
