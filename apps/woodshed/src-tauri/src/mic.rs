//! #113/AK4 (#176, M9): access to the microphone before a recording, as «microphoneAccess» of MainFlutterWindow.swift.
//! macOS asks once (NSMicrophoneUsageDescription); afterwards the answer stands until it is changed in System Settings.
//! A refused microphone records silence on macOS without any error of the core, so the app asks first. Calls
//! AVCaptureDevice through the Objective-C runtime of the system (no extra crate). Windows and Linux: the core reports a
//! refused device itself (#162).
// Status and access serve macOS only; their tests run everywhere.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

/// Authorization of AVCaptureDevice (AVAuthorizationStatus).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    NotDetermined,
    Restricted,
    Denied,
    Authorized,
}

impl Status {
    /// The status of its raw value; unknown values count as refused.
    pub fn of(raw: isize) -> Status {
        match raw {
            0 => Status::NotDetermined,
            3 => Status::Authorized,
            1 => Status::Restricted,
            _ => Status::Denied,
        }
    }
}

/// Whether recording from the microphone may start: granted, or asked now and granted.
pub fn access(status: Status, ask: impl FnOnce() -> bool) -> bool {
    match status {
        Status::Authorized => true,
        Status::NotDetermined => ask(),
        Status::Restricted | Status::Denied => false,
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use std::ffi::{c_char, c_void};
    use std::sync::mpsc::{channel, Sender};
    use std::sync::Mutex;

    #[link(name = "AVFoundation", kind = "framework")]
    extern "C" {
        static AVMediaTypeAudio: *const c_void;
    }

    #[link(name = "objc")]
    extern "C" {
        fn objc_getClass(name: *const c_char) -> *const c_void;
        fn sel_registerName(name: *const c_char) -> *const c_void;
        fn objc_msgSend();
    }

    extern "C" {
        // the class of global blocks (libSystem)
        static _NSConcreteGlobalBlock: *const c_void;
    }

    /// The layout of an Objective-C block without captures.
    #[repr(C)]
    struct Block {
        isa: *const c_void,
        flags: i32,
        reserved: i32,
        invoke: unsafe extern "C" fn(*const Block, u8),
        descriptor: *const Descriptor,
    }

    #[repr(C)]
    struct Descriptor {
        reserved: usize,
        size: usize,
    }

    // SAFETY: the block and its descriptor are immutable statics; the runtime only reads them.
    unsafe impl Sync for Block {}
    unsafe impl Sync for Descriptor {}

    const BLOCK_IS_GLOBAL: i32 = 1 << 28;
    static DESCRIPTOR: Descriptor = Descriptor {
        reserved: 0,
        size: std::mem::size_of::<Block>(),
    };

    /// Where the answer of the system goes; one question at a time.
    static ANSWER: Mutex<Option<Sender<bool>>> = Mutex::new(None);
    static ASKING: Mutex<()> = Mutex::new(());

    unsafe extern "C" fn answered(_block: *const Block, granted: u8) {
        if let Some(tx) = ANSWER.lock().unwrap_or_else(|e| e.into_inner()).take() {
            let _ = tx.send(granted != 0);
        }
    }

    fn class_and_selector(class: &[u8], selector: &[u8]) -> (*const c_void, *const c_void) {
        // SAFETY: both names end with a NUL byte; the runtime returns null for unknown names.
        unsafe {
            (
                objc_getClass(class.as_ptr().cast()),
                sel_registerName(selector.as_ptr().cast()),
            )
        }
    }

    pub fn status() -> isize {
        let (class, sel) = class_and_selector(b"AVCaptureDevice\0", b"authorizationStatusForMediaType:\0");
        if class.is_null() {
            return 2; // no AVFoundation: refused
        }
        // SAFETY: objc_msgSend called with the exact signature of +[AVCaptureDevice authorizationStatusForMediaType:].
        unsafe {
            let send: unsafe extern "C" fn(*const c_void, *const c_void, *const c_void) -> isize =
                std::mem::transmute(objc_msgSend as unsafe extern "C" fn());
            send(class, sel, AVMediaTypeAudio)
        }
    }

    pub fn ask() -> bool {
        let _one = ASKING.lock().unwrap_or_else(|e| e.into_inner());
        let (tx, rx) = channel();
        *ANSWER.lock().unwrap_or_else(|e| e.into_inner()) = Some(tx);
        let (class, sel) = class_and_selector(b"AVCaptureDevice\0", b"requestAccessForMediaType:completionHandler:\0");
        if class.is_null() {
            return false;
        }
        // SAFETY: a global block (never copied or freed by the runtime) with the signature void (^)(BOOL);
        // objc_msgSend with the exact signature of +[AVCaptureDevice requestAccessForMediaType:completionHandler:].
        unsafe {
            static BLOCK: Block = Block {
                isa: std::ptr::addr_of!(_NSConcreteGlobalBlock).cast(), // only its address
                flags: BLOCK_IS_GLOBAL,
                reserved: 0,
                invoke: answered,
                descriptor: &DESCRIPTOR,
            };
            let send: unsafe extern "C" fn(*const c_void, *const c_void, *const c_void, *const Block) =
                std::mem::transmute(objc_msgSend as unsafe extern "C" fn());
            send(class, sel, AVMediaTypeAudio, &BLOCK);
        }
        rx.recv().unwrap_or(false)
    }
}

/// #113/AK4: may the app record from the microphone? macOS asks the first time.
#[tauri::command]
pub async fn microphone_access() -> bool {
    #[cfg(target_os = "macos")]
    {
        tauri::async_runtime::spawn_blocking(|| access(Status::of(mac::status()), mac::ask))
            .await
            .unwrap_or(false)
    }
    #[cfg(not(target_os = "macos"))]
    {
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// #113/AK4: asked only while undetermined; refused or restricted stays refused.
    #[test]
    fn asked_only_once() {
        assert!(access(Status::Authorized, || panic!("asked")));
        assert!(!access(Status::Denied, || panic!("asked")));
        assert!(!access(Status::Restricted, || panic!("asked")));
        assert!(access(Status::NotDetermined, || true));
        assert!(!access(Status::NotDetermined, || false));
    }

    #[test]
    fn raw_values_of_avfoundation() {
        assert_eq!(Status::of(0), Status::NotDetermined);
        assert_eq!(Status::of(1), Status::Restricted);
        assert_eq!(Status::of(2), Status::Denied);
        assert_eq!(Status::of(3), Status::Authorized);
        assert_eq!(Status::of(7), Status::Denied);
    }

    /// The status of this computer is one of the four (without asking).
    #[cfg(target_os = "macos")]
    #[test]
    fn status_of_this_computer() {
        assert!((0..=3).contains(&mac::status()));
    }
}
