// #188/AK11: fuzz target for the sample sequencer through the C API of wp_core.h (wp_seq_*):
// loading samples from PCM and from file bytes, removing them, scheduling and replanning events,
// start and stop, tempo, loop, ramp, track volume, mute and envelope (#204), rendering. Drives
// wp_core_offline like fuzz_capi. The input is a small program: the first byte picks the sample
// rate, then each command is one byte plus its arguments (see Op). Arguments can be any value (NaN,
// infinities, negative, huge).
//
// Invariants after every command: return codes are sample ids (> 0) or documented error codes; the
// position is finite and at least beat 1; the tempo stays in WP_SEQ_MIN_BPM–WP_SEQ_MAX_BPM; the
// loop pass counter never decreases; every rendered sample is finite.
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <vector>

#include "fuzz_util.hpp"
#include "wp_core_web.h"

namespace {

constexpr int kRates[] = {8000, 22050, 44100, 48000, 96000};
constexpr int kMaxLoads = 8; // decoding is the expensive command
constexpr int kMaxSampleFrames = 24000;
constexpr int kMaxEventsPerCommand = 64;

enum Op : uint8_t {
  kLoadPcm,    // channels, frames, rate, wild
  kLoadMemory, // u16 length, bytes of a file (WAV, garbage)
  kFree,       // which: a loaded id or a raw int
  kSchedule,   // from beat, count, events
  kClear,      // from beat
  kStart,      // beat
  kStop,
  kBpm,         // raw double or plausible
  kLoop,        // beat a, beat b
  kRamp,        // enabled, start, target, step, every
  kTrackVolume, // track, raw float
  kTrackMute,   // track, muted
  kRender,      // u16 frames
  kRenderLong,  // 1–32 blocks of 512 frames
  kNullArgs,
  kTrackEnvelope, // #204: track, attack, release (plausible or raw), curve
  kOpCount,
};

struct State {
  wp_player *p = nullptr;
  std::vector<int> ids;
  int loads = 0;
  long long passes = 0;
};

bool documented(int r) {
  return r == WP_OK || r == WP_ERR_INVALID_ARGUMENT || r == WP_ERR_UNSUPPORTED_FORMAT ||
         r == WP_ERR_OUT_OF_MEMORY || r == WP_ERR_BUSY || r == WP_ERR_UNSUPPORTED_SAMPLE_RATE ||
         r == WP_ERR_UNKNOWN_SAMPLE || r == WP_ERR_IN_PAST || r == WP_ERR_EMPTY_PLAN ||
         r == WP_ERR_SAMPLE_IN_USE;
}

float rawFloat(wp::fuzz::Reader &in) {
  const uint32_t v = in.u32();
  float f;
  std::memcpy(&f, &v, sizeof f);
  return f;
}

// Mostly a plausible beat (1–33 in 1/12 beat), sometimes a raw double.
double beat(wp::fuzz::Reader &in) {
  const uint8_t kind = in.byte();
  if (kind < 220)
    return 1.0 + static_cast<double>(in.u16() % 385) / 12.0;
  return in.rawDouble();
}

int sampleId(State &s, wp::fuzz::Reader &in) {
  const uint8_t kind = in.byte();
  if (kind < 230 && !s.ids.empty())
    return s.ids[kind % s.ids.size()];
  return in.i32();
}

void checkRendered(State &s, int frames) {
  const float *out = WP_FUZZ_CALL(wp_web_render, s.p, frames);
  const int n = frames < 1 ? 1 : (frames > WP_WEB_MAX_BLOCK ? WP_WEB_MAX_BLOCK : frames);
  for (int i = 0; i < 2 * n; ++i)
    WP_FUZZ_CHECK(std::isfinite(out[i]));
}

void checkInvariants(State &s) {
  const double pos = WP_FUZZ_CALL(wp_seq_position_beats, s.p);
  WP_FUZZ_CHECK(std::isfinite(pos) && pos >= 1.0);
  const double bpm = WP_FUZZ_CALL(wp_seq_bpm, s.p);
  WP_FUZZ_CHECK(bpm >= WP_SEQ_MIN_BPM && bpm <= WP_SEQ_MAX_BPM);
  const long long passes = WP_FUZZ_CALL(wp_seq_loop_passes, s.p);
  WP_FUZZ_CHECK(passes >= s.passes);
  s.passes = passes;
  const int running = WP_FUZZ_CALL(wp_seq_is_running, s.p);
  WP_FUZZ_CHECK(running == 0 || running == 1);
}

void takeId(State &s, int r) {
  WP_FUZZ_CHECK(r > 0 || documented(r));
  if (r > 0)
    s.ids.push_back(r);
}

void loadPcm(State &s, wp::fuzz::Reader &in) {
  const int channels = static_cast<int>(in.byte() % 4); // 0 is invalid
  const int frames = static_cast<int>(in.u16() % (kMaxSampleFrames + 1));
  const int rate = kRates[in.byte() % 5];
  const bool wild = (in.byte() & 1) != 0;
  if (s.loads >= kMaxLoads)
    return;
  ++s.loads;
  std::vector<float> pcm(static_cast<size_t>(frames) * static_cast<size_t>(channels));
  for (size_t i = 0; i < pcm.size(); ++i) {
    pcm[i] = static_cast<float>(static_cast<double>(i % 300) / 150.0 - 1.0);
    if (wild && i % 5 == 1)
      pcm[i] = std::nanf("");
    if (wild && i % 5 == 3)
      pcm[i] = 3e38f;
  }
  takeId(s, WP_FUZZ_CALL(wp_seq_sample_load_pcm, s.p, pcm.empty() ? nullptr : pcm.data(), channels,
                         frames, rate));
}

void loadMemory(State &s, wp::fuzz::Reader &in) {
  const size_t len = in.u16() % 4096;
  std::vector<uint8_t> bytes;
  for (size_t i = 0; i < len && !in.done(); ++i)
    bytes.push_back(in.byte());
  if (s.loads >= kMaxLoads)
    return;
  ++s.loads;
  takeId(s, WP_FUZZ_CALL(wp_seq_sample_load_memory, s.p, bytes.empty() ? nullptr : bytes.data(),
                         bytes.size()));
}

void schedule(State &s, wp::fuzz::Reader &in) {
  const double from = beat(in);
  const int count = static_cast<int>(in.byte() % (kMaxEventsPerCommand + 1));
  std::vector<wp_seq_event> events(static_cast<size_t>(count));
  for (auto &e : events) {
    e.beat = beat(in);
    const uint8_t kind = in.byte();
    e.length = kind < 128 ? 0.0 : (kind < 240 ? (kind - 128) / 16.0 : in.rawDouble());
    e.volume = in.byte() < 240 ? static_cast<float>(in.byte()) / 255.0f : rawFloat(in);
    e.pan = in.byte() < 240 ? static_cast<float>(in.byte()) / 127.5f - 1.0f : rawFloat(in);
    e.sample = sampleId(s, in);
    e.track = in.byte() < 240 ? in.byte() % WP_SEQ_TRACKS : in.i32();
  }
  const bool null = count > 0 && in.byte() == 255;
  const int r = WP_FUZZ_CALL(wp_seq_schedule, s.p, from,
                             null || events.empty() ? nullptr : events.data(), count);
  WP_FUZZ_CHECK(documented(r));
}

void nullArgs(State &s) {
  WP_FUZZ_CHECK(WP_FUZZ_CALL(wp_seq_sample_load_pcm, nullptr, nullptr, 1, 1, 48000) ==
                WP_ERR_INVALID_ARGUMENT);
  WP_FUZZ_CHECK(WP_FUZZ_CALL(wp_seq_sample_load_memory, nullptr, nullptr, 0) ==
                WP_ERR_INVALID_ARGUMENT);
  WP_FUZZ_CHECK(WP_FUZZ_CALL(wp_seq_sample_free, nullptr, 1) == WP_ERR_INVALID_ARGUMENT);
  WP_FUZZ_CHECK(WP_FUZZ_CALL(wp_seq_schedule, nullptr, 1.0, nullptr, 0) == WP_ERR_INVALID_ARGUMENT);
  WP_FUZZ_CHECK(WP_FUZZ_CALL(wp_seq_schedule, s.p, 1.0, nullptr, 3) == WP_ERR_INVALID_ARGUMENT);
  WP_FUZZ_CHECK(WP_FUZZ_CALL(wp_seq_clear_from, nullptr, 1.0) == WP_ERR_INVALID_ARGUMENT);
  WP_FUZZ_CHECK(WP_FUZZ_CALL(wp_seq_start, nullptr, 1.0) == WP_ERR_INVALID_ARGUMENT);
  WP_FUZZ_CALL(wp_seq_stop, nullptr);
  WP_FUZZ_CALL(wp_seq_set_bpm, nullptr, 100.0);
  WP_FUZZ_CALL(wp_seq_set_loop, nullptr, 1.0, 3.0);
  WP_FUZZ_CALL(wp_seq_set_ramp, nullptr, 1, 100.0, 120.0, 5.0, 1);
  WP_FUZZ_CALL(wp_seq_track_volume, nullptr, 0, 1.0f);
  WP_FUZZ_CALL(wp_seq_track_mute, nullptr, 0, 1);
  WP_FUZZ_CHECK(WP_FUZZ_CALL(wp_seq_track_envelope, nullptr, 0, 0.0, 0.03, WP_SEQ_CURVE_LINEAR) ==
                WP_ERR_INVALID_ARGUMENT);
  WP_FUZZ_CHECK(WP_FUZZ_CALL(wp_seq_is_running, nullptr) == 0);
  WP_FUZZ_CHECK(WP_FUZZ_CALL(wp_seq_bpm, nullptr) == 0.0);
  WP_FUZZ_CHECK(WP_FUZZ_CALL(wp_seq_loop_passes, nullptr) == 0);
  WP_FUZZ_CHECK(WP_FUZZ_CALL(wp_seq_position_beats, nullptr) == 1.0);
}

void step(State &s, wp::fuzz::Reader &in) {
  switch (static_cast<Op>(in.byte() % kOpCount)) {
  case kLoadPcm:
    loadPcm(s, in);
    break;
  case kLoadMemory:
    loadMemory(s, in);
    break;
  case kFree:
    WP_FUZZ_CHECK(documented(WP_FUZZ_CALL(wp_seq_sample_free, s.p, sampleId(s, in))));
    break;
  case kSchedule:
    schedule(s, in);
    break;
  case kClear:
    WP_FUZZ_CHECK(documented(WP_FUZZ_CALL(wp_seq_clear_from, s.p, beat(in))));
    break;
  case kStart:
    WP_FUZZ_CHECK(documented(WP_FUZZ_CALL(wp_seq_start, s.p, beat(in))));
    break;
  case kStop:
    WP_FUZZ_CALL(wp_seq_stop, s.p);
    break;
  case kBpm: {
    const uint8_t kind = in.byte();
    WP_FUZZ_CALL(wp_seq_set_bpm, s.p, kind < 200 ? 10.0 + in.u16() % 400 : in.rawDouble());
    break;
  }
  case kLoop: {
    const double a = beat(in);
    WP_FUZZ_CALL(wp_seq_set_loop, s.p, a, beat(in));
    break;
  }
  case kRamp: {
    const int enabled = in.byte() & 1;
    const double start = in.byte() < 200 ? 10.0 + in.u16() % 400 : in.rawDouble();
    const double target = in.byte() < 200 ? 10.0 + in.u16() % 400 : in.rawDouble();
    const double stepBpm = in.byte() < 200 ? in.u16() % 50 : in.rawDouble();
    WP_FUZZ_CALL(wp_seq_set_ramp, s.p, enabled, start, target, stepBpm, in.i32());
    break;
  }
  case kTrackVolume: {
    const int track = in.byte() < 240 ? in.byte() % WP_SEQ_TRACKS : in.i32();
    WP_FUZZ_CALL(wp_seq_track_volume, s.p, track, rawFloat(in));
    break;
  }
  case kTrackMute: {
    const int track = in.byte() < 240 ? in.byte() % WP_SEQ_TRACKS : in.i32();
    WP_FUZZ_CALL(wp_seq_track_mute, s.p, track, in.i32());
    break;
  }
  case kRender:
    checkRendered(s, static_cast<int>(in.u16()));
    break;
  case kRenderLong: {
    const int blocks = 1 + in.byte() % 32;
    for (int i = 0; i < blocks; ++i)
      checkRendered(s, 512);
    break;
  }
  case kNullArgs:
    nullArgs(s);
    break;
  case kTrackEnvelope: {
    const int track = in.byte() < 240 ? in.byte() % WP_SEQ_TRACKS : in.i32();
    const double attack = in.byte() < 200 ? (in.u16() % 120) / 1000.0 : in.rawDouble();
    const double release = in.byte() < 200 ? (in.u16() % 600) / 1000.0 : in.rawDouble();
    const int curve = in.byte() < 240 ? in.byte() % 3 : in.i32();
    const int r = WP_FUZZ_CALL(wp_seq_track_envelope, s.p, track, attack, release, curve);
    WP_FUZZ_CHECK(r == WP_OK || r == WP_ERR_INVALID_ARGUMENT || r == WP_ERR_BUSY);
    break;
  }
  case kOpCount:
    break;
  }
}

} // namespace

extern "C" int LLVMFuzzerTestOneInput(const uint8_t *data, size_t size) {
  wp::fuzz::Reader in(data, size);
  State s;
  s.p = WP_FUZZ_CALL(wp_web_create, kRates[in.byte() % 5]);
  WP_FUZZ_CHECK(s.p != nullptr);
  for (int i = 0; i < 200 && !in.done(); ++i) {
    step(s, in);
    checkInvariants(s);
  }
  checkRendered(s, 256);
  checkInvariants(s);
  WP_FUZZ_CALL(wp_destroy, s.p);
  return 0;
}
