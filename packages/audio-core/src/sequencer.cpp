// Sample sequencer (#188), see sequencer.hpp.
#include "sequencer.hpp"

#include <algorithm>
#include <cmath>
#include <limits>
#include <new>
#include <utility>

namespace wp {

namespace {

// An event falls on the first frame at or after its exact time; this tolerance (in frames) keeps
// rounding of exact beats (beat 2 at 120 BPM and 48 kHz = frame 24000) on their frame.
constexpr double kFrameEps = 1e-6;
constexpr double kInf = std::numeric_limits<double>::infinity();

bool finite(double v) { return std::isfinite(v); }

constexpr double kPi = 3.14159265358979323846;

} // namespace

Sequencer::Sequencer(int sampleRate)
    : sampleRate_(sampleRate), slotIds_(kMaxSamples, 0), slotRetiring_(kMaxSamples, false),
      samples_(kMaxSamples, nullptr), dying_(kMaxSamples, false) {
  for (int t = 0; t < kTracks; ++t) {
    trackTarget_[t] = 1.0f;
    trackVolume_[t] = 1.0f;
    trackMuted_[t] = false;
    trackGain_[t] = 1.0f;
    trackAttack_[t] = 0.0;
    trackRelease_[t] = 0.0;
    trackCurve_[t] = kCurveLinear;
  }
  setSampleRate(sampleRate);
}

Sequencer::~Sequencer() {
  Command c;
  while (commands_.pop(c)) {
    delete c.sample;
    delete c.plan;
  }
  collectGarbage();
  for (Sample *s : samples_)
    delete s;
  delete plan_;
}

void Sequencer::setSampleRate(int sampleRate) {
  sampleRate_ = std::max(sampleRate, 1);
  fadeStep_ = static_cast<float>(1.0 / (kFadeSeconds * sampleRate_));
  fpb_ = sampleRate_ * 60.0 / bpm_;
}

bool Sequencer::send(const Command &c) { return commands_.push(c); }

int Sequencer::idOf(int slot) const { return slotIds_[static_cast<size_t>(slot)]; }

int Sequencer::slotOf(int id) const {
  if (id <= 0)
    return -1;
  const int slot = (id - 1) % kMaxSamples;
  return slotIds_[static_cast<size_t>(slot)] == id && !slotRetiring_[static_cast<size_t>(slot)]
             ? slot
             : -1;
}

void Sequencer::collectLocked() {
  Garbage g;
  while (garbage_.pop(g)) {
    if (g.sample) {
      slotIds_[static_cast<size_t>(g.sample->slot)] = 0;
      slotRetiring_[static_cast<size_t>(g.sample->slot)] = false;
    }
    delete g.sample;
    delete g.plan;
  }
}

void Sequencer::collectGarbage() {
  std::lock_guard<std::mutex> lock(controlMutex_);
  collectLocked();
}

int Sequencer::addSample(std::vector<float> stereo) {
  if (stereo.empty() || stereo.size() % 2 != 0)
    return kSeqErrInvalidArgument;
  std::lock_guard<std::mutex> lock(controlMutex_);
  collectLocked();
  const auto free = std::find(slotIds_.begin(), slotIds_.end(), 0);
  if (free == slotIds_.end())
    return kSeqErrOutOfMemory;
  const int slot = static_cast<int>(free - slotIds_.begin());
  auto sample = std::make_unique<Sample>();
  sample->frames = static_cast<long long>(stereo.size() / 2);
  sample->data = std::move(stereo);
  sample->slot = slot;
  generation_ = generation_ % (std::numeric_limits<int>::max() / kMaxSamples - 1) + 1;
  const int id = (generation_ - 1) * kMaxSamples + slot + 1;
  Command c;
  c.type = Command::AddSample;
  c.i = slot;
  c.sample = sample.get();
  if (!send(c))
    return kSeqErrBusy;
  sample.release(); // NOLINT(bugprone-unused-return-value): owned by the audio thread now
  slotIds_[static_cast<size_t>(slot)] = id;
  return id;
}

int Sequencer::freeSample(int id) {
  std::lock_guard<std::mutex> lock(controlMutex_);
  collectLocked();
  const int slot = slotOf(id);
  if (slot < 0)
    return kSeqErrUnknownSample;
  for (const SeqEvent &e : events_) {
    if (e.sample == id)
      return kSeqErrSampleInUse;
  }
  Command c;
  c.type = Command::FreeSample;
  c.i = slot;
  if (!send(c))
    return kSeqErrBusy;
  slotRetiring_[static_cast<size_t>(slot)] = true;
  return kSeqOk;
}

int Sequencer::schedule(double fromBeat, const SeqEvent *events, int count) {
  if (!finite(fromBeat) || fromBeat > kMaxBeat || count < 0 || count > kMaxEvents ||
      (count > 0 && events == nullptr))
    return kSeqErrInvalidArgument;
  std::lock_guard<std::mutex> lock(controlMutex_);
  collectLocked();
  for (int k = 0; k < count; ++k) {
    const SeqEvent &e = events[k];
    if (!finite(e.beat) || e.beat > kMaxBeat || e.track < 0 || e.track >= kTracks ||
        !(e.volume >= 0.0f && e.volume <= 1.0f) || !(e.pan >= -1.0f && e.pan <= 1.0f) ||
        !(e.length >= 0.0 && e.length <= kMaxBeat))
      return kSeqErrInvalidArgument;
  }
  for (int k = 0; k < count; ++k) {
    if (slotOf(events[k].sample) < 0)
      return kSeqErrUnknownSample;
  }
  const double position = positionBeats();
  const bool passing = running() && !loopOn_;
  for (int k = 0; k < count; ++k) {
    const double beat = events[k].beat;
    if (beat < kFirstBeat || beat < fromBeat || (passing && beat < position))
      return kSeqErrInPast;
  }
  const auto kept = static_cast<size_t>(
      std::partition_point(events_.begin(), events_.end(),
                           [fromBeat](const SeqEvent &e) { return e.beat < fromBeat; }) -
      events_.begin());
  if (kept + static_cast<size_t>(count) > static_cast<size_t>(kMaxEvents))
    return kSeqErrInvalidArgument;
  try {
    auto plan = std::make_unique<Plan>();
    plan->events.reserve(kept + static_cast<size_t>(count));
    plan->events.assign(events_.begin(), events_.begin() + static_cast<std::ptrdiff_t>(kept));
    const size_t first = plan->events.size();
    plan->events.insert(plan->events.end(), events, events + count);
    std::stable_sort(plan->events.begin() + static_cast<std::ptrdiff_t>(first), plan->events.end(),
                     [](const SeqEvent &x, const SeqEvent &y) { return x.beat < y.beat; });
    std::vector<SeqEvent> mirror = plan->events;
    Command c;
    c.type = Command::SetPlan;
    c.plan = plan.get();
    if (!send(c))
      return kSeqErrBusy;
    plan.release(); // NOLINT(bugprone-unused-return-value): owned by the audio thread now
    events_ = std::move(mirror);
  } catch (const std::bad_alloc &) {
    return kSeqErrOutOfMemory;
  }
  return kSeqOk;
}

int Sequencer::start(double beat) {
  if (!finite(beat) || beat < kFirstBeat || beat > kMaxBeat)
    return kSeqErrInvalidArgument;
  std::lock_guard<std::mutex> lock(controlMutex_);
  collectLocked();
  if (events_.empty())
    return kSeqErrEmptyPlan;
  Command c;
  c.type = Command::Start;
  c.a = beat;
  return send(c) ? kSeqOk : kSeqErrBusy;
}

void Sequencer::stop() {
  Command c;
  c.type = Command::Stop;
  // #213: known at once, a stopped device renders no block that would publish it.
  // #222: counted, so that a block being rendered does not publish over it. Counted before the flag
  // is cleared: a block that begins in between has the stop among its commands. No retry loop, so
  // nothing depends on what the audio thread publishes meanwhile.
  if (send(c)) {
    state_.fetch_add(kOneStop);
    state_.fetch_and(~kRunningBit);
  }
}

double Sequencer::clampBpm(double bpm) {
  if (std::isnan(bpm))
    return kMinBpm;
  return std::clamp(bpm, kMinBpm, kMaxBpm);
}

void Sequencer::setBpm(double bpm) {
  Command c;
  c.type = Command::Bpm;
  c.a = clampBpm(bpm);
  send(c);
}

void Sequencer::setLoop(double a, double b) {
  const bool on =
      finite(a) && finite(b) && a >= kFirstBeat && b <= kMaxBeat && b - a >= kMinLoopBeats;
  std::lock_guard<std::mutex> lock(controlMutex_);
  Command c;
  c.type = Command::Loop;
  c.i = on ? 1 : 0;
  c.a = a;
  c.b = b;
  if (send(c))
    loopOn_ = on;
}

void Sequencer::setRamp(bool enabled, double startBpm, double targetBpm, double stepBpm,
                        int everyPasses) {
  Command c;
  c.type = Command::Ramp;
  c.i = enabled ? 1 : 0;
  c.a = clampBpm(startBpm);
  c.b = clampBpm(targetBpm);
  c.c = std::isnan(stepBpm) ? 1.0 : std::clamp(stepBpm, 0.01, kMaxBpm);
  c.j = std::max(everyPasses, 1);
  send(c);
}

void Sequencer::setTrackVolume(int track, float volume) {
  if (track < 0 || track >= kTracks)
    return;
  Command c;
  c.type = Command::TrackVolume;
  c.i = track;
  c.a = std::isnan(volume) ? 0.0 : std::clamp(static_cast<double>(volume), 0.0, 1.0);
  send(c);
}

void Sequencer::setTrackMute(int track, bool muted) {
  if (track < 0 || track >= kTracks)
    return;
  Command c;
  c.type = Command::TrackMute;
  c.i = track;
  c.j = muted ? 1 : 0;
  send(c);
}

int Sequencer::setTrackEnvelope(int track, double attackSeconds, double releaseSeconds, int curve) {
  if (track < 0 || track >= kTracks || curve < kCurveLinear || curve > kCurveSCurve ||
      std::isnan(attackSeconds) || std::isnan(releaseSeconds))
    return kSeqErrInvalidArgument;
  const double attack = std::clamp(attackSeconds, 0.0, kMaxAttackSeconds);
  const double release = std::clamp(releaseSeconds, kMinReleaseSeconds, kMaxReleaseSeconds);
  Command c;
  c.type = Command::TrackEnvelope;
  c.i = track;
  c.j = curve;
  c.a = attack;
  // The default (5 ms linear) keeps the fade of #188 frame by frame (#204/AK4).
  c.b = curve == kCurveLinear && release == kFadeSeconds ? 0.0 : release;
  return send(c) ? kSeqOk : kSeqErrBusy;
}

double Sequencer::fadeOut(int curve, double x) {
  x = std::clamp(x, 0.0, 1.0);
  switch (curve) {
  case kCurveParabola:
    return (1.0 - x) * (1.0 - x);
  case kCurveSCurve:
    return 0.5 * (1.0 + std::cos(kPi * x));
  default:
    return 1.0 - x;
  }
}

// ---- Audio thread ----

void Sequencer::retire(Sample *s, Plan *p) {
  Garbage g;
  g.sample = s;
  g.plan = p;
  // The garbage queue holds four times the commands, and every control call empties it first; it
  // cannot run full. Should it, the object stays allocated rather than being freed here.
  garbage_.push(g);
}

void Sequencer::applyCommands() {
  Command c;
  while (commands_.pop(c))
    apply(c);
}

void Sequencer::apply(const Command &c) {
  switch (c.type) {
  case Command::AddSample:
    samples_[static_cast<size_t>(c.i)] = c.sample;
    break;
  case Command::FreeSample:
    for (Voice &v : voices_) {
      if (v.slot == c.i)
        v.releasing = true;
    }
    if (!dying_[static_cast<size_t>(c.i)]) {
      dying_[static_cast<size_t>(c.i)] = true;
      ++dyingCount_;
    }
    break;
  case Command::SetPlan:
    retire(nullptr, plan_);
    plan_ = c.plan;
    cursor_ = firstPending();
    break;
  case Command::Start:
    running_ = true;
    segFrame_ = static_cast<double>(now_);
    segBeat_ = c.a;
    if (pendingBpm_ > 0)
      setTempo(pendingBpm_);
    cursor_ = firstPending();
    break;
  case Command::Stop:
    running_ = false;
    if (pendingBpm_ > 0)
      setTempo(pendingBpm_);
    for (Voice &v : voices_)
      v.releasing = true;
    break;
  case Command::Bpm:
    if (running_)
      pendingBpm_ = c.a;
    else
      setTempo(c.a);
    break;
  case Command::Loop:
    loop_ = c.i != 0;
    loopA_ = c.a;
    loopB_ = c.b;
    break;
  case Command::Ramp:
    rampOn_ = c.i != 0;
    rampStart_ = c.a;
    rampTarget_ = c.b;
    rampStep_ = c.c;
    rampEvery_ = c.j;
    passesSinceChange_ = 0;
    if (rampOn_ && running_)
      pendingBpm_ = rampStart_;
    else if (rampOn_)
      setTempo(rampStart_);
    break;
  case Command::TrackVolume:
    trackVolume_[c.i] = static_cast<float>(c.a);
    trackTarget_[c.i] = trackMuted_[c.i] ? 0.0f : trackVolume_[c.i];
    break;
  case Command::TrackMute:
    trackMuted_[c.i] = c.j != 0;
    trackTarget_[c.i] = trackMuted_[c.i] ? 0.0f : trackVolume_[c.i];
    break;
  case Command::TrackEnvelope:
    trackAttack_[c.i] = c.a;
    trackRelease_[c.i] = c.b;
    trackCurve_[c.i] = c.j;
    break;
  }
}

void Sequencer::setTempo(double bpm) {
  bpm_ = bpm;
  fpb_ = sampleRate_ * 60.0 / bpm_;
  pendingBpm_ = 0;
}

double Sequencer::frameAt(double beat) const { return segFrame_ + (beat - segBeat_) * fpb_; }

double Sequencer::beatAt(double frame) const { return segBeat_ + (frame - segFrame_) / fpb_; }

long long Sequencer::trigger(double beat) const {
  return static_cast<long long>(std::ceil(frameAt(beat) - kFrameEps));
}

// First event of the plan not yet played: from the segment's first beat on, falling on frame now_
// or later.
size_t Sequencer::firstPending() const {
  if (!plan_)
    return 0;
  const auto &ev = plan_->events;
  return static_cast<size_t>(std::partition_point(ev.begin(), ev.end(),
                                                  [this](const SeqEvent &e) {
                                                    return e.beat < segBeat_ ||
                                                           trigger(e.beat) < now_;
                                                  }) -
                             ev.begin());
}

void Sequencer::startVoice(const SeqEvent &e, int delay) {
  const int slot = (e.sample - 1) % kMaxSamples;
  if (e.sample <= 0 || dying_[static_cast<size_t>(slot)])
    return;
  const Sample *s = samples_[static_cast<size_t>(slot)];
  if (!s)
    return;
  for (Voice &v : voices_) {
    if (v.slot >= 0)
      continue;
    v.sample = s;
    v.slot = slot;
    v.track = e.track;
    v.delay = delay;
    v.pos = 0;
    v.dampAt = e.length > 0 ? static_cast<long long>(std::llround(e.length * fpb_)) : s->frames;
    v.gainL = e.volume * std::min(1.0f, 1.0f - e.pan);
    v.gainR = e.volume * std::min(1.0f, 1.0f + e.pan);
    v.fade = 1.0f;
    v.releasing = false;
    v.attack = std::llround(trackAttack_[e.track] * sampleRate_);
    v.attackCurve = trackCurve_[e.track];
    v.release = 0;
    v.releaseCurve = kCurveLinear;
    return;
  }
  // All voices busy: the event stays silent (never cuts a sounding one, no click).
}

void Sequencer::triggerUntil(double boundary, long long chunkEnd) {
  if (!plan_)
    return;
  const auto &ev = plan_->events;
  while (cursor_ < ev.size()) {
    const SeqEvent &e = ev[cursor_];
    if (e.beat >= boundary)
      break;
    const long long t = trigger(e.beat);
    if (t >= chunkEnd)
      break;
    startVoice(e, static_cast<int>(std::max(0LL, t - now_)));
    ++cursor_;
  }
}

void Sequencer::rampStep() {
  if (!rampOn_ || ++passesSinceChange_ < rampEvery_)
    return;
  passesSinceChange_ = 0;
  double next;
  if (bpm_ == rampTarget_) {
    next = rampStart_; // target held: back to the start
  } else if (rampTarget_ > rampStart_) {
    next = std::min(bpm_ + rampStep_, rampTarget_);
  } else {
    next = std::max(bpm_ - rampStep_, rampTarget_);
  }
  setTempo(next);
}

void Sequencer::crossBoundary(Boundary kind, double beat) {
  // Events before the boundary that round onto its frame are due now.
  triggerUntil(beat, now_ + 1);
  // A loop end already left behind (loop set while playing past it) jumps to the loop start now.
  const double exact = frameAt(beat);
  segFrame_ = exact > static_cast<double>(now_ - 1) ? exact : static_cast<double>(now_);
  if (kind == Boundary::Tempo) {
    segBeat_ = beat;
    setTempo(pendingBpm_);
  } else {
    segBeat_ = loopA_;
    ++passes_;
    rampStep();
    cursor_ = firstPending();
  }
}

void Sequencer::retireDyingSlots() {
  // «!=» rather than «<»: the slot index never passes the end, and the mutant «<=» (one read
  // behind the end, not observable in a test) does not arise (#197).
  for (size_t slot = 0; slot != dying_.size() && dyingCount_ > 0; ++slot) {
    if (!dying_[slot])
      continue;
    bool used = false;
    for (const Voice &v : voices_)
      used = used || v.slot == static_cast<int>(slot);
    if (used)
      continue;
    dying_[slot] = false;
    --dyingCount_;
    retire(samples_[slot], nullptr);
    samples_[slot] = nullptr;
  }
}

// Gain of a sounding voice at its frame v.pos; steps the fade of stop and removal.
float Sequencer::envelope(Voice &v) {
  const bool damping = v.pos >= v.dampAt;
  if (v.pos == v.dampAt) { // the damping frame takes the release of the track (#204/AK5)
    const double release = trackRelease_[v.track];
    v.release = release > 0 ? std::max(1LL, std::llround(release * sampleRate_)) : 0;
    v.releaseCurve = trackCurve_[v.track];
  }
  // Stop, removal and the default damping step the fade by 5 ms, once per frame as in #188.
  if (v.releasing || (damping && v.release == 0))
    v.fade = std::max(0.0f, v.fade - fadeStep_);
  float gain = v.fade;
  if (damping && v.release > 0) {
    const long long k = v.pos - v.dampAt + 1;
    if (k >= v.release)
      v.fade = gain = 0.0f; // silent from here, the voice ends with the next frame
    else
      gain *= static_cast<float>(
          fadeOut(v.releaseCurve, static_cast<double>(k) / static_cast<double>(v.release)));
  }
  if (v.pos < v.attack)
    gain *= static_cast<float>(
        fadeOut(v.attackCurve, 1.0 - static_cast<double>(v.pos) / static_cast<double>(v.attack)));
  return gain;
}

void Sequencer::mix(float *out, int frames, int channels) {
  for (int i = 0; i < frames; ++i) {
    for (int t = 0; t < kTracks; ++t) {
      const float g = trackGain_[t], target = trackTarget_[t];
      trackGain_[t] =
          g < target ? std::min(g + fadeStep_, target) : std::max(g - fadeStep_, target);
    }
    float l = 0, r = 0;
    for (Voice &v : voices_) {
      if (v.slot < 0)
        continue;
      if (v.delay > 0) {
        --v.delay;
        continue;
      }
      if (v.pos >= v.sample->frames || v.fade <= 0.0f) {
        v.slot = -1;
        continue;
      }
      const float *s = v.sample->data.data() + 2 * v.pos;
      const float g = trackGain_[v.track] * envelope(v);
      l += s[0] * v.gainL * g;
      r += s[1] * v.gainR * g;
      ++v.pos;
    }
    out[static_cast<ptrdiff_t>(i) * channels] += l;
    out[static_cast<ptrdiff_t>(i) * channels + 1] += r;
  }
}

void Sequencer::renderAdd(float *out, int frames, int channels) {
  uint64_t before = state_.load(); // #222: before the commands, so no stop() is missed
  applyCommands();
  if (channels < 2)
    return;
  int done = 0;
  while (done < frames) {
    long long len = frames - done;
    if (running_) {
      Boundary kind = Boundary::None;
      double boundary = kInf;
      if (loop_) {
        kind = Boundary::Loop;
        boundary = loopB_;
      }
      if (pendingBpm_ > 0) {
        double next = std::ceil(beatAt(static_cast<double>(now_)));
        if (trigger(next - 1.0) >= now_)
          next -= 1.0;
        if (next <= boundary) {
          kind = Boundary::Tempo;
          boundary = next;
        }
      }
      if (kind != Boundary::None) {
        const long long at = trigger(boundary);
        if (at <= now_) {
          crossBoundary(kind, boundary);
          continue;
        }
        len = std::min(len, at - now_);
      }
      triggerUntil(boundary, now_ + len);
      now_ += len;
    }
    mix(out + static_cast<ptrdiff_t>(done) * channels, static_cast<int>(len), channels);
    done += static_cast<int>(len);
  }
  if (dyingCount_ > 0)
    retireDyingSlots();
  uint64_t after = before & ~kRunningBit;
  if (running_) {
    after = (after ^ kSlotBit) | kRunningBit;
    positions_[slotIn(after)].store(beatAt(static_cast<double>(now_)));
  }
  state_.compare_exchange_strong(before, after); // fails after a stop() during this block
  publishedBpm_.store(bpm_);
  publishedPasses_.store(passes_);
}

} // namespace wp
