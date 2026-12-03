<!-- #175 (#147, #156, #157): the switch «Armed» (armed_switch.dart): off a grey ring, armed a red ring, recording a red
     square and the duration; the level of the microphone while on; a popover with the threshold (and a level meter to
     set it by), the pause that ends a take and whether the switch goes off after a take. -->
<script lang="ts">
  import { rangeFill } from '../lib/ui/range-fill.ts';
  import { untrack } from 'svelte';
  import {
    maxSilenceSeconds,
    maxThresholdDb,
    minSilenceSeconds,
    minThresholdDb,
    type PracticeRecordingPort,
  } from '../lib/app/recording-port.ts';
  import { formatTime } from '../lib/domain/index.ts';
  import { app } from '../lib/ui/app-context.ts';
  import { listen } from '../lib/ui/listen.svelte.ts';
  import { armedProblemMessage, meterPosition, type MicSystem } from '../lib/ui/recording-texts.ts';
  import Icon from './Icon.svelte';
  import Switch from './Switch.svelte';

  let { practice, mic }: { practice: PracticeRecordingPort; mic: MicSystem } = $props();
  const { l, overlays } = app();
  const p = untrack(() => practice);
  const w = listen(p);
  let settingsOpen = $state(false);
  const s = $derived.by(() => {
    void w.version;
    return {
      on: p.on,
      running: p.takeRunning,
      problem: p.problem,
      duration: formatTime(p.seconds),
      level: meterPosition(p.level),
      threshold: p.thresholdDb,
      silence: p.silenceSeconds,
      keepsOn: p.keepsOn,
    };
  });
  const mark = $derived((s.threshold - minThresholdDb) / (maxThresholdDb - minThresholdDb));

  const explain = (text: string): void => void overlays.ask({ kind: 'message', text });

  /** The popover below its button, right-aligned to it and inside the window. */
  function place(node: HTMLElement): void {
    const anchor = node.parentElement?.getBoundingClientRect();
    if (anchor === undefined) return;
    const width = node.getBoundingClientRect().width;
    node.style.left = `${String(Math.max(8, Math.min(anchor.right - width, innerWidth - width - 8)))}px`;
    node.style.top = `${String(anchor.bottom + 4)}px`;
  }

  async function toggle(): Promise<void> {
    if (p.on) {
      await p.turnOff();
      return;
    }
    const problem = await p.turnOn(l);
    if (problem !== null) explain(armedProblemMessage(l, problem, p, mic));
  }
</script>

<div class="armed" data-testid="armedSwitch">
  {#if s.problem !== null && !s.on}
    {@const text = armedProblemMessage(l, s.problem, p, mic)}
    <button
      class="ws-icon-button warn"
      data-testid="armedProblem"
      title={text}
      aria-label={text}
      tabindex="-1"
      onclick={() => explain(text)}
    >
      <Icon name="warning" size={18} />
    </button>
  {/if}
  {#if s.on}
    <span class="level" data-testid="armedLevel"><span style:width="{s.level * 100}%"></span></span>
  {/if}
  <button
    class="toggle"
    class:on={s.on}
    class:running={s.running}
    role="switch"
    aria-checked={s.on}
    aria-label={s.running
      ? l.t('armedRecordingLabel', { duration: s.duration })
      : s.on
        ? l.t('armedWaiting')
        : l.t('armedSwitch')}
    title={l.t('armedSwitchTooltip')}
    data-testid="armedToggle"
    tabindex="-1"
    onclick={() => void toggle()}
  >
    <span
      class="mark"
      class:on={s.on}
      class:square={s.running}
      data-testid={s.running ? 'armedMark:recording' : s.on ? 'armedMark:armed' : 'armedMark:off'}
    ></span>
    {#if s.running}
      <span class="ws-number" data-testid="armedDuration">{s.duration}</span>
    {:else}
      <span>{l.t('armedSwitch')}</span>
    {/if}
  </button>
  <span class="anchor">
    <button
      class="ws-icon-button"
      data-testid="armedSettingsButton"
      title={l.t('armedSettings')}
      aria-label={l.t('armedSettings')}
      tabindex="-1"
      onclick={() => (settingsOpen = !settingsOpen)}
    >
      <Icon name="chevronDown" size={16} />
    </button>
    {#if settingsOpen}
      <div class="clear" role="presentation" onclick={() => (settingsOpen = false)}></div>
      <div class="panel" data-testid="armedSettings" use:place>
        <strong>{l.t('armedSettings')}</strong>
        <div class="row">
          <span class="grow">{l.t('armedThreshold')}</span>
          <span class="ws-number value" data-testid="armedThresholdValue">
            {l.t('armedThresholdValue', { db: Math.round(s.threshold) })}
          </span>
        </div>
        <div class="meter" data-testid="armedMeter" aria-label={l.t('armedLevel')}>
          <span class="fill" class:loud={s.level > mark} style:width="{s.level * 100}%"></span>
          <span class="mark-line" style:left="calc({mark * 100}% - 1px)"></span>
        </div>
        {#if !s.on}<span class="ws-hint" data-testid="armedLevelOff">{l.t('armedLevelOff')}</span>{/if}
        <input
          type="range"
          data-testid="armedThresholdSlider"
          aria-label={l.t('armedThreshold')}
          min={minThresholdDb}
          max={maxThresholdDb}
          step="1"
          value={s.threshold}
          use:rangeFill={s.threshold}
          oninput={(e) => p.setThresholdDb(Math.round(Number(e.currentTarget.value)))}
          onchange={() => p.applySettings()}
        />
        <div class="row">
          <span class="grow">{l.t('armedSilence')}</span>
          <span class="ws-number value" data-testid="armedSilenceValue">
            {l.t('armedSilenceValue', { seconds: Math.round(s.silence) })}
          </span>
        </div>
        <input
          type="range"
          data-testid="armedSilenceSlider"
          aria-label={l.t('armedSilence')}
          min={minSilenceSeconds}
          max={maxSilenceSeconds}
          step="1"
          value={s.silence}
          use:rangeFill={s.silence}
          oninput={(e) => p.setSilenceSeconds(Math.round(Number(e.currentTarget.value)))}
          onchange={() => p.applySettings()}
        />
        <div class="row">
          <span class="grow">{l.t('armedOffAfterTake')}</span>
          <Switch
            checked={!s.keepsOn}
            label={l.t('armedOffAfterTake')}
            testid="armedOffAfterTake"
            onchange={(off) => p.setKeepsOn(!off)}
          />
        </div>
      </div>
    {/if}
  </span>
</div>

<style>
  .armed {
    display: inline-flex;
    align-items: center;
    gap: var(--ws-space-xs);
  }
  .warn {
    color: var(--ws-record);
  }
  .level {
    width: 40px;
    height: 4px;
    border-radius: 2px;
    background: var(--ws-border);
    overflow: hidden;
  }
  .level span {
    display: block;
    height: 100%;
    background: var(--ws-record);
  }
  .toggle {
    display: inline-flex;
    align-items: center;
    gap: var(--ws-space-s);
    min-width: var(--ws-target);
    min-height: 28px;
    padding: 0 10px;
    border: 1px solid var(--ws-border);
    border-radius: 6px;
    background: var(--ws-panel2);
    color: var(--ws-text);
    font-size: 12px;
    font-weight: 600;
  }
  @media (max-width: 1000px) {
    .toggle {
      min-height: var(--ws-target);
    }
  }
  .toggle.on {
    background: var(--ws-amber-soft);
    border-color: var(--ws-record);
  }
  .toggle.running {
    background: color-mix(in srgb, var(--ws-record) 19%, transparent);
  }
  .toggle .ws-number {
    font-size: 12px;
  }
  .mark {
    width: 9px;
    height: 9px;
    border-radius: 5px;
    border: 2px solid var(--ws-muted);
  }
  .mark.on {
    border-color: var(--ws-record);
  }
  .mark.square {
    border: none;
    border-radius: 1px;
    background: var(--ws-record);
  }
  .anchor {
    position: relative;
  }
  .clear {
    position: fixed;
    inset: 0;
    z-index: 40;
  }
  .panel {
    position: fixed;
    z-index: 41;
    width: min(280px, calc(100vw - 16px));
    padding: var(--ws-space-l);
    display: flex;
    flex-direction: column;
    gap: var(--ws-space-s);
    border-radius: 8px;
    background: var(--ws-panel);
    border: 1px solid var(--ws-border);
    box-shadow: 0 8px 24px var(--ws-shadow);
    font-size: 14px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--ws-space-s);
  }
  .grow {
    flex: 1;
  }
  .value {
    font-size: 12px;
  }
  .meter {
    position: relative;
    height: 8px;
    border-radius: 4px;
    background: var(--ws-panel2);
    border: 1px solid var(--ws-border);
  }
  .fill {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    border-radius: 4px;
    background: var(--ws-amber);
  }
  .fill.loud {
    background: var(--ws-record);
  }
  .mark-line {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    background: var(--ws-text);
  }
</style>
