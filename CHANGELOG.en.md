# Changelog

Release notes of Woodshed Player, newest version first. This file translates [`CHANGELOG.md`](CHANGELOG.md) (German), which is authoritative. Every entry starts with `## Version X.Y.Z` and has the sections «New, changed, fixed» and «Tests and development» (at least one, in this order); every bullet names its issues. `python3 tools/changelog.py check` checks both files (#139).

## Version 1.1.3

### New, changed, fixed

- **Fixed: metronome after an interruption (#213):** If the system has stopped the audio device, the metronome starts it again, as playback already did.
- **Fixed: display after reloading the page (#214):** In the desktop app an outdated state of the audio core no longer undoes a command just given in the display.
- **Fixed: access errors in the browser's storage (#215):** The web app no longer takes a file the browser does not let it read for a missing one.
- **WAV files with a sample rate below 8000 Hz (#206)** are reported as an unsupported format instead of holding up loading for a long time.
- **Permissions on the Mac (#212):** Keychain and microphone permissions survive a new installation if you build the app yourself with a fixed certificate.
- **Audio core (#203, #204, #208, #213):** The sample sequencer has 16 tracks, an envelope per track and a time reference to the recording; it starts a stopped audio device again and stops on an interruption. It is not yet wired into the interface (#191).

### Tests and development

- The audio core is published as a library of its own for other apps, for macOS, iOS, Android, Linux, Windows and the web (#209, #211).
- Recording logic as the package `@woodshed/recording` (#202), sequencer in the mutation tests and fuzzing (#197), time limit and tool versions in CI (#201, #205, #210).
- Security fixes for dependencies of the tools (#196, #199), random numbers without bias (#200).

## Version 1.1.2

### New, changed, fixed

- **Fixed: colours and fonts in the desktop packages (#195):** The packaged app on macOS, Windows and Linux showed the interface without the theme colours and without the Inter font, because the content security policy (CSP) dropped the inserted styles. This affected the packages of version 1.1.0; the web app was not affected.
- **Fixed: sync at start and on returning to the foreground (#192, #194):** The chosen sync starts with the app again and syncs exactly once when the app or page becomes visible again or the window gets the focus back.
- **Fixed: trimming an ADTS file (#190):** A trimmed AAC in ADTS format keeps its format, even if the first frame happens to look like an MP4 marker.
- **Fixed: shift-click in the library (#184):** The range selection always takes the last clicked track as its anchor.
- **Sample sequencer in the audio core (#188, #193):** The core plays scheduled samples on the beat with loop, tempo change and volume per track, natively and in the browser (WebAssembly in the AudioWorklet) with a readable underrun counter. It is not yet wired into the interface (#191).

### Tests and development

- The frozen Flutter app no longer runs in `make test`, the pre-push hook and CI; the checks of the tools moved to TypeScript, the ARB files live in `packages/i18n/l10n/` (#189).
- Test of the content security policy as Tauri ships it in the package (#195); browser test of the sequencer with the WASM core in CI (#193); regression case for the fuzzer (#190).
- Guards against weakened tests and for the test agent from the dev-agents plugin, docs updated (#181, #186, #187).

## Version 1.1.0

Woodshed Player is now a Tauri app with a Svelte and TypeScript interface on the same audio core in C++. Library, settings and sync stay; operation and features are those of version 1.0 (parity list `docs/MIGRATION-PARITAET.md`). iPhone and iPad use the web app.

### New, changed, fixed

- **New app on all platforms (#168, #169, #175, #176, #178):** macOS, Windows, Linux and the web app come from one interface in Svelte; the packages keep the names and formats of version 1.0. Measurements of start, playback and CPU next to version 1.0 in `docs/MIGRATION-MESSUNG.md`.
- **Audio core (#170, #171):** In the browser the core runs as WebAssembly in an AudioWorklet, on the desktop through a Tauri plugin; tempo, loops, metronome, recording and MP3 export (Mac) as before.
- **Library, sync and translations (#172, #173, #174, #177):** Domain logic and sync over Google Drive are new in TypeScript; the data of version 1.0 is read unchanged, devices with version 1.0 and 1.1 keep syncing.
- **About dialog with a licences page, and smoke tests of the app on Windows and Linux (#179).**
- **Fixed:** The app did not start on Windows when the audio core was created before the window (#179).
- **iPhone and iPad (#117):** web app only; there is no native iOS app any more.
- **Known:** On Windows, `WoodshedPlayer play` does not reach the running app yet (#183).

### Tests and development

- Monorepo with pnpm and Cargo, Vitest, Playwright, Stryker, architecture rules and licence list in `make lint` (#169, #180).
- Inventory and parity list of all acceptance criteria of version 1.0 with their new test (#167, #179).
- Smoke tests of the built app (start, Google sign-in, recording, dropping files) in the nightly job `tauri` on Windows and Linux, package check there (#179).
- Docs and `CLAUDE.md` aligned with the Tauri app (#178, #181).

## Version 1.0.1

### New, changed, fixed

- **Google sign-in on Windows and Linux (#164):** The Windows and Linux packages carry the secret of Google's desktop client, which Google asks for at sign-in. The build takes it from a GitHub Actions secret; it is never in the repository.

### Tests and development

- Besides the run's token, the release workflow allows exactly this one secret, only for Windows and Linux; a test checks that no Google secret is in the repository (#164, #139).
- More tests for recording on Windows and Linux from the nightly mutation run (#138).

## Version 1.0.0

The first stable version of Woodshed Player: a new Flutter app with a C++ audio engine for macOS, Windows, Linux, iPhone/iPad and the browser. These release notes sum up everything since the first preview 0.8.0; the individual steps follow below.

### New, changed, fixed

- **Practice:** Tempo without changing the pitch, loops with draggable markers, speed trainer and metronome with tempo ramp, in the three areas Player, Practice and Metronome (#115, #133).
- **Library:** Folders with subfolders of any depth, playlists, multi-select, dragging files in from outside, sorting, trimming start and end; robust against entries with the same name, invalid loops and damaged tags (#114, #121, #122, #123, #124, #135, #136, #137, #143, #146).
- **Recording:** Microphone and system audio on the Mac as 24-bit FLAC, microphone also on Windows, Linux and in the web app; the «Armed» switch turns every time you play into a recording of its own under `Recordings › date` and can turn itself off afterwards (#113, #116, #118, #120, #147, #156, #157, #162).
- **Mac:** MP3 export with year, the `woodshed` command line for playback and armed recordings, menu bar in the system language, window with a resizable sidebar and remembered size, title bar matching the appearance (#129, #130, #140, #141, #144, #152).
- **Windows and Linux:** Native apps for x64 as `.zip` and `.tar.gz`, with file dialog and dragging files in, playback through WASAPI or PulseAudio/ALSA, microphone recording with «Armed», sync via Google Drive and the `play` command line with its own help; the Google sign-in in these packages has not yet been checked with a real account (#60, #161, #162, #163, #164, #166).
- **Web app:** Starts offline, lock-screen controls, audio cache, install hint, the screen stays on while practising, audible on the iPhone even in silent mode (#39, #71, #72, #82, #109, #110, #158).
- **Sync via Google Drive:** Sign-in on the Mac, on Windows and Linux and in the web app, one file per device, a question before changes would be lost, protection against revived deleted entries; OneDrive, Dropbox and the old repair removed (#53, #54, #55, #65, #84, #90, #98, #104, #107, #111, #131).
- **Use:** Help page for all areas and a keyboard shortcut overview, dark appearance by default, licence texts in the app (#119, #148, #149).
- **Playback and files:** Correct position after seeking, metronome when bar and subdivision change at once, long tracks with less memory, sample rate limits, no abort when the WASM core runs out of memory (#70, #73, #75, #76, #81, #91, #93, #96, #97, #105, #106).

### Tests and development

- Test strategy with coverage per part, reference cases, random tests, fuzzing, golden files, UI tests and smoke tests on the iOS simulator (#7, #8, #9, #10, #12, #13, #99).
- Sanitizers, real-time safety, network freedom, load and mutation tests; the same behaviour of the native and the WASM core (#11, #57, #58, #59, #63, #77, #101, #138, #142).
- More stable tests without fixed pauses and with time limits (#62, #78, #92, #95, #112, #128, #150, #155, #159, #165).
- Nightly builds, tests and smoke tests on Windows and Linux, Windows paths with drive letter, UNC and umlauts (#60).
- Release workflow with packages for macOS, Windows, Linux and the web app and release notes in two languages; English README with a German version (#41, #139, #145, #160).

## Version 1.0.0-beta.3

### New, changed, fixed

- **Recording in the web app (#157):** The web app records from the microphone, in every browser with background storage access (OPFS), as 24-bit FLAC like the native app; the «Armed» switch is now in the web app too.
- **Armed turns off after a recording (#156):** After a recording «Armed» is off again; switch it on for the next one.
- **Web app on the iPhone audible in silent mode (#158):** Player and metronome sound even when the silent switch is on.

### Tests and development

- Time limit and diagnostics for the iOS smoke test in CI (#155).
- Stable web test for «Armed» (#157).

## Version 1.0.0-beta.2

### New, changed, fixed

- **Subfolders (#146):** Library folders can have subfolders of any depth («New subfolder» in the context menu); folders can be moved by dragging, without cycles, also across the sync. Deleting a folder moves its titles to «No folder».
- **Armed recording while practising (Mac only, #147):** «Armed» switch in *Practice* and *Metronome*: every time you play, a separate recording is captured (1 s before and after) and filed under `Recordings › <date>`; threshold and pause in the popover at the switch.
- **Help in the app (#148):** Help page for all areas, offline and in every language of the app, plus an overview of the keyboard shortcuts (key «?»); on the Mac in the «Help» menu, elsewhere in the library's «⋯» menu.
- **Dark appearance by default (#149):** Without a chosen appearance the app starts dark, including the launch screen; a chosen appearance is kept.
- **Repair of the cloud library (#90):** no longer needed, since every device writes only its own file (#53, #111).

### Tests and development

- Mutation tests report environment failures in the baseline run separately and retry it alone (#142); LAME in the nightly mutation job, time limit for the iOS smoke test (#153).
- Swift tests without starting the Dart app, without keychain and microphone (#151).
- Workflow minutes estimate with measured run times (#74).
- The coverage check counts files with `typedef` as declarations only (#154).

## Version 1.0.0-beta.1

### New, changed, fixed

- **Command line (Mac only, #140):** `woodshed play` loads and plays a title of the library, `woodshed record` arms a recording: it starts with the first sound and ends after a pause; the app talks to the command only through a local socket file. Armed recording is also available in the app.
- **MP3 export (#141):** Export selected titles as MP3, with the year as metadata (`--year` for armed recording).
- **Library (#135, #136, #137):** Titles easier to read, «New folder», view and info in the «⋯» menu; invalid loops are dropped when saving and trimming; a deleted local playlist no longer disturbs the sync.
- **OneDrive removed (#55):** from the docs and the web app.
- **Menu bar and language (#144):** The Mac menu bar follows the system language; iOS and macOS report English and German as the app's languages; the web app sets the language of the page.
- **Same names (#143):** The library no longer breaks on titles, folders or playlists with the same name.

### Tests and development

- Release workflow with macOS package, web app and release notes in two languages (#139).
- Test page and test program K0 for the direct connection between devices (#52).
- Nightly mutation tests with a cache per source state (#138); a broken connection of the command line on Linux without an unhandled error (#140).
- English project README with a German version (#145).

## Version 0.8.2

### New, changed, fixed

- **Window (#129, #130):** The width of the library sidebar can be changed with the mouse. The window has a default and a minimum size and opens at the size last chosen.
- **Metronome (#133):** Two columns on the desktop.

### Tests and development

- Own temp folder per run of the C API tests (#132); the keyboard shortcut test keeps the app in front (#134).

## Version 0.8.1

### New, changed, fixed

- **Google sign-in in the web app (#131):** Google's answer is taken over when the web app starts.

### Tests and development

- Skipped tests count as failures in CI, with a reason also on Windows (#125).
- Rules for the test-agent against superfluous tests; its report names rule and breach also for exceptions (#126).
- Findings of the random tests as named regression tests (#127), time limit for single Dart tests (#128), start check of the web app with the library collapsed (#123).

## Version 0.8.0

First version of the new Flutter app with a C++ audio core for macOS, iPhone/iPad and the browser.

### New, changed, fixed

- **Library and playlists (#114, #121, #122, #123, #124):** Playlists next to folders; drag files from outside onto playlists and folders; select several tracks, move them together and delete them with the Delete key; sort playlists by title, artist, duration or date added; the library is collapsed by default in the player area.
- **Areas (#115):** Player, practice and metronome.
- **Recording and trimming (#113, #116, #118, #120):** Microphone and system audio recording as FLAC; trim the start and end of a track, also for M4A.
- **Sync via Google Drive (#53, #54, #65, #98, #104, #107):** Sign-in on the Mac through the system's sign-in window, one file per device, a question before offline changes to tracks and folders are lost, restoring a damaged `state.json` in the cloud, protection against revived deleted entries; starting with a saved sign-in no longer hangs.
- **Web app (#39, #71, #72, #82, #109, #110):** Offline start, Media Session, audio cache and an «Add to Home Screen» hint that stays away once closed; the screen stays on while practising; no missing font file, replacement characters instead of loaded fallback fonts, no Dropbox hosts in the CSP any more.
- **Licence notices (#119):** The licence texts of the core libraries are in the app.
- **Playback and files (#70, #73, #75, #76, #81, #91, #93, #96, #97, #105, #106):** Correct position after a seek while paused and after seek with play; metronome when bar and subdivision change at once; long tracks load with less memory; sample rate limits (at most 192 kHz); readable metadata despite damaged tags; out of memory in the WASM core without abort; file path ending with a dot.
- **Cleaned up (#84, #111, #117):** Repair dialog of the damaged `state.json` removed, Dropbox leftovers removed, proposal to offer iPhone and iPad only as a web app.

### Tests and development

- Test strategy, formatting and code hygiene (#7), test coverage per part (#8), audio reference cases (#9), random tests, fuzzing and golden files (#10), test quality overview page (#12), UI tests and GitHub workflow (#13).
- Sanitizers and real-time safety in the core (#57, #63, #101, #102, #103), network-free check (#58), performance and load tests (#59).
- Mutation tests (#11) with mutants detected or excluded with a reason (#61, #108).
- Contract native and WASM (#77, #80, #94, #100), fuzzing of the C API and web API, also against the WASM core (#66, #67, #85, #86, #88).
- More stable tests by waiting for states instead of fixed pauses (#62, #78, #92, #95), testable parts of recording (#68), UI smoke test on the iOS simulator (#99).
- Workflow: actionlint (#64), tool tests in the hook (#69), fixed Emscripten version in the cache (#79, #89), web app built only once (#83), time limit for web tests (#112), a tag push publishes through a run on `main` (#41), test page M0 for the Google sign-in (#52).
