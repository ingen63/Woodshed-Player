// #203: the clock of the core: seconds of std::chrono::steady_clock. The native recorder and the
// player stamp their audio callbacks with it, so a recording and the sequencer share one time base
// (wp_rec_start_time, wp_seq_timing). Reading it neither locks nor allocates.
#pragma once

#include <chrono>

namespace wp {

inline double clockSeconds() {
  return std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count();
}

} // namespace wp
