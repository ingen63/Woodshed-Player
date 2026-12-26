// #211/AK5: where the audio library (tools/audio-lib/) keeps the ready-made core for a target. Included by build.rs
// and, for its tests, by lib.rs.

/// The folder below `packages/audio-core/prebuilt/` for the target of Cargo (`CARGO_CFG_TARGET_OS`, `…_ARCH`,
/// `…_ABI`), or None if the library has no core for it. An x86_64 iOS target is always the simulator.
fn prebuilt_dir(os: &str, arch: &str, abi: &str) -> Option<&'static str> {
    match (os, arch, abi) {
        ("macos", "aarch64" | "x86_64", _) => Some("macos"),
        ("ios", "aarch64", "") => Some("ios"),
        ("ios", "aarch64", "sim") => Some("ios-simulator/arm64"),
        ("ios", "x86_64", _) => Some("ios-simulator/x86_64"),
        ("android", "aarch64", _) => Some("android/arm64-v8a"),
        ("android", "arm", _) => Some("android/armeabi-v7a"),
        ("android", "x86_64", _) => Some("android/x86_64"),
        ("android", "x86", _) => Some("android/x86"),
        ("linux", "x86_64", "") => Some("linux/x86_64"),
        ("windows", "x86_64", "") => Some("windows/x86_64"),
        _ => None,
    }
}
