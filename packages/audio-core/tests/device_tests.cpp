// #61: the device shell of the C API (src/player.cpp) seen from inside. This program compiles
// player.cpp into its own translation unit (instead of linking the shared library wp_core), so it
// can reach the miniaudio device of a player and the notification callback: stop and restart the
// device, send the notifications miniaudio sends (rerouted, interruption, stopped, started) and
// read the state of the player core behind the C API. It runs on the core's null device
// (WP_AUDIO_BACKEND=null), which every machine has. Volumes are 0, so nothing is audible.
// The C-API tests through the shared library stay in capi_tests.cpp.
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <functional>
#include <memory>
#include <string>
#include <thread>
#include <utility>
#include <vector>

// NOLINTNEXTLINE(bugprone-suspicious-include): on purpose, see above
#include "../src/player.cpp"
#include "test_required.hpp" // #60: setenv and unsetenv on Windows

namespace fs = std::filesystem;

namespace {

int failures = 0;
int checks = 0;

#define CHECK(cond)                                                                                \
  do {                                                                                             \
    ++checks;                                                                                      \
    if (!(cond)) {                                                                                 \
      ++failures;                                                                                  \
      std::printf("  FAILED %s:%d: %s\n", __FILE__, __LINE__, #cond);                              \
    }                                                                                              \
  } while (0)

const fs::path kAudio = WP_TEST_AUDIO_DIR;
const std::string kSine = (kAudio / "sine440.flac").string();

// Waits until cond() holds (commands reach the engine in the audio callback), at most 2 s.
bool eventually(const std::function<bool()> &cond) {
  for (int i = 0; i < 200; ++i) {
    if (cond())
      return true;
    std::this_thread::sleep_for(std::chrono::milliseconds(10));
  }
  return cond();
}

// NOLINTBEGIN(concurrency-mt-unsafe): environment changed on the main thread before any player
void nullBackendOnlyForNull() { // #61: WP_AUDIO_BACKEND=null (#13) selects the null device, nothing
                                // else
  unsetenv("WP_AUDIO_BACKEND");
  CHECK(!nullBackendRequested());
  setenv("WP_AUDIO_BACKEND", "coreaudio", 1);
  CHECK(!nullBackendRequested());
  setenv("WP_AUDIO_BACKEND", "null", 1);
  CHECK(nullBackendRequested());
}
// NOLINTEND(concurrency-mt-unsafe)

// A player with a loaded title, playing, and the metronome running.
wp_player *playingPlayer() {
  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (!p)
    return nullptr;
  wp_set_volume(p, 0.0f);
  wp_metro_set_volume(p, 0.0f);
  CHECK(wp_load(p, kSine.c_str()) == WP_OK);
  wp_play(p);
  wp_metro_start(p);
  CHECK(eventually([p] { return wp_is_playing(p) == 1 && wp_metro_is_running(p) == 1; }));
  return p;
}

void notify(wp_player *p, ma_device_notification_type type) {
  ma_device_notification n{};
  n.pDevice = &p->device;
  n.type = type;
  notificationCallback(&n);
}

// #14/AK4: a new output (rerouted), an interruption and a stopped device pause playback and the
// metronome.
void deviceEventsPause() {
  for (const auto type :
       {ma_device_notification_type_rerouted, ma_device_notification_type_interruption_began,
        ma_device_notification_type_stopped}) {
    wp_player *p = playingPlayer();
    if (!p)
      return;
    notify(p, type);
    CHECK(eventually([p] { return wp_is_playing(p) == 0; }));
    CHECK(wp_metro_is_running(p) == 0);
    wp_destroy(p);
  }
}

// #61: a started device is available again (e.g. after an interruption on iPhone/iPad).
void startedDeviceIsAvailable() {
  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (!p)
    return;
  CHECK(p->core->deviceAvailable()); // wp_create started the null device
  p->core->setDeviceAvailable(false);
  notify(p, ma_device_notification_type_started);
  CHECK(p->core->deviceAvailable());
  wp_destroy(p);
}

// #61: play and load start a device that was stopped, and mark it available.
void playAndLoadRestartTheDevice() {
  for (const bool viaLoad : {false, true}) {
    wp_player *p = wp_create();
    CHECK(p != nullptr);
    if (!p)
      return;
    wp_set_volume(p, 0.0f);
    CHECK(ma_device_stop(&p->device) == MA_SUCCESS);
    CHECK(!ma_device_is_started(&p->device));
    p->core->setDeviceAvailable(false);
    if (viaLoad) {
      CHECK(wp_load(p, kSine.c_str()) == WP_OK);
    } else {
      wp_play(p);
    }
    CHECK(ma_device_is_started(&p->device));
    CHECK(p->core->deviceAvailable());
    wp_destroy(p);
  }
}

// A player whose sequencer has a planned sample (silent), tempo 300 BPM.
wp_player *plannedPlayer() {
  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (!p)
    return nullptr;
  const std::vector<float> click(480, 0.5f);
  wp_seq_event e{};
  e.beat = 100.0;
  e.volume = 0.0f;
  e.sample = wp_seq_sample_load_pcm(p, click.data(), 1, 480, 48000);
  CHECK(e.sample > 0);
  CHECK(wp_seq_schedule(p, 1.0, &e, 1) == WP_OK);
  wp_seq_set_bpm(p, 300.0);
  return p;
}

// #213/AK1: the sequencer starts a stopped device, and its position moves.
void sequencerRestartsTheDevice() {
  wp_player *p = plannedPlayer();
  if (!p)
    return;
  CHECK(ma_device_stop(&p->device) == MA_SUCCESS);
  p->core->setDeviceAvailable(false);
  CHECK(wp_seq_start(p, 1.0) == WP_OK);
  CHECK(ma_device_is_started(&p->device));
  CHECK(p->core->deviceAvailable());
  CHECK(eventually([p] { return wp_seq_position_beats(p) > 1.1; }));
  CHECK(wp_seq_is_running(p) == 1);
  wp_destroy(p);
}

// #213/AK2: a device that does not start is reported, and the sequencer does not run.
void sequencerReportsAMissingDevice() {
  wp_player w;
  w.core = std::make_unique<wp::Player>(48000);
  w.contextReady = true; // the zeroed miniaudio device counts as created, but cannot start
  w.deviceReady = true;
  const std::vector<float> click(480, 0.5f);
  wp_seq_event e{};
  e.beat = 1.0;
  e.sample = wp_seq_sample_load_pcm(&w, click.data(), 1, 480, 48000);
  CHECK(wp_seq_schedule(&w, 1.0, &e, 1) == WP_OK);
  CHECK(wp_seq_start(&w, 1.0) == WP_ERR_DEVICE_UNAVAILABLE);
  CHECK(!w.core->deviceAvailable());
  std::vector<float> out(2 * 512);
  w.core->render(out.data(), 512);
  CHECK(wp_seq_is_running(&w) == 0);
  CHECK(wp_seq_position_beats(&w) == 1.0);
  CHECK(wp_seq_start(nullptr, 1.0) == WP_ERR_INVALID_ARGUMENT);
}

// #213/AK3: the metronome starts a stopped device.
void metronomeRestartsTheDevice() {
  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (!p)
    return;
  wp_metro_set_volume(p, 0.0f);
  CHECK(ma_device_stop(&p->device) == MA_SUCCESS);
  p->core->setDeviceAvailable(false);
  wp_metro_start(p);
  CHECK(ma_device_is_started(&p->device));
  CHECK(p->core->deviceAvailable());
  CHECK(wp_metro_is_running(p) == 1);
  wp_metro_start(nullptr);
  wp_destroy(p);
}

// #213/AK4: a stopped device and an interruption stop the sequencer, also while no block is
// rendered; it does not go on by itself once the device runs again.
void deviceStopStopsTheSequencer() {
  for (const bool interruption : {false, true}) {
    wp_player *p = plannedPlayer();
    if (!p)
      return;
    CHECK(wp_seq_start(p, 1.0) == WP_OK);
    CHECK(eventually([p] { return wp_seq_position_beats(p) > 1.1; }));
    if (interruption) {
      notify(p, ma_device_notification_type_interruption_began);
      CHECK(eventually([p] { return wp_seq_is_running(p) == 0; }));
    } else {
      CHECK(ma_device_stop(&p->device) == MA_SUCCESS); // miniaudio sends the notification
      CHECK(eventually([p] { return wp_seq_is_running(p) == 0; }));
    }
    notify(p, ma_device_notification_type_interruption_ended);
    wp_metro_set_volume(p, 0.0f);
    wp_metro_start(p); // the device runs again
    std::this_thread::sleep_for(std::chrono::milliseconds(50));
    const double beat = wp_seq_position_beats(p);
    std::this_thread::sleep_for(std::chrono::milliseconds(100));
    CHECK(wp_seq_is_running(p) == 0);
    CHECK(wp_seq_position_beats(p) == beat);
    wp_destroy(p);
  }
}

// #213/AK5: a new output (e.g. headphones) does not stop the sequencer.
void rerouteKeepsTheSequencer() {
  wp_player *p = plannedPlayer();
  if (!p)
    return;
  CHECK(wp_seq_start(p, 1.0) == WP_OK);
  CHECK(eventually([p] { return wp_seq_position_beats(p) > 1.1; }));
  notify(p, ma_device_notification_type_rerouted);
  const double beat = wp_seq_position_beats(p);
  CHECK(eventually([p, beat] { return wp_seq_position_beats(p) > beat + 0.5; }));
  CHECK(wp_seq_is_running(p) == 1);
  wp_destroy(p);
}

// #61: a running device marks the player available on play (the state may have been lost).
void playMarksRunningDeviceAvailable() {
  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (!p)
    return;
  CHECK(ma_device_is_started(&p->device));
  p->core->setDeviceAvailable(false);
  wp_play(p);
  CHECK(p->core->deviceAvailable());
  wp_destroy(p);
}

// #61: meter, subdivision and volume of the metronome reach the core through the C API.
void metronomeSettersReachTheCore() {
  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (!p)
    return;
  wp_metro_set_meter(p, 3);
  wp_metro_set_subdivision(p, 4);
  wp_metro_set_volume(p, 0.25f);
  CHECK(p->core->metronome().meter() == 3);
  CHECK(p->core->metronome().subdivision() == 4);
  CHECK(p->core->metronome().volume() == 0.25f);
  wp_destroy(p);
}

} // namespace

// #99: the null device is the core's own (custom backend) and consumes audio in 10 ms periods at
// real-time pace. miniaudio's null device moved in one-second bursts on the iOS simulator.
void nullDevicePacesInSmallSteps() {
  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (!p)
    return;
  CHECK(p->context.backend == ma_backend_custom);
  CHECK(p->device.playback.internalPeriodSizeInFrames == p->device.sampleRate / 100);
  wp_set_volume(p, 0.0f);
  CHECK(wp_load(p, kSine.c_str()) == WP_OK); // 1 s
  wp_play(p);
  CHECK(eventually([p] { return wp_position(p) > 0.0; }));
  const auto start = std::chrono::steady_clock::now();
  const double from = wp_position(p);
  double last = from;
  double largestStep = 0;
  while (std::chrono::steady_clock::now() - start < std::chrono::milliseconds(400)) {
    std::this_thread::sleep_for(std::chrono::milliseconds(20));
    const double now = wp_position(p);
    largestStep = std::max(largestStep, now - last);
    last = now;
  }
  const double elapsed =
      std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
  CHECK(largestStep < 0.2);           // no bursts (a loaded machine may delay a single sleep)
  CHECK(last - from > 0.5 * elapsed); // real-time pace, not stuck
  CHECK(last - from < elapsed + 0.1); // and not faster
  wp_destroy(p);
}

// #97/AK6: wp_create runs the core at the device's rate, never above WP_MAX_SAMPLE_RATE, so the
// player is supported and loads.
void createdPlayerRateIsSupported() {
  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (!p)
    return;
  const int rate = p->core->sampleRate();
  CHECK(rate >= WP_MIN_SAMPLE_RATE && rate <= WP_MAX_SAMPLE_RATE);
  CHECK(rate == static_cast<int>(p->device.sampleRate));
  CHECK(p->core->sampleRateSupported());
  wp_destroy(p);
}

// #108/AK1: wp_create keeps the own rate of a device up to the limit (the null device: 48 kHz) and
// runs a faster device (352.8 kHz, an interface rate) at exactly the limit (#97/AK6).
void createdPlayerKeepsOrCapsTheDeviceRate() {
  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (p) {
    CHECK(p->core->sampleRate() == static_cast<int>(kNullRate));
    CHECK(p->device.sampleRate == kNullRate);
    wp_destroy(p);
  }
  for (const ma_uint32 own : {static_cast<ma_uint32>(WP_MAX_SAMPLE_RATE), ma_uint32{352800}}) {
    nullRate = own;
    p = wp_create();
    nullRate = kNullRate;
    CHECK(p != nullptr);
    if (!p)
      continue;
    CHECK(p->core->sampleRate() == WP_MAX_SAMPLE_RATE);
    CHECK(p->device.sampleRate == static_cast<ma_uint32>(WP_MAX_SAMPLE_RATE));
    CHECK(p->core->deviceAvailable());
    wp_destroy(p);
  }
}

// #108/AK1: the null device describes itself as a playback device (f32, stereo, its own rate) and
// has no capture device.
void nullDeviceInfoOnlyForPlayback() {
  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (!p)
    return;
  ma_device_info info{};
  CHECK(ma_context_get_device_info(&p->context, ma_device_type_playback, nullptr, &info) ==
        MA_SUCCESS);
  CHECK(std::strcmp(info.name, kNullName) == 0);
  CHECK(info.nativeDataFormatCount == 1);
  CHECK(info.nativeDataFormats[0].format == ma_format_f32);
  CHECK(info.nativeDataFormats[0].channels == static_cast<ma_uint32>(wp::Player::kChannels));
  CHECK(info.nativeDataFormats[0].sampleRate == kNullRate);
  ma_device_info capture{};
  CHECK(ma_context_get_device_info(&p->context, ma_device_type_capture, nullptr, &capture) !=
        MA_SUCCESS);
  wp_destroy(p);
}

// #108/AK1: a device opened on the null backend without a channel count gets the core's stereo;
// one that asks for a count keeps it.
void nullDeviceFillsInTheChannelCount() {
  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (!p)
    return;
  for (const ma_uint32 asked : {ma_uint32{0}, ma_uint32{1}}) {
    ma_device_config cfg = ma_device_config_init(ma_device_type_playback);
    cfg.playback.format = ma_format_f32;
    cfg.playback.channels = asked;
    cfg.dataCallback = [](ma_device *, void *, const void *, ma_uint32) {};
    // NOLINTNEXTLINE(bugprone-invalid-enum-default-initialization): zeroed miniaudio struct
    ma_device dev{};
    CHECK(ma_device_init(&p->context, &cfg, &dev) == MA_SUCCESS);
    const ma_uint32 expected = asked == 0 ? static_cast<ma_uint32>(wp::Player::kChannels) : asked;
    CHECK(dev.playback.internalChannels == expected);
    CHECK(dev.playback.channels == expected);
    ma_device_uninit(&dev); // never started: the null device's start needs a wp_player
  }
  wp_destroy(p);
}

// #188: the C wrappers of the sequencer reach the core. The device of this player asks the core for
// nothing (#213: wp_seq_start needs one); the test renders itself, so every setter has a
// deterministic, audible effect.
float renderSeq(wp_player &w, int frames) {
  std::vector<float> out(2 * 512);
  float last = 0;
  while (frames > 0) {
    const int n = std::min(frames, 512);
    w.core->render(out.data(), n);
    last = out[static_cast<size_t>(n - 1) * 2];
    frames -= n;
  }
  return last;
}

void sequencerWrappersReachTheCore() {
  constexpr int kRate = 44100; // not the sequencer's default 48000 (#188/AK1)
  wp_player w;
  w.core = std::make_unique<wp::Player>(kRate);
  CHECK(initDevice(&w, kRate));
  w.device.onData = [](ma_device *, void *, const void *, ma_uint32) {};
  const std::vector<float> dc(kRate, 0.5f); // one second of mono DC
  const int id = wp_seq_sample_load_pcm(&w, dc.data(), 1, kRate, kRate);
  CHECK(id > 0);
  wp_seq_event e{};
  e.beat = 2.0;
  e.volume = 1.0f;
  e.sample = id;
  CHECK(wp_seq_schedule(&w, 1.0, &e, 1) == WP_OK);
  wp_seq_set_bpm(&w, 120.0);
  CHECK(wp_seq_start(&w, 1.0) == WP_OK);
  // Beat 2 at 120 BPM starts at frame 22050 at 44.1 kHz, not at 24000.
  CHECK(renderSeq(w, 22050) == 0.0f);
  CHECK(renderSeq(w, 1000) != 0.0f);
  wp_seq_track_mute(&w, 0, 1);
  CHECK(renderSeq(w, 1000) == 0.0f); // the fade of 5 ms is over
  wp_seq_track_mute(&w, 0, 0);
  CHECK(renderSeq(w, 1000) != 0.0f);
  wp_seq_track_volume(&w, 0, 0.0f);
  CHECK(renderSeq(w, 1000) == 0.0f);
  // #204/AK1: the envelope reaches the core and returns its code.
  CHECK(wp_seq_track_envelope(&w, 0, 0.01, 0.03, WP_SEQ_CURVE_PARABOLA) == WP_OK);
  CHECK(wp_seq_track_envelope(&w, -1, 0.01, 0.03, WP_SEQ_CURVE_PARABOLA) ==
        WP_ERR_INVALID_ARGUMENT);
  CHECK(wp_seq_track_envelope(nullptr, 0, 0.01, 0.03, WP_SEQ_CURVE_PARABOLA) ==
        WP_ERR_INVALID_ARGUMENT);
  // A ramp switched on while running starts at the next whole beat (beat 3 at frame 44100).
  wp_seq_set_ramp(&w, 1, 100.0, 120.0, 5.0, 1);
  renderSeq(w, 44100 - 22050 - 4000 + 10);
  CHECK(wp_seq_bpm(&w) == 100.0);
  CHECK(wp_seq_is_running(&w) == 1);
  wp_seq_stop(&w);
  renderSeq(w, 1);
  CHECK(wp_seq_is_running(&w) == 0);
  ma_device_uninit(&w.device);
  ma_context_uninit(&w.context);
}

int main() {
  nullBackendOnlyForNull(); // ends with WP_AUDIO_BACKEND=null for the tests below
  std::printf("WP_AUDIO_BACKEND=null\n");
  const std::vector<std::pair<std::string, std::function<void()>>> tests = {
      {"deviceEventsPause", deviceEventsPause},
      {"startedDeviceIsAvailable", startedDeviceIsAvailable},
      {"playAndLoadRestartTheDevice", playAndLoadRestartTheDevice},
      {"#213/AK1 sequencerRestartsTheDevice", sequencerRestartsTheDevice},
      {"#213/AK2 sequencerReportsAMissingDevice", sequencerReportsAMissingDevice},
      {"#213/AK3 metronomeRestartsTheDevice", metronomeRestartsTheDevice},
      {"#213/AK4 deviceStopStopsTheSequencer", deviceStopStopsTheSequencer},
      {"#213/AK5 rerouteKeepsTheSequencer", rerouteKeepsTheSequencer},
      {"playMarksRunningDeviceAvailable", playMarksRunningDeviceAvailable},
      {"metronomeSettersReachTheCore", metronomeSettersReachTheCore},
      {"nullDevicePacesInSmallSteps", nullDevicePacesInSmallSteps},
      {"createdPlayerRateIsSupported", createdPlayerRateIsSupported},
      {"createdPlayerKeepsOrCapsTheDeviceRate", createdPlayerKeepsOrCapsTheDeviceRate},
      {"nullDeviceInfoOnlyForPlayback", nullDeviceInfoOnlyForPlayback},
      {"nullDeviceFillsInTheChannelCount", nullDeviceFillsInTheChannelCount},
      {"#188 sequencerWrappersReachTheCore", sequencerWrappersReachTheCore},
  };
  for (auto &[name, fn] : tests) {
    const int before = failures;
    fn();
    std::printf("%s %s\n", failures == before ? "ok  " : "FAIL", name.c_str());
  }
  std::printf("%d checks, %d failures\n", checks, failures);
  return failures == 0 ? 0 : 1;
}
