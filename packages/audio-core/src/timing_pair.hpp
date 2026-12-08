// #203: the pair (beat, clock time) of the sequencer for wp_seq_timing. The audio callback writes
// it after each block, other threads read it; a seqlock keeps the pair whole without a lock: the
// version is odd while it is written, and a read counts only if the version was even and did not
// change meanwhile.
#pragma once

#include <atomic>
#include <cstdint>
#include <limits>
#include <thread>

namespace wp {

/** #203: the time the frame after a block of `frames` frames at `rate` is due, the block due at
 * `now`. */
inline double dueAfter(double now, uint32_t frames, double rate) {
  return now + static_cast<double>(frames) / rate;
}

class TimingPair {
public:
  /** Writes the pair; only one thread writes. */
  void write(double beat, double time) {
    begin();
    beat_.store(beat, std::memory_order_relaxed);
    time_.store(time, std::memory_order_relaxed);
    end();
  }

  /** The pair, if no write ran meanwhile. */
  bool tryRead(double &beat, double &time) const {
    const uint32_t before = version_.load(std::memory_order_acquire);
    const double b = beat_.load(std::memory_order_relaxed);
    const double t = time_.load(std::memory_order_relaxed);
    std::atomic_thread_fence(std::memory_order_acquire);
    if ((before & 1U) != 0 || version_.load(std::memory_order_relaxed) != before)
      return false;
    beat = b;
    time = t;
    return true;
  }

  /** Reads until a whole pair comes (a write lasts a few stores). */
  void read(double &beat, double &time) const {
    while (!tryRead(beat, time))
      std::this_thread::yield();
  }

  /** Writes so far times two, plus one while a write runs. */
  uint32_t version() const { return version_.load(std::memory_order_relaxed); }

  /** The halves of `write`, for the tests of a read during a write. */
  void begin() {
    version_.store(version_.load(std::memory_order_relaxed) + 1, std::memory_order_relaxed);
    std::atomic_thread_fence(std::memory_order_release);
  }
  void end() {
    version_.store(version_.load(std::memory_order_relaxed) + 1, std::memory_order_release);
  }

private:
  std::atomic<uint32_t> version_{0};
  std::atomic<double> beat_{1.0};
  std::atomic<double> time_{std::numeric_limits<double>::quiet_NaN()};
};

} // namespace wp
