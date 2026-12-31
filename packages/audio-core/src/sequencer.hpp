// Sample sequencer (#188): plays short samples at planned beats, mixed exactly to the sample. The
// core knows no chords or songs: the caller loads samples (stereo at the core's rate) and schedules
// events (beat, sample, volume, pan, optional length). Beats count from 1 like musicians count:
// beat 1.0 is the start. A tempo change applies from the next whole beat; samples keep their pitch.
//
// Control functions run on any thread (serialized by a mutex that the audio thread never takes);
// they reach the audio thread through a lock-free queue. renderAdd() neither allocates nor frees
// nor locks: replaced plans and removed samples go back through a second queue and are freed by
// collectGarbage() on a control thread.
#pragma once

#include <atomic>
#include <cstdint>
#include <memory>
#include <mutex>
#include <vector>

#include "command_queue.hpp"

namespace wp {

// Error codes of the sequencer, the same as WP_ERR_* in wp_core.h.
enum SeqError {
  kSeqOk = 0,
  kSeqErrInvalidArgument = -1,
  kSeqErrOutOfMemory = -5,
  kSeqErrBusy = -8,
  kSeqErrUnknownSample = -14,
  kSeqErrInPast = -15,
  kSeqErrEmptyPlan = -16,
  kSeqErrSampleInUse = -17,
};

// One planned sample, the same layout as wp_seq_event in wp_core.h.
struct SeqEvent {
  double beat = 1.0;   // when it starts, from 1.0
  double length = 0.0; // in beats, then damped; 0 = the whole sample
  float volume = 1.0f; // 0–1
  float pan = 0.0f;    // −1 (left only) … 0 (unchanged) … 1 (right only)
  int sample = 0;      // id from addSample()
  int track = 0;       // 0 … kTracks − 1
};

class Sequencer {
public:
  static constexpr int kTracks = 16;
  static constexpr int kMaxSamples = 256;
  static constexpr int kMaxVoices = 128;
  static constexpr int kMaxEvents = 65536;
  static constexpr double kMinBpm = 20.0;
  static constexpr double kMaxBpm = 300.0;
  static constexpr double kFirstBeat = 1.0;
  static constexpr double kMaxBeat = 1e6;
  static constexpr double kMinLoopBeats = 1.0;
  // Track volume and mute glide, damping and stop fade out over this time.
  static constexpr double kFadeSeconds = 0.005;
  // #204: envelope per track. Damping fades out over the release time in the track's curve, a
  // sample fades in over the attack time in the same curve, mirrored. Without a call: release
  // kFadeSeconds, linear, no attack (the fade of #188, unchanged frame by frame).
  enum Curve { kCurveLinear = 0, kCurveParabola = 1, kCurveSCurve = 2 };
  static constexpr double kMaxAttackSeconds = 0.1;
  static constexpr double kMinReleaseSeconds = 0.001;
  static constexpr double kMaxReleaseSeconds = 0.5;
  static constexpr size_t kQueueCapacity = 1024;

  explicit Sequencer(int sampleRate = 48000);
  ~Sequencer();
  Sequencer(const Sequencer &) = delete;
  Sequencer &operator=(const Sequencer &) = delete;

  // Only while renderAdd() is not running.
  void setSampleRate(int sampleRate);
  int sampleRate() const { return sampleRate_; }

  // Takes a sample (interleaved stereo at the sample rate). > 0 = id, else kSeqErrInvalidArgument
  // (empty or odd length), kSeqErrOutOfMemory (all kMaxSamples in use) or kSeqErrBusy.
  int addSample(std::vector<float> stereo);
  // kSeqOk, kSeqErrUnknownSample or kSeqErrSampleInUse (events still use it). Voices that still
  // sound fade out.
  int freeSample(int id);

  // Replaces every event from fromBeat on by `events` (sorted here, ties keep their order). The
  // whole list is checked first; an error leaves the plan as it was. kSeqOk,
  // kSeqErrInvalidArgument (fromBeat, track, volume, pan, length or beat not a valid number, more
  // than kMaxEvents), kSeqErrUnknownSample, kSeqErrInPast (an event before kFirstBeat, before
  // fromBeat or, while running without loop, before the current position) or kSeqErrBusy.
  int schedule(double fromBeat, const SeqEvent *events, int count);
  int clearFrom(double fromBeat) { return schedule(fromBeat, nullptr, 0); }

  // Starts at `beat` (>= kFirstBeat). kSeqOk, kSeqErrInvalidArgument, kSeqErrEmptyPlan or
  // kSeqErrBusy.
  int start(double beat);
  // Sounding samples fade out. #222: final at once, also for a block being rendered: running()
  // stays false and the position stays until the next start().
  void stop();
  bool running() const { return (state_.load() & kRunningBit) != 0; }

  static double clampBpm(double bpm);
  // Applies from the next whole beat while running, at once otherwise.
  void setBpm(double bpm);
  double bpm() const { return publishedBpm_.load(); }

  // Repeats [a, b) beats; b − a < kMinLoopBeats, a < kFirstBeat or NaN switches the loop off.
  void setLoop(double a, double b);
  // Loop passes since the core started; only the difference of two readings counts.
  long long loopPasses() const { return publishedPasses_.load(); }

  // Tempo increase per loop pass, like Metronome::setRamp: every `everyPasses` passes by stepBpm up
  // to targetBpm, which holds one step, then back to startBpm. Enabling sets the tempo to startBpm.
  void setRamp(bool enabled, double startBpm, double targetBpm, double stepBpm, int everyPasses);

  void setTrackVolume(int track, float volume); // 0–1
  void setTrackMute(int track, bool muted);
  // #204: attack 0–kMaxAttackSeconds and release kMinReleaseSeconds–kMaxReleaseSeconds (clamped)
  // in one of the curves. Applies from the next onset or the next damping; a sample that already
  // fades out keeps its curve. kSeqOk, kSeqErrInvalidArgument (track or curve unknown, a time not a
  // number; nothing changes) or kSeqErrBusy.
  int setTrackEnvelope(int track, double attackSeconds, double releaseSeconds, int curve);
  // Gain of a fade out at x (0 … 1 over the release time): 1 at 0, 0 at 1. A fade in at x is
  // fadeOut(curve, 1 − x).
  static double fadeOut(int curve, double x);

  // Beat of the frame after the last rendered block (ahead of the audible one by the output
  // latency).
  double positionBeats() const { return positions_[slotIn(state_.load())].load(); }

  // Frees replaced plans and removed samples. Not on the audio thread.
  void collectGarbage();

  // Audio thread: adds the sequencer to `out` (interleaved, `channels` >= 2, first two used).
  void renderAdd(float *out, int frames, int channels);

private:
  struct Sample {
    std::vector<float> data;
    long long frames = 0;
    int slot = 0;
  };
  struct Plan {
    std::vector<SeqEvent> events;
  };
  struct Command {
    enum Type : unsigned char {
      AddSample,
      FreeSample,
      SetPlan,
      Start,
      Stop,
      Bpm,
      Loop,
      Ramp,
      TrackVolume,
      TrackMute,
      TrackEnvelope
    } type = Stop;
    double a = 0, b = 0, c = 0;
    int i = 0, j = 0;
    Sample *sample = nullptr;
    Plan *plan = nullptr;
  };
  struct Garbage {
    Sample *sample = nullptr;
    Plan *plan = nullptr;
  };
  struct Voice {
    const Sample *sample = nullptr;
    int slot = -1; // -1 = free
    int track = 0;
    int delay = 0;
    long long pos = 0;
    long long dampAt = 0;
    float gainL = 0, gainR = 0;
    float fade = 1.0f; // stop, removal and the fade of #188: 5 ms per step
    bool releasing = false;
    // #204: attack taken at the onset, release at the damping frame
    long long attack = 0;
    int attackCurve = kCurveLinear;
    long long release = 0; // 0: damping steps `fade` like #188
    int releaseCurve = kCurveLinear;
  };
  enum class Boundary { None, Loop, Tempo };

  bool send(const Command &c);
  void collectLocked();
  int idOf(int slot) const;
  int slotOf(int id) const;

  // Audio thread
  void applyCommands();
  void apply(const Command &c);
  void retire(Sample *s, Plan *p);
  double frameAt(double beat) const;
  double beatAt(double frame) const;
  long long trigger(double beat) const;
  size_t firstPending() const;
  void startVoice(const SeqEvent &e, int delay);
  void triggerUntil(double boundary, long long chunkEnd);
  void crossBoundary(Boundary kind, double beat);
  void rampStep();
  void setTempo(double bpm);
  void mix(float *out, int frames, int channels);
  float envelope(Voice &v);
  void retireDyingSlots();

  int sampleRate_;
  float fadeStep_ = 0;

  // Control side (controlMutex_)
  std::mutex controlMutex_;
  std::vector<int> slotIds_;       // 0 = free
  std::vector<bool> slotRetiring_; // freed, not yet back from the audio thread
  int generation_ = 0;
  std::vector<SeqEvent> events_; // mirror of the plan sent last
  bool loopOn_ = false;

  CommandQueue<Command> commands_{kQueueCapacity};
  CommandQueue<Garbage> garbage_{4 * kQueueCapacity};

  // Audio thread
  std::vector<Sample *> samples_;
  std::vector<bool> dying_;
  int dyingCount_ = 0;
  Plan *plan_ = nullptr;
  size_t cursor_ = 0;
  bool running_ = false;
  long long now_ = 0;   // frames rendered while running
  double segFrame_ = 0; // the segment: beat segBeat_ falls on frame segFrame_ …
  double segBeat_ = 1.0;
  double bpm_ = 120.0;    // … and beats follow at this tempo
  double fpb_ = 24000.0;  // frames per beat
  double pendingBpm_ = 0; // > 0: applies at the next whole beat
  bool loop_ = false;
  double loopA_ = 1.0, loopB_ = 1.0;
  long long passes_ = 0;
  bool rampOn_ = false;
  double rampStart_ = 0, rampTarget_ = 0, rampStep_ = 0;
  int rampEvery_ = 1, passesSinceChange_ = 0;
  float trackTarget_[kTracks];
  float trackVolume_[kTracks];
  bool trackMuted_[kTracks];
  float trackGain_[kTracks];
  double trackAttack_[kTracks];  // #204: seconds
  double trackRelease_[kTracks]; // seconds; 0: the fade of #188
  int trackCurve_[kTracks];
  Voice voices_[kMaxVoices];

  // #222: running, the valid one of positions_ and the number of stops change as one value. The
  // audio thread writes the position to the other slot and publishes only if no stop() came since
  // the block began, so a stop() during the block wins.
  static constexpr uint64_t kRunningBit = 1;
  static constexpr uint64_t kSlotBit = 2;
  static constexpr uint64_t kOneStop = 4; // the bits from here on count the stops
  static size_t slotIn(uint64_t state) { return (state & kSlotBit) != 0 ? 1 : 0; }
  static_assert(std::atomic<uint64_t>::is_always_lock_free, "atomic<uint64_t> must be lock-free");
  std::atomic<uint64_t> state_{0};
  std::atomic<double> positions_[2] = {1.0, 1.0};
  std::atomic<double> publishedBpm_{120.0};
  std::atomic<long long> publishedPasses_{0};
};

} // namespace wp
