// #213: after an interruption (alarm, call) iOS leaves the app's AVAudioSession inactive; the
// device only starts again once the session is active. Other platforms have no such session.
#pragma once

#if defined(__APPLE__)
#include <TargetConditionals.h>
#endif

namespace wp {

#if defined(__APPLE__) && TARGET_OS_IOS
void activateAudioSession(); // audio_session_ios.mm
#else
inline void activateAudioSession() {}
#endif

} // namespace wp
