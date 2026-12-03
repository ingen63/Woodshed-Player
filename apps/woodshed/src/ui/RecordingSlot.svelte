<!-- #175 (#4, #147, #157): «Armed» and «Record» together (_recording of home_page.dart): offered in the browser and on
     the desktop; «Armed» in Practice and Metronome, in Player only while it is on. -->
<script lang="ts">
  import type { AppArea } from '../lib/app/app-controller.ts';
  import { app } from '../lib/ui/app-context.ts';
  import { listen } from '../lib/ui/listen.svelte.ts';
  import { micSystem } from '../lib/ui/recording-texts.ts';
  import ArmedSwitch from './ArmedSwitch.svelte';
  import RecordingButton from './RecordingButton.svelte';

  let { area }: { area: AppArea } = $props();
  const { recording, practiceRecording, hint, platform } = app();
  const mic = micSystem(hint === 'browser', platform);
  const w = practiceRecording === null ? null : listen(practiceRecording);
  const armedShown = $derived.by(() => {
    void w?.version;
    return practiceRecording !== null && (area !== 'player' || practiceRecording.on);
  });
</script>

<span class="slot">
  {#if armedShown && practiceRecording !== null}<ArmedSwitch practice={practiceRecording} {mic} />{/if}
  {#if recording !== null}<RecordingButton rec={recording} {mic} />{/if}
</span>

<style>
  .slot {
    display: inline-flex;
    align-items: center;
    gap: var(--ws-space-m);
  }
</style>
