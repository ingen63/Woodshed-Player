<!-- #175: the root of the window: the context of the views (controller, texts, platform, overlays) and the home page.
     Texts only through @woodshed/i18n (R-A4). -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { type AppContext, setApp } from './lib/ui/app-context.ts';
  import { listen } from './lib/ui/listen.svelte.ts';
  import HomePage from './ui/HomePage.svelte';
  import Overlays_ from './ui/Overlays.svelte';

  let {
    ctx,
    theme = null,
  }: {
    ctx: AppContext;
    /** Fixed light or dark (tests); null: the appearance of the library (#149). */ theme?: 'light' | 'dark' | null;
  } = $props();

  // the context is made once for the window; its parts never change
  const app = untrack(() => ctx);
  setApp(app);

  // #149: the appearance of the library (system, light, dark) on the root element
  const w = listen(app.c.library);
  $effect(() => {
    void w.version;
    const a = theme ?? app.c.library.appearance;
    if (a === 'system') delete document.documentElement.dataset['theme'];
    else document.documentElement.dataset['theme'] = a;
  });
  $effect(() => {
    document.documentElement.lang = app.l.locale === 'pseudo' ? 'en' : app.l.locale;
  });
</script>

<HomePage installHint={app.installHint} />
<Overlays_ />
