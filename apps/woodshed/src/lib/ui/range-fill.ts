// #175: the sliders as Flutter's Material slider (style.dart, sliderTheme): the part of the track up to the thumb in the
// active colour. Chromium and WebKit cannot colour that part by themselves, so this action keeps the share in the CSS
// variable --fill of the input (app.css draws the track with it); Firefox uses ::-moz-range-progress.

/** The share of `value` between `min` and `max` in percent (0 for an empty range). */
export function fillPercent(value: number, min: number, max: number): number {
  if (!(max > min)) return 0;
  return ((Math.min(Math.max(value, min), max) - min) / (max - min)) * 100;
}

/** Keeps --fill of a range input current; `value` is the value the view shows, so a change from outside counts. */
export function rangeFill(node: HTMLInputElement, value?: number): { update(v?: number): void; destroy(): void } {
  const set = (): void => {
    const v = fillPercent(Number(node.value), Number(node.min || 0), Number(node.max || 100));
    node.style.setProperty('--fill', `${String(v)}%`);
  };
  set();
  void value;
  node.addEventListener('input', set);
  return {
    update: () => queueMicrotask(set),
    destroy: () => node.removeEventListener('input', set),
  };
}
