<!-- #175 (#22, #28, #29, #30): the area Practice (PlayerView of player_view.dart): header with title and clock, the
     timeline, the loop bar, speed and ramp, the transport; on a phone a bar for the thumbs. -->
<script lang="ts">
  import { rangeFill } from '../../lib/ui/range-fill.ts';
  import { formatPreset } from '@woodshed/i18n';
  import { PlaybackSettings } from '@woodshed/storage';
  import { metrics, type Size } from '@woodshed/ui-kit';
  import { appName, formatTime, formatTimePrecise } from '../../lib/domain/index.ts';
  import { app } from '../../lib/ui/app-context.ts';
  import { listen } from '../../lib/ui/listen.svelte.ts';
  import { boldMark, loadErrorMessage, openFileHint, rampStatus, withBold } from '../../lib/ui/messages.ts';
  import { keys } from '../../lib/ui/shortcuts.ts';
  import { ladderBar, ladderLabelEvery, rampLadder, rampNow, type Span } from '../../lib/ui/timeline.ts';
  import BorderedButton from '../BorderedButton.svelte';
  import Icon from '../Icon.svelte';
  import IconButton from '../IconButton.svelte';
  import ShortcutBadge from '../ShortcutBadge.svelte';
  import Switch from '../Switch.svelte';
  import TrackArtwork from '../TrackArtwork.svelte';
  import TimeField from './TimeField.svelte';
  import Timeline from './Timeline.svelte';
  import Volume from './Volume.svelte';

  let { size, onchoose, onback = null }: { size: Size; onchoose: () => void; onback?: (() => void) | null } = $props();
  const { c, l, platform, hint, artworkUrl } = app();
  const w = listen(c.player, c.library);
  const m = $derived(metrics(size, platform));
  const p = c.player;

  const s = $derived.by(() => {
    void w.version;
    const st = p.settings;
    const loaded = p.hasTrack && p.duration > 0;
    const loopValid = st.loopEnd >= st.loopStart + 1;
    const activeLoop: Span | null = st.loopEnabled && loopValid ? [st.loopStart, st.loopEnd] : null;
    return {
      loaded,
      loading: p.isLoading,
      loadProgress: p.loadProgress,
      title: p.hasTrack ? c.currentTitle : null,
      artist: c.currentTrack?.artist ?? null,
      artwork: artworkUrl(c.currentArtwork),
      position: p.position,
      duration: p.duration,
      playing: p.isPlaying,
      volume: p.volume,
      st,
      loopValid,
      activeLoop,
      rampCounting: st.rampEnabled && st.speedEnabled && activeLoop !== null,
      rampPasses: p.rampPasses,
      error: p.error,
      trackKey: p.path,
    };
  });

  const presets = [0.5, 0.75, 0.8, 1.0];
  let rampSettings = $state(false);
  const ladder = $derived(rampLadder(s.st));
  const now = $derived(s.st.rampEnabled ? rampNow(ladder, s.st.speed) : null);
  const subtitle = $derived(
    [...(s.artist !== null ? [s.artist] : []), ...(s.loaded ? [formatTime(s.duration)] : [])].join(' · '),
  );
  // between the length of the loop and the pass, as in the Flutter app
  const separator = ' · ';

  const pass = $derived(
    withBold(l.t('loopPass', { current: boldMark, total: String(s.st.rampPasses) }), String(s.rampPasses)),
  );

  function playPause(): void {
    if (!p.hasTrack) return;
    if (p.isPlaying) p.pauseToStart();
    else c.session.playTitle();
  }
  const seek = (t: number) => p.seek(t);
  const clampTime = (t: number) => Math.min(s.duration, Math.max(0, t));
</script>

{#snippet header()}
  <div class="header" class:tablet={size === 'tablet'}>
    {#if onback !== null}<IconButton
        icon="chevronLeft"
        label={l.t('backToLibrary')}
        testid="backToLibrary"
        onclick={onback}
      />{/if}
    {#if s.loaded && size === 'desktop'}<TrackArtwork url={s.artwork} size={40} />{/if}
    <div class="info">
      <span
        class="title ws-ellipsis"
        class:desktop={size === 'desktop'}
        data-testid={s.title === null ? undefined : 'trackTitle'}
      >
        {s.title ?? appName}
      </span>
      {#if subtitle !== ''}<span class="subtitle ws-ellipsis" data-testid="trackSubtitle">{subtitle}</span>{/if}
      <button class="choose" data-testid="chooseTrack" tabindex="-1" onclick={onchoose}>
        {l.t('chooseOtherTrack')}
      </button>
    </div>
    {#if s.loaded}
      <span class="clock ws-number" data-testid="clock">
        {formatTimePrecise(s.position)}{#if size === 'desktop'}<span class="total">
            {` / ${formatTimePrecise(s.duration)}`}
          </span>{/if}
      </span>
    {/if}
  </div>
{/snippet}

{#snippet loopBar()}
  {@const toggle = { label: s.st.loopEnabled ? l.t('loopOn') : l.t('loopOff'), on: s.st.loopEnabled }}
  <section class="ws-panel loopbar {size}" data-testid="card:loop">
    <div class="loop-top">
      <span class="ws-label amber">{l.t('loopLabel')}</span>
      <span class="times">
        <TimeField
          testid="time:Anfang"
          value={s.st.loopStart}
          fontSize={m.loopTimes}
          oncommit={(v) => p.updateSettings((x) => x.copyWith({ loopStart: v }))}
        />
        <span class="ws-number" style:font-size="{m.loopTimes}px">→</span>
        <TimeField
          testid="time:Ende"
          value={s.st.loopEnd}
          fontSize={m.loopTimes}
          oncommit={(v) => p.updateSettings((x) => x.copyWith({ loopEnd: v }))}
        />
      </span>
      <span class="loop-info" data-testid="loopInfo">
        {l.t('loopLength', {
          seconds: Math.max(0, s.st.loopEnd - s.st.loopStart),
        })}{#if s.rampCounting}{separator}{pass[0]}<b>{pass[1]}</b>{pass[2]}{/if}
      </span>
      {#if size === 'desktop'}
        <span class="buttons">
          <BorderedButton
            label={l.t('setStartHere')}
            tooltip={l.t('setStartHereTooltip')}
            testid="here:Anfang"
            shortcut={{ key: keys.loopStart }}
            onclick={() => p.setLoopStart(p.position)}
          />
          <BorderedButton
            label={l.t('setEndHere')}
            tooltip={l.t('setEndHereTooltip')}
            testid="here:Ende"
            shortcut={{ key: keys.loopEnd }}
            onclick={() => p.setLoopEnd(p.position)}
          />
          <BorderedButton
            label={l.t('toLoopStart')}
            icon="backwardEnd"
            iconOnly
            testid="toLoopStart"
            onclick={() => seek(s.st.loopStart)}
          />
          <BorderedButton
            label={l.t('wholeTrack')}
            icon="leftRight"
            testid="wholeTrack"
            onclick={() => p.updateSettings((x) => x.copyWith({ loopStart: 0, loopEnd: p.duration }))}
          />
          <BorderedButton
            label={toggle.label}
            selected={toggle.on}
            testid="loopToggle"
            onclick={() => p.setLoopEnabled(!toggle.on)}
          />
        </span>
      {/if}
    </div>
    {#if size === 'tablet'}
      <div class="row">
        <BorderedButton
          label={l.t('setStartHere')}
          tooltip={l.t('setStartHereTooltip')}
          testid="here:Anfang"
          expand
          shortcut={{ key: keys.loopStart }}
          onclick={() => p.setLoopStart(p.position)}
        />
        <BorderedButton
          label={l.t('setEndHere')}
          tooltip={l.t('setEndHereTooltip')}
          testid="here:Ende"
          expand
          shortcut={{ key: keys.loopEnd }}
          onclick={() => p.setLoopEnd(p.position)}
        />
        <BorderedButton
          label={toggle.label}
          selected={toggle.on}
          testid="loopToggle"
          expand
          onclick={() => p.setLoopEnabled(!toggle.on)}
        />
      </div>
    {/if}
    {#if size !== 'desktop'}
      <div class="wrap">
        <BorderedButton
          label={l.t('toLoopStart')}
          icon="backwardEnd"
          iconOnly
          testid="toLoopStart"
          onclick={() => seek(s.st.loopStart)}
        />
        <BorderedButton
          label={l.t('wholeTrack')}
          icon="leftRight"
          testid="wholeTrack"
          onclick={() => p.updateSettings((x) => x.copyWith({ loopStart: 0, loopEnd: p.duration }))}
        />
        {#if size === 'phone'}<BorderedButton
            label={toggle.label}
            selected={toggle.on}
            testid="loopToggle"
            onclick={() => p.setLoopEnabled(!toggle.on)}
          />{/if}
      </div>
    {/if}
    {#if s.st.loopEnabled && !s.loopValid}
      <div class="warning"><Icon name="warning" size={14} /><span>{l.t('loopTooShort')}</span></div>
    {/if}
  </section>
{/snippet}

{#snippet tempo()}
  <section class="ws-panel card" data-testid="card:speed">
    <div class="card-head">
      <span class="ws-label" title={l.t('speedTooltip')}>{l.t('speed')}</span>
      <ShortcutBadge key="← →" />
      <Switch
        checked={s.st.speedEnabled}
        label={l.t('speed')}
        testid="switch:{l.t('speed')}"
        onchange={(on) => p.setSpeedEnabled(on)}
      />
    </div>
    <div class="dim" class:off={!s.st.speedEnabled} data-testid="dim:speed">
      <span class="ws-number speed" data-testid="speedValue" style:font-size="{m.tempo}px">
        {l.t('rate', { rate: s.st.speed })}
      </span>
      <input
        type="range"
        data-testid="speedSlider"
        min="0.1"
        max="2"
        step="0.05"
        tabindex="-1"
        aria-label={l.t('speed')}
        value={Math.min(2, Math.max(0.1, s.st.speed))}
        use:rangeFill={Math.min(2, Math.max(0.1, s.st.speed))}
        oninput={(e) => p.setSpeed(Math.round(Number(e.currentTarget.value) * 20) / 20)}
      />
      <div class="presets">
        {#each presets as v (v)}
          <BorderedButton
            label={formatPreset(v, l.locale)}
            mono
            expand
            selected={Math.abs(s.st.speed - v) < 0.001}
            testid="preset:{v}"
            onclick={() => p.setSpeed(v)}
          />
        {/each}
      </div>
    </div>
  </section>
{/snippet}

{#snippet ramp()}
  {@const r = s.st}
  <section class="ws-panel card" data-testid="card:ramp">
    <div class="card-head">
      <span class="ws-label">{l.t('rampTitle')}</span>
      <BorderedButton
        label={rampSettings ? l.t('rampSettingsClose') : l.t('rampSettingsOpen')}
        icon={rampSettings ? 'close' : 'slider'}
        iconOnly
        selected={rampSettings}
        testid="rampSettings"
        onclick={() => (rampSettings = !rampSettings)}
      />
      <Switch
        checked={r.rampEnabled}
        label={l.t('rampTitle')}
        testid="switch:{l.t('rampTitle')}"
        onchange={(on) => p.setRamp({ enabled: on })}
      />
    </div>
    <span class="ws-hint">{l.t('rampSummary', { step: r.rampStep, passes: r.rampPasses })}</span>
    <div class="dim" class:off={!r.rampEnabled}>
      <div class="ladder" data-testid="rampLadder" style:gap="{ladder.length > 12 ? 2 : 6}px">
        {#each ladder as step, i (step)}
          {@const reached = now !== null && step <= now}
          <div class="rung">
            <span
              class="bar"
              class:reached
              class:now={step === now}
              data-testid={step === now ? 'ladder:now' : `ladder:${String(step)}`}
              style:height="{ladderBar(i, ladder.length)}px"
            ></span>
            <span class="ws-number step" class:now={step === now}>
              {#if i % ladderLabelEvery(ladder.length) === 0 || i === ladder.length - 1}{step}{/if}
            </span>
          </div>
        {/each}
      </div>
    </div>
    {#if r.rampEnabled}<span class="ws-number status" data-testid="ramp:status">
        {rampStatus(l, r, s.rampPasses)}
      </span>{/if}
    {#if rampSettings}
      <div class="dim settings" class:off={!r.rampEnabled} data-testid="dim:ramp">
        {#snippet stepper(label: string, key: string, value: string, down: () => void, up: () => void)}
          <div class="stepper">
            <span>{label}</span>
            <IconButton icon="remove" {label} testid="ramp:{key}:-" onclick={down} />
            <span class="ws-number value" data-testid="ramp:{key}">{value}</span>
            <IconButton icon="add" {label} testid="ramp:{key}:+" onclick={up} />
          </div>
        {/snippet}
        {@render stepper(
          l.t('rampStartLevel'),
          'start',
          l.t('percent', { value: r.rampStart }),
          () => p.setRamp({ start: r.rampStart - 5 }),
          () => p.setRamp({ start: r.rampStart + 5 }),
        )}
        {@render stepper(
          l.t('rampTargetLevel'),
          'target',
          l.t('percent', { value: r.rampTarget }),
          () => p.setRamp({ target: r.rampTarget - 5 }),
          () => p.setRamp({ target: r.rampTarget + 5 }),
        )}
        <div class="stepper">
          <span>{l.t('rampStepSize')}</span>
          <select
            data-testid="ramp:step"
            disabled={!r.rampEnabled}
            value={r.rampStep}
            onchange={(e) => p.setRamp({ step: Number(e.currentTarget.value) })}
          >
            {#each PlaybackSettings.rampSteps as st (st)}<option value={st}>
                {l.t('rampStepOption', { step: st })}
              </option>{/each}
          </select>
        </div>
        {@render stepper(
          l.t('rampPassesPerLevel'),
          'passes',
          String(r.rampPasses),
          () => p.setRamp({ passes: r.rampPasses - 1 }),
          () => p.setRamp({ passes: r.rampPasses + 1 }),
        )}
      </div>
      <span class="ws-hint">{r.rampEnabled && !s.rampCounting ? l.t('rampNotCountingHint') : l.t('rampHint')}</span>
    {/if}
  </section>
{/snippet}

{#snippet transport()}
  <div class="transport {size}" data-testid="transportBar">
    <button
      class="tbtn"
      title={l.t('jumpToLoopStart')}
      aria-label={l.t('jumpToLoopStart')}
      tabindex="-1"
      onclick={() => seek(s.activeLoop?.[0] ?? 0)}
    >
      <Icon name="backwardEnd" size={m.touch ? 20 : 16} />
    </button>
    <button
      class="tbtn"
      title={l.t('back15')}
      aria-label={l.t('back15')}
      tabindex="-1"
      onclick={() => seek(clampTime(s.position - 15))}
    >
      <Icon name="back15" size={m.touch ? 20 : 16} />
    </button>
    {#if size !== 'phone'}
      <button
        class="tbtn wide"
        data-testid="playPause"
        title={s.playing ? l.t('pause') : l.t('play')}
        aria-label={s.playing ? l.t('pause') : l.t('play')}
        tabindex="-1"
        onclick={playPause}
      >
        <Icon name={s.playing ? 'pause' : 'play'} size={m.touch ? 20 : 16} />
      </button>
    {/if}
    <button
      class="tbtn"
      title={l.t('forward15')}
      aria-label={l.t('forward15')}
      tabindex="-1"
      onclick={() => seek(clampTime(s.position + 15))}
    >
      <Icon name="forward15" size={m.touch ? 20 : 16} />
    </button>
    {#if size !== 'phone'}<ShortcutBadge key={l.t('spaceKey')} />{/if}
    <Volume value={s.volume} width={120} onchange={(v) => p.setVolume(v)} />
  </div>
{/snippet}

<div class="practice" style:--pad="{m.pad}px" style:--gap="{m.gap}px">
  {#if s.loading}<div class="loading" data-testid="loading" style:width="{s.loadProgress * 100}%"></div>{/if}
  <div class="column">
    {@render header()}
    {#if s.error !== null}
      <section class="ws-panel error">
        <Icon name="warning" size={18} /><span>{loadErrorMessage(l, s.error)}</span>
      </section>
    {/if}
    {#if !s.loaded}
      <section class="ws-panel empty" data-testid="card:empty">
        <Icon name="musicNote" size={44} />
        <h2>{l.t('noTrackSelected')}</h2>
        <p>{openFileHint(l, hint)}</p>
        <BorderedButton
          label={l.t('openFile')}
          icon="folder"
          testid="openFile"
          shortcut={{ key: keys.open, command: true }}
          onclick={() => void c.pickAndImport()}
        />
      </section>
    {:else}
      <section class="ws-panel timeline-card" data-testid="card:timeline">
        <Timeline
          position={s.position}
          duration={s.duration}
          loop={s.activeLoop}
          onseek={seek}
          onloopstart={(t) => p.setLoopStart(t)}
          onloopend={(t) => p.setLoopEnd(t)}
          waveform={s.loading ? null : (a, b, n) => p.waveform(a, b, n)}
          trackKey={s.trackKey}
          {size}
          touch={m.touch}
        />
      </section>
      {@render loopBar()}
      {#if size === 'phone'}
        {@render tempo()}
        {@render ramp()}
      {:else}
        <div class="pair">{@render tempo()}{@render ramp()}</div>
      {/if}
      {@render transport()}
    {/if}
  </div>
  {#if s.loaded && size === 'phone'}
    <div class="thumbs" data-testid="thumbBar">
      <button
        title={l.t('setStartHereTooltip')}
        data-testid="here:Anfang"
        tabindex="-1"
        onclick={() => p.setLoopStart(p.position)}
      >
        {l.t('setStartHere')}
      </button>
      <button
        class="strong"
        data-testid="playPause"
        title={s.playing ? l.t('pause') : l.t('play')}
        aria-label={s.playing ? l.t('pause') : l.t('play')}
        tabindex="-1"
        onclick={playPause}
      >
        <Icon name={s.playing ? 'pause' : 'play'} size={22} />
      </button>
      <button
        title={l.t('setEndHereTooltip')}
        data-testid="here:Ende"
        tabindex="-1"
        onclick={() => p.setLoopEnd(p.position)}
      >
        {l.t('setEndHere')}
      </button>
    </div>
  {/if}
</div>

<style>
  .practice {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .loading {
    position: absolute;
    top: 0;
    left: 0;
    height: 2px;
    background: var(--ws-amber);
  }
  .column {
    flex: 1;
    overflow: auto;
    padding: var(--pad);
    display: flex;
    flex-direction: column;
    gap: var(--gap);
  }
  .header {
    display: flex;
    align-items: center;
    gap: var(--ws-space-m);
  }
  .info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
  }
  .header.tablet .info {
    align-items: center;
  }
  .title {
    max-width: 100%;
    font-size: 17px;
    font-weight: 600;
  }
  .title.desktop {
    font-size: 20px;
  }
  .subtitle {
    max-width: 100%;
    font-size: calc(var(--ws-body) - 1px);
    color: var(--ws-muted);
  }
  .choose {
    border: none;
    background: transparent;
    padding: 2px 0;
    color: var(--ws-amber);
    font-size: calc(var(--ws-body) - 1px);
  }
  .clock {
    font-size: var(--ws-clock);
  }
  .total {
    font-size: calc(var(--ws-clock) * 0.72);
    color: var(--ws-muted);
  }
  .error {
    display: flex;
    gap: var(--ws-space-s);
    color: var(--ws-record);
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--ws-space-s);
    padding: 24px;
    text-align: center;
    color: var(--ws-muted);
  }
  .empty h2 {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
    color: var(--ws-text);
  }
  .empty p {
    margin: 0 0 4px;
  }
  .timeline-card {
    padding: 10px 12px;
  }
  @media (max-width: 1000px) {
    .timeline-card {
      padding: 10px 14px 18px;
    }
  }
  .loopbar {
    display: flex;
    flex-direction: column;
    gap: var(--ws-space-s);
  }
  .loopbar.tablet {
    gap: var(--ws-space-m);
  }
  .loop-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: var(--ws-space-l);
    row-gap: var(--ws-space-s);
  }
  .tablet .loop-top {
    column-gap: var(--ws-space-m);
  }
  .phone .loop-top {
    column-gap: var(--ws-space-s);
  }
  .phone .loop-info {
    flex-basis: 100%;
  }
  .amber {
    color: var(--ws-amber);
  }
  .times {
    display: inline-flex;
    align-items: center;
    gap: var(--ws-space-xs);
  }
  .loop-info {
    color: var(--ws-muted);
  }
  .loop-info b {
    color: var(--ws-text);
  }
  .buttons,
  .wrap {
    display: flex;
    flex-wrap: wrap;
    gap: var(--ws-space-s);
  }
  .row {
    display: flex;
    gap: 10px;
  }
  .row > :global(*) {
    flex: 1;
  }
  .warning {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--ws-amber);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--gap);
    align-items: stretch;
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: var(--ws-space-m);
  }
  .card-head {
    display: flex;
    align-items: center;
    gap: var(--ws-space-s);
  }
  .card-head .ws-label {
    flex: 1;
  }
  .dim {
    display: flex;
    flex-direction: column;
    gap: var(--ws-space-m);
  }
  .dim.off {
    opacity: 0.45;
    pointer-events: none;
  }
  .speed {
    color: var(--ws-amber);
  }
  .presets {
    display: flex;
    gap: 6px;
  }
  .presets > :global(*) {
    flex: 1;
  }
  .ladder {
    display: flex;
    align-items: flex-end;
  }
  .rung {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
  }
  .bar {
    border-radius: 3px;
    background: var(--ws-border);
  }
  .bar.reached {
    background: color-mix(in srgb, var(--ws-amber) 45%, transparent);
  }
  .bar.now {
    background: var(--ws-amber);
    outline: 2px solid var(--ws-text);
    outline-offset: -2px;
  }
  .step {
    height: 14px;
    text-align: center;
    font-size: 11px;
    font-weight: 500;
    color: var(--ws-muted);
  }
  .step.now {
    font-weight: 700;
    color: var(--ws-text);
  }
  .status {
    font-size: 15px;
  }
  .settings {
    gap: 0;
  }
  .stepper {
    display: flex;
    align-items: center;
  }
  .stepper > span:first-child {
    flex: 1;
  }
  .stepper .value {
    width: 56px;
    text-align: center;
    font-size: 13px;
    font-weight: 500;
  }
  select {
    background: var(--ws-panel2);
    border: 1px solid var(--ws-border);
    border-radius: 6px;
    padding: 4px 6px;
  }
  .transport {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--ws-space-s);
  }
  .transport.tablet {
    justify-content: center;
  }
  .transport.tablet,
  .transport.phone {
    gap: var(--ws-space-l);
  }
  .tbtn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: calc(32px + var(--ws-density, 0px));
    min-width: calc(37px + var(--ws-density, 0px));
    border: 1px solid var(--ws-border);
    border-radius: 6px;
    background: var(--ws-panel);
  }
  .tbtn.wide {
    min-width: calc(45px + var(--ws-density, 0px));
    background: var(--ws-panel2);
  }
  .tablet .tbtn,
  .phone .tbtn {
    height: calc(max(48px, var(--ws-target)) + var(--ws-density, 0px));
    min-width: calc(max(48px, var(--ws-target)) * 1.15 + var(--ws-density, 0px));
    border-radius: 10px;
  }
  .tablet .tbtn.wide {
    min-width: calc(max(48px, var(--ws-target)) * 1.4 + var(--ws-density, 0px));
  }
  .thumbs {
    display: flex;
    gap: 10px;
    padding: var(--ws-space-s) var(--ws-space-l) calc(var(--ws-space-l) + env(safe-area-inset-bottom));
    background: var(--ws-bg);
  }
  .thumbs button {
    flex: 1;
    min-height: max(56px, var(--ws-target));
    border: 1px solid var(--ws-border);
    border-radius: 12px;
    background: var(--ws-panel);
    font-size: 15px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .thumbs .strong {
    background: var(--ws-panel2);
  }
</style>
