<!-- #175: the area Metronome (MetronomeScreen of areas.dart with metronome/metronome_panel.dart): tempo, meter and sound,
     automatic ramp by bars or by time (#23); on the desktop in two columns (#133). -->
<script lang="ts">
  import { rangeFill } from '../lib/ui/range-fill.ts';
  import { metrics, type Size } from '@woodshed/ui-kit';
  import { MetronomeSettings } from '../lib/domain/metronome-settings.ts';
  import { app } from '../lib/ui/app-context.ts';
  import { listen } from '../lib/ui/listen.svelte.ts';
  import { subdivisionLabel } from '../lib/ui/messages.ts';
  import BorderedButton from './BorderedButton.svelte';
  import Icon from './Icon.svelte';
  import RepeatButton from './RepeatButton.svelte';
  import Switch from './Switch.svelte';

  let { size }: { size: Size } = $props();
  const { c, l, platform } = app();
  const w = listen(c.metronome);
  const m = $derived(metrics(size, platform));
  const s = $derived.by(() => {
    void w.version;
    return { st: c.metronome.settings, running: c.metronome.running };
  });
  const subdivisions = [1, 2, 3, 4];
  const percent = (v: number): string => l.t('percent', { value: Math.round(v * 100) });
</script>

{#snippet rampMode()}
  <span class="mode">
    <BorderedButton
      label={l.t('bars')}
      selected={!s.st.rampByTime}
      testid="rampMode:bars"
      onclick={() => c.metronome.setRamp({ byTime: false })}
    />
    <BorderedButton
      label={l.t('time')}
      selected={s.st.rampByTime}
      testid="rampMode:time"
      onclick={() => c.metronome.setRamp({ byTime: true })}
    />
  </span>
{/snippet}

{#snippet stepper(label: string, key: string, value: number, set: (v: number) => void)}
  <div class="stepper">
    <span class="grow">{label}</span>
    <RepeatButton icon="remove" {label} testid="{key}:-" onstep={() => set(value - 1)} />
    <span class="value ws-number" data-testid={key}>{value}</span>
    <RepeatButton icon="add" {label} testid="{key}:+" onstep={() => set(value + 1)} />
  </div>
{/snippet}

{#snippet tempo()}
  <section class="ws-panel card" data-testid="card:metronome">
    <div class="head">
      <span class="ws-label grow">{l.t('metronome')}</span>
      <button class="filled" data-testid="metronomeToggle" tabindex="-1" onclick={() => c.metronome.toggle()}>
        <Icon name={s.running ? 'stop' : 'play'} size={16} />
        {s.running ? l.t('metronomeStopKey') : l.t('metronomeStartKey')}
      </button>
    </div>
    <div class="tempo-row">
      <RepeatButton icon="remove" label={l.t('slower')} onstep={() => c.metronome.changeBpm(-1)} />
      <span class="bpm ws-number grow" data-testid="metronomeBpm" style:font-size="{m.bpm}px">
        {l.t('bpm', { bpm: s.st.bpm })}
      </span>
      <RepeatButton icon="add" label={l.t('faster')} onstep={() => c.metronome.changeBpm(1)} />
      <BorderedButton label={l.t('tapKey')} testid="tap" onclick={() => c.metronome.tap()} />
    </div>
    <input
      type="range"
      data-testid="bpmSlider"
      aria-label={l.t('metronome')}
      min={MetronomeSettings.minBpm}
      max={MetronomeSettings.maxBpm}
      step="1"
      value={s.st.bpm}
      use:rangeFill={s.st.bpm}
      oninput={(e) => c.metronome.setBpm(Number(e.currentTarget.value))}
    />
    <span class="ws-hint">{l.t('metronomeKeysHint')}</span>
  </section>
{/snippet}

{#snippet meter()}
  <section class="ws-panel card" data-testid="card:meter">
    <span class="ws-label">{l.t('meterAndSound')}</span>
    <div class="wrap">
      {#each MetronomeSettings.meters as x (x)}
        <BorderedButton
          label={MetronomeSettings.meterLabel(x)}
          selected={s.st.meter === x}
          testid="meter:{x}"
          onclick={() => c.metronome.setMeter(x)}
        />
      {/each}
    </div>
    <div class="wrap">
      {#each subdivisions as x (x)}
        <BorderedButton
          label={subdivisionLabel(l, x)}
          selected={s.st.subdivision === x}
          testid="subdivision:{x}"
          onclick={() => c.metronome.setSubdivision(x)}
        />
      {/each}
    </div>
    <div class="volume">
      <Icon name="speaker2" size={18} />
      <input
        type="range"
        class="grow"
        data-testid="metronomeVolume"
        aria-label={l.t('meterAndSound')}
        min="0"
        max="1"
        step="0.01"
        value={s.st.volume}
        use:rangeFill={s.st.volume}
        oninput={(e) => c.metronome.setVolume(Number(e.currentTarget.value))}
      />
      <span class="percent">{percent(s.st.volume)}</span>
    </div>
  </section>
{/snippet}

{#snippet ramp()}
  {@const r = s.st}
  <section class="ws-panel card" data-testid="card:ramp">
    <div class="head">
      <span class="ws-label grow">{l.t('autoTempoRamp')}</span>
      {#if size !== 'phone'}{@render rampMode()}{/if}
      <Switch
        checked={r.rampEnabled}
        label={l.t('autoTempoRamp')}
        testid="switch:{l.t('autoTempoRamp')}"
        onchange={(on) => c.metronome.setRamp({ enabled: on })}
      />
    </div>
    {#if size === 'phone'}<div>{@render rampMode()}</div>{/if}
    <div class="dim" class:off={!r.rampEnabled} data-testid="dim:metronomeRamp">
      {@render stepper(l.t('startBpm'), 'ramp:start', r.rampStart, (v) => c.metronome.setRamp({ start: v }))}
      {@render stepper(l.t('targetBpm'), 'ramp:target', r.rampTarget, (v) => c.metronome.setRamp({ target: v }))}
      {#if r.rampByTime}
        {@render stepper(l.t('durationMinutes'), 'ramp:minutes', r.rampMinutes, (v) =>
          c.metronome.setRamp({ minutes: v }),
        )}
      {:else}
        <div class="stepper">
          <span class="grow">{l.t('step')}</span>
          <select
            data-testid="ramp:step"
            value={r.rampStep}
            onchange={(e) => c.metronome.setRamp({ step: Number(e.currentTarget.value) })}
          >
            {#each MetronomeSettings.rampSteps as st (st)}<option value={st}>
                {l.t('bpmStep', { step: st })}
              </option>{/each}
          </select>
        </div>
        {@render stepper(l.t('everyBars'), 'ramp:everyBars', r.rampEveryBars, (v) =>
          c.metronome.setRamp({ everyBars: v }),
        )}
      {/if}
    </div>
    <span class="ws-hint">{r.rampByTime ? l.t('rampByTimeHint') : l.t('rampByBarsHint')}</span>
  </section>
{/snippet}

<div class="screen" data-testid="metronomeScreen" style:--pad="{m.pad}px">
  <div class="inner" class:desktop={size === 'desktop'}>
    {#if size === 'desktop'}
      <div class="columns" data-testid="metronomeColumns">
        <div class="column">{@render tempo()}{@render meter()}</div>
        <div class="column">{@render ramp()}</div>
      </div>
    {:else}
      <div class="column">{@render tempo()}{@render meter()}{@render ramp()}</div>
    {/if}
  </div>
</div>

<style>
  .screen {
    flex: 1;
    overflow: auto;
    padding: var(--pad);
  }
  .inner {
    max-width: 640px;
    margin: 0 auto;
  }
  .inner.desktop {
    max-width: 1040px;
  }
  .columns {
    display: flex;
    align-items: flex-start;
    gap: 16px;
  }
  .columns > .column {
    flex: 1;
    min-width: 0;
  }
  .column {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: var(--ws-space-m);
  }
  .head,
  .tempo-row,
  .stepper,
  .volume,
  .mode {
    display: flex;
    align-items: center;
    gap: var(--ws-space-s);
  }
  .mode {
    gap: 4px;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .wrap {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .bpm {
    text-align: center;
    color: var(--ws-blue);
  }
  .filled {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: var(--ws-target);
    padding: 0 14px;
    border: none;
    border-radius: 999px;
    background: var(--ws-amber);
    color: var(--ws-bg);
    font-weight: 600;
  }
  .value {
    width: 56px;
    text-align: center;
  }
  .percent {
    width: 48px;
    text-align: right;
  }
  input[type='range'] {
    width: 100%;
  }
  .volume input[type='range'] {
    width: auto;
  }
  .dim {
    display: flex;
    flex-direction: column;
    gap: var(--ws-space-s);
  }
  .dim.off {
    opacity: 0.45;
    pointer-events: none;
  }
  select {
    /* a touch target like Flutter's DropdownButton (#30/AK8) */
    min-height: calc(var(--ws-target) + var(--ws-density, 0px));
    padding: 4px 8px;
    border-radius: 6px;
    border: 1px solid var(--ws-border);
    background: var(--ws-panel2);
  }
</style>
