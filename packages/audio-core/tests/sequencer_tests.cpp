// Tests of the sample sequencer (#188) in offline rendering. #188/AKn = criterion n of the issue.
// Samples are generated here (#188/AK10): an impulse (one frame 1.0) marks the frame an event
// starts on, a constant level shows fades and glides, a counting ramp shows that a sample plays on
// unchanged.
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <functional>
#include <set>
#include <string>
#include <utility>
#include <vector>

// #222: stop() in the middle of a block needs memory protection and signals (not on Windows, not in
// the browser, whose core renders and stops on one thread).
#if (defined(__APPLE__) || defined(__linux__)) && !defined(__EMSCRIPTEN__)
#define WP_TEST_STOP_INSIDE_BLOCK 1
#include <csignal>
#include <sys/mman.h>
#include <unistd.h>
#endif

#include "sequencer.hpp"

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

using wp::SeqEvent;
using wp::Sequencer;

constexpr int kRate = 48000;
constexpr int kFade = 240; // 5 ms at 48 kHz

std::vector<float> impulse(int frames = 16) {
  std::vector<float> s(static_cast<size_t>(frames) * 2, 0.0f);
  s[0] = s[1] = 1.0f;
  return s;
}

std::vector<float> constant(long long frames, float level = 1.0f) {
  return std::vector<float>(static_cast<size_t>(frames) * 2, level);
}

// Frame k holds (k + 1) / frames on both channels.
std::vector<float> ramp(long long frames) {
  std::vector<float> s(static_cast<size_t>(frames) * 2);
  for (long long k = 0; k < frames; ++k)
    s[static_cast<size_t>(2 * k)] = s[static_cast<size_t>(2 * k + 1)] =
        static_cast<float>(k + 1) / static_cast<float>(frames);
  return s;
}

SeqEvent ev(double beat, int sample, int track = 0, float volume = 1.0f, float pan = 0.0f,
            double length = 0.0) {
  SeqEvent e;
  e.beat = beat;
  e.sample = sample;
  e.track = track;
  e.volume = volume;
  e.pan = pan;
  e.length = length;
  return e;
}

void render(Sequencer &s, long long frames, std::vector<float> &out, int block = 512) {
  const size_t from = out.size();
  out.resize(from + static_cast<size_t>(frames) * 2, 0.0f);
  for (long long done = 0; done < frames;) {
    const int n = static_cast<int>(std::min<long long>(block, frames - done));
    s.renderAdd(out.data() + from + static_cast<size_t>(done) * 2, n, 2);
    done += n;
  }
}

std::vector<float> render(Sequencer &s, long long frames, int block = 512) {
  std::vector<float> out;
  render(s, frames, out, block);
  return out;
}

// Frames whose left channel is not silent.
std::vector<long long> onsets(const std::vector<float> &out) {
  std::vector<long long> at;
  for (size_t k = 0; k < out.size() / 2; ++k)
    if (out[2 * k] != 0.0f)
      at.push_back(static_cast<long long>(k));
  return at;
}

int schedule(Sequencer &s, std::vector<SeqEvent> events, double from = 1.0) {
  return s.schedule(from, events.data(), static_cast<int>(events.size()));
}

// ---- #188/AK1: samples ----

void samplesGetIds() {
  Sequencer s(kRate);
  const int a = s.addSample(impulse());
  const int b = s.addSample(impulse());
  CHECK(a > 0);
  CHECK(b > 0);
  CHECK(a != b);
  CHECK(s.addSample({}) == wp::kSeqErrInvalidArgument);
  CHECK(s.addSample({1.0f}) == wp::kSeqErrInvalidArgument); // odd: not stereo
}

void sampleSlotsAreLimitedAndReused() {
  Sequencer s(kRate);
  std::vector<int> ids;
  ids.reserve(Sequencer::kMaxSamples);
  for (int k = 0; k < Sequencer::kMaxSamples; ++k)
    ids.push_back(s.addSample(impulse(1)));
  CHECK(std::all_of(ids.begin(), ids.end(), [](int id) { return id > 0; }));
  CHECK(s.addSample(impulse(1)) == wp::kSeqErrOutOfMemory);
  CHECK(s.freeSample(ids[7]) == wp::kSeqOk);
  CHECK(s.addSample(impulse(1)) == wp::kSeqErrOutOfMemory); // audio thread has not let it go yet
  render(s, 64);
  const int again = s.addSample(impulse(1));
  CHECK(again > 0);
  CHECK(again != ids[7]); // a new id for the same slot
  CHECK(s.freeSample(ids[7]) == wp::kSeqErrUnknownSample);
  CHECK(s.freeSample(again) == wp::kSeqOk);
}

// ---- #188/AK2: events ----

void eventOnBeatTwoStartsAtFrame24000() {
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(2.0, id)}) == wp::kSeqOk);
  s.setBpm(120);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, 30000);
  CHECK(onsets(out) == std::vector<long long>{24000});
}

void fractionalBeatsAndSwing() {
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  // 120 BPM: 24000 frames per beat. 1.5 → 12000, 1 + 2/3 → 16000, 3 + 1/3 → 56000.
  CHECK(schedule(s, {ev(1.0 + 2.0 / 3.0, id), ev(1.5, id), ev(1.0, id), ev(3.0 + 1.0 / 3.0, id)}) ==
        wp::kSeqOk);
  s.setBpm(120);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, 60000);
  CHECK(onsets(out) == (std::vector<long long>{0, 12000, 16000, 56000}));
}

void startAtALaterBeat() {
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(2.0, id), ev(4.0, id), ev(5.5, id)}) == wp::kSeqOk);
  s.setBpm(120);
  CHECK(s.start(4.0) == wp::kSeqOk); // beat 2 is skipped, beat 4 plays at once
  const auto out = render(s, 48000);
  CHECK(onsets(out) == (std::vector<long long>{0, 36000}));
}

void sameOutputWithAnyBlockSize() {
  std::vector<std::vector<float>> outs;
  for (int block : {1, 7, 128, 512, 4096}) {
    Sequencer s(kRate);
    const int a = s.addSample(ramp(3000));
    const int b = s.addSample(impulse());
    CHECK(schedule(s, {ev(1.0, a, 0, 0.8f, -0.3f), ev(1.25, b, 1),
                       ev(2.0 + 1.0 / 3.0, a, 2, 0.5f, 0.4f, 0.05), ev(2.5, b, 3)}) == wp::kSeqOk);
    s.setBpm(133);
    s.setLoop(1.0, 3.0);
    CHECK(s.start(1.0) == wp::kSeqOk);
    outs.push_back(render(s, 100000, block));
  }
  for (size_t k = 1; k < outs.size(); ++k)
    CHECK(outs[k] == outs[0]);
}

void volumeAndPan() {
  Sequencer s(kRate);
  const int id = s.addSample(constant(100, 0.5f));
  CHECK(schedule(s, {ev(1.0, id, 0, 0.5f, -1.0f), ev(2.0, id, 0, 1.0f, 0.5f),
                     ev(3.0, id, 0, 1.0f, 0.0f)}) == wp::kSeqOk);
  s.setBpm(120);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, 50000);
  CHECK(out[0] == 0.25f);         // left: 0.5 · 0.5
  CHECK(out[1] == 0.0f);          // pan −1: right silent
  CHECK(out[2 * 24000] == 0.25f); // pan 0.5: left halved
  CHECK(out[2 * 24000 + 1] == 0.5f);
}

void lengthDampsTheSample() {
  Sequencer s(kRate);
  const int id = s.addSample(constant(kRate));
  // length 0.5 beat at 120 BPM = 12000 frames, then faded out over 5 ms
  CHECK(schedule(s, {ev(1.0, id, 0, 1.0f, 0.0f, 0.5)}) == wp::kSeqOk);
  s.setBpm(120);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, 20000);
  CHECK(out[2 * 11999] == 1.0f);
  CHECK(out[2 * 12000] < 1.0f);
  CHECK(out[2 * (12000 + kFade + 1)] == 0.0f);
  float maxStep = 0;
  for (size_t k = 2; k < out.size(); k += 2)
    maxStep = std::max(maxStep, std::fabs(out[k] - out[k - 2]));
  CHECK(maxStep <= 1.0f / kFade + 1e-6f); // no click
  // Without length the whole sample plays.
  Sequencer full(kRate);
  const int id2 = full.addSample(constant(1000));
  CHECK(schedule(full, {ev(1.0, id2)}) == wp::kSeqOk);
  CHECK(full.start(1.0) == wp::kSeqOk);
  const auto out2 = render(full, 2000);
  CHECK(out2[2 * 999] == 1.0f);
  CHECK(out2[2 * 1000] == 0.0f);
}

// ---- #188/AK3: tracks ----

void tracksMuteAndVolumeGlideWithin10ms() {
  Sequencer s(kRate);
  const int id = s.addSample(constant(kRate));
  CHECK(schedule(s, {ev(1.0, id, 0, 0.5f), ev(1.0, id, Sequencer::kTracks - 1, 0.25f, 1.0f)}) ==
        wp::kSeqOk);
  CHECK(schedule(s, {ev(1.0, id, Sequencer::kTracks)}) == wp::kSeqErrInvalidArgument);
  CHECK(schedule(s, {ev(1.0, id, -1)}) == wp::kSeqErrInvalidArgument);
  CHECK(s.start(1.0) == wp::kSeqOk);
  auto out = render(s, 1000);
  CHECK(out[2 * 999] == 0.5f);      // left: track 0 only (the last track is panned right)
  CHECK(out[2 * 999 + 1] == 0.75f); // right: both
  s.setTrackMute(0, true);
  render(s, 480, out); // 10 ms
  CHECK(out[2 * 1479] == 0.0f);
  CHECK(out[2 * 1479 + 1] == 0.25f); // the other track goes on
  s.setTrackMute(0, false);
  s.setTrackVolume(0, 0.5f);
  render(s, 480, out);
  CHECK(std::fabs(out[2 * 1959] - 0.25f) < 1e-6f);
  s.setTrackVolume(Sequencer::kTracks - 1, 0.0f);
  render(s, 480, out);
  CHECK(out[2 * 2439 + 1] == 0.25f); // right: track 0 only now
  float maxStep = 0;
  for (size_t k = 2; k < out.size(); ++k)
    maxStep = std::max(maxStep, std::fabs(out[k] - out[k - 2]));
  CHECK(maxStep <= 0.5f / kFade + 1e-6f); // glides, no jump
  // Out-of-range tracks and volumes change nothing.
  s.setTrackVolume(Sequencer::kTracks, 0.0f);
  s.setTrackMute(-1, true);
  s.setTrackVolume(0, 7.0f); // clamped to 1
  render(s, 480, out);
  CHECK(out[2 * 2919] == 0.5f);
}

// ---- #208: 16 tracks ----

// One event per track, a beat apart (24000 frames at 120 BPM): each of the 16 tracks sounds on its
// own beat; volume, mute and envelope work on the last one.
void sixteenTracksSoundOnTheirOwn() {
  static constexpr int kLast = 15; // static: MSVC wants a capture in the lambdas below otherwise
  constexpr long long kBeat = 24000;
  Sequencer s(kRate);
  const int id = s.addSample(constant(kRate));
  std::vector<SeqEvent> plan;
  for (int t = 0; t <= kLast; ++t)
    plan.push_back(ev(1.0 + t, id, t, static_cast<float>(t + 1) / 16.0f, 0.0f, 0.25));
  CHECK(schedule(s, plan) == wp::kSeqOk);
  CHECK(schedule(s, {ev(17.0, id, kLast + 1)}, 17.0) == wp::kSeqErrInvalidArgument);
  CHECK(schedule(s, {ev(17.0, id, -1)}, 17.0) == wp::kSeqErrInvalidArgument);
  CHECK(s.setTrackEnvelope(kLast + 1, 0.0, 0.03, Sequencer::kCurveLinear) ==
        wp::kSeqErrInvalidArgument);
  CHECK(s.setTrackEnvelope(-1, 0.0, 0.03, Sequencer::kCurveLinear) == wp::kSeqErrInvalidArgument);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto at = [](const std::vector<float> &out, long long frame) {
    return out[static_cast<size_t>(2 * frame)];
  };
  const auto all = render(s, 16 * kBeat);
  for (int t = 0; t <= kLast; ++t) {
    CHECK(at(all, t * kBeat + 1000) == static_cast<float>(t + 1) / 16.0f);
    CHECK(at(all, t * kBeat + 12000) == 0.0f); // damped after a quarter beat
  }

  // The last track alone: `change` is applied before the start.
  const auto lastTrack = [&](const auto &change) {
    Sequencer q(kRate);
    const int c = q.addSample(constant(kRate));
    CHECK(schedule(q, {ev(1.0, c, 0, 0.25f, -1.0f, 0.25), ev(1.0, c, kLast, 0.5f, 1.0f, 0.25)}) ==
          wp::kSeqOk);
    change(q);
    CHECK(q.start(1.0) == wp::kSeqOk);
    auto out = render(q, kBeat);
    CHECK(at(out, 3000) == 0.25f); // left: track 0 stays as it is
    std::vector<float> right;
    for (size_t k = 1; k < out.size(); k += 2)
      right.push_back(out[k]);
    return right;
  };
  const auto plain = lastTrack([](Sequencer &) {});
  CHECK(plain[3000] == 0.5f);
  CHECK(plain[6000 + kFade] == 0.0f);
  const auto quiet = lastTrack([](Sequencer &q) { q.setTrackVolume(kLast, 0.5f); });
  CHECK(std::fabs(quiet[3000] - 0.25f) < 1e-6f);
  const auto muted = lastTrack([](Sequencer &q) { q.setTrackMute(kLast, true); });
  CHECK(muted[3000] == 0.0f);
  // 50 ms (2400 frames) attack and release, linear: half way at 25 ms.
  const auto shaped = lastTrack([](Sequencer &q) {
    CHECK(q.setTrackEnvelope(kLast, 0.05, 0.05, Sequencer::kCurveLinear) == wp::kSeqOk);
  });
  CHECK(std::fabs(shaped[1200] - 0.25f) < 1e-3f);
  CHECK(shaped[3000] == 0.5f);
  CHECK(std::fabs(shaped[6000 + 1200] - 0.25f) < 1e-3f);
  CHECK(shaped[6000 + 2500] == 0.0f);
}

// ---- #188/AK4: loop ----

void loopRepeatsSeamlessly() {
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  // Loop beats 1–3 at 120 BPM: 48000 frames. The event on 3.0 (loop end) is outside the loop,
  // the one on 1.0 (loop start) plays once per pass.
  CHECK(schedule(s, {ev(1.0, id), ev(2.5, id), ev(3.0, id)}) == wp::kSeqOk);
  s.setBpm(120);
  s.setLoop(1.0, 3.0);
  const long long passes = s.loopPasses();
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, 4 * 48000 + 10);
  CHECK(onsets(out) ==
        (std::vector<long long>{0, 36000, 48000, 84000, 96000, 132000, 144000, 180000, 192000}));
  CHECK(s.loopPasses() - passes == 4);
}

void loopWithFractionalFramesHasNoDoubleOrMissingEvent() {
  Sequencer s(kRate);
  const int id = s.addSample(impulse(1));
  // 110 BPM: 26181.8 frames per beat; loop 1.5 beats. Every pass: one event on the loop start,
  // one just before the loop end.
  CHECK(schedule(s, {ev(1.0, id), ev(2.49, id)}) == wp::kSeqOk);
  s.setBpm(110);
  s.setLoop(1.0, 2.5);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, kRate * 60, 333);
  const auto at = onsets(out);
  const double loopFrames = 1.5 * kRate * 60.0 / 110.0;
  const auto passes = static_cast<long long>(kRate * 60 / loopFrames);
  CHECK(static_cast<long long>(at.size()) == 2 * passes + 1);
  for (size_t k = 0; k + 1 < at.size(); k += 2) {
    const double start = static_cast<double>(k) / 2.0 * loopFrames; // k is even
    CHECK(at[k] == static_cast<long long>(std::ceil(start - 1e-6)));
  }
}

void loopOffAndInvalid() {
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(1.0, id), ev(2.0, id)}) == wp::kSeqOk);
  s.setLoop(1.0, 1.5); // shorter than one beat: off
  s.setBpm(120);
  CHECK(s.start(1.0) == wp::kSeqOk);
  auto out = render(s, 60000);
  CHECK(onsets(out) == (std::vector<long long>{0, 24000}));
  s.setLoop(0.5, 3.0); // before beat 1: off
  s.setLoop(std::nan(""), 3.0);
  out = render(s, 60000);
  CHECK(onsets(out).empty());
}

void loopSetBehindThePositionJumpsToItsStart() {
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(1.0, id), ev(5.0, id)}) == wp::kSeqOk);
  s.setBpm(120);
  CHECK(s.start(1.0) == wp::kSeqOk);
  auto out = render(s, 4 * 24000 + 100); // beat ~5
  s.setLoop(1.0, 3.0);
  out = render(s, 100);
  CHECK(onsets(out) == std::vector<long long>{0});
  CHECK(s.positionBeats() < 1.01);
}

// ---- #188/AK5: tempo ----

void tempoChangeAppliesFromTheNextBeat() {
  Sequencer s(kRate);
  const int click = s.addSample(impulse());
  const int ring = s.addSample(ramp(80000));
  CHECK(schedule(s, {ev(1.0, ring, 1), ev(3.0, click), ev(4.0, click)}) == wp::kSeqOk);
  s.setBpm(120);
  CHECK(s.start(1.0) == wp::kSeqOk);
  auto out = render(s, 30000); // beat 2.25
  s.setBpm(60);
  render(s, 70000, out);
  // Beat 3 still at the old tempo (48000), beat 4 one second later.
  std::vector<float> clicks;
  for (size_t k = 0; k < out.size() / 2; ++k) {
    const float ringing = k < 80000 ? static_cast<float>(k + 1) / 80000.0f : 0.0f;
    clicks.push_back(out[2 * k] - ringing);
    clicks.push_back(0.0f);
  }
  std::vector<long long> at;
  for (size_t k = 0; k < clicks.size() / 2; ++k)
    if (std::fabs(clicks[2 * k]) > 0.5f)
      at.push_back(static_cast<long long>(k));
  CHECK(at == (std::vector<long long>{48000, 96000}));
  // The ringing sample went on unchanged: frame k of the output is frame k of the sample.
  CHECK(out[2 * 70000] == 70001.0f / 80000.0f);
  CHECK(s.bpm() == 60.0);
}

void tempoIsClampedAndAppliesAtOnceWhenStopped() {
  Sequencer s(kRate);
  CHECK(Sequencer::clampBpm(5) == Sequencer::kMinBpm);
  CHECK(Sequencer::clampBpm(1000) == Sequencer::kMaxBpm);
  CHECK(Sequencer::clampBpm(std::nan("")) == Sequencer::kMinBpm);
  s.setBpm(90.5);
  render(s, 1);
  CHECK(s.bpm() == 90.5);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(1.0, id), ev(2.0, id)}) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, 40000);
  CHECK(onsets(out) ==
        (std::vector<long long>{0, static_cast<long long>(std::ceil(kRate * 60.0 / 90.5 - 1e-6))}));
}

void tempoChangeExactlyOnABeat() {
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(2.0, id), ev(3.0, id)}) == wp::kSeqOk);
  s.setBpm(120);
  CHECK(s.start(1.0) == wp::kSeqOk);
  auto out = render(s, 24000, 24000); // exactly up to beat 2
  s.setBpm(60);
  render(s, 80000, out);
  CHECK(onsets(out) == (std::vector<long long>{24000, 72000})); // beat 2 on, one per second
}

void rampPerLoopPass() {
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(1.0, id)}) == wp::kSeqOk);
  s.setLoop(1.0, 2.0); // one beat per pass
  s.setRamp(true, 100, 120, 10, 1);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, 4 * kRate);
  const auto at = onsets(out);
  // passes at 100, 110, 120, then back to 100: 28800, 26181.8, 24000, 28800 frames
  CHECK(at.size() >= 5);
  CHECK(at[1] - at[0] == 28800);
  CHECK(at[2] - at[1] == 26182);
  CHECK(at[3] - at[2] == 24000);
  CHECK(at[4] - at[3] == 28800);
  // Every two passes, descending.
  Sequencer d(kRate);
  const int id2 = d.addSample(impulse());
  CHECK(schedule(d, {ev(1.0, id2)}) == wp::kSeqOk);
  d.setLoop(1.0, 2.0);
  d.setRamp(true, 120, 100, 15, 2);
  CHECK(d.start(1.0) == wp::kSeqOk);
  const auto at2 = onsets(render(d, 6 * kRate));
  // 120, 120, 105, 105, 100, 100, 120
  CHECK(at2.size() >= 7);
  CHECK(at2[1] - at2[0] == 24000);
  CHECK(at2[2] - at2[1] == 24000);
  CHECK(std::llabs(at2[3] - at2[2] - 27429) <= 1); // 105 BPM: 27428.6 frames
  CHECK(std::llabs(at2[4] - at2[3] - 27429) <= 1);
  CHECK(std::llabs(at2[5] - at2[4] - 28800) <= 1);
  CHECK(std::llabs(at2[6] - at2[5] - 28800) <= 1);
  d.setRamp(false, 100, 120, 10, 1);
  const double before = d.bpm();
  render(d, 2 * kRate);
  CHECK(d.bpm() == before); // off keeps the tempo
}

// ---- #188/AK6: replanning ----

void replanFromABeatWithoutGap() {
  Sequencer s(kRate);
  const int click = s.addSample(impulse());
  const int ring = s.addSample(ramp(60000));
  CHECK(schedule(s, {ev(1.0, ring, 1), ev(2.0, click), ev(3.0, click), ev(4.0, click)}) ==
        wp::kSeqOk);
  s.setBpm(120);
  CHECK(s.start(1.0) == wp::kSeqOk);
  auto out = render(s, 30000); // beat 2.25
  CHECK(schedule(s, {ev(3.5, click)}, 3.0) == wp::kSeqOk);
  render(s, 50000, out);
  std::vector<long long> at;
  for (size_t k = 0; k < out.size() / 2; ++k) {
    const float ringing = k < 60000 ? static_cast<float>(k + 1) / 60000.0f : 0.0f;
    if (std::fabs(out[2 * k] - ringing) > 0.5f)
      at.push_back(static_cast<long long>(k));
  }
  CHECK(at == (std::vector<long long>{24000, 60000}));
  CHECK(out[2 * 59999] == 1.0f); // the ringing sample went through
  // clearFrom removes the rest.
  CHECK(s.clearFrom(1.0) == wp::kSeqOk);
  CHECK(s.freeSample(click) == wp::kSeqOk);
}

// ---- #188/AK7: position ----

void positionInBeats() {
  Sequencer s(kRate);
  CHECK(s.positionBeats() == 1.0);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(1.0, id)}) == wp::kSeqOk);
  s.setBpm(120);
  CHECK(s.start(1.0) == wp::kSeqOk);
  render(s, 36000);
  CHECK(s.positionBeats() == 2.5);
  CHECK(s.running());
  s.stop();
  render(s, 1000);
  CHECK(s.positionBeats() == 2.5); // stays
  CHECK(!s.running());
  s.setLoop(1.0, 3.0);
  CHECK(s.start(2.0) == wp::kSeqOk);
  render(s, 36000); // 2.0 + 1.5 = 3.5 → 1.5
  CHECK(s.positionBeats() == 1.5);
}

// ---- #222: stop() while a block is rendered ----

#ifdef WP_TEST_STOP_INSIDE_BLOCK
// Renders blocks into a page of its own. renderStopping() makes the page read-only, so the first
// write of the block, after renderAdd() has taken its commands, traps; the handler calls stop() as
// another thread would at that moment. No second thread and no waiting: the order is fixed.
class StoppingBlock {
public:
  static constexpr int kFrames = 480;

  explicit StoppingBlock(Sequencer &s) : size_(static_cast<size_t>(getpagesize())) {
    static_assert(kFrames * 2 * sizeof(float) <= 4096, "a block fits a page");
    void *page = mmap(nullptr, size_, PROT_READ | PROT_WRITE, MAP_ANON | MAP_PRIVATE, -1, 0);
    if (page == MAP_FAILED)
      std::abort();
    page_ = page;
    sequencer_ = &s;
    active_ = this;
    struct sigaction action{};
    action.sa_handler = trap;
    sigaction(SIGSEGV, &action, &oldSegv_);
    sigaction(SIGBUS, &action, &oldBus_); // macOS reports a protected page as SIGBUS
  }
  ~StoppingBlock() {
    sigaction(SIGSEGV, &oldSegv_, nullptr);
    sigaction(SIGBUS, &oldBus_, nullptr);
    active_ = nullptr;
    munmap(page_, size_);
  }
  StoppingBlock(const StoppingBlock &) = delete;
  StoppingBlock &operator=(const StoppingBlock &) = delete;

  void render() { sequencer_->renderAdd(static_cast<float *>(page_), kFrames, 2); }
  // One block with stop() inside; what a reader sees right after it is in `running`, `position`.
  void renderStopping() {
    stops = 0;
    mprotect(page_, size_, PROT_READ);
    render();
  }

  int stops = 0;
  bool running = true;
  double position = 0;

private:
  static void trap(int) {
    StoppingBlock *b = active_;
    if (!b || b->stops > 0)
      std::_Exit(3); // a real crash, not our page
    mprotect(b->page_, b->size_, PROT_READ | PROT_WRITE);
    ++b->stops;
    b->sequencer_->stop(); // lock-free
    b->running = b->sequencer_->running();
    b->position = b->sequencer_->positionBeats();
  }

  static StoppingBlock *active_;
  Sequencer *sequencer_ = nullptr;
  void *page_ = nullptr;
  size_t size_;
  struct sigaction oldSegv_{};
  struct sigaction oldBus_{};
};
StoppingBlock *StoppingBlock::active_ = nullptr;

// Stopped and at `beat`, right after stop(), at the end of its block and in later blocks.
void checkStaysStopped(Sequencer &s, StoppingBlock &block, double beat) {
  CHECK(block.stops == 1);
  CHECK(!block.running);
  CHECK(block.position == beat);
  for (int i = 0; i < 3; ++i) {
    CHECK(!s.running());
    CHECK(s.positionBeats() == beat);
    block.render();
  }
}

void stopInsideABlockIsFinal() {
  Sequencer s(kRate);
  const int id = s.addSample(constant(96000, 0.5f));
  CHECK(schedule(s, {ev(1.0, id)}) == wp::kSeqOk);
  s.setBpm(120);
  CHECK(s.start(1.0) == wp::kSeqOk);
  StoppingBlock block(s);
  for (int i = 0; i < 75; ++i)
    block.render();
  CHECK(s.running());
  CHECK(s.positionBeats() == 2.5);
  block.renderStopping();
  checkStaysStopped(s, block, 2.5);
}

void stopInsideTheBlockOfAStartIsFinal() {
  Sequencer s(kRate);
  const int id = s.addSample(constant(96000, 0.5f));
  CHECK(schedule(s, {ev(1.0, id)}) == wp::kSeqOk);
  s.setBpm(120);
  StoppingBlock block(s);
  CHECK(s.start(2.0) == wp::kSeqOk);
  block.renderStopping(); // takes the start; the sequencer stood before, so stop() changes no flag
  checkStaysStopped(s, block, 1.0);
}

void startAfterAStopInsideABlock() {
  Sequencer s(kRate);
  const int id = s.addSample(constant(96000, 0.5f));
  CHECK(schedule(s, {ev(1.0, id)}) == wp::kSeqOk);
  s.setBpm(120);
  CHECK(s.start(1.0) == wp::kSeqOk);
  StoppingBlock block(s);
  block.render();
  block.renderStopping();
  CHECK(s.start(3.0) == wp::kSeqOk); // before the next block takes the stop
  for (int i = 1; i <= 3; ++i) {
    block.render();
    CHECK(s.running());
    CHECK(std::fabs(s.positionBeats() - (3.0 + i * 0.02)) < 1e-9);
  }
}
#endif

// ---- #188/AK11: error cases ----

void errorCases() {
  Sequencer s(kRate);
  CHECK(s.start(1.0) == wp::kSeqErrEmptyPlan);
  CHECK(s.start(0.5) == wp::kSeqErrInvalidArgument);
  CHECK(s.start(std::nan("")) == wp::kSeqErrInvalidArgument);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(1.0, id + 1)}) == wp::kSeqErrUnknownSample);
  CHECK(schedule(s, {ev(1.0, 0)}) == wp::kSeqErrUnknownSample);
  CHECK(schedule(s, {ev(0.5, id)}) == wp::kSeqErrInPast);
  CHECK(schedule(s, {ev(2.0, id)}, 3.0) == wp::kSeqErrInPast);
  CHECK(schedule(s, {ev(2.0, id, 0, 1.5f)}) == wp::kSeqErrInvalidArgument);
  CHECK(schedule(s, {ev(2.0, id, 0, -0.1f)}) == wp::kSeqErrInvalidArgument);
  CHECK(schedule(s, {ev(2.0, id, 0, 1.0f, 1.5f)}) == wp::kSeqErrInvalidArgument);
  CHECK(schedule(s, {ev(2.0, id, 0, 1.0f, 0.0f, -1.0)}) == wp::kSeqErrInvalidArgument);
  CHECK(schedule(s, {ev(std::nan(""), id)}) == wp::kSeqErrInvalidArgument);
  CHECK(schedule(s, {ev(2.0, id, 0, std::nanf(""))}) == wp::kSeqErrInvalidArgument);
  CHECK(s.schedule(std::nan(""), nullptr, 0) == wp::kSeqErrInvalidArgument);
  CHECK(s.schedule(1.0, nullptr, 1) == wp::kSeqErrInvalidArgument);
  CHECK(s.schedule(1.0, nullptr, -1) == wp::kSeqErrInvalidArgument);
  CHECK(s.start(1.0) == wp::kSeqErrEmptyPlan); // nothing of the above came through
  // Too many events.
  std::vector<SeqEvent> many(Sequencer::kMaxEvents + 1, ev(2.0, id));
  CHECK(schedule(s, many) == wp::kSeqErrInvalidArgument);
  many.pop_back();
  CHECK(schedule(s, many) == wp::kSeqOk);
  CHECK(schedule(s, {ev(1.0, id)}, 1.5) == wp::kSeqErrInPast);
  // Running without loop: an event before the position is in the past.
  CHECK(schedule(s, {ev(2.0, id)}) == wp::kSeqOk);
  s.setBpm(120);
  CHECK(s.start(1.0) == wp::kSeqOk);
  render(s, 36000); // beat 2.5
  CHECK(schedule(s, {ev(2.25, id)}, 2.0) == wp::kSeqErrInPast);
  CHECK(schedule(s, {ev(2.75, id)}, 2.0) == wp::kSeqOk);
  s.setLoop(1.0, 4.0); // with loop it plays in the next pass
  render(s, 1);
  CHECK(schedule(s, {ev(1.5, id)}, 1.0) == wp::kSeqOk);
  // A planned sample cannot be removed; unknown ids.
  CHECK(s.freeSample(id) == wp::kSeqErrSampleInUse);
  CHECK(s.freeSample(12345) == wp::kSeqErrUnknownSample);
  CHECK(s.freeSample(-3) == wp::kSeqErrUnknownSample);
  CHECK(s.clearFrom(1.0) == wp::kSeqOk);
  CHECK(s.freeSample(id) == wp::kSeqOk);
  CHECK(s.freeSample(id) == wp::kSeqErrUnknownSample);
  CHECK(schedule(s, {ev(5.0, id)}) == wp::kSeqErrUnknownSample);
  render(s, 1000);
}

void freedSampleFadesOut() {
  Sequencer s(kRate);
  const int id = s.addSample(constant(kRate));
  CHECK(schedule(s, {ev(1.0, id)}) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  auto out = render(s, 1000);
  CHECK(s.clearFrom(1.0) == wp::kSeqOk);
  CHECK(s.freeSample(id) == wp::kSeqOk);
  render(s, 1000, out);
  CHECK(out[2 * 1000] < 1.0f);
  CHECK(out[2 * (1000 + kFade + 1)] == 0.0f);
  CHECK(s.addSample(impulse()) > 0);
}

void stopFadesOut() {
  Sequencer s(kRate);
  const int id = s.addSample(constant(kRate));
  CHECK(schedule(s, {ev(1.0, id), ev(2.0, id)}) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  auto out = render(s, 1000);
  s.stop();
  render(s, 30000, out);
  CHECK(out[2 * 1000] < 1.0f);
  CHECK(out[2 * (1000 + kFade + 1)] == 0.0f);
  CHECK(onsets(out).back() <= 1000 + kFade); // beat 2 did not play
}

void voicesAreLimited() {
  Sequencer s(kRate);
  const int id = s.addSample(constant(1000, 0.001f));
  std::vector<SeqEvent> chord(Sequencer::kMaxVoices + 10, ev(1.0, id));
  CHECK(schedule(s, chord) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, 10);
  CHECK(std::fabs(out[0] - Sequencer::kMaxVoices * 0.001f) < 1e-4f);
}

void monoOutputIsLeftAlone() {
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(1.0, id)}) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  std::vector<float> mono(64, 0.0f);
  s.renderAdd(mono.data(), 64, 1);
  CHECK(std::all_of(mono.begin(), mono.end(), [](float v) { return v == 0.0f; }));
}

// ---- #197/AK3: cases the mutation run found untested ----

void sampleRateChangeAfterConstruction() {
  Sequencer s(kRate);
  s.setSampleRate(24000); // 120 BPM (the default) at 24 kHz: 12000 frames per beat
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(2.0, id)}) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, 15000);
  CHECK(onsets(out) == std::vector<long long>{12000});
}

void idsOfASlotDoNotRepeat() {
  // Freed and added again 300 times in the same slot: every id is new, an old one stays unknown.
  Sequencer s(kRate);
  std::set<int> seen;
  int first = 0;
  for (int k = 0; k < 300; ++k) {
    const int id = s.addSample(impulse(1));
    CHECK(id > 0);
    CHECK(seen.insert(id).second);
    if (k == 0)
      first = id;
    CHECK(s.freeSample(id) == wp::kSeqOk);
    render(s, 1);
  }
  CHECK(s.freeSample(first) == wp::kSeqErrUnknownSample);
}

void largestBeatsAndZeroVolumeAreValid() {
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(s.clearFrom(Sequencer::kMaxBeat) == wp::kSeqOk);
  CHECK(schedule(s, {ev(Sequencer::kMaxBeat, id)}) == wp::kSeqOk);
  CHECK(schedule(s, {ev(2.0, id, 0, 0.0f)}) == wp::kSeqOk);
  CHECK(schedule(s, {ev(2.0, id, 0, 1.0f, 0.0f, Sequencer::kMaxBeat)}) == wp::kSeqOk);
  CHECK(s.start(Sequencer::kMaxBeat) == wp::kSeqOk);
}

void eventAtTheCurrentPositionIsNotInThePast() {
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(1.0, id)}) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  auto out = render(s, 24000, 24000); // exactly up to beat 2
  CHECK(s.positionBeats() == 2.0);
  CHECK(schedule(s, {ev(2.0, id)}, 2.0) == wp::kSeqOk);
  render(s, 100, out);
  CHECK(onsets(out) == (std::vector<long long>{0, 24000}));
}

void loopUpToTheLargestBeatAllowsEarlierEvents() {
  // With the loop on, an event behind the position is not in the past: the loop comes back to it.
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(1.0, id)}) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  render(s, 50000); // beat ~3
  s.setLoop(1.0, Sequencer::kMaxBeat);
  CHECK(schedule(s, {ev(2.0, id)}, 2.0) == wp::kSeqOk);
}

void eventOnTheNextBlockStaysSilentAfterStop() {
  // The event falls on the first frame of the next block; a stop before that block keeps it silent.
  Sequencer s(kRate);
  const int id = s.addSample(constant(1000));
  CHECK(schedule(s, {ev(1.0 + 512.0 / 24000.0, id)}) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  auto out = render(s, 512, 512);
  s.stop();
  render(s, 2048, out, 512);
  CHECK(onsets(out).empty());
}

void eventRoundingOntoTheLoopEndPlaysAtTheJump() {
  // Beat 3 − half a frame falls on frame 48000, the loop end: it plays there, in every pass.
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(3.0 - 0.5 / 24000.0, id)}) == wp::kSeqOk);
  s.setLoop(1.0, 3.0);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, 100000);
  CHECK(onsets(out) == (std::vector<long long>{48000, 96000}));
}

void freeingOneSampleKeepsTheOthers() {
  Sequencer s(kRate);
  const int a = s.addSample(impulse());
  const int b = s.addSample(impulse());
  CHECK(s.freeSample(a) == wp::kSeqOk);
  render(s, 64);
  CHECK(schedule(s, {ev(2.0, b)}) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, 30000);
  CHECK(onsets(out) == std::vector<long long>{24000});
}

void dampedVoicesAreFreed() {
  // All voices play a long sample damped after 240 frames; once faded out, they are free again
  // for the event on beat 2.
  Sequencer s(kRate);
  const int lng = s.addSample(constant(10LL * kRate, 0.001f));
  const int id = s.addSample(impulse());
  std::vector<SeqEvent> plan(Sequencer::kMaxVoices, ev(1.0, lng, 0, 1.0f, 0.0f, 0.01));
  plan.push_back(ev(2.0, id));
  CHECK(schedule(s, plan) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, 30000);
  CHECK(out[2 * 24000] == 1.0f);
}

void tempoChangeOnABeatBetweenTwoFrames() {
  // 97 BPM at 44.1 kHz: beat 2 lies at frame 27278.35 and falls on frame 27279. A tempo change
  // right there applies from beat 2, so beat 3 follows one second (60 BPM) later.
  Sequencer s(44100);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(3.0, id)}) == wp::kSeqOk);
  s.setBpm(97);
  CHECK(s.start(1.0) == wp::kSeqOk);
  auto out = render(s, 27279, 27279);
  s.setBpm(60);
  render(s, 60000, out);
  CHECK(onsets(out) == std::vector<long long>{71379});
}

void replanKeepsTheEventsBeforeItsBeat() {
  // Replanning from beat 3 keeps beat 2, which has not played yet, and replaces beat 4 with beat 5.
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(2.0, id), ev(4.0, id)}) == wp::kSeqOk);
  CHECK(schedule(s, {ev(5.0, id)}, 3.0) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, 100000);
  CHECK(onsets(out) == (std::vector<long long>{24000, 96000}));
}

void restartAppliesAPendingTempoAtOnce() {
  // A tempo change while playing waits for the next beat; a restart on beat 1.5 applies it at once:
  // beat 2 follows half a beat at 60 BPM later.
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(2.0, id)}) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  render(s, 1000);
  s.setBpm(60);
  CHECK(s.start(1.5) == wp::kSeqOk);
  const auto out = render(s, 30000);
  CHECK(onsets(out) == std::vector<long long>{24000});
}

void stopAppliesAPendingTempo() {
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(1.0, id)}) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  render(s, 1000);
  s.setBpm(60);
  s.stop();
  render(s, 64);
  CHECK(s.bpm() == 60.0);
}

void eventOnTheLoopEndNeverPlays() {
  // Loop 1–3: beat 3 is the loop start again, an event on beat 3 itself is never reached.
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(2.0, id), ev(3.0, id)}) == wp::kSeqOk);
  s.setLoop(1.0, 3.0);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, 100000);
  CHECK(onsets(out) == (std::vector<long long>{24000, 72000}));
}

void rampWithStartEqualToTargetReturnsToIt() {
  // Start and target 100, the tempo set to 90 meanwhile: the next pass goes back to 100, not up
  // by a step.
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(1.0, id)}) == wp::kSeqOk);
  s.setRamp(true, 100, 100, 5, 1);
  s.setBpm(90);
  s.setLoop(1.0, 2.0);
  CHECK(s.start(1.0) == wp::kSeqOk);
  render(s, 33000); // one pass at 90 BPM: 32000 frames
  CHECK(s.loopPasses() == 1);
  CHECK(s.bpm() == 100.0);
}

void loopEndOneFrameBehindThePosition() {
  // The loop end (beat 2, frame 24000) lies one frame behind the position: the jump happens now,
  // at frame 24001, and beat 1 plays there.
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(1.0, id), ev(1.5, id)}) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  auto out = render(s, 24001, 24001);
  s.setLoop(1.0, 2.0);
  render(s, 13000, out);
  CHECK(onsets(out) == (std::vector<long long>{0, 12000, 24001, 36001}));
}

void simultaneousEventsKeepTheirOrder() {
  // One voice is left for two events on the same beat: the first of the list gets it.
  Sequencer s(kRate);
  const int busy = s.addSample(constant(kRate, 0.0f));
  const int a = s.addSample(impulse());
  std::vector<float> half = impulse();
  half[0] = half[1] = 0.5f;
  const int b = s.addSample(half);
  std::vector<SeqEvent> plan(Sequencer::kMaxVoices - 1, ev(1.0, busy));
  plan.push_back(ev(1.5, a));
  plan.push_back(ev(1.5, b));
  CHECK(schedule(s, plan) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, 13000);
  CHECK(out[2 * 12000] == 1.0f);
}

void rampAtTheLoopEndStepsFromTheNewStart() {
  // The ramp is switched on while playing; its start tempo applies on the next beat, which is the
  // loop end, and the pass there steps from it: 100 + 5.
  Sequencer s(kRate);
  const int id = s.addSample(impulse());
  CHECK(schedule(s, {ev(1.0, id)}) == wp::kSeqOk);
  s.setBpm(60);
  s.setLoop(1.0, 3.0);
  CHECK(s.start(1.0) == wp::kSeqOk);
  render(s, 90000); // beat 2.875
  s.setRamp(true, 100, 120, 5, 1);
  render(s, 10000);
  CHECK(s.loopPasses() == 1);
  CHECK(s.bpm() == 105.0);
}

// ---- #204: envelope per track ----

// The fade of #188 frame by frame: from the damping frame `dampAt` (and from `stopAt`, if >= 0) on,
// 5 ms are subtracted once per frame, in float, as the core did before #204. A constant sample of
// 0.5 at volume 1 and pan 0 sounds as 0.5 × fade, exactly.
std::vector<float> oldFade(long long frames, long long dampAt, long long stopAt) {
  const auto step = static_cast<float>(1.0 / (Sequencer::kFadeSeconds * kRate));
  std::vector<float> left(static_cast<size_t>(frames), 0.0f);
  float fade = 1.0f;
  for (long long k = 0; k < frames && fade > 0.0f; ++k) {
    if (k >= dampAt || (stopAt >= 0 && k >= stopAt))
      fade = std::max(0.0f, fade - step);
    left[static_cast<size_t>(k)] = 0.5f * fade;
  }
  return left;
}

std::vector<float> dampedHalf(long long stopAt, bool setDefault) {
  Sequencer s(kRate);
  if (setDefault)
    CHECK(s.setTrackEnvelope(0, 0.0, Sequencer::kFadeSeconds, Sequencer::kCurveLinear) ==
          wp::kSeqOk);
  const int id = s.addSample(constant(kRate, 0.5f));
  CHECK(schedule(s, {ev(1.0, id, 0, 1.0f, 0.0f, 0.5)}) == wp::kSeqOk); // damped at 12000
  CHECK(s.start(1.0) == wp::kSeqOk);
  std::vector<float> out;
  if (stopAt >= 0) {
    render(s, stopAt, out, 100);
    s.stop();
  }
  render(s, 13000 - static_cast<long long>(out.size() / 2), out, 100);
  std::vector<float> left;
  for (size_t k = 0; k < out.size(); k += 2)
    left.push_back(out[k]);
  return left;
}

void withoutEnvelopeTheOutputIsUnchanged() {
  // #204/AK4: damping (and a stop before or during it) fades exactly as before, sample for sample;
  // setting the default envelope explicitly changes nothing either.
  for (const long long stopAt : {-1LL, 11900LL, 12100LL}) {
    CHECK(dampedHalf(stopAt, false) == oldFade(13000, 12000, stopAt));
    CHECK(dampedHalf(stopAt, true) == oldFade(13000, 12000, stopAt));
  }
}

std::vector<float> sine(double hz, long long frames, float amp = 0.5f) {
  std::vector<float> s(static_cast<size_t>(frames) * 2);
  for (long long k = 0; k < frames; ++k)
    s[static_cast<size_t>(2 * k)] = s[static_cast<size_t>(2 * k + 1)] =
        amp * static_cast<float>(
                  std::sin(2.0 * 3.14159265358979323846 * hz * static_cast<double>(k) / kRate));
  return s;
}

// Left channel of one event of `sample` (volume 1, pan 0, 120 BPM: a beat is 24000 frames) on
// track 0 with the given envelope; `curve` < 0 leaves the default.
std::vector<float> playEnveloped(const std::vector<float> &sample, double length, double attack,
                                 double release, int curve, long long frames) {
  Sequencer s(kRate);
  if (curve >= 0)
    CHECK(s.setTrackEnvelope(0, attack, release, curve) == wp::kSeqOk);
  const int id = s.addSample(sample);
  CHECK(schedule(s, {ev(1.0, id, 0, 1.0f, 0.0f, length)}) == wp::kSeqOk);
  s.setBpm(120);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, frames, 333);
  std::vector<float> left;
  for (size_t k = 0; k < out.size(); k += 2)
    left.push_back(out[k]);
  return left;
}

void envelopeCurves() {
  // #204/AK1: the three curves, as in wp_core.h
  for (const double x : {0.0, 0.1, 0.25, 0.5, 0.75, 0.9, 1.0}) {
    CHECK(std::fabs(Sequencer::fadeOut(Sequencer::kCurveLinear, x) - (1 - x)) < 1e-12);
    CHECK(std::fabs(Sequencer::fadeOut(Sequencer::kCurveParabola, x) - (1 - x) * (1 - x)) < 1e-12);
    CHECK(std::fabs(Sequencer::fadeOut(Sequencer::kCurveSCurve, x) -
                    0.5 * (1 + std::cos(3.14159265358979323846 * x))) < 1e-12);
  }
  CHECK(Sequencer::fadeOut(Sequencer::kCurveParabola, -1.0) == 1.0); // x is clamped to 0 … 1
  CHECK(Sequencer::fadeOut(Sequencer::kCurveSCurve, 2.0) == 0.0);
}

void envelopeArgumentsAreCheckedAndClamped() {
  // #204/AK1: unknown track or curve and times that are not numbers are rejected and change
  // nothing; times out of range are clamped.
  Sequencer s(kRate);
  const double nan = std::nan("");
  CHECK(s.setTrackEnvelope(-1, 0.0, 0.03, Sequencer::kCurveLinear) == wp::kSeqErrInvalidArgument);
  CHECK(s.setTrackEnvelope(Sequencer::kTracks, 0.0, 0.03, Sequencer::kCurveLinear) ==
        wp::kSeqErrInvalidArgument);
  CHECK(s.setTrackEnvelope(0, 0.0, 0.03, -1) == wp::kSeqErrInvalidArgument);
  CHECK(s.setTrackEnvelope(0, 0.0, 0.03, Sequencer::kCurveSCurve + 1) ==
        wp::kSeqErrInvalidArgument);
  CHECK(s.setTrackEnvelope(0, nan, 0.03, Sequencer::kCurveLinear) == wp::kSeqErrInvalidArgument);
  CHECK(s.setTrackEnvelope(0, 0.0, nan, Sequencer::kCurveLinear) == wp::kSeqErrInvalidArgument);
  CHECK(s.setTrackEnvelope(Sequencer::kTracks - 1, 0.0, 0.03, Sequencer::kCurveSCurve) ==
        wp::kSeqOk);
  // Nothing rejected changed the default of track 0.
  const auto half = constant(kRate, 0.5f);
  CHECK(playEnveloped(half, 0.5, 0, 0, -1, 13000) == oldFade(13000, 12000, -1));

  // Release below the minimum: 1 ms = 48 frames, linear; frame k after damping is 1 − (k+1)/48.
  auto out = playEnveloped(half, 0.5, 0.0, -1.0, Sequencer::kCurveLinear, 13000);
  CHECK(out[0] == 0.5f); // a negative attack is none
  CHECK(std::fabs(out[12000] - 0.5f * (1 - 1.0 / 48)) < 1e-6f);
  CHECK(std::fabs(out[12046] - 0.5f * (1 - 47.0 / 48)) < 1e-6f);
  CHECK(out[12047] == 0.0f);
  // Release above the maximum: 0.5 s = 24000 frames.
  out = playEnveloped(half, 0.5, 0.0, 9.0, Sequencer::kCurveLinear, 40000);
  CHECK(std::fabs(out[12000 + 11999] - 0.25f) < 1e-6f);
  CHECK(out[12000 + 23998] > 0.0f);
  CHECK(out[12000 + 23999] == 0.0f);
  // Attack above the maximum: 0.1 s = 4800 frames.
  out = playEnveloped(half, 0.0, 9.0, 0.03, Sequencer::kCurveLinear, 6000);
  CHECK(out[0] == 0.0f);
  CHECK(std::fabs(out[2400] - 0.25f) < 1e-6f);
  CHECK(out[4799] < 0.5f);
  CHECK(out[4800] == 0.5f);
  // Release of exactly 5 ms in another curve is that curve, not the fade of #188.
  out = playEnveloped(half, 0.5, 0.0, Sequencer::kFadeSeconds, Sequencer::kCurveParabola, 13000);
  CHECK(std::fabs(out[12119] - 0.5f * 0.25f) < 1e-6f);
  // A full queue is reported.
  Sequencer full(kRate);
  int busy = 0;
  for (size_t k = 0; k < Sequencer::kQueueCapacity + 10; ++k)
    busy += full.setTrackEnvelope(0, 0.0, 0.03, Sequencer::kCurveLinear) == wp::kSeqErrBusy;
  CHECK(busy > 0);
}

void releaseFollowsTimeAndCurve() {
  // #204/AK2: a sine of one beat is damped at frame 24000 and then fades out over the release time
  // of the track in its curve, within 1e-4 of the formula; after that it is silent.
  const auto tone = sine(441, 2 * kRate);
  for (const int curve :
       {Sequencer::kCurveLinear, Sequencer::kCurveParabola, Sequencer::kCurveSCurve}) {
    for (const double release : {0.002, 0.03, 0.2}) {
      const auto out = playEnveloped(tone, 1.0, 0.0, release, curve, 24000 + 12000);
      const auto n = static_cast<long long>(std::llround(release * kRate));
      double worst = 0;
      for (long long k = 0; k < 24000; ++k)
        worst = std::max(worst, std::fabs(static_cast<double>(out[static_cast<size_t>(k)]) -
                                          tone[static_cast<size_t>(2 * k)]));
      for (long long k = 0; k < n; ++k) {
        const double want = tone[static_cast<size_t>(2 * (24000 + k))] *
                            Sequencer::fadeOut(curve, static_cast<double>(k + 1) / n);
        worst = std::max(worst, std::fabs(out[static_cast<size_t>(24000 + k)] - want));
      }
      CHECK(worst < 1e-4);
      bool silent = true;
      for (size_t k = static_cast<size_t>(24000 + n); k < out.size(); ++k)
        silent = silent && out[k] == 0.0f;
      CHECK(silent);
    }
  }
}

void attackFollowsTimeAndCurve() {
  // #204/AK3: the first frame is silent, then the sample rises over the attack time in the curve,
  // mirrored, within 1e-4 of the formula; after it the sample plays unchanged.
  const auto tone = sine(441, kRate);
  for (const int curve :
       {Sequencer::kCurveLinear, Sequencer::kCurveParabola, Sequencer::kCurveSCurve}) {
    for (const double attack : {0.001, 0.01, 0.02}) {
      const auto out = playEnveloped(tone, 0.0, attack, 0.03, curve, 4000);
      const auto a = static_cast<long long>(std::llround(attack * kRate));
      CHECK(out[0] == 0.0f);
      double worst = 0;
      for (long long k = 0; k < 4000; ++k) {
        const double gain = k < a ? Sequencer::fadeOut(curve, 1.0 - static_cast<double>(k) / a) : 1;
        worst = std::max(worst, std::fabs(out[static_cast<size_t>(k)] -
                                          tone[static_cast<size_t>(2 * k)] * gain));
      }
      CHECK(worst < 1e-4);
    }
  }
  // Rising: a constant level grows frame by frame up to the full level.
  const auto out =
      playEnveloped(constant(kRate, 0.5f), 0.0, 0.01, 0.03, Sequencer::kCurveParabola, 600);
  bool rising = true;
  for (size_t k = 1; k < 480; ++k)
    rising = rising && out[k] > out[k - 1];
  CHECK(rising);
  CHECK(std::fabs(out[240] - 0.5f * 0.25f) < 1e-6f); // (240/480)²
  CHECK(out[480] == 0.5f);
}

void envelopeChangeAppliesFromTheNextOnsetOrDamping() {
  // #204/AK5: a change while playing applies to the next onset (attack) and the next damping
  // (release); a sample already fading out keeps its curve. No gap and no click.
  Sequencer s(kRate);
  const int id = s.addSample(constant(kRate, 0.5f));
  // Beat 1: damped at 12000 frames; beat 2: onset at 24000, damped at 36000.
  CHECK(schedule(s, {ev(1.0, id, 0, 1.0f, 0.0f, 0.5), ev(2.0, id, 1, 1.0f, 0.0f, 0.5)}) ==
        wp::kSeqOk);
  s.setBpm(120);
  CHECK(s.setTrackEnvelope(0, 0.0, 0.1, Sequencer::kCurveParabola) == wp::kSeqOk);
  CHECK(s.start(1.0) == wp::kSeqOk);
  auto out = render(s, 6000);
  // Changed after the onset, before the damping: the damping at 12000 takes the new release.
  CHECK(s.setTrackEnvelope(0, 0.02, 0.05, Sequencer::kCurveLinear) == wp::kSeqOk);
  render(s, 6500, out); // up to frame 12500, inside the release of 2400 frames
  // Changed while fading out: that sample keeps its linear 50 ms.
  CHECK(s.setTrackEnvelope(0, 0.0, 0.002, Sequencer::kCurveSCurve) == wp::kSeqOk);
  // Track 1 gets an attack after the change before its onset.
  CHECK(s.setTrackEnvelope(1, 0.01, 0.002, Sequencer::kCurveLinear) == wp::kSeqOk);
  render(s, 30000, out);
  const auto at = [&](long long k) { return out[static_cast<size_t>(2 * k)]; };
  CHECK(at(0) == 0.5f); // the attack set later does not reach the sample playing
  CHECK(at(11999) == 0.5f);
  for (const long long k : {0LL, 499LL, 501LL, 1000LL, 2398LL})
    CHECK(std::fabs(at(12000 + k) - 0.5f * (1 - static_cast<float>(k + 1) / 2400)) < 1e-6f);
  CHECK(at(12000 + 2399) == 0.0f);
  CHECK(at(24000) == 0.0f); // attack of track 1: 10 ms
  CHECK(std::fabs(at(24240) - 0.25f) < 1e-6f);
  CHECK(at(24480) == 0.5f);
  CHECK(std::fabs(at(36000) - 0.5f * (1 - 1.0f / 96)) < 1e-6f); // its release: 2 ms linear
  CHECK(at(36096) == 0.0f);
  float maxStep = 0;
  for (size_t k = 2; k < out.size(); k += 2)
    maxStep = std::max(maxStep, std::fabs(out[k] - out[k - 2]));
  CHECK(maxStep <= 0.5f / 96 + 1e-6f); // no jump larger than the steepest fade
}

void releasedVoicesAreFreedAtTheEnd() {
  // #204/AK2: a voice is free once its release is over. All voices fade out over 1 ms (48 frames)
  // from frame 12000; the last fades end with frame 12047, so a sample on frame 12049 finds a free
  // voice (blocks of one frame: voices start before the frame is mixed).
  Sequencer s(kRate);
  CHECK(s.setTrackEnvelope(0, 0.0, 0.001, Sequencer::kCurveLinear) == wp::kSeqOk);
  const int held = s.addSample(constant(kRate, 0.001f));
  const int click = s.addSample(impulse());
  std::vector<SeqEvent> plan(Sequencer::kMaxVoices, ev(1.0, held, 0, 1.0f, 0.0f, 0.5));
  plan.push_back(ev(1.0 + 12049.0 / 24000.0, click, 1));
  CHECK(schedule(s, plan) == wp::kSeqOk);
  s.setBpm(120);
  CHECK(s.start(1.0) == wp::kSeqOk);
  const auto out = render(s, 12100, 1);
  CHECK(out[2 * 12047] == 0.0f);
  CHECK(out[2 * 12049] == 1.0f);
}

double energyAbove(const std::vector<float> &left, long long centre, double hz) {
  // Power above `hz` in a Hann window of 4096 frames around `centre`.
  constexpr int n = 4096;
  constexpr double pi = 3.14159265358979323846;
  std::vector<double> w(n);
  for (int k = 0; k < n; ++k)
    w[static_cast<size_t>(k)] =
        left[static_cast<size_t>(centre - n / 2 + k)] * 0.5 * (1 - std::cos(2 * pi * k / n));
  double power = 0;
  for (int bin = static_cast<int>(std::ceil(hz * n / kRate)); bin <= n / 2; ++bin) {
    double re = 0, im = 0;
    for (int k = 0; k < n; ++k) {
      re += w[static_cast<size_t>(k)] * std::cos(2 * pi * bin * k / n);
      im -= w[static_cast<size_t>(k)] * std::sin(2 * pi * bin * k / n);
    }
    power += re * re + im * im;
  }
  return power;
}

void softReleaseHasLessHighFrequencies() {
  // #204/AK6: a 41-Hz sine damped after 0.5 s: with 30 ms in a parabola the energy above 500 Hz
  // around the damping point is at least 20 dB below that of the default 5 ms linear.
  const auto bass = sine(41, kRate);
  const auto hard = playEnveloped(bass, 1.0, 0.0, 0.0, -1, 30000);
  const auto soft = playEnveloped(bass, 1.0, 0.0, 0.03, Sequencer::kCurveParabola, 30000);
  const double ratio =
      10 * std::log10(energyAbove(soft, 24000, 500) / energyAbove(hard, 24000, 500));
  std::printf("  #204/AK6 energy above 500 Hz: %.1f dB\n", ratio);
  CHECK(ratio <= -20.0);
}

} // namespace

int main() {
  const std::vector<std::pair<std::string, std::function<void()>>> tests = {
      {"#188/AK1 samplesGetIds", samplesGetIds},
      {"#188/AK1 sampleSlotsAreLimitedAndReused", sampleSlotsAreLimitedAndReused},
      {"#188/AK2 eventOnBeatTwoStartsAtFrame24000", eventOnBeatTwoStartsAtFrame24000},
      {"#188/AK2 fractionalBeatsAndSwing", fractionalBeatsAndSwing},
      {"#188/AK2 startAtALaterBeat", startAtALaterBeat},
      {"#188/AK2 sameOutputWithAnyBlockSize", sameOutputWithAnyBlockSize},
      {"#188/AK2 volumeAndPan", volumeAndPan},
      {"#188/AK2 lengthDampsTheSample", lengthDampsTheSample},
      {"#188/AK3 tracksMuteAndVolumeGlideWithin10ms", tracksMuteAndVolumeGlideWithin10ms},
      {"#208/AK1 #208/AK2 sixteenTracksSoundOnTheirOwn", sixteenTracksSoundOnTheirOwn},
      {"#188/AK4 loopRepeatsSeamlessly", loopRepeatsSeamlessly},
      {"#188/AK4 loopWithFractionalFramesHasNoDoubleOrMissingEvent",
       loopWithFractionalFramesHasNoDoubleOrMissingEvent},
      {"#188/AK4 loopOffAndInvalid", loopOffAndInvalid},
      {"#188/AK4 loopSetBehindThePositionJumpsToItsStart", loopSetBehindThePositionJumpsToItsStart},
      {"#188/AK5 tempoChangeAppliesFromTheNextBeat", tempoChangeAppliesFromTheNextBeat},
      {"#188/AK5 tempoIsClampedAndAppliesAtOnceWhenStopped",
       tempoIsClampedAndAppliesAtOnceWhenStopped},
      {"#188/AK5 tempoChangeExactlyOnABeat", tempoChangeExactlyOnABeat},
      {"#188/AK5 rampPerLoopPass", rampPerLoopPass},
      {"#188/AK6 replanFromABeatWithoutGap", replanFromABeatWithoutGap},
      {"#188/AK7 positionInBeats", positionInBeats},
#ifdef WP_TEST_STOP_INSIDE_BLOCK
      {"#222/AK1 stopInsideABlockIsFinal", stopInsideABlockIsFinal},
      {"#222/AK2 stopInsideTheBlockOfAStartIsFinal", stopInsideTheBlockOfAStartIsFinal},
      {"#222/AK3 startAfterAStopInsideABlock", startAfterAStopInsideABlock},
#endif
      {"#188/AK11 errorCases", errorCases},
      {"#188/AK11 freedSampleFadesOut", freedSampleFadesOut},
      {"#188/AK11 stopFadesOut", stopFadesOut},
      {"#188/AK11 voicesAreLimited", voicesAreLimited},
      {"#188/AK11 monoOutputIsLeftAlone", monoOutputIsLeftAlone},
      {"#197/AK3 sampleRateChangeAfterConstruction", sampleRateChangeAfterConstruction},
      {"#197/AK3 idsOfASlotDoNotRepeat", idsOfASlotDoNotRepeat},
      {"#197/AK3 largestBeatsAndZeroVolumeAreValid", largestBeatsAndZeroVolumeAreValid},
      {"#197/AK3 eventAtTheCurrentPositionIsNotInThePast", eventAtTheCurrentPositionIsNotInThePast},
      {"#197/AK3 loopUpToTheLargestBeatAllowsEarlierEvents",
       loopUpToTheLargestBeatAllowsEarlierEvents},
      {"#197/AK3 eventOnTheNextBlockStaysSilentAfterStop", eventOnTheNextBlockStaysSilentAfterStop},
      {"#197/AK3 eventRoundingOntoTheLoopEndPlaysAtTheJump",
       eventRoundingOntoTheLoopEndPlaysAtTheJump},
      {"#197/AK3 freeingOneSampleKeepsTheOthers", freeingOneSampleKeepsTheOthers},
      {"#197/AK3 dampedVoicesAreFreed", dampedVoicesAreFreed},
      {"#197/AK3 tempoChangeOnABeatBetweenTwoFrames", tempoChangeOnABeatBetweenTwoFrames},
      {"#197/AK3 replanKeepsTheEventsBeforeItsBeat", replanKeepsTheEventsBeforeItsBeat},
      {"#197/AK3 rampAtTheLoopEndStepsFromTheNewStart", rampAtTheLoopEndStepsFromTheNewStart},
      {"#197/AK3 restartAppliesAPendingTempoAtOnce", restartAppliesAPendingTempoAtOnce},
      {"#197/AK3 stopAppliesAPendingTempo", stopAppliesAPendingTempo},
      {"#197/AK3 eventOnTheLoopEndNeverPlays", eventOnTheLoopEndNeverPlays},
      {"#197/AK3 rampWithStartEqualToTargetReturnsToIt", rampWithStartEqualToTargetReturnsToIt},
      {"#197/AK3 loopEndOneFrameBehindThePosition", loopEndOneFrameBehindThePosition},
      {"#197/AK3 simultaneousEventsKeepTheirOrder", simultaneousEventsKeepTheirOrder},
      {"#204/AK1 envelopeCurves", envelopeCurves},
      {"#204/AK1 envelopeArgumentsAreCheckedAndClamped", envelopeArgumentsAreCheckedAndClamped},
      {"#204/AK2 releaseFollowsTimeAndCurve", releaseFollowsTimeAndCurve},
      {"#204/AK2 releasedVoicesAreFreedAtTheEnd", releasedVoicesAreFreedAtTheEnd},
      {"#204/AK3 attackFollowsTimeAndCurve", attackFollowsTimeAndCurve},
      {"#204/AK4 withoutEnvelopeTheOutputIsUnchanged", withoutEnvelopeTheOutputIsUnchanged},
      {"#204/AK5 envelopeChangeAppliesFromTheNextOnsetOrDamping",
       envelopeChangeAppliesFromTheNextOnsetOrDamping},
      {"#204/AK6 softReleaseHasLessHighFrequencies", softReleaseHasLessHighFrequencies},
  };
  for (auto &[name, fn] : tests) {
    const int before = failures;
    fn();
    std::printf("%s %s\n", failures == before ? "ok  " : "FAIL", name.c_str());
  }
  std::printf("%d checks, %d failures\n", checks, failures);
  return failures == 0 ? 0 : 1;
}
