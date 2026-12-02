// #171: the exports of @woodshed/tauri-audio.
import { describe, expect, it } from 'vitest';
import { packageName, PLUGIN, TauriAudioCore } from './index.ts';

describe('#171 @woodshed/tauri-audio', () => {
  it('exports its package name, the plugin and the core', () => {
    expect(packageName).toBe('@woodshed/tauri-audio');
    expect(PLUGIN).toBe('audio');
    expect(typeof TauriAudioCore.create).toBe('function');
  });
});
