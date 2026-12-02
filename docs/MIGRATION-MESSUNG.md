# Messung zur Machbarkeit von Tauri (M1, #168)

Schritt M1 des Umbaus auf Tauri 2 (`docs/UMBAUPLAN-TAURI.md`): Ein Wegwerf-Prototyp (`apps/spike/`) spielt eine erzeugte Testdatei über den nativen C++-Kern in einem Tauri-Fenster, dieselbe Seite im Browser über den WASM-Kern. Gemessen wird gleich wie bei der heutigen Flutter-App. Am Ende steht Dein Go/No-Go.

## Aufbau

- **Tauri-Spike** (`apps/spike/src-tauri/`): Rust baut den Kern mit dessen eigenem CMake (Crate `cmake`, BP1) als geteilte Bibliothek `wp_core` und ruft fünf Funktionen der C-API auf: laden, abspielen, Tempo, Loop, Position (dazu Pause und Seek für die Messung). Die Seite (TypeScript, Vite, ohne Framework) ruft sie über `invoke` auf. CSP gesetzt, keine Berechtigungen in der Capability, kein Asset-Protokoll.
- **Web** (dieselbe Seite ohne Tauri): AudioWorklet `wp-core` mit dem WASM-Kern der heutigen Web-App (`packages/audio-web/wasm/wp_worklet.js`), ausgeliefert mit COOP/COEP.
- **Flutter** (heutige App): Messmodus `WP_SMOKE=bench` (`app/lib/app/bench_smoke.dart`) mit denselben Schritten, auf einer temporären Bibliothek.
- **Testdatei:** 30 s Sinus 440 Hz, Stereo, 44,1 kHz, 16 Bit, erzeugt (keine fremden Audiodateien).
- **Messskript:** `tools/spike_bench.py` startet das Programm, wartet auf «BENCH ready» und «BENCH result» und gibt eine JSON-Zeile aus.

## Was gemessen wird

| Wert | Bedeutung |
|---|---|
| Start | vom Start des Programms bis Fenster gezeigt und Testdatei geladen. Web: die Seite selbst (Navigation bis bereit), ohne Start des Browsers |
| Play→Ton | vom Aufruf von *play* bis sich die Position bewegt, Median von 5 |
| Aussetzer | Lücken von mehr als 100 ms ohne Bewegung der Position im Dauerlauf: 10 Minuten bei 0,5x im Loop 5–15 s, Position alle 20 ms abgefragt |
| Längste Lücke | längste Zeit ohne Bewegung der Position im Dauerlauf (bei 20 ms Abfrage und Pufferung des Kerns sind 40–80 ms normal) |
| Rückstand | wie weit die gespielte Quellzeit am Ende hinter der Wanduhr liegt, in ms (negativ: knapp voraus, Rundung) |
| CPU | Rechenzeit des Programms und seiner Kindprozesse geteilt durch die Wanduhr, alle 2 s abgetastet (100 % = ein Kern). macOS/Tauri: dazu die WebKit-Prozesse des Fensters; Web: alle Prozesse des Browsers. Audio-Dienst (`coreaudiod`) und Fensterserver des Systems zählen bei keinem mit |

Play→Ton misst, wann der Kern abspielt, nicht die Ausgabelatenz des Geräts; die ist bei allen Varianten dieselbe (gleicher Kern, gleiches Gerät), im Browser kommt die Latenz des AudioContext dazu.

## Ergebnisse

### macOS (lokal, 02.12.2026)

Mac mit Apple Silicon (arm64), macOS 26, Standard-Ausgabegerät, Release-Builds, 10 Minuten Dauerlauf. Web: Chrome headless.

| | Start | Play→Ton | Aussetzer | Längste Lücke | Rückstand | CPU |
|---|---|---|---|---|---|---|
| **Flutter** (heute) | 560 ms | 5,2 ms | 0 | 61 ms | 6 ms | 7,0 % |
| **Tauri** (Spike) | 1155 ms | 6 ms | 0 | 44 ms | 3 ms | 33,6 % |
| **Web** (Chrome) | 407 ms (Seite) | 3,4 ms | 0 | 59 ms | 0 ms | 23,7 % |

### Windows und Linux (CI)

Workflow «Spike measurement» (`.github/workflows/spike-bench.yml`, nur von Hand). Die Runner haben kein Audiogerät: Der native Kern spielt auf sein stilles Null-Gerät in Echtzeit (`WP_AUDIO_BACKEND=null`), Chrome auf sein eigenes. Linux unter xvfb. Werte daher nur untereinander vergleichbar, nicht mit macOS.

| | Start | Play→Ton | Aussetzer | Längste Lücke | Rückstand | CPU |
|---|---|---|---|---|---|---|
| Windows: Flutter | 554 ms | 8,0 ms | 0 | 25 ms | 1 ms | 3,4 % |
| Windows: Tauri | kein Ergebnis: Abbruch nach 0,2 s mit Rust-Panic (Exit 101), Meldung im Lauf nicht erfasst; offen | | | | | |
| Windows: Web | 3000 ms (Seite) | 8,2 ms | 0 | 79 ms | 59 ms | 15,1 % |
| Linux: Flutter | 50,8 s / 50,7 s | 8,9 / 9,0 ms | 1 / 1 | 113 / 102 ms | 0 / −3 ms | 3,2 / 3,5 % |
| Linux: Tauri | 31,8 s / 31,7 s | 8 / 8 ms | 0 / 0 | 29 / 30 ms | 2 / 0 ms | 37,2 / 40,9 % |
| Linux: Web | 504 / 1658 ms (Seite) | 9,5 / 9,5 ms | 0 / 0 | 24 / 35 ms | 1 / 8 ms | 10,6 / 12,6 % |

Läufe vom 02.12.2026: [46904652770](https://github.com/ingen63/Woodshed-Player/actions/runs/46904652770) (Linux; Windows scheiterte am fehlenden `icon.ico`) und [46908056013](https://github.com/ingen63/Woodshed-Player/actions/runs/46908056013) (beide). Linux: erster / zweiter Lauf.

- **Start unter Linux:** 30–50 s bei Tauri und Flutter, in beiden Läufen gleich, Web dagegen unter 2 s. Vermutlich sind es Zeitüberschreitungen von 25 s beim Anmelden an Systemdienste über D-Bus (Barrierefreiheit, Portale), die es unter xvfb auf dem Runner nicht gibt (nicht weiter untersucht). Kein Messwert für den Vergleich.
- **Aussetzer Flutter unter Linux:** In beiden Läufen eine Lücke knapp über 100 ms (113 bzw. 102 ms), sonst ohne Rückstand. Die heutige App, nicht Tauri.
- **CPU Tauri unter Linux** (37–41 %): wie auf macOS die Abfrage über `invoke` mit 50 Hz, hier mit WebKitGTK ohne Grafikbeschleunigung.

### Befunde

- **Drosselung im Hintergrund (Tauri, macOS):** Ist das Fenster verdeckt oder der Bildschirm gesperrt, hält WebKit die Timer der Seite an. Der Kern spielt nativ weiter, aber Abfragen der Position und Loop-Anzeige stehen; ein Messlauf blieb so hängen und endete nach 12 Minuten an der Zeitsperre. Abhilfe: Fenster-Option `backgroundThrottling: "disabled"` (Tauri 2, im Spike gesetzt). Die spätere App braucht sie auch (M2).
- **CPU von Tauri:** Die Seite fragt die Position alle 20 ms über `invoke` ab und schreibt sie jedes Mal in die Anzeige. Aufgeteilt über 20 s (Rechenzeit je Prozess): WebKit-Seite 20 %, Rust-Prozess 13 %, dazu Fensterserver des Systems 22 % (bei keiner Variante mitgezählt). Ohne Schreiben in die Anzeige: Seite 9 %, Rust 11 %, Fensterserver 6 %. Rund 20 % kostet also allein die Abfrage über IPC mit 50 Hz; Flutter fragt den Kern im selben Prozess über FFI ab und zeichnet im Messmodus nichts neu (7 %). Folge für den Umbau: Die Position kommt nicht durch Abfragen über `invoke`, sondern über einen Channel vom Kern in niedriger Rate (z. B. 10–20 Hz), die Anzeige rechnet dazwischen mit Tempo und Zeitstempel weiter (BP3, M2/M3). Der Kern selbst spielt in allen Varianten ohne Aussetzer.
- **Erster Lauf von Tauri:** Ein Lauf mit Drosselung und noch ungefiltertem Messskript ergab Start 854 ms, Play→Ton 8 ms, 0 Aussetzer, längste Lücke 78 ms; das Fenster war dabei sichtbar.
- **CPU des Browsers:** Der Wert für Web umfasst alle Prozesse von Chrome (Darstellung, GPU, Audio-Dienst des Browsers), headless ohne Grafikbeschleunigung. Er ist eine Obergrenze und nicht direkt mit Tauri und Flutter vergleichbar.
- **Messskript:** Zuerst zählte es die WebKit-Prozesse aller Apps mit (Tauri 25,9 %); jetzt nur die nach dem Start entstandenen.

## iPhone (PWA, von Hand)

Die spätere Web-App läuft wie heute als Seite mit dem WASM-Kern im AudioWorklet und der Bibliothek im OPFS; nur die Oberfläche wechselt von Flutter zu Svelte. Darum gilt die Probe mit der heutigen Web-App auf dem iPhone, installiert über *Teilen › Zum Home-Bildschirm*. Vorarbeit: #32 (Prototyp W0, `docs/PLAN-WEB-UND-SYNC.md`, «Ergebnis W0»).

Geprüft von Dir, 02.12.2026: Web-App 1.0.1 (GitHub Pages), installiert vom Home-Bildschirm, über viele Durchgänge, alles ok.

| Prüfpunkt | Erwartung | Ergebnis |
|---|---|---|
| Ton bei Sperrbildschirm und im Hintergrund | spielt weiter, Sperrbildschirm zeigt Titel und Tasten | ok (W0 #32 und Web-App 1.0.1) |
| Speicher bleibt erhalten | Bibliothek nach einigen Tagen ohne Öffnen noch da, `persist()` gewährt | ok |
| Datei-Import | Audiodatei aus «Dateien» importieren, spielt | ok |

## Entscheid

**Go** (Dein Entscheid, 02.12.2026, festgehalten in #168). Der Umbau geht mit M2 weiter. Mitzunehmen:

- Position über einen Channel statt Abfragen über `invoke` (BP3), sonst rund 20 % CPU allein dafür.
- Fenster-Option `backgroundThrottling: "disabled"`.
- Tauri unter Windows ist ungemessen: Der Spike brach im CI mit einem Rust-Panic ab. Das Gerüst von M2 muss unter Windows starten; die Ursache wird dort geklärt (Workflow mit `os: windows-latest`, das Messskript zeigt jetzt die Ausgabe).

`apps/spike/` und `spike-bench.yml` bleiben als Vorlage bis M2 und gehen dann weg.
