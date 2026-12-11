#pragma once

// #203/AK5: one block of the audio device callback (player.cpp): render, then the pair (beat,
// clock time) of the frame after the block for wp_seq_timing. In a header of its own, so that
// realtime_tests counts exactly what the callback runs.
#include <cstdint>

#include "clock.hpp"
#include "player_core.hpp"
#include "timing_pair.hpp"

namespace wp {

inline void renderDeviceBlock(Player &player, TimingPair &timing, float *out, uint32_t frames,
                              double rate) {
  // the block is due now and lasts `frames` frames; the next frame after it is due then
  const double due = dueAfter(clockSeconds(), frames, rate);
  player.render(out, static_cast<int>(frames));
  timing.write(player.sequencer().positionBeats(), due);
}

} // namespace wp
