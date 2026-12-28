// Tests of the C API (wp_core.h, src/player.cpp) through the shared library, as the Dart FFI
// binding uses it (#8: the C API had no test of its own). Every call is checked with a null
// handle, and the calls are checked to reach the player core: load, seek, rate, loop, waveform,
// metronome. wp_create opens the real audio device; without a device (e.g. a headless runner) the
// load reports WP_ERR_DEVICE_UNAVAILABLE and the checks that need a loaded title are skipped with
// the reason in the output; WP_AUDIO_DEVICE_REQUIRED=1 makes that a failure (#125).
// With --null-backend (#13, second ctest case) the tests run on the core's null device
// (WP_AUDIO_BACKEND=null), which every machine has: then the load must succeed and nothing is
// skipped. Volumes are 0, so nothing is audible. Test audio:
// packages/audio-core/tests/audio/sine440.flac (440 Hz, 1 s).
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <functional>
#include <random>
#include <string>
#include <system_error>
#include <thread>
#include <utility>
#include <vector>

#include "test_required.hpp"
#include "timing_pair.hpp"
#include "wp_core.h"

namespace fs = std::filesystem;

namespace {

int failures = 0;
int checks = 0;
bool nullBackend = false; // --null-backend: a device is guaranteed

#define CHECK(cond)                                                                                \
  do {                                                                                             \
    ++checks;                                                                                      \
    if (!(cond)) {                                                                                 \
      ++failures;                                                                                  \
      std::printf("  FAILED %s:%d: %s\n", __FILE__, __LINE__, #cond);                              \
    }                                                                                              \
  } while (0)

#define CHECK_NEAR(a, b, tol) CHECK(std::fabs((a) - (b)) <= (tol))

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

void nullHandleIsSafe() { // every call accepts a null player without crashing
  CHECK(wp_load(nullptr, kSine.c_str()) == WP_ERR_INVALID_ARGUMENT);
  CHECK(wp_load_async(nullptr, kSine.c_str()) == WP_ERR_INVALID_ARGUMENT);
  CHECK(wp_load_wait(nullptr) == WP_ERR_INVALID_ARGUMENT);
  CHECK(wp_load_state(nullptr) == WP_ERR_INVALID_ARGUMENT);
  CHECK(wp_load_progress(nullptr) == 0.0);
  CHECK(wp_is_playing(nullptr) == 0);
  CHECK(wp_position(nullptr) == 0.0);
  CHECK(wp_duration(nullptr) == 0.0);
  CHECK(wp_loop_passes(nullptr) == 0);
  float mins[4], maxs[4];
  CHECK(wp_waveform(nullptr, 0, 1, 4, mins, maxs) == WP_ERR_INVALID_ARGUMENT);
  CHECK(wp_metro_is_running(nullptr) == 0);
  CHECK(wp_metro_bpm(nullptr) == 0);
  CHECK(wp_file_duration(nullptr) == WP_ERR_INVALID_ARGUMENT);
  // Calls without a result only must not crash.
  wp_play(nullptr);
  wp_pause(nullptr);
  wp_seek(nullptr, 1.0);
  wp_set_rate(nullptr, 1.0);
  wp_set_loop(nullptr, 0.0, 2.0);
  wp_set_volume(nullptr, 0.0f);
  wp_metro_start(nullptr);
  wp_metro_stop(nullptr);
  wp_metro_set_bpm(nullptr, 120);
  wp_metro_set_meter(nullptr, 3);
  wp_metro_set_subdivision(nullptr, 2);
  wp_metro_set_volume(nullptr, 0.0f);
  wp_metro_set_ramp(nullptr, 1, 100, 120, 5, 4);
  wp_metro_set_ramp_timed(nullptr, 1, 100, 120, 60);
  // #203: no player, no time; NULL pointers are skipped.
  double beat = 0.0;
  double time = 0.0;
  wp_seq_timing(nullptr, &beat, &time);
  CHECK(beat == 1.0);
  CHECK(std::isnan(time));
  wp_seq_timing(nullptr, nullptr, nullptr);
  wp_destroy(nullptr);
}

void errorMessagesAndFileDuration() {
  // Every error code has its own English text; 0 is no error.
  const std::string notFound = wp_error_message(WP_ERR_FILE_NOT_FOUND);
  const std::string unsupported = wp_error_message(WP_ERR_UNSUPPORTED_FORMAT);
  CHECK(!notFound.empty() && !unsupported.empty() && notFound != unsupported);
  // sine440.flac is exactly 1 s long (make_test_audio.sh).
  CHECK_NEAR(wp_file_duration(kSine.c_str()), 1.0, 1e-6);
  CHECK(wp_file_duration((kAudio / "missing.flac").string().c_str()) == WP_ERR_FILE_NOT_FOUND);
  CHECK(wp_file_duration("") == WP_ERR_INVALID_ARGUMENT);
}

// #60/AK4: a path with umlauts and spaces, in UTF-8 as Dart passes it. On Windows the core opens it
// as UTF-16 (wp_decoder_init_file); a narrow path there is the ANSI code page and would not open.
void unicodePath() {
  const fs::path top =
      fs::temp_directory_path() /
      ("wp_capi_tests_60_" + std::to_string(std::random_device{}()) + "_" +
       std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()));
  const fs::path dir = top / fs::u8path(u8"\u00dcbungen Caf\u00e9");
  std::error_code ec;
  fs::create_directories(dir, ec);
  const fs::path file = dir / fs::u8path(u8"\u00c4rger \u00f6\u00fc \u00df.flac");
  fs::copy_file(kSine, file, fs::copy_options::overwrite_existing, ec);
  CHECK(!ec);
  const std::string utf8 = file.u8string();
  CHECK_NEAR(wp_file_duration(utf8.c_str()), 1.0, 1e-6);
  CHECK(wp_file_duration((dir.u8string() + "/missing \u00e4.flac").c_str()) ==
        WP_ERR_FILE_NOT_FOUND);
  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (p) {
    wp_set_volume(p, 0.0f);
    const int r = wp_load(p, utf8.c_str());
    CHECK(r == WP_OK || (!nullBackend && r == WP_ERR_DEVICE_UNAVAILABLE));
    if (r == WP_OK)
      CHECK_NEAR(wp_duration(p), 1.0, 1e-3);
    wp_destroy(p);
  }
  fs::remove_all(top, ec);
}

void mp3ExportWithoutEncoder() {
  // #141: the MP3 export of wp_core without LAME (the encoding is tested in mp3_export_tests)
  CHECK(wp_mp3_available("/nonexistent/libmp3lame.dylib") == 0);
  CHECK(wp_mp3_export("/nonexistent/libmp3lame.dylib", kSine.c_str(), "/nonexistent/out.mp3", 192,
                      nullptr, nullptr) == WP_ERR_ENCODER_UNAVAILABLE);
  CHECK(std::string(wp_error_message(WP_ERR_ENCODER_UNAVAILABLE)) == "MP3 encoder not available");
  CHECK(std::string(wp_error_message(WP_ERR_FILE_UNWRITABLE)) == "File cannot be written");
}

// #105/AK2 (regression for found bug 39, fuzz regression capi/path_ending_in_dot): a path that ends
// in '.' (the folder ".", a file "song.") made miniaudio read past the end of the path
// (stack-buffer-overflow found by fuzz_capi). Such a file decodes like any other, a folder is a
// documented error.
void pathEndingInDot() {
  // A folder of its own per run (#132): capi_tests and capi_null_backend_tests run in parallel, and
  // a shared fixed folder was removed by the run that finished first.
  const fs::path dir =
      fs::temp_directory_path() /
      ("wp_capi_tests_105_" + std::to_string(std::random_device{}()) + "_" +
       std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()));
  std::error_code ec;
  fs::create_directories(dir, ec);
  const fs::path dotted = dir / "sine440.";
  fs::copy_file(kSine, dotted, fs::copy_options::overwrite_existing, ec);
  CHECK(!ec);
  CHECK_NEAR(wp_file_duration(dotted.string().c_str()), 1.0, 1e-6);
  for (const std::string &folder : {std::string("."), (dir / ".").string()}) {
    const double d = wp_file_duration(folder.c_str());
    CHECK(d == WP_ERR_UNSUPPORTED_FORMAT || d == WP_ERR_FILE_UNREADABLE);
  }
  CHECK(wp_file_duration((dir / "missing.").string().c_str()) == WP_ERR_FILE_NOT_FOUND);

  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (!p)
    return;
  wp_set_volume(p, 0.0f);
  const int r = wp_load(p, dotted.string().c_str());
  CHECK(r == WP_OK || (!nullBackend && r == WP_ERR_DEVICE_UNAVAILABLE));
  if (wptest::needs(wptest::kAudioDeviceRequired, r != WP_ERR_DEVICE_UNAVAILABLE,
                    "no audio device, folder load check skipped", failures) &&
      r == WP_OK) {
    CHECK_NEAR(wp_duration(p), 1.0, 1e-3);
    const int folder = wp_load(p, ".");
    CHECK(folder == WP_ERR_UNSUPPORTED_FORMAT || folder == WP_ERR_FILE_UNREADABLE);
  }
  wp_destroy(p);
  fs::remove_all(dir, ec);
}

void loadAndTransport() {
  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (!p)
    return;
  wp_set_volume(p, 0.0f);
  CHECK(wp_load(p, nullptr) == WP_ERR_INVALID_ARGUMENT);
  CHECK(wp_load_state(p) == WP_LOAD_IDLE); // a missing path does not start a load
  // No title yet: no waveform.
  float mins[10], maxs[10];
  CHECK(wp_waveform(p, 0.0, 1.0, 10, mins, maxs) == WP_ERR_INVALID_ARGUMENT);

  const int r = wp_load(p, kSine.c_str());
  CHECK(r == WP_OK || (!nullBackend && r == WP_ERR_DEVICE_UNAVAILABLE));
  if (!wptest::needs(wptest::kAudioDeviceRequired, r != WP_ERR_DEVICE_UNAVAILABLE,
                     "no audio device, load checks skipped", failures)) {
    wp_destroy(p);
    return;
  }
  CHECK(wp_load_state(p) == WP_LOAD_READY);
  CHECK(wp_load_progress(p) == 1.0);
  CHECK_NEAR(wp_duration(p), 1.0, 1e-3); // 1 s, resampled to the device rate
  CHECK(wp_is_playing(p) == 0);

  // A missing file is reported by the async load as well.
  CHECK(wp_load(p, (kAudio / "missing.flac").string().c_str()) == WP_ERR_FILE_NOT_FOUND);
  CHECK(wp_load(p, kSine.c_str()) == WP_OK);

  wp_seek(p, 0.5);
  CHECK(eventually([&] { return std::fabs(wp_position(p) - 0.5) < 1e-3; }));
  wp_set_rate(p, 5.0); // clamped to 2.0; position stays
  CHECK_NEAR(wp_position(p), 0.5, 1e-3);

  // 10 sections of a sine with amplitude ~1 (FLAC full scale): every section reaches the peaks.
  CHECK(wp_waveform(p, 0.0, 1.0, 10, mins, maxs) == WP_OK);
  bool peaks = true;
  for (int i = 0; i < 10; ++i)
    peaks = peaks && maxs[i] > 0.4f && mins[i] < -0.4f;
  CHECK(peaks);
  CHECK(wp_waveform(p, 0.5, 0.5, 10, mins, maxs) == WP_ERR_INVALID_ARGUMENT); // start >= end

  wp_set_loop(p, 0.0, 0.5); // shorter than 1 s: ignored, counter stays
  const long long passes = wp_loop_passes(p);
  wp_play(p);
  CHECK(eventually([&] { return wp_is_playing(p) == 1; }));
  // The device consumes audio: the position moves on from 0.5 s (also on the null device).
  CHECK(eventually([&] { return wp_position(p) > 0.55; }));
  wp_pause(p);
  CHECK(eventually([&] { return wp_is_playing(p) == 0; }));
  CHECK(wp_loop_passes(p) == passes);
  wp_destroy(p);
}

void metronomeThroughCApi() {
  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (!p)
    return;
  wp_metro_set_volume(p, 0.0f);
  wp_metro_set_bpm(p, 500); // range 20–300
  CHECK(wp_metro_bpm(p) == 300);
  wp_metro_set_bpm(p, 5);
  CHECK(wp_metro_bpm(p) == 20);
  wp_metro_set_bpm(p, 120);
  CHECK(wp_metro_bpm(p) == 120);
  wp_metro_set_meter(p, 3);
  wp_metro_set_subdivision(p, 2);
  CHECK(wp_metro_is_running(p) == 0);
  wp_metro_start(p);
  CHECK(wp_metro_is_running(p) == 1);
  wp_metro_stop(p);
  CHECK(wp_metro_is_running(p) == 0);
  // Switching a ramp on while stopped sets its start tempo (bars: 100 BPM, time: 90 BPM).
  wp_metro_set_ramp(p, 1, 100, 140, 5, 4);
  CHECK(wp_metro_bpm(p) == 100);
  wp_metro_set_ramp(p, 0, 100, 140, 5, 4); // off: the tempo stays
  CHECK(wp_metro_bpm(p) == 100);
  wp_metro_set_ramp_timed(p, 1, 90, 140, 60);
  CHECK(wp_metro_bpm(p) == 90);
  wp_destroy(p);
}

// #188: the sequencer through the shared library with the device's render thread: a sample loaded
// by path, a plan in a loop, the position moves while the device plays (only where there is one).
void sequencerThroughCApi() {
  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (!p)
    return;
  const int id = wp_seq_sample_load(p, kSine.c_str());
  CHECK(id > 0);
  CHECK(wp_seq_sample_load(p, (kSine + ".missing").c_str()) == WP_ERR_FILE_NOT_FOUND);
  wp_seq_track_volume(p, 0, 0.0f); // silent in the test
  wp_seq_event e{};
  e.beat = 1.0;
  e.volume = 1.0f;
  e.sample = id;
  CHECK(wp_seq_schedule(p, 1.0, &e, 1) == WP_OK);
  wp_seq_set_bpm(p, 300);
  wp_seq_set_loop(p, 1.0, 2.0);
  const bool device = wp_load(p, kSine.c_str()) != WP_ERR_DEVICE_UNAVAILABLE;
  CHECK(wp_seq_start(p, 1.0) == (device ? WP_OK : WP_ERR_DEVICE_UNAVAILABLE)); // #213/AK2
  if (device) {
    long long passes = 0;
    for (int i = 0; i < 300 && passes < 2; ++i) {
      std::this_thread::sleep_for(std::chrono::milliseconds(10));
      passes = wp_seq_loop_passes(p);
    }
    CHECK(passes >= 2); // 0.2 s per pass at 300 BPM
    CHECK(wp_seq_is_running(p) == 1);
    CHECK(wp_seq_bpm(p) == 300.0);
  }
  wp_seq_stop(p);
  CHECK(wp_seq_clear_from(p, 1.0) == WP_OK);
  CHECK(wp_seq_sample_free(p, id) == WP_OK);
  wp_destroy(p);
}

// #203/AK3: beat and time of wp_seq_timing belong together: between two readings the beats
// advance by the seconds times BPM / 60, within a block of the device; the time is the clock of
// the core (steady_clock), near now.
// #203: the pair as the audio callback writes it: whole or not at all, a reader waits for the end
// of a write; the frame after a block is due a block later.
void timingPairWholeOrNothing() {
  CHECK(wp::dueAfter(100.0, 512, 1024.0) == 100.5);
  wp::TimingPair pair;
  double b = 0.0;
  double t = 0.0;
  CHECK(pair.version() == 0);
  CHECK(pair.tryRead(b, t));
  CHECK(b == 1.0 && std::isnan(t));
  pair.write(2.5, 10.0);
  CHECK(pair.version() == 2);
  pair.read(b, t);
  CHECK(b == 2.5 && t == 10.0);
  pair.begin();
  CHECK(pair.version() == 3);
  b = 0.0;
  CHECK(!pair.tryRead(b, t)); // during a write
  CHECK(b == 0.0);
  std::thread reader([&] { pair.read(b, t); });
  pair.end();
  reader.join();
  CHECK(pair.version() == 4);
  CHECK(b == 2.5 && t == 10.0);
}

void seqTimingIsAPair() {
  wp_player *p = wp_create();
  CHECK(p != nullptr);
  if (!p)
    return;
  double beat = 0.0;
  double time = 0.0;
  wp_seq_timing(p, &beat, &time);
  CHECK(beat == 1.0); // before the first block
  const int id = wp_seq_sample_load(p, kSine.c_str());
  wp_seq_track_volume(p, 0, 0.0f); // silent in the test
  std::vector<wp_seq_event> events(200);
  for (size_t i = 0; i < events.size(); ++i) {
    events[i].beat = 1.0 + static_cast<double>(i);
    events[i].length = 0.5;
    events[i].volume = 1.0f;
    events[i].sample = id;
  }
  CHECK(wp_seq_schedule(p, 1.0, events.data(), static_cast<int>(events.size())) == WP_OK);
  wp_seq_set_bpm(p, 300);
  const bool device = wp_load(p, kSine.c_str()) != WP_ERR_DEVICE_UNAVAILABLE;
  CHECK(wp_seq_start(p, 1.0) == (device ? WP_OK : WP_ERR_DEVICE_UNAVAILABLE)); // #213/AK2
  if (device) {
    std::this_thread::sleep_for(std::chrono::milliseconds(100));
    double b1 = 0.0;
    double t1 = 0.0;
    wp_seq_timing(p, &b1, &t1);
    const double now =
        std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count();
    CHECK(std::fabs(t1 - now) < 0.1); // due within the next blocks
    std::this_thread::sleep_for(std::chrono::milliseconds(300));
    double b2 = 0.0;
    double t2 = 0.0;
    wp_seq_timing(p, &b2, &t2);
    CHECK(b2 > b1);
    CHECK(t2 > t1);
    // 300 BPM: 5 beats a second; a block of the device is at most about 0.06 beats.
    CHECK(std::fabs((b2 - b1) - (t2 - t1) * 5.0) < 0.06);
  }
  wp_seq_stop(p);
  wp_destroy(p);
}

// Recording itself needs real system audio and the user's permission (#51); only the states
// before a recording and the argument check are tested. Windows and Linux have recorder_desktop.cpp
// (#162, tested with its artificial input in recorder_desktop_tests), iOS the stub.
void recorderStartsIdle() {
#if defined(__APPLE__)
  CHECK(wp_rec_start(nullptr) == WP_REC_ERR_INVALID_PATH);
  CHECK(std::strcmp(wp_rec_error(), "No file path") == 0);
  // #140/AK11: an armed recording checks its settings before it opens a device.
  CHECK(wp_rec_start_armed(nullptr, WP_REC_SOURCE_MIC, -50.0, 5.0) == WP_REC_ERR_INVALID_PATH);
  CHECK(wp_rec_start_armed("x.flac", WP_REC_SOURCE_MIC, 1.0, 5.0) == WP_REC_ERR_INVALID_ARGUMENT);
  CHECK(wp_rec_start_armed("x.flac", WP_REC_SOURCE_MIC, -50.0, 0.0) == WP_REC_ERR_INVALID_ARGUMENT);
  CHECK(std::strcmp(wp_rec_error(), "Threshold or pause out of range") == 0);
  CHECK(wp_rec_start_armed("x.flac", 7, -50.0, 5.0) == WP_REC_ERR_UNSUPPORTED);
  // #147: the tail of the practice recording is checked as well.
  CHECK(wp_rec_start_armed_tail(nullptr, WP_REC_SOURCE_MIC, -30.0, 5.0, 1.0) ==
        WP_REC_ERR_INVALID_PATH);
  CHECK(wp_rec_start_armed_tail("x.flac", WP_REC_SOURCE_MIC, -30.0, 5.0, 10.5) ==
        WP_REC_ERR_INVALID_ARGUMENT);
  CHECK(wp_rec_start_armed_tail("x.flac", WP_REC_SOURCE_MIC, -30.0, 5.0, -1.0) ==
        WP_REC_ERR_INVALID_ARGUMENT);
  CHECK(wp_rec_start_armed_tail("x.flac", WP_REC_SOURCE_MIC, 3.0, 5.0, 1.0) ==
        WP_REC_ERR_INVALID_ARGUMENT);
  CHECK(wp_rec_start_armed_tail("x.flac", 7, -30.0, 5.0, 1.0) == WP_REC_ERR_UNSUPPORTED);
#else
  // #162: Windows and Linux record the microphone when there is an input device, never the
  // system audio.
  CHECK(wp_rec_available() == wp_rec_source_available(WP_REC_SOURCE_MIC));
  CHECK(wp_rec_source_available(WP_REC_SOURCE_SYSTEM) == 0);
  CHECK(wp_rec_start("x.wav") == WP_REC_ERR_UNSUPPORTED);
#endif
  CHECK(wp_rec_is_recording() == 0);
  CHECK(wp_rec_seconds() == 0.0);
  CHECK(wp_rec_level() == 0.0f);
  CHECK(wp_rec_only_silence() == 1);
  CHECK(wp_rec_os_status() == 0);
  CHECK(wp_rec_gate_state() == WP_REC_GATE_OFF);
  CHECK(wp_rec_kept_seconds() == 0.0);
  CHECK(std::isnan(wp_rec_start_time())); // #203: no recording, no start
  wp_rec_stop();                          // stopping without a recording is harmless
  CHECK(wp_rec_is_recording() == 0);
}

// #125/AK2, AK3: unset or empty skips with the reason, 1 makes a missing resource a failure, any
// other value fails with the variable's name and the allowed value. Messages go to a temp file.
void requiredVariable() {
  using wptest::Requirement;
  CHECK(wptest::requirement(nullptr) == Requirement::Optional);
  CHECK(wptest::requirement("") == Requirement::Optional);
  CHECK(wptest::requirement("1") == Requirement::Required);
  for (const char *bad : {"0", "yes", "true", " 1", "1 "})
    CHECK(wptest::requirement(bad) == Requirement::Invalid);

  const char *var = "WP_SELFTEST_REQUIRED";
  std::FILE *out = std::tmpfile();
  CHECK(out != nullptr);
  if (!out)
    return;
  const auto written = [out] {
    std::string text(512, '\0');
    CHECK(std::fseek(out, 0, SEEK_SET) == 0);
    text.resize(std::fread(text.data(), 1, text.size(), out));
    CHECK(std::fseek(out, 0, SEEK_SET) == 0);
    return text;
  };
  int f = 0;
  unsetenv(var); // NOLINT(concurrency-mt-unsafe): single-threaded here
  CHECK(wptest::needs(var, true, "selftest resource missing", f, out) && f == 0);
  CHECK(!wptest::needs(var, false, "selftest resource missing", f, out) && f == 0);
  CHECK(written().find("skipped: selftest resource missing") != std::string::npos);

  setenv(var, "1", 1); // NOLINT(concurrency-mt-unsafe): single-threaded here
  CHECK(wptest::needs(var, true, "selftest resource missing", f, out) && f == 0);
  CHECK(!wptest::needs(var, false, "selftest resource missing", f, out) && f == 1);
  CHECK(written().find("FAILED selftest resource missing, but WP_SELFTEST_REQUIRED=1") !=
        std::string::npos);

  setenv(var, "yes", 1); // NOLINT(concurrency-mt-unsafe): single-threaded here
  CHECK(!wptest::needs(var, true, "selftest resource missing", f, out) && f == 2);
  CHECK(written().find("FAILED WP_SELFTEST_REQUIRED=yes is not allowed: use 1") !=
        std::string::npos);
  unsetenv(var); // NOLINT(concurrency-mt-unsafe): single-threaded here
  std::fclose(out);
}

} // namespace

int main(int argc, char **argv) {
  if (argc > 1 && std::strcmp(argv[1], "--null-backend") == 0) {
    nullBackend = true;
    setenv("WP_AUDIO_BACKEND", "null", 1); // NOLINT(concurrency-mt-unsafe): before any thread
    std::printf("WP_AUDIO_BACKEND=null\n");
  }
  const std::vector<std::pair<std::string, std::function<void()>>> tests = {
      {"nullHandleIsSafe", nullHandleIsSafe},
      {"errorMessagesAndFileDuration", errorMessagesAndFileDuration},
      {"unicodePath", unicodePath},
      {"mp3ExportWithoutEncoder", mp3ExportWithoutEncoder},
      {"pathEndingInDot", pathEndingInDot},
      {"loadAndTransport", loadAndTransport},
      {"metronomeThroughCApi", metronomeThroughCApi},
      {"#188 sequencerThroughCApi", sequencerThroughCApi},
      {"#203/AK3 timingPairWholeOrNothing", timingPairWholeOrNothing},
      {"#203/AK3 seqTimingIsAPair", seqTimingIsAPair},
      {"recorderStartsIdle", recorderStartsIdle},
      {"requiredVariable", requiredVariable},
  };
  for (auto &[name, fn] : tests) {
    const int before = failures;
    fn();
    std::printf("%s %s\n", failures == before ? "ok  " : "FAIL", name.c_str());
  }
  std::printf("%d checks, %d failures\n", checks, failures);
  return failures == 0 ? 0 : 1;
}
