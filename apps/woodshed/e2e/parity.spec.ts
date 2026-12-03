// #175 (M8): the criteria of the Flutter views in the parity list (docs/MIGRATION-PARITAET.md) that a test in the
// browser can check, against the browser build with the fake platform of the demo. Each test names the criteria of
// the Flutter tests it takes over (areas_test, studio_design_test, player_view_test, selection_view_test,
// library_section_test, sidebar_width_test, window_size_test, same_names_test, appearance_test, trim_view_test …).
import { expect, type Page, test } from '@playwright/test';
import { cutTexts, importTrack, scrolled, showArea, sizes, start, state, text, until, withHook } from './app.ts';

/** The studio state (five tracks, «Blues in F» loaded at 0.75× with loop and ramp). */
async function studio(page: Page, query: Record<string, string> = {}): Promise<void> {
  await start(page, { demo: 'studio', ...query });
  await until(page, (s) => s.hasTrack, 'studio loaded');
}

test('#115/AK1, #17/AK6, #30/AK4, #30/AK13 the layouts by width and the areas in each', async ({ page }) => {
  for (const name of ['desktop', 'tablet', 'phone'] as const) {
    await page.setViewportSize(sizes[name]);
    await studio(page);
    await expect(page.getByTestId(`layout:${name}`)).toBeVisible();
    // desktop: library fixed on the left; tablet: on demand; phone: one column with the tab bar
    await expect(page.getByTestId('librarySidebar')).toHaveCount(name === 'desktop' ? 1 : 0);
    await expect(page.getByTestId(name === 'phone' ? 'areaTabBar' : 'areaSwitcher')).toBeVisible();
    for (const area of ['practice', 'metronome', 'player'] as const) await showArea(page, area);
  }
});

test('#115/AK2, #115/AK5, #115/AK4, #17/AK2 what each area shows', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await studio(page);
  // Player: title, play/pause, jumps, position and volume, no practice modules
  for (const id of ['playerTitle', 'playPause', 'previous', 'next', 'playerPosition', 'playerVolume']) {
    await expect(page.getByTestId(id), id).toBeVisible();
  }
  for (const id of ['card:loop', 'card:speed', 'card:ramp', 'card:metronome']) {
    await expect(page.getByTestId(id), id).toHaveCount(0);
  }
  // Practice: loop, speed and ramp, but no metronome module
  await showArea(page, 'practice');
  for (const id of ['card:timeline', 'card:loop', 'card:speed', 'card:ramp']) {
    await expect(page.getByTestId(id), id).toBeVisible();
  }
  await expect(page.getByTestId('card:metronome')).toHaveCount(0);
  // Metronome: all settings of the metronome module
  await showArea(page, 'metronome');
  for (const id of ['card:metronome', 'card:meter', 'card:ramp', 'metronomeToggle', 'bpmSlider', 'tap']) {
    await expect(page.getByTestId(id).first(), id).toBeVisible();
  }
});

test('#115/AK3, #115/AK6 changing the area keeps playback; track and metronome never run together', async ({
  page,
}) => {
  await page.setViewportSize(sizes.desktop);
  await studio(page);
  await page.getByTestId('playPause').click();
  await until(page, (s) => s.playing, 'playing');
  for (const area of ['practice', 'player'] as const) {
    await showArea(page, area);
    expect((await state(page)).playing, area).toBe(true);
  }
  await showArea(page, 'metronome');
  expect((await state(page)).playing).toBe(true);
  await page.getByTestId('metronomeToggle').click();
  const s = await until(page, (x) => x.metronomeRunning, 'metronome running');
  expect(s.playing).toBe(false); // the metronome paused the track
  await showArea(page, 'practice');
  await page.getByTestId('playPause').click();
  await until(page, (x) => x.playing && !x.metronomeRunning, 'track again, metronome stopped');
});

test('#17/AK3, #30/AK7, #19/AK8 speed: switch, slider, presets, tempo the largest number', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await studio(page);
  await showArea(page, 'practice');
  for (const v of ['0.5', '0.75', '0.8', '1']) await expect(page.getByTestId(`preset:${v}`)).toBeVisible();
  await expect(page.getByTestId('speedSlider')).toHaveAttribute('step', '0.05');
  await page.getByTestId('preset:0.8').click();
  await until(page, (s) => s.speed === 0.8, 'preset 0.8');
  const sizesOfNumbers = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.ws-number')].map((e) => [
      e.dataset.testid ?? '',
      parseFloat(getComputedStyle(e).fontSize),
    ]),
  );
  const largest = Math.max(...sizesOfNumbers.map(([, f]) => f as number));
  expect(sizesOfNumbers.find(([id]) => id === 'speedValue')?.[1]).toBe(largest);
});

test('#17/AK4, #19/AK9, #30/AK6 loop: fields in mm:ss.d, «S here» and «E here», markers S and E', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await studio(page);
  await showArea(page, 'practice');
  const fields = page.getByTestId('card:loop').locator('input');
  await expect(fields).toHaveCount(2);
  await expect(fields.nth(0)).toHaveValue('00:42.0');
  await expect(fields.nth(1)).toHaveValue('00:58.5');
  await expect(page.getByTestId('here:Anfang')).toBeVisible();
  await expect(page.getByTestId('here:Ende')).toBeVisible();
  await expect(page.getByTestId('card:timeline').getByText('S', { exact: true })).toBeVisible();
  await expect(page.getByTestId('card:timeline').getByText('E', { exact: true })).toBeVisible();
  // typing a time moves the loop end
  await fields.nth(1).fill('01:00.0');
  await fields.nth(1).press('Enter');
  await until(page, (s) => s.loopEnd === 60, 'loop end typed');
});

test('#30/AK11, #30/AK12, #29/AK8, #19/AK7 waveform with overview and detail, ramp ladder and pass counter', async ({
  page,
}) => {
  await page.setViewportSize(sizes.desktop);
  await studio(page);
  await showArea(page, 'practice');
  await expect(page.getByTestId('waveformOverview')).toBeVisible();
  await expect(page.getByTestId('waveformDetail')).toBeVisible();
  await expect(page.getByTestId('rampLadder')).toBeVisible();
  await expect(page.getByTestId('ramp:status')).toHaveText(
    await text(page, 'rampStatus', { percent: 75, passes: 7, total: 10 }),
  );
});

test('#30/AK5 a width change across a boundary keeps the state', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await studio(page);
  await showArea(page, 'practice');
  const before = await state(page);
  for (const name of ['tablet', 'phone', 'desktop'] as const) {
    await page.setViewportSize(sizes[name]);
    await expect(page.getByTestId(`layout:${name}`)).toBeVisible();
    const s = await state(page);
    expect([s.area, s.position, s.loopStart, s.loopEnd, s.speed], name).toEqual([
      before.area,
      before.position,
      before.loopStart,
      before.loopEnd,
      before.speed,
    ]);
  }
});

test('#30/AK8, #135/AK3 touch targets at least 44 × 44 on iPhone and iPad', async ({ page }) => {
  for (const name of ['tablet', 'phone'] as const) {
    await page.setViewportSize(sizes[name]);
    await studio(page, { platform: 'ios' });
    for (const area of ['player', 'practice', 'metronome'] as const) {
      await showArea(page, area);
      // on the phone the player itself, as the Flutter test after choosing a track
      if (name === 'phone' && area === 'player') await page.getByTestId('openPlayer').click();
      const small = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('button, [role="switch"], select, input[type="range"]')]
          // as studio_design_test.dart: buttons, switches, menus and sliders; «Choose another track ›» and the
          // mini bar that opens its area are links (InkWell) there and are left out
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && e.dataset.testid !== 'chooseTrack' && !e.classList.contains('open');
          })
          .map((e) => {
            const r = e.getBoundingClientRect();
            return {
              id: e.dataset.testid ?? e.getAttribute('aria-label') ?? e.textContent?.trim(),
              w: r.width,
              h: r.height,
            };
          })
          .filter((b) => b.w < 43.5 || b.h < 43.5),
      );
      expect(small, `${name} ${area}`).toEqual([]);
    }
  }
});

test('#30/AK9 shortcut badges only with a keyboard; ⌘ on the Mac, Ctrl on Windows', async ({ page }) => {
  await page.setViewportSize(sizes.tablet);
  await studio(page, { platform: 'ios' });
  await showArea(page, 'practice');
  await expect(page.getByTestId('shortcutBadge')).toHaveCount(0);
  await page.keyboard.press('Shift'); // a hardware keyboard appears
  await expect(page.getByTestId('shortcutBadge').first()).toBeVisible();
  await page.setViewportSize(sizes.desktop);
  for (const [platform, command] of [
    ['mac', '⌘K'],
    ['windows', 'Ctrl+K'],
  ] as const) {
    await studio(page, { platform });
    await expect(page.getByTestId('librarySearch')).toHaveAttribute(
      'placeholder',
      new RegExp(command.replace('+', '\\+')),
    );
  }
});

test('#31/AK1, #31/AK2, #31/AK3 appearance: System, Light, Dark', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await page.emulateMedia({ colorScheme: 'dark' });
  await studio(page);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const dark = await background();
  await page.getByTestId('libraryMoreMenu').click();
  for (const a of ['system', 'light', 'dark']) await expect(page.getByTestId(`appearance-${a}`)).toBeVisible();
  await page.getByTestId('appearance-light').click();
  const light = await background();
  expect(light).not.toBe(dark);
  await page.emulateMedia({ colorScheme: 'dark' }); // the system does not count for «Light»
  expect(await background()).toBe(light);
  await page.getByTestId('libraryMoreMenu').click();
  await page.getByTestId('appearance-dark').click();
  expect(await background()).toBe(dark);
  await page.getByTestId('libraryMoreMenu').click();
  await page.getByTestId('appearance-system').click();
  await page.emulateMedia({ colorScheme: 'light' }); // «System» follows a change while running
  await expect.poll(background).toBe(light);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(background).toBe(dark);
});

test('#122/AK1, #122/AK5, #122/AK6, #122/AK8 selecting several tracks; delete asks once with the count', async ({
  page,
}) => {
  await page.setViewportSize(sizes.desktop);
  await studio(page);
  await page.getByTestId('track:Walzer Nr. 2').click({ modifiers: ['Meta'] });
  await page.getByTestId('track:Bossa in D').click({ modifiers: ['Meta'] });
  await expect(page.getByTestId('selectionCount')).toHaveText(await text(page, 'selectionCount', { count: 2 }));
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('selectionBar')).toHaveCount(0);
  await page.getByTestId('track:Walzer Nr. 2').click({ modifiers: ['Meta'] });
  await page.getByTestId(/^track:Et/).click({ modifiers: ['Shift'] });
  await expect(page.getByTestId('selectionCount')).toHaveText(await text(page, 'selectionCount', { count: 2 }));
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('dialog:confirm')).toContainText(await text(page, 'deleteTracksTitle', { count: 2 }));
  await page.keyboard.press('Escape');
  expect(await withHook(page, (w) => w.library.tracks.length, null)).toBe(5);
});

test('#122/AK2 iPhone: «Select» starts a selection with checks', async ({ page }) => {
  await page.setViewportSize(sizes.phone);
  await studio(page, { platform: 'ios' });
  await page.getByTestId('menu:Walzer Nr. 2').click();
  await page.getByTestId('selectTracks').click();
  await expect(page.getByTestId('checked:Walzer Nr. 2')).toBeVisible();
  await expect(page.getByTestId('unchecked:Bossa in D')).toBeVisible();
  await expect(page.getByTestId('selectionCount')).toHaveText(await text(page, 'selectionCount', { count: 1 }));
});

test('#123/AK1, #123/AK2, #123/AK4 the section «Library» closed on a new device, opened by a click', async ({
  page,
}) => {
  await page.setViewportSize(sizes.desktop);
  await start(page, { libraryOpen: '0' });
  await importTrack(page, 'Sine test tone');
  await expect(page.getByTestId('track:Sine test tone')).toHaveCount(0);
  await expect(page.getByTestId('newPlaylist')).toBeVisible(); // the playlists without scrolling
  // the loaded track stays at hand in the player
  await expect(page.getByTestId('playerTitle')).toHaveText('Sine test tone');
  await page.getByTestId('section:library').click();
  await expect(page.getByTestId('track:Sine test tone')).toBeVisible();
  await page.getByTestId('section:library').click();
  await expect(page.getByTestId('track:Sine test tone')).toHaveCount(0);
});

test('#129/AK1, #129/AK2, #129/AK4, #129/AK5 the width of the sidebar: drag within limits, double click resets', async ({
  page,
}) => {
  for (const platform of ['mac', 'ios'] as const) {
    await page.setViewportSize({ width: 1600, height: 900 });
    await studio(page, { platform });
    const edge = page.getByTestId('sidebarEdge');
    const bar = page.getByTestId('librarySidebar');
    expect(await edge.evaluate((e) => getComputedStyle(e).cursor)).toBe('col-resize');
    const width = async () => (await bar.boundingBox())?.width ?? 0;
    expect(await width()).toBe(280);
    const drag = async (dx: number) => {
      const box = await edge.boundingBox();
      if (box === null) throw new Error('no edge');
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y, { steps: 5 });
      await page.mouse.up();
    };
    await drag(400);
    expect(await width(), platform).toBe(480);
    await drag(-600);
    expect(await width(), platform).toBe(260);
    await edge.dblclick();
    await expect.poll(width).toBe(280);
  }
});

for (const lang of ['en', 'de'] as const) {
  test(`#130/AK1, #130/AK5, #133/AK1, #133/AK2, #133/AK4, #133/AK5 no scrolling or overflow at the default and the smallest size (${lang})`, async ({
    page,
  }) => {
    for (const size of [
      { width: 1200, height: 880 },
      { width: 1010, height: 650 },
    ]) {
      await page.setViewportSize(size);
      await studio(page, { lang });
      const areas = size.width === 1200 ? (['player', 'practice', 'metronome'] as const) : (['metronome'] as const);
      for (const area of areas) {
        await showArea(page, area);
        expect(await scrolled(page), `${String(size.width)} ${area}`).toEqual([]);
        expect(await cutTexts(page, ''), `${String(size.width)} ${area}`).toEqual([]);
      }
      // #133/AK4: with the ramp on and off
      await page.getByTestId(`switch:${await text(page, 'autoTempoRamp')}`).click();
      expect(await scrolled(page), `${String(size.width)} ramp on`).toEqual([]);
      await page.getByTestId(`switch:${await text(page, 'autoTempoRamp')}`).click();
    }
  });
}

test('#133/AK3 tablet and phone: the metronome stays in one column and scrolls', async ({ page }) => {
  for (const name of ['tablet', 'phone'] as const) {
    await page.setViewportSize(sizes[name]);
    await studio(page);
    await showArea(page, 'metronome');
    await expect(page.getByTestId('metronomeColumns')).toHaveCount(0);
    expect(await page.getByTestId('metronomeScreen').evaluate((e) => getComputedStyle(e).overflowY)).toBe('auto');
  }
});

test('#135/AK1, #135/AK2 the title «Library» and the five buttons at every width of the sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await studio(page, { lang: 'de' });
  const edge = page.getByTestId('sidebarEdge');
  const box = await edge.boundingBox();
  if (box === null) throw new Error('no edge');
  for (const dx of [-20, 0, 100, 200]) {
    await edge.dblclick();
    await page.mouse.move(box.x + box.width / 2, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + 100, { steps: 3 });
    await page.mouse.up();
    const title = page.getByTestId('libraryTitle');
    expect(await title.evaluate((e) => e.scrollWidth <= e.clientWidth), `title at ${String(dx)}`).toBe(true);
    for (const id of ['addFiles', 'sortMenu', 'libraryMoreMenu']) {
      await expect(page.getByTestId(id), `${id} at ${String(dx)}`).toBeInViewport({ ratio: 1 });
    }
  }
});

test('#143/AK1, #143/AK2, #143/AK3, #143/AK4 tracks, folders and playlists of the same name all show', async ({
  page,
}) => {
  await page.setViewportSize(sizes.desktop);
  await start(page);
  await withHook(
    page,
    async (w) => {
      // the same title, other files (an artist apart), so that the import does not take them for one
      w.addSource('a.mp3', 'Same', 'A');
      w.addSource('b.mp3', 'Same', 'B');
      w.addSource('c.mp3', 'Same', 'C');
      w.addSource('d.mp3', 'Same', 'D');
      await w.library.importFiles(['a.mp3', 'b.mp3']);
      const f1 = w.library.createFolder('Folder');
      const f2 = w.library.createFolder('Folder');
      await w.library.importFiles(['c.mp3'], { folderId: f1.id });
      await w.library.importFiles(['d.mp3'], { folderId: f2.id });
      const ids = w.library.tracks.map((t) => t.id);
      const p1 = w.library.createPlaylist('List');
      const p2 = w.library.createPlaylist('List');
      w.library.addToPlaylist(p1.id, ids.slice(0, 1));
      w.library.addToPlaylist(p2.id, ids.slice(1, 2));
    },
    null,
  );
  // two without a folder and one in each of the two open folders
  await expect(page.getByTestId('folder:Folder')).toHaveCount(2);
  await expect(page.getByTestId('track:Same')).toHaveCount(4);
  await expect(page.getByTestId('playlist:List')).toHaveCount(2);
  for (const p of await page.getByTestId('playlist:List').all()) await p.click();
  await expect(page.getByTestId('entry:List:0')).toHaveCount(2);
  await page.getByTestId('librarySearch').fill('Same');
  await expect(page.getByTestId('searchResults').getByTestId('track:Same')).toHaveCount(4);
});

test('#116/AK1, #116/AK3, #24/AK1 the menu of a track: edit, and trim with a question before cutting', async ({
  page,
}) => {
  await page.setViewportSize(sizes.desktop);
  await studio(page);
  await page.getByTestId('menu:Blues in F').click();
  await page.getByTestId('editTrack').click();
  await expect(page.getByTestId('titleField')).toHaveValue('Blues in F');
  await page.getByTestId('editCancel').click();
  await page.getByTestId('menu:Blues in F').click();
  await page.getByTestId('trimTrack').click();
  await expect(page.getByTestId('trimView')).toBeVisible();
  await expect(page.getByTestId('trimWaveform')).toBeVisible();
  await page.getByTestId('trimStartField').fill('00:10.0');
  await page.getByTestId('trimStartField').press('Enter');
  await page.getByTestId('trimApply').click();
  await expect(page.getByTestId('dialog:confirm')).toContainText(await text(page, 'trimConfirmTitle'));
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('trimView')).toBeVisible();
});

test('#23/AK3 the metronome ramp by time shows only start, target and duration', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await studio(page);
  await showArea(page, 'metronome');
  await page.getByTestId('rampMode:time').click();
  for (const id of ['ramp:start', 'ramp:target', 'ramp:minutes']) await expect(page.getByTestId(id)).toBeVisible();
  for (const id of ['ramp:step', 'ramp:everyBars']) await expect(page.getByTestId(id)).toHaveCount(0);
  await page.getByTestId('rampMode:bars').click();
  await expect(page.getByTestId('ramp:everyBars')).toBeVisible();
});

test('#50/AK6 «About» links to the privacy policy and the terms', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await studio(page);
  await page.getByTestId('libraryMoreMenu').click();
  await page.getByTestId('aboutButton').click();
  await expect(page.getByTestId('aboutPrivacy')).toBeVisible();
  await expect(page.getByTestId('aboutTerms')).toBeVisible();
});

test('#179 (#27/AK4, #119/AK2) «About» › «View licenses»: fonts and engine in the browser, no LAME there', async ({
  page,
}) => {
  await page.setViewportSize(sizes.desktop);
  await studio(page);
  await page.getByTestId('libraryMoreMenu').click();
  await page.getByTestId('aboutButton').click();
  await page.getByTestId('aboutLicenses').click();
  await expect(page.getByTestId('licensesView')).toContainText(await text(page, 'licensesTitle'));
  for (const name of ['Woodshed Player', 'Inter', 'JetBrains Mono', 'miniaudio', 'Signalsmith Stretch', 'libFLAC']) {
    await expect(page.getByTestId(`license:${name}`)).toBeVisible();
  }
  await expect(page.getByTestId('license:LAME')).toHaveCount(0);
  await page.getByTestId('license:Inter').locator('summary').click();
  await expect(page.getByTestId('license:Inter')).toContainText('SIL OPEN FONT LICENSE Version 1.1');
  await page.getByTestId('licensesClose').click();
  await expect(page.getByTestId('aboutDialog')).toBeVisible();
});

test('#42/AK4 in the browser the hints without a track name the file picker', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await start(page);
  await expect(page.locator('[data-testid="layout:desktop"]')).toContainText(
    await text(page, 'emptyLibraryHintBrowser'),
  );
});

test('#19/AK10 without a track the views say «No track selected»', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await start(page);
  await expect(page.getByTestId('playerTitle')).toHaveText(await text(page, 'noTrackSelected'));
  await showArea(page, 'practice');
  await expect(page.getByTestId('card:empty')).toContainText(await text(page, 'noTrackSelected'));
});

test('#17/AK1 a track dragged onto a folder moves into it; the menu of a track', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await studio(page);
  await withHook(page, (w) => void w.library.createFolder('Etudes'), null);
  await page.getByTestId('track:Walzer Nr. 2').dragTo(page.getByTestId('folder:Etudes'));
  await expect
    .poll(() =>
      withHook(
        page,
        (w) =>
          (w.library.tracks.find((t) => t.title === 'Walzer Nr. 2') as unknown as { folderId: string | null }).folderId,
        null,
      ),
    )
    .not.toBeNull();
  await page.getByTestId('menu:Bossa in D').click();
  await expect(page.getByTestId('menu')).toBeVisible();
});

test('#115/AK13 a pause in Metronome sets an active ramp back to its start tempo', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await studio(page);
  await showArea(page, 'metronome');
  await page.getByTestId(`switch:${await text(page, 'autoTempoRamp')}`).click();
  const startBpm = Number(await page.getByTestId('ramp:start').textContent());
  await page.getByTestId('metronomeToggle').click();
  await until(page, (s) => s.metronomeRunning, 'running');
  await withHook(page, (w) => w.controller.metronome.setBpm(150), null);
  await page.getByTestId('metronomeToggle').click();
  await until(page, (s) => !s.metronomeRunning && s.bpm === startBpm, 'stopped at the start tempo');
});
