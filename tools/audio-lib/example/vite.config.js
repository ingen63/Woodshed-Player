// The files of the WASM core go beside the page into wp_core/, where WebAudioCore loads them.
import { copyFileSync, mkdirSync } from 'node:fs';

const FILES = [
  'audio-core/build-wasm/wp_core_web.wasm',
  'audio-web/wasm/wp_core_web.mjs',
  'audio-web/wasm/wp_worklet.js',
  'audio-web/wasm/wp_loader.js',
  'audio-web/wasm/wp_recorder.js',
];

export default {
  plugins: [
    {
      name: 'wp-core',
      closeBundle() {
        mkdirSync('dist/wp_core', { recursive: true });
        for (const file of FILES) copyFileSync(`woodshed-audio/packages/${file}`, `dist/wp_core/${file.split('/').pop()}`);
      },
    },
  ],
};
