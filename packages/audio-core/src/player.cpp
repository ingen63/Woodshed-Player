// C-API: Audiogerät über miniaudio, alles andere im Player-Kern (player_core: Engine, Metronom,
// Laden). Das Gerät läuft ab wp_create mit seiner eigenen Samplerate; Titel werden beim Laden auf
// diese Rate gewandelt. Der Audio-Callback sperrt nicht und reserviert nichts; Befehle erreichen
// ihn über eine Lock-free-Queue (#14).
#include <atomic>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <limits>
#include <memory>
#include <mutex>
#include <new>
#include <thread>

#include "audio_session.hpp"
#include "clock.hpp"
#include "device_block.hpp"
#include "miniaudio_impl.hpp"
#include "player_core.hpp"
#include "timing_pair.hpp"
#include "wp_core.h"

struct wp_player {
  std::unique_ptr<wp::Player> core;
  std::mutex deviceMutex; // nur Steuer-Threads
  ma_context context{};
  ma_device
      device{}; // NOLINT(bugprone-invalid-enum-default-initialization): zeroed miniaudio struct
  bool contextReady = false;
  bool deviceReady = false;
  // #99: clock of the null device (pacedWrite), only touched by the device's worker thread
  std::chrono::steady_clock::time_point nullStart{};
  ma_uint64 nullFrames = 0;
  // #203: beat and clock time of the frame after the last rendered block (wp_seq_timing), written
  // by the audio callback.
  wp::TimingPair timing;
};

namespace {

void dataCallback(ma_device *device, void *output, const void *, ma_uint32 frameCount) {
  auto *p = static_cast<wp_player *>(device->pUserData);
  // #203: render and the pair (beat, time) of wp_seq_timing (device_block.hpp, realtime_tests)
  wp::renderDeviceBlock(*p->core, p->timing, static_cast<float *>(output), frameCount,
                        device->sampleRate);
}

void notificationCallback(const ma_device_notification *n) {
  auto *p = static_cast<wp_player *>(n->pDevice->pUserData);
  if (!p || !p->core)
    return;
  switch (n->type) {
  case ma_device_notification_type_started:
    p->core->onDeviceEvent(wp::DeviceEvent::Started);
    break;
  case ma_device_notification_type_stopped:
    p->core->onDeviceEvent(wp::DeviceEvent::Stopped);
    break;
  case ma_device_notification_type_rerouted:
    p->core->onDeviceEvent(wp::DeviceEvent::Rerouted);
    break;
  case ma_device_notification_type_interruption_began:
    p->core->onDeviceEvent(wp::DeviceEvent::InterruptionBegan);
    break;
  case ma_device_notification_type_interruption_ended:
    p->core->onDeviceEvent(wp::DeviceEvent::InterruptionEnded);
    break;
  default:
    break;
  }
}

// #13: WP_AUDIO_BACKEND=null selects the null device below (silent, consumes audio at real-time
// pace) for test runners without an audio device, e.g. the UI tests and the app smoke test on
// GitHub's macOS runners and the iOS simulator. Unset, the platform's real device is used.
bool nullBackendRequested() {
  // NOLINTNEXTLINE(concurrency-mt-unsafe): read on a control thread, nobody sets it at run time
  const char *v = std::getenv("WP_AUDIO_BACKEND");
  return v != nullptr && std::strcmp(v, "null") == 0;
}

// #99: the null device, a custom miniaudio backend paced by std::chrono::steady_clock. miniaudio's
// own null device measures time with a clock that advanced in whole seconds on the iOS simulator:
// it consumed audio in one-second bursts, and playback only began a second after play. This one
// consumes one period (10 ms) after the other at real-time pace, on every platform alike.
constexpr ma_uint32 kNullRate = 48000;
// Own rate of the null device: kNullRate, other values only from device_tests (#108), which
// includes this file and sets it before wp_create to stand in for a device above the core's limit.
// NOLINTNEXTLINE(cppcoreguidelines-avoid-non-const-global-variables): test seam, see above
ma_uint32 nullRate = kNullRate;
constexpr const char *kNullName = "Null Playback Device";

ma_result nullEnumerate(ma_context *context, ma_enum_devices_callback_proc callback,
                        void *userData) {
  ma_device_info info{};
  std::snprintf(info.name, sizeof info.name, "%s", kNullName);
  info.isDefault = MA_TRUE;
  callback(context, ma_device_type_playback, &info, userData);
  return MA_SUCCESS;
}

ma_result nullDeviceInfo(ma_context *, ma_device_type type, const ma_device_id *,
                         ma_device_info *info) {
  if (type != ma_device_type_playback)
    return MA_NO_DEVICE;
  *info = ma_device_info{};
  std::snprintf(info->name, sizeof info->name, "%s", kNullName);
  info->isDefault = MA_TRUE;
  info->nativeDataFormatCount = 1;
  info->nativeDataFormats[0].format = ma_format_f32;
  info->nativeDataFormats[0].channels = wp::Player::kChannels;
  info->nativeDataFormats[0].sampleRate = nullRate;
  return MA_SUCCESS;
}

ma_result nullDeviceInit(ma_device *, const ma_device_config *config,
                         ma_device_descriptor *playback, ma_device_descriptor *) {
  if (config->deviceType != ma_device_type_playback)
    return MA_DEVICE_TYPE_NOT_SUPPORTED;
  playback->format = ma_format_f32;
  if (playback->channels == 0)
    playback->channels = wp::Player::kChannels;
  if (playback->sampleRate == 0)
    playback->sampleRate = nullRate;
  playback->periodSizeInFrames = playback->sampleRate / 100;
  playback->periodCount = 2;
  return MA_SUCCESS;
}

ma_result nullDeviceStart(ma_device *device) {
  auto *p = static_cast<wp_player *>(device->pUserData);
  p->nullStart = std::chrono::steady_clock::now();
  p->nullFrames = 0;
  return MA_SUCCESS;
}

ma_result nullNothing(ma_device *) { return MA_SUCCESS; }
ma_result nullContextUninit(ma_context *) { return MA_SUCCESS; }

// Takes the rendered period and returns when it would have finished playing.
ma_result nullDeviceWrite(ma_device *device, const void *, ma_uint32 frameCount,
                          ma_uint32 *framesWritten) {
  auto *p = static_cast<wp_player *>(device->pUserData);
  p->nullFrames += frameCount;
  const std::chrono::duration<double> played(static_cast<double>(p->nullFrames) /
                                             device->playback.internalSampleRate);
  std::this_thread::sleep_until(
      p->nullStart + std::chrono::duration_cast<std::chrono::steady_clock::duration>(played));
  if (framesWritten)
    *framesWritten = frameCount;
  return MA_SUCCESS;
}

ma_result nullContextInit(ma_context *, const ma_context_config *,
                          ma_backend_callbacks *callbacks) {
  callbacks->onContextUninit = nullContextUninit;
  callbacks->onContextEnumerateDevices = nullEnumerate;
  callbacks->onContextGetDeviceInfo = nullDeviceInfo;
  callbacks->onDeviceInit = nullDeviceInit;
  callbacks->onDeviceUninit = nullNothing;
  callbacks->onDeviceStart = nullDeviceStart;
  callbacks->onDeviceStop = nullNothing;
  callbacks->onDeviceWrite = nullDeviceWrite;
  return MA_SUCCESS;
}

// Kontext und Gerät anlegen, falls noch nicht geschehen. sampleRate 0 = Samplerate des Geräts.
bool initDevice(wp_player *p, ma_uint32 sampleRate) {
  if (!p->contextReady) {
    ma_context_config cc = ma_context_config_init();
    // iPhone/iPad: Wiedergabe auch bei eingeschaltetem Stummschalter.
    cc.coreaudio.sessionCategory = ma_ios_session_category_playback;
    cc.custom.onContextInit = nullContextInit; // used only with ma_backend_custom
    const ma_backend nullBackend[] = {ma_backend_custom};
    const bool useNull = nullBackendRequested();
    if (ma_context_init(useNull ? nullBackend : nullptr, useNull ? 1 : 0, &cc, &p->context) !=
        MA_SUCCESS)
      return false;
    p->contextReady = true;
  }
  if (!p->deviceReady) {
    ma_device_config cfg = ma_device_config_init(ma_device_type_playback);
    cfg.playback.format = ma_format_f32;
    cfg.playback.channels = wp::Player::kChannels;
    cfg.sampleRate = sampleRate;
    cfg.dataCallback = dataCallback;
    cfg.notificationCallback = notificationCallback;
    cfg.pUserData = p;
    if (ma_device_init(&p->context, &cfg, &p->device) != MA_SUCCESS)
      return false;
    p->deviceReady = true;
  }
  return true;
}

// Before loading and before playback, metronome or sequencer start (#213): creates the device, or
// starts it again if it was missing or stopped. A device created later runs at the core's sample
// rate (miniaudio converts if needed). Returns whether the device runs.
bool refreshDevice(wp_player *p) {
  std::lock_guard<std::mutex> lock(p->deviceMutex);
  bool ok = initDevice(p, static_cast<ma_uint32>(p->core->sampleRate()));
  if (ok && !ma_device_is_started(&p->device)) {
    wp::activateAudioSession();
    ok = ma_device_start(&p->device) == MA_SUCCESS;
  }
  p->core->setDeviceAvailable(ok);
  return ok;
}

} // namespace

extern "C" {

wp_player *wp_create(void) {
  auto *p = new (std::nothrow) wp_player();
  if (!p)
    return nullptr;
  // Erst das Gerät (für seine Samplerate), dann der Kern; der Callback läuft erst nach
  // ma_device_start.
  std::lock_guard<std::mutex> lock(p->deviceMutex);
  bool ready = initDevice(p, 0);
  // A device faster than the core's limit (e.g. an interface at 352.8 kHz) gets a new one at the
  // limit; miniaudio converts to the hardware rate (#97/AK6).
  if (ready) {
    const int own = static_cast<int>(p->device.sampleRate);
    if (wp::outputRate(own) != own) {
      ma_device_uninit(&p->device);
      p->deviceReady = false;
      ready = initDevice(p, static_cast<ma_uint32>(wp::outputRate(own)));
    }
  }
  p->core = std::make_unique<wp::Player>(ready ? static_cast<int>(p->device.sampleRate) : 48000);
  // Ohne Gerät gibt es trotzdem einen Player; wp_load meldet dann WP_ERR_DEVICE_UNAVAILABLE.
  p->core->setDeviceAvailable(ready && ma_device_start(&p->device) == MA_SUCCESS);
  return p;
}

void wp_destroy(wp_player *p) {
  if (!p)
    return;
  if (p->deviceReady)
    ma_device_uninit(&p->device); // danach läuft kein Callback mehr
  if (p->contextReady)
    ma_context_uninit(&p->context);
  p->core.reset();
  delete p;
}

const char *wp_error_message(int code) { return wp::errorMessage(code); }

int wp_load(wp_player *p, const char *path) {
  const int r = wp_load_async(p, path);
  return r != WP_OK ? r : wp_load_wait(p);
}

int wp_load_async(wp_player *p, const char *path) {
  if (!p || !path)
    return WP_ERR_INVALID_ARGUMENT;
  refreshDevice(p);
  return p->core->loadAsync(path);
}

double wp_file_duration(const char *path) {
  return path ? wp::fileDuration(path) : WP_ERR_INVALID_ARGUMENT;
}

int wp_load_wait(wp_player *p) { return p ? p->core->waitForLoad() : WP_ERR_INVALID_ARGUMENT; }
int wp_load_state(wp_player *p) { return p ? p->core->loadState() : WP_ERR_INVALID_ARGUMENT; }
double wp_load_progress(wp_player *p) { return p ? p->core->loadProgress() : 0.0; }

void wp_play(wp_player *p) {
  if (!p)
    return;
  refreshDevice(p);
  p->core->engine().play();
}
void wp_pause(wp_player *p) {
  if (p)
    p->core->engine().pause();
}
int wp_is_playing(wp_player *p) { return p && p->core->engine().playing() ? 1 : 0; }
void wp_seek(wp_player *p, double s) {
  if (p)
    p->core->engine().seek(s);
}
void wp_set_rate(wp_player *p, double r) {
  if (p)
    p->core->engine().setRate(r);
}
void wp_set_loop(wp_player *p, double a, double b) {
  if (p)
    p->core->engine().setLoop(a, b);
}
void wp_set_volume(wp_player *p, float v) {
  if (p)
    p->core->engine().setVolume(v);
}
double wp_position(wp_player *p) { return p ? p->core->engine().position() : 0.0; }
double wp_duration(wp_player *p) { return p ? p->core->engine().duration() : 0.0; }
long long wp_loop_passes(wp_player *p) { return p ? p->core->engine().loopPasses() : 0; }
int wp_waveform(wp_player *p, double start, double end, int count, float *mins, float *maxs) {
  return p ? p->core->waveform(start, end, count, mins, maxs) : WP_ERR_INVALID_ARGUMENT;
}

void wp_metro_start(wp_player *p) {
  if (!p)
    return;
  refreshDevice(p);
  p->core->metronome().start();
}
void wp_metro_stop(wp_player *p) {
  if (p)
    p->core->metronome().stop();
}
int wp_metro_is_running(wp_player *p) { return p && p->core->metronome().running() ? 1 : 0; }
void wp_metro_set_bpm(wp_player *p, int bpm) {
  if (p)
    p->core->metronome().setBpm(bpm);
}
int wp_metro_bpm(wp_player *p) { return p ? p->core->metronome().bpm() : 0; }
void wp_metro_set_meter(wp_player *p, int beats) {
  if (p)
    p->core->metronome().setMeter(beats);
}
void wp_metro_set_subdivision(wp_player *p, int clicks) {
  if (p)
    p->core->metronome().setSubdivision(clicks);
}
void wp_metro_set_volume(wp_player *p, float v) {
  if (p)
    p->core->metronome().setVolume(v);
}
void wp_metro_set_ramp(wp_player *p, int enabled, int start, int target, int step, int every) {
  if (p)
    p->core->metronome().setRamp(enabled != 0, start, target, step, every);
}
void wp_metro_set_ramp_timed(wp_player *p, int enabled, int start, int target, int seconds) {
  if (p)
    p->core->metronome().setTimedRamp(enabled != 0, start, target, seconds);
}

// ---- Sample sequencer (#188) ----
int wp_seq_sample_load_memory(wp_player *p, const void *data, size_t size) {
  return p ? p->core->loadSampleMemory(data, size) : WP_ERR_INVALID_ARGUMENT;
}
int wp_seq_sample_load_pcm(wp_player *p, const float *interleaved, int channels, int frames,
                           int sample_rate) {
  return p ? p->core->loadSamplePcm(interleaved, channels, frames, sample_rate)
           : WP_ERR_INVALID_ARGUMENT;
}
int wp_seq_sample_free(wp_player *p, int sample) {
  return p ? p->core->sequencer().freeSample(sample) : WP_ERR_INVALID_ARGUMENT;
}
int wp_seq_schedule(wp_player *p, double from_beat, const wp_seq_event *events, int count) {
  static_assert(sizeof(wp_seq_event) == sizeof(wp::SeqEvent), "wp_seq_event layout");
  return p ? p->core->sequencer().schedule(from_beat,
                                           reinterpret_cast<const wp::SeqEvent *>(events), count)
           : WP_ERR_INVALID_ARGUMENT;
}
int wp_seq_clear_from(wp_player *p, double from_beat) {
  return p ? p->core->sequencer().clearFrom(from_beat) : WP_ERR_INVALID_ARGUMENT;
}
int wp_seq_start(wp_player *p, double beat) {
  if (!p)
    return WP_ERR_INVALID_ARGUMENT;
  if (!refreshDevice(p))
    return WP_ERR_DEVICE_UNAVAILABLE;
  return p->core->sequencer().start(beat);
}
void wp_seq_stop(wp_player *p) {
  if (p)
    p->core->sequencer().stop();
}
int wp_seq_is_running(wp_player *p) { return p && p->core->sequencer().running() ? 1 : 0; }
void wp_seq_set_bpm(wp_player *p, double bpm) {
  if (p)
    p->core->sequencer().setBpm(bpm);
}
double wp_seq_bpm(wp_player *p) { return p ? p->core->sequencer().bpm() : 0.0; }
void wp_seq_set_loop(wp_player *p, double a, double b) {
  if (p)
    p->core->sequencer().setLoop(a, b);
}
long long wp_seq_loop_passes(wp_player *p) { return p ? p->core->sequencer().loopPasses() : 0; }
void wp_seq_set_ramp(wp_player *p, int enabled, double start_bpm, double target_bpm,
                     double step_bpm, int every_passes) {
  if (p)
    p->core->sequencer().setRamp(enabled != 0, start_bpm, target_bpm, step_bpm, every_passes);
}
void wp_seq_track_volume(wp_player *p, int track, float volume) {
  if (p)
    p->core->sequencer().setTrackVolume(track, volume);
}
int wp_seq_track_envelope(wp_player *p, int track, double attack_seconds, double release_seconds,
                          int curve) {
  static_assert(WP_SEQ_CURVE_LINEAR == wp::Sequencer::kCurveLinear &&
                    WP_SEQ_CURVE_PARABOLA == wp::Sequencer::kCurveParabola &&
                    WP_SEQ_CURVE_SCURVE == wp::Sequencer::kCurveSCurve,
                "WP_SEQ_CURVE_*");
  static_assert(WP_SEQ_MAX_ATTACK_SECONDS == wp::Sequencer::kMaxAttackSeconds &&
                    WP_SEQ_MIN_RELEASE_SECONDS == wp::Sequencer::kMinReleaseSeconds &&
                    WP_SEQ_MAX_RELEASE_SECONDS == wp::Sequencer::kMaxReleaseSeconds,
                "envelope limits");
  if (!p)
    return WP_ERR_INVALID_ARGUMENT;
  return p->core->sequencer().setTrackEnvelope(track, attack_seconds, release_seconds, curve);
}
void wp_seq_track_mute(wp_player *p, int track, int muted) {
  if (p)
    p->core->sequencer().setTrackMute(track, muted != 0);
}
double wp_seq_position_beats(wp_player *p) {
  return p ? p->core->sequencer().positionBeats() : 1.0;
}
void wp_seq_timing(wp_player *p, double *beat, double *time) {
  double b = 1.0;
  double t = std::numeric_limits<double>::quiet_NaN();
  if (p)
    p->timing.read(b, t);
  if (beat)
    *beat = b;
  if (time)
    *time = t;
}
int wp_seq_sample_load(wp_player *p, const char *path) {
  return p && path ? p->core->loadSampleFile(path) : WP_ERR_INVALID_ARGUMENT;
}

} // extern "C"
