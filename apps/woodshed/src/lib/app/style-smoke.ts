// #195: part of every smoke test of the built desktop app (tools/smoke_app.sh): the variables of @woodshed/ui-kit, which
// main.ts inserts as a <style>, apply in the page as the package delivers it. A CSP that drops inserted styles (a nonce
// or hash in style-src) leaves them out: the text falls back to the browser's serif font, the colours to its defaults.
import { textFont } from '@woodshed/ui-kit';

/** What the check reads of the page: a custom property of :root and the computed font of the body. */
export interface StyleProbe {
  variable(name: string): string;
  readonly bodyFont: string;
}

/** Null when the variables of the theme and the text font apply, otherwise what is missing. */
export function smokeStyles(p: StyleProbe): string | null {
  for (const name of ['--ws-font-text', '--ws-bg', '--ws-text']) {
    if (p.variable(name).trim() === '') return `styles missing: ${name} is not set`;
  }
  if (!p.bodyFont.includes(textFont)) return `styles missing: body font ${p.bodyFont}`;
  return null;
}
