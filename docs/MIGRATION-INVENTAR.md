# Inventar: Persistenz und Schnittstellen der Flutter-App

Stand 02.12.2026 (v1.0.1, nach #117). Schritt M0 von `docs/UMBAUPLAN-TAURI.md` (#167/AK4, AK5). Was hier steht, muss die
neue App gleich lesen und schreiben (Invariante 1) bzw. gleich anbieten. Fundstellen als `Datei:Zeile`.

## 1. Persistenz

### 1.1 Desktop: Ort der Daten

| Plattform | Bundle-ID / App-ID | Datenordner (`supportDir`) | Fundstelle |
|---|---|---|---|
| macOS | `ch.woodshed-player-app.desktop` | `~/Library/Containers/ch.woodshed-player-app.desktop/Data/Library/Application Support/` (App Sandbox) | `app/macos/Runner/Configs/AppInfo.xcconfig:11`, `app/macos/Runner/MainFlutterWindow.swift:195` |
| Windows | – | `%LOCALAPPDATA%` (`FOLDERID_LocalAppData`) | `app/windows/runner/command_line.cpp:75` |
| Linux | `ch.woodshed-player-app.desktop` | `$XDG_DATA_HOME`, meist `~/.local/share` | `app/linux/CMakeLists.txt:10`, `app/linux/runner/files_channel.cc:13` |

Darunter legt die App den Ordner `WoodshedPlayer/` an (`app/lib/app/platform_native.dart:61`).

### 1.2 Dateien der Bibliothek (Desktop unter `<supportDir>/WoodshedPlayer/`, Browser in OPFS unter `WoodshedPlayer/`)

| Pfad | Inhalt | Fundstelle |
|---|---|---|
| `library.json` | geteilter Zustand mit Formatversion und Stempeln (#36); Golden-Dateien je Format in `app/test/golden/` | `app/lib/library/library.dart:171` |
| `library.json.defekt-<Zeit>` | unlesbare Bibliothek, beiseitegelegt | `app/lib/library/library.dart:429` |
| `device.json` | gerätelokale Einstellungen: `deviceId`, `synced`, `cacheLimit`, `keepOffline`, `evicted`, `lastUsed`, `libraryId`, `installHintClosed`, `heldTracks`, `heldFolders`, `heldPlaylists`, `area`, `recordingSource`, `syncProvider`, `libraryOpen`, `closedFolders`, `sidebarWidth`, `yearsRead`, `armThresholdDb`, `armSilenceSeconds`, `armKeepsOn` | `app/lib/library/device_settings.dart:48` |
| `preferences.json` | Einstellungen vor #36, einmal gelesen, danach als Sicherung behalten | `app/lib/library/library.dart:174` |
| `Tracks/<SHA-256>.<ext>` | importierte Audiodateien (Kopie, ID = SHA-256 des Inhalts) | `app/lib/library/migration.dart:140` |
| `Tracks/<id>.artwork` | Cover | `app/lib/library/migration.dart:141` |
| `<datei>.tmp` | Zwischendatei beim atomaren Schreiben (nur Desktop) | `app/lib/app/file_store_io.dart:32` |
| `<supportDir>/metronome.json` | Metronom vor #36 (Desktop), einmal übernommen | `app/lib/app/platform_native.dart:73` |

**Security-Scoped Bookmarks (BP5): keine.** Die App kopiert importierte Dateien in `Tracks/` (`readLocalFile`,
`app/lib/app/file_store_io.dart:87`) und referenziert nichts ausserhalb des Containers. Der Exportordner wird bei jedem
Export im Dialog gewählt (`com.apple.security.files.user-selected.read-write`, `app/macos/Runner/Release.entitlements`).
M5 braucht dafür nichts.

**Dateisperre: keine gefunden.** Plan Abschnitt 8 nimmt «Dateisperre wie heute» an; die Flutter-App sperrt
`library.json` nicht. Entscheid in M5 (#172/AK4): «wie heute» heisst ohne Sperre; was die Bibliothek schützt, ist das
atomare Ersetzen (temporäre Datei, dann Umbenennen). Die Tauri-App nimmt dafür je Schreibvorgang eine eigene temporäre
Datei, damit sie sich nie mit der festen `library.json.tmp` der Flutter-App vermischt; ein Test lässt beide gleichzeitig
schreiben (`apps/woodshed/src-tauri/src/files.rs`). Gleichzeitige Änderungen beider Apps an derselben Bibliothek gehen
weiterhin wie heute verloren (die zuletzt gespeicherte gewinnt); eine echte Sperre wäre eine neue Funktion.

### 1.3 Aufnahme und Export

| Was | Ort | Fundstelle |
|---|---|---|
| Aufnahme (Mac) | `<supportDir>/Recordings/<übersetzter Name mit Zeitstempel>.flac`, danach in die Bibliothek importiert, Ordner `Recordings/<YYYY-MM-DD>` | `app/macos/Runner/MainFlutterWindow.swift:201`, `app/lib/app/recording_controller.dart:318`, `app/lib/app/practice_recording.dart:20` |
| Aufnahme (Windows) | `%LOCALAPPDATA%\WoodshedPlayer\Recordings\` | `app/windows/runner/command_line.cpp:78` |
| Aufnahme (Linux) | `$XDG_DATA_HOME/WoodshedPlayer/Recordings/` | `app/linux/runner/files_channel.cc:21` |
| Aufnahme (Web) | OPFS `WoodshedPlayerRecordings/recordings/take-<ms>-<n>.flac` | `app/lib/app/recorder_web.dart:58`, `:361` |
| MP3-Export (Mac) | vom Nutzer gewählter Ordner, Name aus `export_name.dart` | `app/lib/library/export_name.dart` |

### 1.4 Geheimnisse

| Plattform | Speicher | Dienst / Ziel | Konto / Schlüssel | Fundstelle |
|---|---|---|---|---|
| macOS | Schlüsselbund, `kSecClassGenericPassword` | Service = Bundle-ID `ch.woodshed-player-app.desktop` | Account `google.refreshToken` | `app/macos/Runner/MainFlutterWindow.swift:334`, `app/lib/sync/providers/google_auth_desktop.dart:29` |
| Windows | Anmeldeinformationsverwaltung, `CRED_TYPE_GENERIC` | Target `Woodshed Player/google.refreshToken` | UserName `Woodshed Player` | `app/windows/runner/keychain_channel.cpp:28`, `:84` |
| Linux | Secret Service (libsecret) | Schema `ch.woodshed-player-app.desktop`, Attribut `key` | `key` = `google.refreshToken`, Label `Woodshed Player: google.refreshToken` | `app/linux/runner/keychain_channel.cc:51`, `:84` |
| Web | IndexedDB, Datenbank `woodshed-sync` (Version 1), Store `kv` | – | `google.token`, `google.pending`, `google.signedIn`, `google.needsSignIn` | `app/lib/sync/providers/idb_secret_store.dart:11`, `app/lib/sync/providers/google_auth_web.dart:29` |

### 1.5 Browser: übrige Speicher

| Was | Schlüssel | Fundstelle |
|---|---|---|
| Cache des Service Workers | Präfix `wp-shell-` + Version | `app/web/sw.js:16` |
| Neu laden für Cross-Origin-Isolation | `sessionStorage` `wp-isolation-reload` | `app/web/index.html:33` |
| Speicher-Persistenz | `navigator.storage.persist()` | `app/lib/app/file_store_web.dart:154` |
| Adresse der Web-App | `https://ingen63.github.io/Woodshed-Player/app/` (Origin und Pfad = OPFS, IndexedDB, PWA) | `docs/FUNKTIONEN.md` «Web-App (#41)» |

`localStorage` nutzt die App nicht.

### 1.6 Kommandozeile (Socket)

| Plattform | Pfad | Fundstelle |
|---|---|---|
| macOS | `~/Library/Containers/<Bundle-ID>/Data/wp-cli.sock` | `app/macos/Runner/AppDelegate.swift:38` |
| Windows | `%LOCALAPPDATA%\WoodshedPlayer\wp-cli.sock` (kurzer Pfad) | `app/windows/runner/command_line.cpp:86` |
| Linux | `$XDG_RUNTIME_DIR/woodshed-player-cli.sock`, sonst `<supportDir>/WoodshedPlayer/wp-cli.sock` | `app/linux/runner/files_channel.cc:135` |

### 1.7 Google Drive (Abgleich)

Ordner `WoodshedPlayer` in *Meine Ablage*, darin `format.json`, `devices/<geräte-id>.json`,
`backup/<geräte-id>/state-<n>.json` (5 Stände) und `audio/` (`app/lib/sync/sync_engine.dart:145`, `:150`, `:343`).
Recht `drive.file`, Client-IDs in `app/lib/sync/providers/google_auth.dart`.

## 2. Schnittstellen

### 2.1 Plattformkanäle

| Kanal | Methoden Dart → nativ | Methoden nativ → Dart | Fundstelle |
|---|---|---|---|
| `woodshed/files` | `pickAudioFiles`, `pickFolder(prompt)`, `supportDir`, `recordingsDir`, `commandSocket`, `keepAwake(bool)`, `microphoneAccess`, `openUrl(url)`, `buildInfo` → `{tag, date}`, `localizeMenuBar(titles)`, `windowAppearance(name)` | `dragFiles`, `dragExit`, `dropFiles` (`paths`) | `app/lib/app/file_platform.dart:181` |
| `woodshed/keychain` | `available`, `read(key)`, `write(key, value)`, `delete(key)` | – | `app/lib/app/keychain_store.dart:11` |
| `woodshed/webauth` (nur Mac) | `start(url, scheme)`, `cancel` | – | `app/lib/app/web_auth_channel.dart:9` |
| `woodshed/commands` | `listen(socketPath)` → bool, `write({id, text})`, `close(id)` | `open(id)`, `line({id, text})`, `closed(id)` | `app/lib/app/command_channel.dart:27` |
| `woodshed/dropSmoke` (nur Rauchtest) | `drop` | – | `app/lib/app/platform_native.dart:283` |

Im Browser gibt es keine Kanäle; dieselben Dienste setzen `file_platform_web.dart`, `file_store_web.dart`,
`recorder_web.dart`, `media_session_web.dart` und `wake_lock_web.dart` um.

### 2.2 C-API aus Dart

Alle Symbole, die `app/packages/wp_core/lib/wp_core.dart` über `dart:ffi` sucht (Funktionen aus `packages/audio-core/include/wp_core.h`).

| Funktion | Fundstelle |
|---|---|
| `wp_create` | `app/packages/wp_core/lib/wp_core.dart:42` |
| `wp_destroy` | `app/packages/wp_core/lib/wp_core.dart:48` |
| `wp_load` | `app/packages/wp_core/lib/wp_core.dart:53` |
| `wp_load_async` | `app/packages/wp_core/lib/wp_core.dart:58` |
| `wp_load_state` | `app/packages/wp_core/lib/wp_core.dart:63` |
| `wp_load_progress` | `app/packages/wp_core/lib/wp_core.dart:68` |
| `wp_load_wait` | `app/packages/wp_core/lib/wp_core.dart:73` |
| `wp_file_duration` | `app/packages/wp_core/lib/wp_core.dart:78` |
| `wp_error_message` | `app/packages/wp_core/lib/wp_core.dart:81` |
| `wp_play` | `app/packages/wp_core/lib/wp_core.dart:87` |
| `wp_pause` | `app/packages/wp_core/lib/wp_core.dart:92` |
| `wp_is_playing` | `app/packages/wp_core/lib/wp_core.dart:97` |
| `wp_seek` | `app/packages/wp_core/lib/wp_core.dart:102` |
| `wp_set_rate` | `app/packages/wp_core/lib/wp_core.dart:107` |
| `wp_set_loop` | `app/packages/wp_core/lib/wp_core.dart:112` |
| `wp_set_volume` | `app/packages/wp_core/lib/wp_core.dart:117` |
| `wp_position` | `app/packages/wp_core/lib/wp_core.dart:122` |
| `wp_duration` | `app/packages/wp_core/lib/wp_core.dart:127` |
| `wp_loop_passes` | `app/packages/wp_core/lib/wp_core.dart:132` |
| `wp_waveform` | `app/packages/wp_core/lib/wp_core.dart:151` |
| `wp_metro_start` | `app/packages/wp_core/lib/wp_core.dart:157` |
| `wp_metro_stop` | `app/packages/wp_core/lib/wp_core.dart:162` |
| `wp_metro_is_running` | `app/packages/wp_core/lib/wp_core.dart:167` |
| `wp_metro_set_bpm` | `app/packages/wp_core/lib/wp_core.dart:172` |
| `wp_metro_bpm` | `app/packages/wp_core/lib/wp_core.dart:177` |
| `wp_metro_set_meter` | `app/packages/wp_core/lib/wp_core.dart:182` |
| `wp_metro_set_subdivision` | `app/packages/wp_core/lib/wp_core.dart:187` |
| `wp_metro_set_volume` | `app/packages/wp_core/lib/wp_core.dart:192` |
| `wp_metro_set_ramp` | `app/packages/wp_core/lib/wp_core.dart:197` |
| `wp_metro_set_ramp_timed` | `app/packages/wp_core/lib/wp_core.dart:202` |
| `wp_rec_available` | `app/packages/wp_core/lib/wp_core.dart:205` |
| `wp_rec_source_available` | `app/packages/wp_core/lib/wp_core.dart:209` |
| `wp_rec_start` | `app/packages/wp_core/lib/wp_core.dart:213` |
| `wp_rec_start_source` | `app/packages/wp_core/lib/wp_core.dart:219` |
| `wp_rec_start_armed` | `app/packages/wp_core/lib/wp_core.dart:224` |
| `wp_rec_start_armed_tail` | `app/packages/wp_core/lib/wp_core.dart:229` |
| `wp_rec_gate_state` | `app/packages/wp_core/lib/wp_core.dart:231` |
| `wp_rec_kept_seconds` | `app/packages/wp_core/lib/wp_core.dart:235` |
| `wp_rec_stop` | `app/packages/wp_core/lib/wp_core.dart:238` |
| `wp_rec_is_recording` | `app/packages/wp_core/lib/wp_core.dart:241` |
| `wp_rec_seconds` | `app/packages/wp_core/lib/wp_core.dart:244` |
| `wp_rec_level` | `app/packages/wp_core/lib/wp_core.dart:247` |
| `wp_rec_only_silence` | `app/packages/wp_core/lib/wp_core.dart:250` |
| `wp_rec_os_status` | `app/packages/wp_core/lib/wp_core.dart:253` |
| `wp_rec_error` | `app/packages/wp_core/lib/wp_core.dart:257` |
| `wp_rec_set_input` | `app/packages/wp_core/lib/wp_core.dart:261` |
| `wp_trim` | `app/packages/wp_core/lib/wp_core.dart:408` |
| `wp_trim_data` | `app/packages/wp_core/lib/wp_core.dart:413` |
| `wp_trim_size` | `app/packages/wp_core/lib/wp_core.dart:418` |
| `wp_trim_start` | `app/packages/wp_core/lib/wp_core.dart:423` |
| `wp_trim_end` | `app/packages/wp_core/lib/wp_core.dart:428` |
| `wp_trim_free` | `app/packages/wp_core/lib/wp_core.dart:433` |
| `wp_mp3_available` | `app/packages/wp_core/lib/wp_core.dart:545` |
| `wp_mp3_export` | `app/packages/wp_core/lib/wp_core.dart:565` |

### 2.3 Tastenkürzel

Aus `shortcutTable` (#148). `command` ist ⌘ auf macOS/iPad, Ctrl sonst.

| Gruppe | Aktion | Tasten | Fundstelle |
|---|---|---|---|
| general | switchArea | `digit1; command: true` / `digit2; command: true` / `digit3; command: true` | `app/lib/ui/shortcut_table.dart:122` |
| general | open | `keyO; command: true` | `app/lib/ui/shortcut_table.dart:127` |
| general | newFolder | `keyN; command: true; shift: true` | `app/lib/ui/shortcut_table.dart:130` |
| general | search | `keyK; command: true` | `app/lib/ui/shortcut_table.dart:133` |
| general | help | `'?'; command: true` | `app/lib/ui/shortcut_table.dart:136` |
| general | shortcuts | `'?'` | `app/lib/ui/shortcut_table.dart:139` |
| player | playerPlayPause | `space; space; shift: null` | `app/lib/ui/shortcut_table.dart:143` |
| player | shuffle | `keyS; alt: true; shift: null` | `app/lib/ui/shortcut_table.dart:146` |
| player | repeat | `keyR; alt: true; shift: null` | `app/lib/ui/shortcut_table.dart:149` |
| player | mute | `keyM; shift: null` | `app/lib/ui/shortcut_table.dart:152` |
| player | previousNext | `_l; command: true` / `_r; command: true` | `app/lib/ui/shortcut_table.dart:155` |
| player | seek | `_l; command: true; shift: true` / `_r; command: true; shift: true` | `app/lib/ui/shortcut_table.dart:159` |
| player | volume | `_u; command: true` / `_d; command: true` | `app/lib/ui/shortcut_table.dart:163` |
| practice | practicePlayPause | `space; space; shift: null; alt: null` | `app/lib/ui/shortcut_table.dart:169` |
| practice | metronome | `keyM; shift: null; alt: null` | `app/lib/ui/shortcut_table.dart:177` |
| practice | tap | `keyT; shift: null; alt: null` | `app/lib/ui/shortcut_table.dart:180` |
| practice | speed | `_l; shift: null; alt: null` / `_r; shift: null; alt: null` | `app/lib/ui/shortcut_table.dart:183` |
| practice | bpm | `_u; alt: null` / `_d; alt: null` | `app/lib/ui/shortcut_table.dart:187` |
| practice | bpm10 | `_u; shift: true; alt: null` / `_d; shift: true; alt: null` | `app/lib/ui/shortcut_table.dart:191` |
| practice | loopStart | `keyS; shift: null; alt: null` | `app/lib/ui/shortcut_table.dart:195` |
| practice | loopEnd | `keyE; shift: null; alt: null` | `app/lib/ui/shortcut_table.dart:198` |
| library | endSelection | `escape; escape; shift: null; alt: null` | `app/lib/ui/shortcut_table.dart:203` |
| library | rangeClick |  | `app/lib/ui/shortcut_table.dart:216` |
| library | toggleClick |  | `app/lib/ui/shortcut_table.dart:219` |

### 2.4 Menü (macOS-Menüleiste)

Nur macOS hat eine Menüleiste (`PlatformMenuBar`, #144). «Über», «Hilfe» und «Tastenkürzel» stehen auf allen Plattformen auch im Menü «⋯» der Bibliothek.

| Eintrag | Fundstelle |
|---|---|
| `Woodshed Player` | `app/lib/ui/app_menu_bar.dart:107` |
| `l.aboutApp` | `app/lib/ui/app_menu_bar.dart:110` |
| `servicesSubmenu` | `app/lib/ui/app_menu_bar.dart:113` |
| `hide` | `app/lib/ui/app_menu_bar.dart:117` |
| `hideOtherApplications` | `app/lib/ui/app_menu_bar.dart:118` |
| `showAllApplications` | `app/lib/ui/app_menu_bar.dart:119` |
| `quit` | `app/lib/ui/app_menu_bar.dart:123` |
| `l.menuEdit` | `app/lib/ui/app_menu_bar.dart:128` |
| `l.menuUndo` | `app/lib/ui/app_menu_bar.dart:133` |
| `l.menuRedo` | `app/lib/ui/app_menu_bar.dart:138` |
| `l.menuCut` | `app/lib/ui/app_menu_bar.dart:147` |
| `l.menuCopy` | `app/lib/ui/app_menu_bar.dart:152` |
| `l.menuPaste` | `app/lib/ui/app_menu_bar.dart:157` |
| `l.menuDelete` | `app/lib/ui/app_menu_bar.dart:161` |
| `l.menuSelectAll` | `app/lib/ui/app_menu_bar.dart:163` |
| `l.menuSpeech` | `app/lib/ui/app_menu_bar.dart:172` |
| `startSpeaking` | `app/lib/ui/app_menu_bar.dart:174` |
| `stopSpeaking` | `app/lib/ui/app_menu_bar.dart:175` |
| `l.menuView` | `app/lib/ui/app_menu_bar.dart:183` |
| `toggleFullScreen` | `app/lib/ui/app_menu_bar.dart:184` |
| `l.menuWindow` | `app/lib/ui/app_menu_bar.dart:187` |
| `minimizeWindow` | `app/lib/ui/app_menu_bar.dart:191` |
| `zoomWindow` | `app/lib/ui/app_menu_bar.dart:192` |
| `arrangeWindowsInFront` | `app/lib/ui/app_menu_bar.dart:197` |
| `l.menuHelp` | `app/lib/ui/app_menu_bar.dart:205` |
| `l.helpTitle` | `app/lib/ui/app_menu_bar.dart:208` |
| `l.helpShortcutsTitle` | `app/lib/ui/app_menu_bar.dart:212` |
| `l.menuServices` | `app/lib/ui/app_menu_bar.dart:221` |
| `l.menuWindow` | `app/lib/ui/app_menu_bar.dart:222` |
| `l.menuHelp` | `app/lib/ui/app_menu_bar.dart:223` |
| `l.menuHide` | `app/lib/ui/app_menu_bar.dart:224` |
| `l.menuHideOthers` | `app/lib/ui/app_menu_bar.dart:225` |
| `l.menuShowAll` | `app/lib/ui/app_menu_bar.dart:226` |
| `l.menuQuit` | `app/lib/ui/app_menu_bar.dart:227` |
| `l.menuStartSpeaking` | `app/lib/ui/app_menu_bar.dart:228` |
| `l.menuStopSpeaking` | `app/lib/ui/app_menu_bar.dart:229` |
| `l.menuFullScreen` | `app/lib/ui/app_menu_bar.dart:230` |
| `l.menuMinimize` | `app/lib/ui/app_menu_bar.dart:231` |
| `l.menuZoom` | `app/lib/ui/app_menu_bar.dart:232` |
| `l.menuBringAllToFront` | `app/lib/ui/app_menu_bar.dart:233` |
