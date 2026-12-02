// #170: the kind of audio session of the page (Audio Session API, Safari 17, #158), as
// app/lib/player/audio_session_web.dart. «playback» plays even in the iPhone's silent mode; «play-and-record»
// while the microphone is open.

export type AudioSessionType = 'playback' | 'play-and-record';

/** Sets the session type on `nav`; false where the browser has no Audio Session API or refuses it. */
export function setAudioSessionType(type: AudioSessionType, nav: object = globalThis.navigator ?? {}): boolean {
  try {
    // Throws (strict mode) without a session object, for an unknown value or a read-only property.
    (nav as { audioSession: { type: string } }).audioSession.type = type;
    return true;
  } catch {
    return false; // playback works as before
  }
}
