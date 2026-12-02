//! #172 (docs/UMBAUPLAN-TAURI.md, M5): the token store of the system, with the same entries as the Flutter app
//! (Invariante 1, docs/MIGRATION-INVENTAR.md «Geheimnisse»), so a sign-in carries over:
//! - macOS: keychain, generic password, service = bundle identifier, account = key (MainFlutterWindow.swift);
//! - Windows: Credential Manager, generic, target «Woodshed Player/<key>», user «Woodshed Player», persisted on this
//!   computer, the value as UTF-8 bytes (windows/runner/keychain_channel.cpp);
//! - Linux: Secret Service, schema = application ID (attribute `xdg:schema`), attribute `key`, label
//!   «Woodshed Player: <key>», default collection (linux/runner/keychain_channel.cc).
//!
//! macOS and Windows through `keyring` (E5); Linux through `secret-service`, the crate `keyring` uses there, since
//! `keyring` searches Secret Service items by its own attributes (`service`, `username`), not by the schema of
//! libsecret.

/// Service of the entries: the bundle identifier of the app (BP5), also the schema on Linux.
pub const SERVICE: &str = "ch.woodshed-player-app.desktop";

/// The store of the system for one service; tests use a service of their own, never [`SERVICE`].
#[derive(Debug, Clone)]
pub struct SecretStore {
    service: String,
}

impl SecretStore {
    pub fn new(service: &str) -> Self {
        SecretStore {
            service: service.to_string(),
        }
    }

    /// Whether the store can be used here (#161/AK2: false on Linux without a Secret Service).
    pub fn available(&self) -> bool {
        imp::available()
    }

    /// The value, or None if there is none.
    pub fn read(&self, key: &str) -> Result<Option<String>, String> {
        imp::read(&self.service, key)
    }

    pub fn write(&self, key: &str, value: &str) -> Result<(), String> {
        imp::write(&self.service, key, value)
    }

    /// Removes the entry; none is no error.
    pub fn delete(&self, key: &str) -> Result<(), String> {
        imp::delete(&self.service, key)
    }
}

fn text(bytes: Vec<u8>) -> Result<String, String> {
    String::from_utf8(bytes).map_err(|e| e.to_string())
}

#[cfg(target_os = "macos")]
mod imp {
    use keyring::{Entry, Error};

    fn entry(service: &str, key: &str) -> Result<Entry, String> {
        Entry::new(service, key).map_err(|e| e.to_string())
    }

    pub fn available() -> bool {
        Entry::store_status().is_ok()
    }

    pub fn read(service: &str, key: &str) -> Result<Option<String>, String> {
        match entry(service, key)?.get_secret() {
            Ok(bytes) => super::text(bytes).map(Some),
            Err(Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn write(service: &str, key: &str, value: &str) -> Result<(), String> {
        entry(service, key)?
            .set_secret(value.as_bytes())
            .map_err(|e| e.to_string())
    }

    pub fn delete(service: &str, key: &str) -> Result<(), String> {
        match entry(service, key)?.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

#[cfg(windows)]
mod imp {
    use keyring_core::{Entry, Error};
    use std::collections::HashMap;

    /// User name of the entries, as keychain_channel.cpp.
    const USER: &str = "Woodshed Player";

    /// The service is not part of the entry on Windows: the Flutter app names its target after the app.
    fn entry(_service: &str, key: &str) -> Result<Entry, String> {
        keyring::Entry::store_status().as_ref().map_err(|e| e.to_string())?;
        let target = format!("{USER}/{key}");
        let modifiers = HashMap::from([("target", target.as_str()), ("persistence", "local")]);
        Entry::new_with_modifiers(USER, USER, &modifiers).map_err(|e| e.to_string())
    }

    pub fn available() -> bool {
        keyring::Entry::store_status().is_ok()
    }

    pub fn read(service: &str, key: &str) -> Result<Option<String>, String> {
        match entry(service, key)?.get_secret() {
            Ok(bytes) => super::text(bytes).map(Some),
            Err(Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn write(service: &str, key: &str, value: &str) -> Result<(), String> {
        entry(service, key)?
            .set_secret(value.as_bytes())
            .map_err(|e| e.to_string())
    }

    pub fn delete(service: &str, key: &str) -> Result<(), String> {
        match entry(service, key)?.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

#[cfg(all(unix, not(target_os = "macos")))]
mod imp {
    use secret_service::blocking::SecretService;
    use secret_service::EncryptionType;
    use std::collections::HashMap;

    fn connect() -> Result<SecretService<'static>, String> {
        SecretService::connect(EncryptionType::Dh).map_err(|e| e.to_string())
    }

    fn attributes<'a>(service: &'a str, key: &'a str) -> HashMap<&'a str, &'a str> {
        HashMap::from([("xdg:schema", service), ("key", key)])
    }

    pub fn available() -> bool {
        connect().is_ok()
    }

    pub fn read(service: &str, key: &str) -> Result<Option<String>, String> {
        let ss = connect()?;
        let found = ss.search_items(attributes(service, key)).map_err(|e| e.to_string())?;
        let Some(item) = found.unlocked.into_iter().chain(found.locked).next() else {
            return Ok(None);
        };
        item.ensure_unlocked().map_err(|e| e.to_string())?;
        super::text(item.get_secret().map_err(|e| e.to_string())?).map(Some)
    }

    pub fn write(service: &str, key: &str, value: &str) -> Result<(), String> {
        let ss = connect()?;
        let collection = ss.get_default_collection().map_err(|e| e.to_string())?;
        collection.ensure_unlocked().map_err(|e| e.to_string())?;
        let label = format!("Woodshed Player: {key}");
        collection
            .create_item(&label, attributes(service, key), value.as_bytes(), true, "text/plain")
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    pub fn delete(service: &str, key: &str) -> Result<(), String> {
        let ss = connect()?;
        let found = ss.search_items(attributes(service, key)).map_err(|e| e.to_string())?;
        for item in found.unlocked.iter().chain(&found.locked) {
            item.delete().map_err(|e| e.to_string())?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// #172/AK3, Invariante 1: the entries of the Flutter app (service = its bundle identifier).
    #[test]
    fn same_service_as_the_flutter_app() {
        assert_eq!(SERVICE, "ch.woodshed-player-app.desktop");
        let xcconfig = include_str!("../../../../app/macos/Runner/Configs/AppInfo.xcconfig");
        assert!(xcconfig.contains(&format!("PRODUCT_BUNDLE_IDENTIFIER = {SERVICE}")));
    }

    /// #172/AK3: a token the Flutter app stored is read, and what this app stores the Flutter app reads (macOS
    /// keychain). The Flutter side does here what MainFlutterWindow.swift does (SecItemAdd/SecItemUpdate and
    /// SecItemCopyMatching of a generic password with service and account, security-framework), in this test program:
    /// an entry of another program would make macOS ask the user. A test service, never the real entry. Touches the
    /// login keychain: `make test-keychain`.
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "touches the login keychain of the user; run with make test-keychain"]
    fn reads_a_token_of_the_flutter_app() {
        use security_framework::passwords as flutter;
        let service = format!("ch.woodshed-player-app.test.{}", std::process::id());
        let token = "1//test-refresh-token-äöü";
        flutter::set_generic_password(&service, "google.refreshToken", token.as_bytes()).unwrap();
        let store = SecretStore::new(&service);
        let read = store.read("google.refreshToken");
        let missing = store.read("google.signedIn");
        store.write("google.pending", "pending-1").unwrap();
        let by_flutter = flutter::get_generic_password(&service, "google.pending");
        store.delete("google.refreshToken").unwrap();
        store.delete("google.pending").unwrap();
        let gone = flutter::get_generic_password(&service, "google.refreshToken");
        assert_eq!(read, Ok(Some(token.to_string())));
        assert_eq!(missing, Ok(None));
        assert_eq!(by_flutter.unwrap(), b"pending-1");
        assert!(gone.is_err());
        assert!(store.available());
    }

    /// #172: write, read and delete in the keychain (an entry of this test program, test service).
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "touches the login keychain of the user; run with make test-keychain"]
    fn writes_reads_and_deletes() {
        let store = SecretStore::new(&format!("ch.woodshed-player-app.test.{}.own", std::process::id()));
        store.write("google.pending", "a").unwrap();
        store.write("google.pending", "b").unwrap(); // replaces
        let read = store.read("google.pending");
        store.delete("google.pending").unwrap();
        assert_eq!(read, Ok(Some("b".to_string())));
        assert_eq!(store.read("google.pending"), Ok(None));
        store.delete("google.pending").unwrap(); // none: no error
    }
}
