// #209/AK4: uses every package of the audio library, so the build fails when one of them does not resolve.
import { WebAudioCore } from '@woodshed/audio-web';
import * as platform from '@woodshed/platform';
import * as recording from '@woodshed/recording';
import * as tauriAudio from '@woodshed/tauri-audio';
import * as uiKit from '@woodshed/ui-kit';

console.log([platform, recording, tauriAudio, uiKit].map((module) => Object.keys(module).length));
document.querySelector('#play')?.addEventListener('click', () => {
  console.log(WebAudioCore.assetDir);
});
