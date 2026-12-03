//! #140 (#176, docs/UMBAUPLAN-TAURI.md, BP7): the command line of Woodshed Player as its own program beside the app.
//! Arguments, help and the conversation with the running app are in the core (`wp_cli_main`,
//! packages/audio-core/src/cli.cpp), as in the Flutter app; this program only gives it the socket file and a way to
//! start the app. Without a command it starts the app, as the program of the Flutter app did.
use std::ffi::{c_char, c_int, CString};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

mod socket;

extern "C" {
    fn wp_cli_main(
        argc: c_int,
        argv: *const *const c_char,
        socket_path: *const c_char,
        launch_app: Option<extern "C" fn()>,
    ) -> c_int;
}

/// `WP_CLI_NOT_A_COMMAND` of wp_cli.h.
const NOT_A_COMMAND: c_int = -1;
/// `WP_CLI_EXIT_UNREACHABLE` of wp_cli.h.
const EXIT_UNREACHABLE: i32 = 3;

/// Names of the program of the app beside this one: in the bundle of macOS, in the packages of Windows and Linux
/// (tools/build_tauri.sh, #178), then in the build folder of Cargo.
const APP_PROGRAMS: [&str; 4] = ["Woodshed Player", "WoodshedPlayer", "woodshed-player", "woodshed"];

/// The program of the app in `dir`, if there is one.
#[cfg(test)]
fn app_program(dir: &Path) -> Option<PathBuf> {
    app_beside(dir, Path::new(""))
}

/// The program of the app in `dir` other than `me` (in the package of Linux this program is `woodshed-player`, as the
/// program of the Flutter app, and the app `woodshed`; it never starts itself).
fn app_beside(dir: &Path, me: &Path) -> Option<PathBuf> {
    APP_PROGRAMS
        .iter()
        .map(|n| dir.join(format!("{n}{}", std::env::consts::EXE_SUFFIX)))
        .find(|p| p.is_file() && p != me)
}

/// Starts the app in the background, detached from the terminal; the command waits for its socket.
extern "C" fn launch_app() {
    let Some(app) = std::env::current_exe()
        .ok()
        .and_then(|e| e.parent().and_then(|dir| app_beside(dir, &e)))
    else {
        eprintln!("Woodshed Player could not be started: the app is not next to this program.");
        return;
    };
    let mut command = Command::new(app);
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        // its own process group: Ctrl-C in the terminal stops the command, not the app
        command.process_group(0);
    }
    if let Err(e) = command.spawn() {
        eprintln!("Woodshed Player could not be started: {e}");
    }
}

/// An argument as the core reads it (bytes on Unix; UTF-8 on Windows).
fn c_arg(arg: std::ffi::OsString) -> CString {
    #[cfg(unix)]
    let bytes = {
        use std::os::unix::ffi::OsStringExt;
        arg.into_vec()
    };
    #[cfg(not(unix))]
    let bytes = arg.to_string_lossy().into_owned().into_bytes();
    // an argument holds no NUL; one that did would end there
    CString::new(bytes).unwrap_or_else(|e| {
        let end = e.nul_position();
        CString::new(e.into_vec()[..end].to_vec()).unwrap_or_default()
    })
}

fn main() {
    let Some(socket) = socket::socket_path(&socket::process_env) else {
        eprintln!("Woodshed Player: no folder for the connection to the app (HOME is not set).");
        std::process::exit(EXIT_UNREACHABLE);
    };
    if socket.as_os_str().len() > socket::MAX_SOCKET_PATH {
        eprintln!(
            "Woodshed Player: the path of the connection to the app is too long: {}",
            socket.display()
        );
        std::process::exit(EXIT_UNREACHABLE);
    }
    let socket = c_arg(socket.into_os_string());
    let args: Vec<CString> = std::env::args_os().map(c_arg).collect();
    let argv: Vec<*const c_char> = args.iter().map(|a| a.as_ptr()).collect();
    let argc = c_int::try_from(argv.len()).unwrap_or(c_int::MAX);
    // SAFETY: argv holds argc pointers to NUL-terminated strings that live until the call returns; the socket path is
    // NUL-terminated; launch_app takes and returns nothing.
    let code = unsafe { wp_cli_main(argc, argv.as_ptr(), socket.as_ptr(), Some(launch_app)) };
    if code == NOT_A_COMMAND {
        launch_app();
        std::process::exit(0);
    }
    std::process::exit(code);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The program of the app is found beside this one under the names of the bundle and of the build folder.
    #[test]
    fn finds_the_app_beside_it() {
        let dir = std::env::temp_dir().join(format!("wp-cli-app-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert_eq!(app_program(&dir), None);
        let built = dir.join(format!("woodshed{}", std::env::consts::EXE_SUFFIX));
        std::fs::write(&built, b"").unwrap();
        assert_eq!(app_program(&dir), Some(built));
        let bundled = dir.join(format!("Woodshed Player{}", std::env::consts::EXE_SUFFIX));
        std::fs::write(&bundled, b"").unwrap();
        assert_eq!(app_program(&dir), Some(bundled));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// #178: the names of the packages of Windows and Linux; the command line never finds itself.
    #[test]
    fn finds_the_app_of_the_packages_but_not_itself() {
        let dir = std::env::temp_dir().join(format!("wp-cli-pkg-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // Linux: this program is woodshed-player, the app woodshed
        let me = dir.join(format!("woodshed-player{}", std::env::consts::EXE_SUFFIX));
        std::fs::write(&me, b"").unwrap();
        assert_eq!(app_beside(&dir, &me), None);
        let linux = dir.join(format!("woodshed{}", std::env::consts::EXE_SUFFIX));
        std::fs::write(&linux, b"").unwrap();
        assert_eq!(app_beside(&dir, &me), Some(linux));
        // Windows: WoodshedPlayer.com beside WoodshedPlayer.exe
        let windows = dir.join(format!("WoodshedPlayer{}", std::env::consts::EXE_SUFFIX));
        std::fs::write(&windows, b"").unwrap();
        assert_eq!(app_beside(&dir, &me), Some(windows));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn arguments_for_the_core() {
        assert_eq!(c_arg("play".into()).as_bytes(), b"play");
        assert_eq!(c_arg("Café 1".into()).as_bytes(), "Café 1".as_bytes());
    }

    /// The help of the core comes back with exit code 0, without an app (the core prints it).
    #[test]
    fn the_core_answers_help() {
        let args = [c_arg("woodshed-player".into()), c_arg("help".into())];
        let argv: Vec<*const c_char> = args.iter().map(|a| a.as_ptr()).collect();
        let socket = c_arg("/nonexistent/wp-cli.sock".into());
        // SAFETY: as in main
        let code = unsafe { wp_cli_main(2, argv.as_ptr(), socket.as_ptr(), None) };
        assert_eq!(code, 0);
        let none = [c_arg("woodshed-player".into())];
        let argv: Vec<*const c_char> = none.iter().map(|a| a.as_ptr()).collect();
        // SAFETY: as in main
        assert_eq!(
            unsafe { wp_cli_main(1, argv.as_ptr(), socket.as_ptr(), None) },
            NOT_A_COMMAND
        );
    }
}
