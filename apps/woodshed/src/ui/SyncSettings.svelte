<!-- #175 (#54/AK7–AK10, #161): the settings «Sync» (sync_settings.dart): off or Google Drive, sign in and out, the
     status with the last sync per device and the errors, «Sync now», restoring a backup, and on the desktop the folders
     to sync at the first sign-in. -->
<script lang="ts">
  import { app } from '../lib/ui/app-context.ts';
  import { listen } from '../lib/ui/listen.svelte.ts';
  import { accountStatusText, deviceName, sortedDevices, syncTime } from '../lib/ui/sync-settings.ts';

  let { close }: { close: () => void } = $props();
  const { c, l, overlays } = app();
  const a = c.cloud;
  const w = listen(a);
  const v = $derived.by(() => {
    void w.version;
    return {
      choice: a.choice,
      google: a.choice === 'google',
      status: accountStatusText(l, a),
      signingIn: a.signingIn,
      signedIn: a.signedIn && !a.needsSignIn,
      lastSync: a.lastSync,
      errors: a.errors,
      devices: sortedDevices(a),
      syncing: a.status === 'syncing',
    };
  });

  const say = (text: string): Promise<unknown> => overlays.ask({ kind: 'message', text });

  async function signIn(): Promise<void> {
    const ok = await a.signIn({ doneText: l.t('syncBrowserDone') });
    if (ok === false) {
      await say(l.t('syncSignInFailed'));
      return;
    }
    if (a.needsFolderChoice) await overlays.ask({ kind: 'syncFolders' });
  }

  async function signOut(): Promise<void> {
    if (await overlays.confirm(l.t('syncSignOut'), l.t('syncSignOutText'), l.t('syncSignOut'))) await a.signOut();
  }

  async function restore(): Promise<void> {
    const chosen = await overlays.ask({ kind: 'syncRestore' });
    if (chosen === null) return;
    if (await a.restore(chosen)) await say(l.t('syncRestoreDone'));
  }
</script>

<div class="settings" data-testid="syncSettings">
  <h2>{l.t('settings')}</h2>
  <h3>{l.t('syncSection')}</h3>
  <div class="choices" role="radiogroup">
    <label data-testid="syncChoice-none">
      <input type="radio" name="sync" checked={v.choice === 'none'} onchange={() => void a.choose('none')} />
      {l.t('syncOff')}
    </label>
    {#if a.googleAvailable}
      <label data-testid="syncChoice-google">
        <input type="radio" name="sync" checked={v.google} onchange={() => void a.choose('google')} />
        {l.t('syncGoogle')}
      </label>
    {/if}
  </div>
  {#if !a.googleAvailable && a.secretStoreMissing}
    <p data-testid="syncNoSecretStore">{l.t('syncNoSecretStore')}</p>
  {:else if !a.googleAvailable}
    <p class="hint" data-testid="syncWebOnly">{l.t('syncGoogleWebOnly')}</p>
  {/if}
  {#if v.google}
    <hr />
    <p data-testid="syncStatus">{v.status}</p>
    {#if v.signingIn}
      <p>{l.t('syncSigningIn')}</p>
      <div><button class="text-button" onclick={() => a.cancelSignIn()}>{l.t('cancel')}</button></div>
    {:else if !v.signedIn}
      <div>
        <button class="filled" data-testid="syncSignIn" onclick={() => void signIn()}>{l.t('syncSignIn')}</button>
      </div>
    {:else}
      <p data-testid="syncLastSync">
        {v.lastSync === null ? l.t('syncNever') : l.t('syncLastSync', { time: syncTime(l, v.lastSync) })}
      </p>
      {#if v.errors.length > 0}
        <p class="error" data-testid="syncErrors" title={v.errors.join('\n')}>
          {l.t('syncErrors', { count: v.errors.length })}
        </p>
      {/if}
      {#if v.devices.length > 0}
        <h4>{l.t('syncDevices')}</h4>
        {#each v.devices as [id, time] (id)}
          <div class="device" data-testid="syncDevice-{id}">
            <span>{deviceName(l, a, id)}</span>
            <span>{time === null ? l.t('syncUnknown') : syncTime(l, time)}</span>
          </div>
        {/each}
      {/if}
      <div class="buttons">
        <button class="filled" data-testid="syncNow" disabled={v.syncing} onclick={() => void a.syncNow()}>
          {l.t('syncNow')}
        </button>
        <button class="outlined" data-testid="syncRestore" onclick={() => void restore()}>
          {l.t('syncRestoreEllipsis')}
        </button>
        <button class="text-button" data-testid="syncSignOut" onclick={() => void signOut()}>
          {l.t('syncSignOut')}
        </button>
      </div>
    {/if}
  {/if}
  <div class="actions">
    <button class="text-button" data-testid="syncSettingsClose" onclick={close}>{l.t('ok')}</button>
  </div>
</div>

<style>
  .settings {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  h2 {
    margin: 0 0 4px;
    font-size: 20px;
    font-weight: 600;
  }
  h3 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }
  h4 {
    margin: 8px 0 0;
    font-size: 14px;
    font-weight: 600;
  }
  p {
    margin: 0;
  }
  .hint {
    color: var(--ws-muted);
  }
  .error {
    color: var(--ws-record);
  }
  hr {
    width: 100%;
    border: none;
    border-top: 1px solid var(--ws-border);
  }
  .choices {
    display: flex;
    flex-direction: column;
  }
  .choices label {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: var(--ws-target);
  }
  input[type='radio'] {
    accent-color: var(--ws-amber);
    width: 18px;
    height: 18px;
  }
  .device {
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 8px;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 8px;
  }
  .filled,
  .outlined,
  .text-button {
    min-height: var(--ws-target);
    padding: 0 16px;
    border-radius: 999px;
    font-weight: 600;
  }
  .filled {
    border: none;
    background: var(--ws-amber);
    color: var(--ws-bg);
  }
  .outlined {
    border: 1px solid var(--ws-border);
    background: transparent;
    color: var(--ws-amber);
  }
  .text-button {
    border: none;
    background: transparent;
    color: var(--ws-amber);
  }
</style>
