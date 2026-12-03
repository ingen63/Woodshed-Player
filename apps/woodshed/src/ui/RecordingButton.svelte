<!-- #175 (#4, #113, #140, #157): the recording button of the header (recording_button.dart): a warning for a problem,
     the level while recording, the source (system audio or microphone) before it, and the button: a dot idle, a
     square and the duration recording, a ring and «Armed» when the command line armed it. -->
<script lang="ts">
  import { untrack } from 'svelte';
  import type { RecordingPort } from '../lib/app/recording-port.ts';
  import { formatTime } from '../lib/domain/index.ts';
  import { app } from '../lib/ui/app-context.ts';
  import { listen } from '../lib/ui/listen.svelte.ts';
  import { type MicSystem, recordingProblem, recordingSourceLabel } from '../lib/ui/recording-texts.ts';
  import Icon from './Icon.svelte';

  let { rec, mic }: { rec: RecordingPort; mic: MicSystem } = $props();
  const { l, overlays } = app();
  const w = listen(untrack(() => rec));
  const s = $derived.by(() => {
    void w.version;
    const locked = rec.reserved;
    const running = !locked && rec.phase !== 'idle';
    const source = running ? (rec.recordingSource ?? rec.source) : rec.source;
    return {
      locked,
      running,
      armed: rec.phase === 'armed',
      source,
      sources: rec.sources,
      level: Math.min(Math.max(rec.level, 0), 1),
      seconds: rec.seconds,
      problem: recordingProblem(l, rec, mic),
    };
  });
  const tooltip = $derived(
    s.locked
      ? l.t('recordingLockedByArmed')
      : s.armed
        ? l.t('recordingArmedTooltip')
        : s.source === 'microphone'
          ? l.t('recordingTooltipMicrophone')
          : l.t('recordingTooltip'),
  );

  const explain = (text: string): void => void overlays.ask({ kind: 'message', text });

  async function toggle(): Promise<void> {
    if (rec.reserved) explain(l.t('recordingLockedByArmed'));
    else if (rec.busy) await rec.stop();
    else await rec.start(l);
  }

  function sourceMenu(e: MouseEvent): void {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    overlays.openMenu(
      s.sources.map((x) => ({
        id: `recordingSource:${x}`,
        label: recordingSourceLabel(l, x),
        checked: x === s.source,
        onSelect: () => rec.choose(x),
      })),
      r.left,
      r.bottom + 4,
    );
  }
</script>

<div class="recording" data-testid="recordingButton">
  {#if s.problem !== null && !s.locked}
    <button
      class="ws-icon-button warn"
      data-testid="recordingProblem"
      title={s.problem}
      aria-label={s.problem}
      tabindex="-1"
      onclick={() => explain(s.problem ?? '')}
    >
      <Icon name="warning" size={18} />
    </button>
  {/if}
  {#if s.running}
    <span class="level" data-testid="recordingLevel"><span style:width="{s.level * 100}%"></span></span>
  {/if}
  {#if !s.running && s.sources.length > 1}
    <button
      class="ws-icon-button"
      data-testid="recordingSource"
      title={l.t('recordingSource')}
      aria-label={l.t('recordingSource')}
      tabindex="-1"
      onclick={sourceMenu}
    >
      <Icon name={s.source === 'microphone' ? 'mic' : 'laptop'} size={18} />
    </button>
  {/if}
  <button class="toggle" class:running={s.running} title={tooltip} tabindex="-1" onclick={() => void toggle()}>
    <span
      class="mark"
      class:armed={s.armed}
      class:square={s.running && !s.armed}
      data-testid={s.armed ? 'recordingArmedMark' : undefined}
    ></span>
    {#if s.armed}
      <span data-testid="recordingArmed">{l.t('recordingArmed')}</span>
    {:else if s.running}
      <span class="ws-number" data-testid="recordingDuration">{formatTime(s.seconds)}</span>
    {:else}
      <span>{l.t('recording')}</span>
    {/if}
  </button>
</div>

<style>
  .recording {
    display: inline-flex;
    align-items: center;
    gap: var(--ws-space-s);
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
  .toggle.running {
    background: var(--ws-amber-soft);
  }
  .toggle .ws-number {
    font-size: 12px;
  }
  .mark {
    width: 9px;
    height: 9px;
    border-radius: 5px;
    background: var(--ws-record);
  }
  .mark.square {
    border-radius: 1px;
  }
  .mark.armed {
    background: none;
    border: 2px solid var(--ws-record);
  }
</style>
