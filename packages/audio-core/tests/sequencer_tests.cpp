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
  CHECK(out[2 * 999] == 0.5f);      // left: track 0 only (track 7 is panned right)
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
  };
  for (auto &[name, fn] : tests) {
    const int before = failures;
    fn();
    std::printf("%s %s\n", failures == before ? "ok  " : "FAIL", name.c_str());
  }
  std::printf("%d checks, %d failures\n", checks, failures);
  return failures == 0 ? 0 : 1;
}
