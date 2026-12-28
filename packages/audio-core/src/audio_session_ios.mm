// #213: iOS only, see audio_session.hpp.
#import <AVFoundation/AVFoundation.h>

#include "audio_session.hpp"

namespace wp {

// A refusal (e.g. during a call) is not reported here: the device then fails to start.
void activateAudioSession() { [[AVAudioSession sharedInstance] setActive:YES error:nil]; }

} // namespace wp
