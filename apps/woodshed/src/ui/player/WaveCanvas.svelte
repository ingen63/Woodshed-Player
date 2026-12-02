<!-- #175 (#28): a waveform as bars on a canvas (WavePainter); bars in the loop in amber. -->
<script lang="ts">
  import type { Waveform } from '@woodshed/audio-web';
  import { type Span, waveBars } from '../../lib/ui/timeline.ts';

  let { wave, win, loop }: { wave: Waveform; win: Span; loop: Span | null } = $props();
  let canvas = $state<HTMLCanvasElement | null>(null);
  let width = $state(0);
  let height = $state(0);

  $effect(() => {
    const cv = canvas;
    if (cv === null || width <= 0 || height <= 0) return;
    const ratio = devicePixelRatio;
    cv.width = Math.round(width * ratio);
    cv.height = Math.round(height * ratio);
    const g = cv.getContext('2d');
    if (g === null) return;
    const style = getComputedStyle(cv);
    const color = style.getPropertyValue('--ws-wave');
    const amber = style.getPropertyValue('--ws-amber');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, width, height);
    for (const b of waveBars(wave, win, loop, width, height)) {
      g.fillStyle = b.inLoop ? amber : color;
      g.beginPath();
      g.roundRect(b.x, b.y, b.w, b.h, 1);
      g.fill();
    }
  });
</script>

<div class="wave" bind:clientWidth={width} bind:clientHeight={height}>
  <canvas bind:this={canvas} style:width="{width}px" style:height="{height}px"></canvas>
</div>

<style>
  .wave {
    position: absolute;
    inset: 0;
  }
  canvas {
    display: block;
  }
</style>
