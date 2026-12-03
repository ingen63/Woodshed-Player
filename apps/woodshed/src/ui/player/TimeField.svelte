<!-- #175 (#22): a time to type in (TimeField of player_view.dart): mm:ss.t; taken over when the field loses the focus
     or with Return, a wrong entry shows the old time again. -->
<script lang="ts">
  import { formatTimePrecise, parseTime } from '../../lib/domain/index.ts';
  import { timePattern } from '../../lib/ui/messages.ts';

  let {
    value,
    oncommit,
    fontSize,
    testid,
  }: { value: number; oncommit: (v: number) => void; fontSize: number; testid: string } = $props();
  let text = $state('');
  let focused = $state(false);

  $effect(() => {
    if (!focused) text = formatTimePrecise(value);
  });

  function commit(): void {
    const parsed = parseTime(text);
    if (parsed !== null) oncommit(parsed);
    text = formatTimePrecise(parsed ?? value);
  }
</script>

<input
  class="ws-number"
  data-testid={testid}
  inputmode="decimal"
  placeholder={timePattern}
  style:font-size="{fontSize}px"
  style:width="{fontSize * 0.62 * 7 + 12}px"
  bind:value={text}
  onfocus={() => (focused = true)}
  onblur={() => {
    focused = false;
    commit();
  }}
  onkeydown={(e) => {
    if (e.key === 'Enter') e.currentTarget.blur();
  }}
/>

<style>
  input {
    text-align: center;
    border: none;
    border-bottom: 2px solid transparent;
    background: transparent;
    /* Flutter's isDense field, 4 px less on top and bottom with the compact density of the desktop platforms */
    padding: calc(4px + var(--ws-density-pad, 0px)) 2px;
    outline: none;
  }
  input:focus {
    border-bottom-color: var(--ws-amber);
  }
</style>
