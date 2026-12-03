<!-- #175: a symbol button that repeats its step while held (RepeatButton of metronome/repeat_button.dart): once on
     press, after `delay` every `interval`. The keyboard (Enter, Space) steps once per press. -->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { IconName } from '../lib/ui/icons.ts';
  import Icon from './Icon.svelte';

  let {
    icon,
    label,
    onstep,
    delay = 400,
    interval = 80,
    testid = undefined,
  }: {
    icon: IconName;
    label: string;
    onstep: () => void;
    delay?: number;
    interval?: number;
    testid?: string | undefined;
  } = $props();

  let timer: ReturnType<typeof setTimeout> | null = null;

  function up(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  function down(e: PointerEvent): void {
    if (e.button !== 0) return;
    onstep();
    up();
    const again = (): void => {
      onstep();
      timer = setTimeout(again, interval);
    };
    timer = setTimeout(again, delay);
  }

  function key(e: KeyboardEvent): void {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    onstep();
  }

  onDestroy(up);
</script>

<button
  class="ws-icon-button"
  data-testid={testid}
  title={label}
  aria-label={label}
  onpointerdown={down}
  onpointerup={up}
  onpointerleave={up}
  onpointercancel={up}
  onkeydown={key}
>
  <Icon name={icon} size={18} />
</button>
