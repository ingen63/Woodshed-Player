// #148 (#175): opening the help and the shortcut overview from the keys and the menus (HelpActions of help_page.dart);
// a second call while one of them is open does not open it again.
import type { AppContext } from './app-context.ts';
import type { HelpTopics } from './help.ts';
import { recordingShown } from './recording-texts.ts';

/** #148/AK13: what this platform has, asked as the features ask it. */
export async function helpTopics(ctx: AppContext): Promise<HelpTopics> {
  const browser = ctx.hint === 'browser';
  return {
    recording: (ctx.recording !== null || ctx.practiceRecording !== null) && recordingShown(browser, ctx.platform),
    export: ctx.c.exporter !== null,
    commandLine: (await ctx.c.files.commandSocket()) !== null,
    web: browser,
    keyboard: ctx.keyboard.available,
  };
}

const open = (ctx: AppContext): boolean =>
  ctx.overlays.dialogs.some((d) => d.spec.kind === 'help' || d.spec.kind === 'shortcuts');

export async function openHelp(ctx: AppContext): Promise<void> {
  if (open(ctx)) return;
  const topics = await helpTopics(ctx);
  if (open(ctx)) return;
  await ctx.overlays.ask({ kind: 'help', topics });
}

export async function openShortcuts(ctx: AppContext): Promise<void> {
  if (open(ctx)) return;
  await ctx.overlays.ask({ kind: 'shortcuts' });
}
