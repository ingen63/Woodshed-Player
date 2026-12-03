<!-- #175 (#50/AK6): «About Woodshed Player» (about_dialog.dart): version, licence, tag, build date and commit, and the
     links to privacy policy, terms and source code (opened in the browser). -->
<script lang="ts">
  import type { BuildInfo } from '@woodshed/platform';
  import { appName } from '../lib/domain/index.ts';
  import { appVersion, privacyUrl, repositoryUrl, termsUrl } from '../lib/app/app-info.ts';
  import { app } from '../lib/ui/app-context.ts';

  let { close }: { close: () => void } = $props();
  const { c, l } = app();
  let build = $state<BuildInfo | null>(null);
  void c.files.buildInfo().then((b) => (build = b));
  const link = (url: string): void => void c.files.openUrl(url);
  /** The build day (YYYY-MM-DD) as a local date, formatted by the message as yMd. */
  const day = (d: string): Date => {
    const [y, m, dd] = d.split('-').map(Number);
    return new Date(y ?? 0, (m ?? 1) - 1, dd ?? 1);
  };
</script>

<div class="about" data-testid="aboutDialog">
  <h2>{appName}</h2>
  <p>{l.t('aboutVersion', { version: appVersion })}</p>
  <p class="small">{l.t('aboutLicense')}</p>
  {#if build !== null}
    <p data-testid="aboutTag">{build.tag === null ? l.t('aboutNoTag') : l.t('aboutTag', { tag: build.tag })}</p>
    {#if build.date !== null}<p data-testid="aboutBuildDate">{l.t('aboutBuildDate', { date: day(build.date) })}</p>{/if}
    {#if build.commit !== null}<p data-testid="aboutCommit">{l.t('aboutCommit', { commit: build.commit })}</p>{/if}
  {/if}
  <div class="links">
    <button class="link" data-testid="aboutPrivacy" onclick={() => link(privacyUrl)}>{l.t('privacyPolicy')}</button>
    <button class="link" data-testid="aboutTerms" onclick={() => link(termsUrl)}>{l.t('termsOfUse')}</button>
    <button class="link" data-testid="aboutSource" onclick={() => link(repositoryUrl)}>{l.t('sourceCode')}</button>
  </div>
  <div class="actions">
    <button class="link" data-testid="aboutClose" onclick={close}>{l.t('close')}</button>
  </div>
</div>

<style>
  .about {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  h2 {
    margin: 0 0 4px;
    font-size: 22px;
    font-weight: 700;
  }
  p {
    margin: 0;
  }
  .small {
    font-size: 12px;
    color: var(--ws-muted);
    margin-bottom: 6px;
  }
  .links {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    margin-top: 8px;
  }
  .link {
    min-height: 32px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--ws-amber);
    font-weight: 600;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
  }
</style>
