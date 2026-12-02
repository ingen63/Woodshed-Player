<!-- #175: the area Metronome. Until step 4 of M8 (metronome_panel.dart) only tempo and start/stop. -->
<script lang="ts">
  import { app } from '../lib/ui/app-context.ts';
  import { listen } from '../lib/ui/listen.svelte.ts';
  import BorderedButton from './BorderedButton.svelte';

  const { c, l } = app();
  const w = listen(c.metronome);
  const s = $derived.by(() => {
    void w.version;
    return { bpm: c.metronome.settings.bpm, running: c.metronome.running };
  });
</script>

<div class="screen" data-testid="metronomeScreen">
  <section class="ws-panel">
    <div class="ws-label">{l.t('metronome')}</div>
    <div class="tempo ws-number bpm">{l.t('bpm', { bpm: s.bpm })}</div>
    <div class="row">
      <BorderedButton label="−" tooltip={l.t('slower')} onclick={() => c.metronome.changeBpm(-1)} />
      <BorderedButton label="+" tooltip={l.t('faster')} onclick={() => c.metronome.changeBpm(1)} />
      <BorderedButton label={l.t('tapKey')} expand onclick={() => c.metronome.tap()} />
      <BorderedButton
        label={s.running ? l.t('stop') : l.t('start')}
        icon={s.running ? 'pause' : 'play'}
        iconOnly
        selected={s.running}
        testid="metronomeToggle"
        onclick={() => c.metronome.toggle()}
      />
    </div>
  </section>
</div>

<style>
  .screen {
    padding: var(--ws-pad);
    overflow: auto;
    flex: 1;
  }
  section {
    max-width: 640px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: var(--ws-space-m);
  }
  .bpm {
    font-size: var(--ws-tempo);
    color: var(--ws-blue);
  }
  .row {
    display: flex;
    gap: var(--ws-space-s);
  }
</style>
