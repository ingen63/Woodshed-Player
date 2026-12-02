// libFLAC (#113), built with the core's config.h (packages/audio-core/src/flac_config).
#define HAVE_CONFIG_H 1
// Third-party code: its warnings are not ours (same as SYSTEM in packages/audio-core/CMakeLists.txt).
#pragma clang diagnostic ignored "-Weverything"
#include "../../../../../packages/audio-core/third_party/flac/src/libFLAC/stream_encoder_framing.c"
