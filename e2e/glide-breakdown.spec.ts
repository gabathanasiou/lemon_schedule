import { glideMetrics, glideRowCenter, GLIDE_ROW_HEIGHT } from './glideGeometry';
import { test, expect } from '@playwright/test';
import {
  ensureProject, openSeededProject, glideCellId, openGlideCellEditor, waitForGlideCellSelected,
  waitForOverlaySettle,
  APP_URL, APP_BOOT_ANCHOR, loadSeedProject, seedProjectScript, seedLeadCast,
} from './helpers';

test.describe('Glide Breakdown Tab', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  test('renders toolbar and grid container', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);

    const glideBtn = page.getByRole('button', { name: 'Glide Breakdown' });
    await expect(glideBtn).toBeVisible({ timeout: 5000 });
    await glideBtn.click();

    await expect(page.getByRole('button', { name: /^View/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'More actions' })).toBeVisible();
    // 413: Edit/View/Info/CSV are consolidated — no scattered Edit/Info buttons.
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Info', exact: true })).toHaveCount(0);
    await expect(page.locator('[data-glide-status-bar]')).toContainText('Row # = sheet position');
    await expect(page.locator('[data-glide-row-marker-legend]')).toContainText('Scene # = scene number');

    const scroller = page.locator('.dvn-scroller');
    await expect(scroller).toBeAttached();
    const box = await scroller.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(100);
  });

  test('View dropdown menu items are clickable', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);

    const glideBtn = page.getByRole('button', { name: 'Glide Breakdown' });
    await expect(glideBtn).toBeVisible({ timeout: 5000 });
    await glideBtn.click();

    const viewBtn = page.getByRole('button', { name: /^View/ }).first();
    await viewBtn.click();

    // Wrap descriptions stays direct in View; zoom + smooth scroll live in
    // View → Display. Radix submenus hover-open and reposition before the first
    // click, so open by hover, settle, then activate the row directly.
    await page.getByRole('menuitem', { name: 'Wrap descriptions' }).click();
    await expect(page.locator('[data-presence-grid="breakdown-glide"]')).toHaveAttribute('data-glide-wrap-descriptions', 'true');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('lemon_schedule_glide_breakdown_wrap_descriptions'))).toBe('true');
    const clickDisplayItem = async (name: string) => {
      const item = page.getByRole('menuitem', { name, exact: true });
      if (!(await item.isVisible().catch(() => false))) {
        const display = page.getByRole('menuitem', { name: 'Display', exact: true });
        if (!(await display.isVisible().catch(() => false))) {
          await viewBtn.click();
        }
        await display.hover();
        await expect(item).toBeVisible({ timeout: 3000 });
        await waitForOverlaySettle(page);
      }
      await item.evaluate(el => (el as HTMLElement).click());
    };
    await clickDisplayItem('Bigger');
    await expect.poll(() => page.evaluate(() => Number(localStorage.getItem('lemon_schedule_ss_font_size')))).toBeGreaterThan(11);
    await clickDisplayItem('Reset zoom');
    await expect.poll(() => page.evaluate(() => Number(localStorage.getItem('lemon_schedule_ss_font_size')))).toBe(11);
    await clickDisplayItem('Smooth scroll');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('lemon_schedule_glide_smooth_scroll'))).toBe('false');
    await clickDisplayItem('Smooth scroll');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('lemon_schedule_glide_smooth_scroll'))).toBe('true');
  });

  test('adds scene via button and verifies persistence between views', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);

    const sheetBtn = page.getByRole('button', { name: 'Sheet', exact: true });
    await expect(sheetBtn).toBeVisible({ timeout: 5000 });
    await sheetBtn.click();

    const createFirst = page.getByRole('button', { name: 'Create First Scene' });
    await createFirst.click();

    const glideBtn = page.getByRole('button', { name: 'Glide Breakdown' });
    await glideBtn.click();
    await sheetBtn.click();

    const sceneCount = await page.evaluate(() => (window as any).__lemonSchedule?.getProject()?.scenes?.length ?? 0);
    expect(sceneCount).toBeGreaterThanOrEqual(1);
  });

  test('Shift+Enter adds a scene directly below the selected scene', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Glide Breakdown' }).click();
    const scroller = page.locator('.dvn-scroller');
    await expect(scroller).toBeAttached({ timeout: 5000 });
    const sceneIds = () => page.evaluate(() =>
      (window as any).__lemonSchedule.getProject().scenes.map((s: any) => s.id));
    const before = await sceneIds();
    expect(before.length).toBeGreaterThan(1);
    const selectedRow = 1;
    const sr = (await scroller.boundingBox())!;
    await page.mouse.click(sr.x + 50 + 30, sr.y + glideRowCenter(selectedRow));
    await waitForGlideCellSelected(page, glideCellId(1, selectedRow));
    await page.keyboard.press('Shift+Enter');
    await expect.poll(async () => (await sceneIds()).length).toBe(before.length + 1);
    const after = await sceneIds();
    expect(after.slice(0, selectedRow + 1)).toEqual(before.slice(0, selectedRow + 1));
    expect(after.slice(selectedRow + 2)).toEqual(before.slice(selectedRow + 1));
    expect(after[selectedRow + 1]).not.toBe(before[selectedRow]);
  });

  test('Scene # is plain editable text and double-click edits it in place', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Glide Breakdown' }).click();
    const scroller = page.locator('.dvn-scroller');
    await expect(scroller).toBeAttached({ timeout: 5000 });
    const sr = (await scroller.boundingBox())!;
    const sceneNumberX = sr.x + 50 + 30;
    const y0 = sr.y + glideRowCenter(0);

    // The old in-cell info / "Open details" lane is gone.
    await expect(page.getByText(/Open details for/)).toHaveCount(0);

    // Scene # edits as plain text via edit-on-type (pick a free number).
    const newSceneNumber = await page.evaluate(() => {
      const used = new Set(((window as any).__lemonSchedule.getProject().scenes || [])
        .map((s: any) => String(s.sceneNumber ?? '').trim()));
      let n = 9001;
      while (used.has(String(n))) n += 1;
      return String(n);
    });
    await page.mouse.click(sceneNumberX, y0);
    await waitForGlideCellSelected(page, glideCellId(1, 0));
    await page.keyboard.type(newSceneNumber[0]);
    const input = page.locator('#portal textarea, #portal input').first();
    await expect(input).toBeAttached({ timeout: 4000 });
    await input.fill(newSceneNumber);
    await input.press('Enter');
    await expect.poll(() => page.evaluate(() =>
      String((window as any).__lemonSchedule.getProject().scenes[0]?.sceneNumber ?? ''))).toBe(newSceneNumber);

    // Double-clicking Scene # edits it in place (no Scene Sheet).
    const editedByDoubleClick = await page.evaluate(() => {
      const used = new Set(((window as any).__lemonSchedule.getProject().scenes || [])
        .map((s: any) => String(s.sceneNumber ?? '').trim()));
      let n = 9002;
      while (used.has(String(n))) n += 1;
      return String(n);
    });
    const t0 = await page.evaluate(() => Date.now());
    await page.waitForFunction((t) => Date.now() - t >= 650, t0, { polling: 50 });
    const input2 = await openGlideCellEditor(page, { x: sceneNumberX, y: y0 }, glideCellId(1, 0));
    await expect(page.locator('[data-sheet-sticky]')).toHaveCount(0);
    await input2.fill(editedByDoubleClick);
    await input2.press('Enter');
    await expect.poll(() => page.evaluate(() =>
      String((window as any).__lemonSchedule.getProject().scenes[0]?.sceneNumber ?? ''))).toBe(editedByDoubleClick);
    await expect(page.locator('[data-sheet-sticky]')).toHaveCount(0);
  });

  test('range fill: editing one cell writes the value down the selected column (roadmap 139)', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Glide Breakdown' }).click();
    const scroller = page.locator('.dvn-scroller');
    await expect(scroller).toBeAttached({ timeout: 5000 });
    const sr = await scroller.boundingBox();
    expect(sr).not.toBeNull();

    // Script Day column: row marker 50 + sceneNumber 60 + pageCount 80 = 190,
    // width 80 → centre 230. Desktop font 11 → compact grid.
    const scriptDayX = sr!.x + 190 + 40;
    const { headerH, rowH } = glideMetrics();
    const y0 = sr!.y + headerH + rowH / 2;
    const y2 = sr!.y + headerH + rowH * 2 + rowH / 2;

    // Drag a 3-row range down the column.
    await page.mouse.move(scriptDayX, y0);
    await page.mouse.down();
    await page.mouse.move(scriptDayX, y2, { steps: 8 });
    await page.mouse.up();

    // Type over the anchored cell; committing fills the whole selection.
    // Wait for the drag's selection commit before typing — `editOnType` reads
    // the committed selection and would drop the keystroke otherwise (§E).
    await waitForGlideCellSelected(page, glideCellId(3, 0)); // scriptDay = app col 2 + row marker
    await page.keyboard.type('5');
    const input = page.locator('#portal textarea, #portal input').first();
    await expect(input).toBeAttached({ timeout: 4000 });
    await input.fill('5');
    await input.press('Enter');

    await expect.poll(() => page.evaluate(() =>
      (window as any).__lemonSchedule.getProject().scenes.slice(0, 3).map((s: any) => s.scriptDay),
    ), { timeout: 5000 }).toEqual(['5', '5', '5']);
    // One undo entry for the whole spread.
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(1);
  });

  test('typing a letter on a selected cell opens the picker ON that letter (I/E + D/N)', async ({ page }) => {
    // Glide handles the first keystroke itself: it opens the overlay with the
    // typed character as `initialValue` and the cell data already replaced, so
    // NO input event reaches React. The picker must take that character as its
    // search query — otherwise the first letter is silently lost and the panel
    // opens on its first row ("e" leaving INT lit instead of EXT).
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Glide Breakdown' }).click();
    const scroller = page.locator('.dvn-scroller');
    await expect(scroller).toBeAttached({ timeout: 5000 });
    const sr = await scroller.boundingBox();
    expect(sr).not.toBeNull();

    // Row marker 50 + sceneNumber 60 + pageCount 80 + scriptDay 80 = I/E left
    // 270 (width 80); Set 180; Location 180; D/N 90 → D/N left 710.
    const ieX = sr!.x + 270 + 40;
    const dnX = sr!.x + 710 + 45;
    const { headerH, rowH } = glideMetrics();
    const y0 = sr!.y + headerH + rowH / 2;
    const lit = () => page.locator('[data-search-panel] .ui-item-highlighted').innerText();
    const sceneValue = (key: 'intExt' | 'dayNight', row = 0) => page.evaluate(
      ([k, r]) => (window as any).__lemonSchedule.getProject().scenes[r][k],
      [key, row] as const,
    );

    await page.mouse.click(ieX, y0);
    await waitForGlideCellSelected(page, glideCellId(4, 0));
    await page.keyboard.type('e');
    await expect.poll(lit).toBe('EXT');
    await page.keyboard.press('Enter');
    await expect.poll(() => sceneValue('intExt')).toBe('EXT');

    // A second row proves the letter COMMITS (row 1 is not already INT).
    await page.mouse.click(ieX, y0 + rowH);
    await waitForGlideCellSelected(page, glideCellId(4, 1));
    await page.keyboard.type('i');
    await expect.poll(lit).toBe('INT');
    await page.keyboard.press('Enter');
    await expect.poll(() => sceneValue('intExt', 1)).toBe('INT');

    await page.mouse.click(dnX, y0);
    await waitForGlideCellSelected(page, glideCellId(7, 0));
    await page.keyboard.type('m');
    await expect.poll(lit).toBe('MORNING');
    await page.keyboard.press('Tab');
    await expect.poll(() => sceneValue('dayNight')).toBe('MORNING');

    // STRICT catalogue (palette only, no "Add …" row): the typed key is a
    // search seed, not a value. Clicking away must drop text that names no
    // palette entry — before this, Glide's seeded temp value committed the
    // first typed key ("q" replaced EXT).
    const setX = sr!.x + 350 + 90;
    await page.mouse.click(ieX, y0);
    await waitForGlideCellSelected(page, glideCellId(4, 0));
    await page.keyboard.type('q');
    await expect(page.locator('[data-search-panel]')).toContainText('No matches');
    await page.mouse.click(setX, y0);
    await expect.poll(() => sceneValue('intExt')).toBe('EXT');

    // A lowercased stored value still highlights ITS catalogue row on open:
    // "night" + Enter picks NIGHT (and normalises it), never the first row.
    await page.evaluate(() => {
      const s = (window as any).__lemonSchedule.getProject().scenes[0];
      (window as any).__lemonSchedule.dispatch({ type: 'UPDATE_SCENE', payload: { id: s.id, dayNight: 'night' } });
    });
    const editor = await openGlideCellEditor(page, { x: dnX, y: y0 }, glideCellId(7, 0));
    expect(await editor.inputValue()).toBe('night');
    await expect(page.locator('[data-search-panel] .ui-item-highlighted')).toHaveText('NIGHT');
    await page.keyboard.press('Enter');
    await expect.poll(() => sceneValue('dayNight')).toBe('NIGHT');
  });

  test('range fill: a single-value entity column (Set) fills vertically with no confirm (roadmap 144)', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Glide Breakdown' }).click();
    const scroller = page.locator('.dvn-scroller');
    await expect(scroller).toBeAttached({ timeout: 5000 });
    const sr = await scroller.boundingBox();
    expect(sr).not.toBeNull();

    // Set column: row marker 50 + sceneNumber 60 + pageCount 80 + scriptDay 80
    // + intExt 80 = left 350, width 180 → centre 440.
    const setX = sr!.x + 350 + 90;
    const { headerH, rowH } = glideMetrics();
    const y0 = sr!.y + headerH + rowH / 2;
    const y2 = sr!.y + headerH + rowH * 2 + rowH / 2;

    await page.mouse.move(setX, y0);
    await page.mouse.down();
    await page.mouse.move(setX, y2, { steps: 8 });
    await page.mouse.up();
    // Double-click opens the Set entity dropdown directly (no typing needed).
    // select:false — the drag already made row 0 the current cell; wait for its
    // commit, then activate (§E). Set = a11y col 5 (marker + 4 columns).
    const input = await openGlideCellEditor(page, { x: setX, y: y0 }, glideCellId(5, 0), { select: false });
    await input.fill('MARS');
    await page.keyboard.press('Enter');

    // No confirm for a single-value column; all 3 rows fill.
    await expect.poll(() => page.evaluate(() =>
      (window as any).__lemonSchedule.getProject().scenes.slice(0, 3).map((s: any) => s.set),
    ), { timeout: 5000 }).toEqual(['MARS', 'MARS', 'MARS']);
  });

  test('range fill: a multi-value column (Cast) confirms before replacing the lists (roadmap 144)', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Glide Breakdown' }).click();
    await expect(page.locator('.dvn-scroller')).toBeAttached({ timeout: 5000 });

    const castOf = () => page.evaluate(() =>
      (window as any).__lemonSchedule.getProject().scenes.slice(0, 3).map((s: any) => s.cast),
    );
    // Cast is Board-ID keyed: type existing members' Board IDs (typing a NAME
    // would create a brand-new blank member + the naming modal, by design).
    const ids: string[] = await page.evaluate(() =>
      ((window as any).__lemonSchedule.getProject().castMembers || []).map((m: any) => String(m.id)),
    );
    expect(ids.length).toBeGreaterThan(1);
    const castIdA = ids[0];
    const castIdB = ids[1];

    // Select 3 rows in the Cast column, double-click the first, type, commit.
    const selectAndEdit = async (value: string) => {
      const sr = (await page.locator('.dvn-scroller').boundingBox())!;
      const castX = sr.x + 1100 + 60; // Cast column left 1100 (with location), centre 1160
      const y0 = sr.y + glideRowCenter(0);
      const y2 = sr.y + glideRowCenter(2);
      await page.mouse.move(castX, y0);
      await page.mouse.down();
      await page.mouse.move(castX, y2, { steps: 8 });
      await page.mouse.up();
      // select:false — the drag made row 0 the current cell; wait for its
      // commit, then activate (§E). Cast = a11y col 9.
      const input = await openGlideCellEditor(page, { x: castX, y: y0 }, glideCellId(9, 0), { select: false });
      await input.fill(value);
      await page.keyboard.press('Enter');
      await expect(input).toHaveCount(0, { timeout: 4000 });
    };
    const confirmBtn = page.locator('[data-modal-confirm]');

    // Cancel path: only the edited cell changes; the other rows keep their lists.
    const original = await castOf();
    await selectAndEdit(castIdA);
    await expect(confirmBtn).toBeVisible({ timeout: 4000 });
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(confirmBtn).toHaveCount(0, { timeout: 4000 });
    const afterCancel = await castOf();
    expect(afterCancel[1]).toBe(original[1]);
    expect(afterCancel[2]).toBe(original[2]);
    expect(afterCancel[0]).toBe(castIdA);

    // Confirm path, same session (roadmap 180: the second edit must survive
    // the first edit + dialog). The replace confirm folds in the
    // linked-elements cascade (one prompt) and applies the whole fill +
    // cascade as ONE undo entry.
    const before = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
    await selectAndEdit(castIdB);
    await expect(confirmBtn).toBeVisible({ timeout: 4000 });
    await confirmBtn.click();
    await expect(confirmBtn).toHaveCount(0, { timeout: 4000 });
    await expect.poll(castOf, { timeout: 5000 }).toEqual([castIdB, castIdB, castIdB]);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(before + 1);
  });

  test('clicking a panel item in the canvas overlay editor commits (context matrix)', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Glide Breakdown' }).click();
    await expect(page.locator('.dvn-scroller')).toBeAttached({ timeout: 5000 });

    const sr = (await page.locator('.dvn-scroller').boundingBox())!;
    const castX = sr.x + 1100 + 60; // Cast column left 1100 (with location), centre 1160
    const y0 = sr.y + glideRowCenter(0);

    // §E select-first open — Cast = a11y col 9, row 0 (fresh grid: no drag).
    const input = await openGlideCellEditor(page, { x: castX, y: y0 }, glideCellId(9, 0));
    await input.click(); // open the suggestions panel on the overlay editor
    await expect(page.locator('[data-search-panel]')).toBeVisible({ timeout: 4000 });

    const item = page.locator('[data-search-panel] [data-search-item]:not([aria-selected="true"])').first();
    const pickId = (await item.innerText()).replace(/\n/g, '').match(/^(\d+)\./)?.[1];
    expect(pickId).toBeTruthy();
    await item.click();

    // Panel stays open (the pick must not leak into the canvas' handlers) …
    await expect(page.locator('[data-search-panel]')).toBeVisible();
    // … and Enter on the refocused editor input commits the toggled Cast list.
    await input.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-search-panel]')).toHaveCount(0, { timeout: 4000 });
    await expect.poll(() => page.evaluate(() =>
      (window as any).__lemonSchedule.getProject().scenes[0].cast,
    ), { timeout: 5000 }).toContain(pickId);

    // Keyboard flow on the same cell: Enter opens, arrows reach an unchecked
    // row (the stationary pointer no longer claims hover rows, RM-462), Enter
    // toggles without closing, and the next Enter commits.
    await page.keyboard.press('Enter');
    const panel = page.locator('[data-search-panel]');
    await expect(panel).toBeVisible({ timeout: 5000 });
    const pickUnchecked = async (): Promise<string> => {
      for (let attempt = 0; attempt < 80; attempt++) {
        await page.keyboard.press('ArrowDown');
        const highlighted = panel.locator('.ui-item-highlighted');
        if ((await highlighted.count()) !== 1) continue;
        const id = await highlighted.getAttribute('data-search-item');
        if (!id || (await highlighted.getAttribute('aria-selected')) === 'true') continue;
        return id;
      }
      throw new Error('no unchecked cast row highlighted');
    };
    const first = await pickUnchecked();
    await page.keyboard.press('Enter');
    await expect(panel).toBeVisible();
    // The open field edits as Board IDs (the closed face resolves names).
    const openValue = await page.locator('#portal input').first().inputValue();
    expect(openValue).toContain(`${first}, `);
    const second = await pickUnchecked();
    expect(second).not.toBe(first);
    await page.keyboard.press('Enter');
    // The pick consumed the highlight — the next Enter commits and closes.
    await expect(panel).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(panel).toHaveCount(0);
    const cast = await page.evaluate(() =>
      (window as any).__lemonSchedule.getProject().scenes[0].cast);
    expect(cast).toContain(first);
    expect(cast).toContain(second);
  });
});

test('row filter is display-only, survives collapsing, and restores every row (roadmap 172)', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Glide Breakdown' }).click();

  const grid = page.locator('[data-presence-grid="breakdown-glide"]');
  const filter = page.locator('[data-glide-filter-root]');
  const trigger = filter.locator('[data-morph-search-trigger]');
  const input = filter.locator('[data-morph-search-input]');
  const total = Number(await grid.getAttribute('data-glide-total-rows'));
  expect(total).toBeGreaterThan(5);

  // Seed-agnostic term: the most common Set value (never hardcode seed content).
  const term = await page.evaluate(() => {
    const p = (window as any).__lemonSchedule.getProject();
    const counts = new Map<string, number>();
    for (const s of p.scenes || []) {
      const v = String(s.set || '').trim();
      if (v) counts.set(v, (counts.get(v) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  });
  test.skip(!term, 'seed has no named sets to filter by');
  const idsBefore = await page.evaluate(() =>
    (window as any).__lemonSchedule.getProject().scenes.map((s: any) => s.id));

  // The collapsed control is a button; clicking it morphs the field open.
  await expect(trigger).toBeVisible();
  await trigger.click();
  await expect(input).toBeFocused();
  await input.fill(term!);

  await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows')))
    .toBeLessThan(total);
  const shown = Number(await grid.getAttribute('data-glide-visible-rows'));
  expect(shown).toBeGreaterThan(0);
  await expect(filter.locator('[data-glide-filter-count]')).toHaveText(`${shown} / ${total}`);

  // Clicking away collapses to the button but KEEPS the filter applied.
  await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
  await expect(trigger).toBeVisible();
  await expect(trigger).toContainText(term!); // the button names what is filtering
  await expect(trigger.locator('svg.lucide-list-filter')).toHaveCount(1);
  await expect(input).not.toBeFocused();
  await expect(filter.locator('[data-glide-filter-count]')).toHaveText(`${shown} / ${total}`);
  expect(Number(await grid.getAttribute('data-glide-visible-rows'))).toBe(shown);

  // Reopening restores the term; Escape clears it and brings every row back.
  await trigger.click();
  await expect(input).toHaveValue(term!);
  await input.press('Escape');
  await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows'))).toBe(total);
  await expect(filter.locator('[data-glide-filter-count]')).toHaveCount(0);

  // EVERY scene field filters, not just the columns on screen: D/N ("night"
  // must match every Night scene) …
  const dn = await page.evaluate(() => {
    const p = (window as any).__lemonSchedule.getProject();
    const counts = new Map<string, number>();
    for (const s of p.scenes || []) {
      const v = String(s.dayNight || '').trim();
      if (v) counts.set(v, (counts.get(v) || 0) + 1);
    }
    const [value, count] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
    return value ? { value, count } : null;
  });
  if (dn && dn.count < total) {
    await trigger.click();
    await input.fill(dn.value);
    await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows')))
      .toBeGreaterThanOrEqual(dn.count);
    await input.press('Escape');
  }

  // Smart tags: a palette/database value matches as a WHOLE WORD, so "INT"
  // collapses to the real I/E scenes instead of every "into"/"point".
  const smart = await page.evaluate(() => {
    const p = (window as any).__lemonSchedule.getProject();
    const counts = new Map<string, number>();
    for (const s of p.scenes || []) {
      const v = String(s.intExt || '').trim();
      if (v) counts.set(v, (counts.get(v) || 0) + 1);
    }
    const [value, fieldCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
    if (!value) return null;
    const needle = value.toLowerCase();
    const hay = (s: any) => Object.entries(s)
      .filter(([k, v]) => !['id', 'ghostOf', 'duplicateOf', 'cutAnchor'].includes(k)
        && (typeof v === 'string' || typeof v === 'number'))
      .map(([, v]) => String(v))
      .join('\n')
      .toLowerCase();
    const substringCount = (p.scenes || []).filter((s: any) => hay(s).includes(needle)).length;
    return { value, fieldCount, substringCount };
  });
  if (smart && smart.substringCount > smart.fieldCount) {
    await trigger.click();
    await input.fill(smart.value);
    await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows')))
      .toBeGreaterThanOrEqual(smart.fieldCount);
    expect(Number(await grid.getAttribute('data-glide-visible-rows'))).toBeLessThan(smart.substringCount);
    await input.press('Escape');
  }

  // … and fields that are NOT grid columns at all (the scene's Unit; a tag
  // that is not in the smart vocabulary keeps substring matching).
  const hidden = await page.evaluate(() => {
    const p = (window as any).__lemonSchedule.getProject();
    const shownCols = ['sceneNumber', 'pageCount', 'scriptDay', 'intExt', 'set', 'dayNight', 'description', 'cast', 'notes'];
    const units: string[] = [...new Set<string>((p.scenes || []).map((s: any) => String(s.unit || '').trim()).filter(Boolean))];
    for (const unit of units) {
      const needle = unit.toLowerCase();
      const count = (p.scenes || []).filter((s: any) => String(s.unit || '').toLowerCase().includes(needle)).length;
      const onScreen = (p.scenes || []).some((s: any) =>
        shownCols.some(k => String(s[k] || '').toLowerCase().includes(needle)));
      if (count > 0 && count < p.scenes.length && !onScreen) return { value: unit, count };
    }
    return null;
  });
  if (hidden) {
    await trigger.click();
    await input.fill(hidden.value);
    await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows')))
      .toBeGreaterThanOrEqual(hidden.count);
    expect(Number(await grid.getAttribute('data-glide-visible-rows'))).toBeGreaterThan(0);
    await input.press('Escape');
  }

  // Display-only: filtering never touched or reordered the scenes.
  const idsAfter = await page.evaluate(() =>
    (window as any).__lemonSchedule.getProject().scenes.map((s: any) => s.id));
  expect(idsAfter).toEqual(idsBefore);
});


test.describe('Glide Breakdown 413 — All view, presets, filter cue and quieter actions', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  const openGlide = async (page: any) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Glide Breakdown' }).click();
    const grid = page.locator('[data-presence-grid="breakdown-glide"]');
    await expect(grid).toBeVisible({ timeout: 5000 });
    return grid;
  };
  const visibleColumns = async (grid: any): Promise<string[]> =>
    ((await grid.getAttribute('data-glide-visible-columns')) || '').split(',').filter(Boolean);
  const openView = async (page: any) => {
    await page.getByRole('button', { name: /^View/ }).first().click();
    await expect.poll(async () => (
      await page.getByRole('menuitem', { name: /All columns/ }).first().isVisible().catch(() => false)
      || await page.getByRole('menuitem', { name: /Column views/ }).first().isVisible().catch(() => false)
    ), { timeout: 3000 }).toBe(true);
  };
  /* Kit View menu renders presets either flat (old) or under a Column views
     submenu (new); the helpers drive both while the kit update lands. */
  const openColumnViews = async (page: any) => {
    const all = page.getByRole('menuitem', { name: /^All columns/ }).first();
    if (await all.isVisible().catch(() => false)) return;
    const trigger = page.getByRole('menuitem', { name: /Column views/ }).first();
    if (await trigger.isVisible().catch(() => false)) {
      await trigger.hover();
    }
    await expect(page.getByRole('menuitem', { name: /^All columns/ }).first()).toBeVisible({ timeout: 3000 });
    await waitForOverlaySettle(page);
  };
  const applyView = async (page: any, name: string) => {
    await openView(page);
    await openColumnViews(page);
    const item = page.getByRole('menuitem', { name: new RegExp(`^${name}`) }).first();
    await expect(item).toBeVisible();
    // Direct activation avoids the submenu-open overlay intercept (flat and
    // submenu presentations both run the row's own click handler).
    await item.evaluate(el => (el as HTMLElement).click());
  };

  test('defaults to All, switches built-in presets, saves a personal preset and never touches project state', async ({ page }) => {
    const grid = await openGlide(page);
    const all = await visibleColumns(grid);
    expect(new Set(all).size).toBe(all.length);
    for (const key of ['sceneNumber', 'pageCount', 'scriptDay', 'intExt', 'set', 'location', 'dayNight', 'description', 'cast', 'notes']) {
      expect(all).toContain(key);
    }
    // All = fixed columns + every available (non-hidden) registry category + customs.
    const expectedCount = await page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      const hidden = new Set(p.hiddenCategories || []);
      const cats = ['props', 'backgroundActors', 'stunts', 'vehicles', 'wardrobe', 'makeup', 'sfx', 'vfx', 'sound', 'music', 'animalsAndWranglers', 'weapons', 'greenery', 'artDept'].filter(k => !hidden.has(k));
      const customs = (p.customCategories || []).filter((c: any) => !hidden.has(c.key)).length;
      return 10 + cats.length + customs;
    });
    expect(all.length).toBe(expectedCount);
    const hidden = await page.evaluate(() => (window as any).__lemonSchedule.getProject().hiddenCategories || []);
    const pastBefore = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
    const sceneCountBefore = await page.evaluate(() => (window as any).__lemonSchedule.getProject().scenes.length);

    // View menu lists the built-in views in order.
    await openView(page);
    await openColumnViews(page);
    for (const name of ['All columns', 'Essential', 'Cast', 'Art Department', 'Wardrobe', 'Locations']) {
      await expect(page.getByRole('menuitem', { name: new RegExp(`^${name}`) }).first()).toBeVisible();
    }
    await page.keyboard.press('Escape');

    // Essential = fixed scene columns only.
    await applyView(page, 'Essential');
    expect(await visibleColumns(grid)).toEqual([
      'sceneNumber', 'pageCount', 'scriptDay', 'intExt', 'set', 'location', 'dayNight', 'description', 'cast', 'notes',
    ]);

    // Cast includes cast exactly once.
    await applyView(page, 'Cast');
    const castCols = await visibleColumns(grid);
    expect(castCols).toEqual(['sceneNumber', 'intExt', 'set', 'dayNight', 'description', 'cast']);
    expect(castCols.filter(k => k === 'cast')).toHaveLength(1);

    // Art Department / Wardrobe / Locations are explicit registry groups.
    await applyView(page, 'Art Department');
    const artCols = await visibleColumns(grid);
    for (const key of ['artDept', 'props', 'greenery']) {
      if (!hidden.includes(key)) expect(artCols).toContain(key);
    }
    if (!hidden.includes('wardrobe')) expect(artCols).not.toContain('wardrobe');

    await applyView(page, 'Wardrobe');
    const wardrobeCols = await visibleColumns(grid);
    for (const key of ['wardrobe', 'makeup']) {
      if (!hidden.includes(key)) expect(wardrobeCols).toContain(key);
    }
    if (!hidden.includes('props')) expect(wardrobeCols).not.toContain('props');

    await applyView(page, 'Locations');
    const locationCols = await visibleColumns(grid);
    expect(locationCols).toEqual(['sceneNumber', 'intExt', 'set', 'location', 'dayNight', 'description']);

    // Hide a column via Manage columns, save a personal preset, apply a built-in,
    // then apply the personal preset (personal presets stay local view state).
    await applyView(page, 'All columns');
    await openView(page);
    await page.getByRole('menuitem', { name: /Manage columns/ }).click();
    const dialog = page.getByRole('dialog').filter({ has: page.locator('[data-glide-column-manager]') });
    await expect(dialog).toBeVisible();
    await dialog.locator('[data-glide-column-row="notes"] label').click();
    // Save the current layout as a personal view from the one-list View row.
    const viewTrigger = dialog.locator('[data-glide-current-view-trigger]');
    await viewTrigger.click();
    await page.getByRole('menuitem', { name: 'New view', exact: true }).click();
    const viewNameInput = page.getByLabel('Name new view');
    await expect(viewNameInput).toBeVisible();
    await viewNameInput.fill('My departments');
    await viewNameInput.press('Enter');
    const savedView = page.getByRole('menuitem', { name: 'My departments', exact: true });
    await expect(savedView).toHaveCount(1);
    await savedView.click();
    await expect(page.locator('[data-im-list]')).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(viewTrigger).toContainText('My departments');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();
    const personal = await visibleColumns(grid);
    expect(personal).not.toContain('notes');
    expect(personal).toContain('sceneNumber');

    await applyView(page, 'Essential');
    expect(await visibleColumns(grid)).toContain('notes');
    await applyView(page, 'My departments');
    expect(await visibleColumns(grid)).toEqual(personal);

    // Restore All (live view with every available field) and confirm no project mutations/undo.
    await applyView(page, 'All columns');
    expect(await visibleColumns(grid)).toEqual(all);
    expect(await grid.getAttribute('data-glide-hidden-columns')).toBe('0');
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(pastBefore);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.getProject().scenes.length)).toBe(sceneCountBefore);
  });

  test('column header drag reorders locally, Scene # starts unpinned, and Reset order & widths returns unpinned', async ({ page }) => {
    const grid = await openGlide(page);
    const sr = (await page.locator('.dvn-scroller').boundingBox())!;
    const headerY = sr.y + 18;
    const before = await visibleColumns(grid);
    expect(before.slice(0, 2)).toEqual(['sceneNumber', 'pageCount']);
    const pastBefore = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());

    // Drag Scene # onto Pages: works only because Scene # is no longer frozen by default.
    const fromX = sr.x + 50 + 30;
    const toX = sr.x + 50 + 60 + 40;
    await page.mouse.move(fromX, headerY);
    await page.mouse.down();
    await page.mouse.move(toX, headerY, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await visibleColumns(grid)).slice(0, 2)).toEqual(['pageCount', 'sceneNumber']);

    const storedLayout = () => page.evaluate(() => {
      const key = Object.keys(localStorage).find(k => k.startsWith('glide-column-view:v1:'));
      return key ? JSON.parse(localStorage.getItem(key) || 'null') : null;
    });
    const dragged = await storedLayout();
    expect(dragged?.layout?.order?.slice(0, 2)).toEqual(['pageCount', 'sceneNumber']);
    expect(dragged?.layout?.frozen ?? []).toEqual([]);
    // No project/undo mutation for personal column layout.
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(pastBefore);

    // View → Reset order & widths restores the default order and stays unpinned.
    await page.getByRole('button', { name: /^View/ }).first().click();
    await page.getByRole('menuitem', { name: /Reset order/ }).click();
    await expect.poll(async () => (await visibleColumns(grid)).slice(0, 2)).toEqual(['sceneNumber', 'pageCount']);
    const reset = await storedLayout();
    expect(reset?.layout?.frozen ?? []).toEqual([]);
    expect(reset?.layout?.order?.slice(0, 2)).toEqual(['sceneNumber', 'pageCount']);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(pastBefore);
  });

  test('right-click column header hides the named column locally, restores via Show all, and Escape returns focus to the grid', async ({ page }) => {
    const grid = await openGlide(page);
    const sr = (await page.locator('.dvn-scroller').boundingBox())!;
    const headerY = sr.y + 18;
    const pastBefore = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
    // Default All widths: 50 row marker + Scene #60 + Pages80 + Script Day80 + I/E80 + Set180 → Location starts 530.
    const locationHeaderX = sr.x + 50 + 60 + 80 + 80 + 80 + 180 + 90;
    const headerX = (offset: number) => sr.x + offset;

    await page.mouse.click(locationHeaderX, headerY, { button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Sort A to Z' })).toBeVisible();
    const hide = page.getByRole('menuitem', { name: 'Hide “Location”' });
    await expect(hide).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Show all columns' })).toHaveCount(0);
    await hide.click();
    await expect.poll(async () => ((await visibleColumns(grid)).includes('location'))).toBe(false);
    await expect(grid).toHaveAttribute('data-glide-hidden-columns', '1');
    // User-local view state only: no project mutation/undo and local storage holds it.
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(pastBefore);
    const viewKeys = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('glide-column-view:v1:')));
    expect(viewKeys.length).toBeGreaterThan(0);

    // Header menu on a remaining column offers Manage columns and Show all when relevant.
    await page.mouse.click(headerX(50 + 60 + 80 + 80 + 80 + 90), headerY, { button: 'right' });
    await expect(page.getByRole('menuitem', { name: /Manage columns/ })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Show all columns' })).toBeVisible();
    // Escape closes the menu and returns keyboard focus to the grid.
    await page.keyboard.press('Escape');
    await expect.poll(() => page.evaluate(() =>
      !!document.activeElement?.closest('[data-presence-grid="breakdown-glide"]'))).toBe(true);
    await expect(page.getByRole('menuitem', { name: 'Show all columns' })).toHaveCount(0);

    // Manage columns… in the header menu opens the kit column manager.
    await page.mouse.click(headerX(50 + 60 + 80 + 80 + 80 + 90), headerY, { button: 'right' });
    await page.getByRole('menuitem', { name: /Manage columns/ }).click();
    const dialog = page.getByRole('dialog').filter({ has: page.locator('[data-glide-column-manager]') });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => ((await visibleColumns(grid)).includes('location'))).toBe(false);

    // Show all restores every available column (still user-local).
    await page.mouse.click(headerX(50 + 60 + 80 + 80 + 80 + 90), headerY, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Show all columns' }).click();
    await expect.poll(async () => ((await visibleColumns(grid)).includes('location'))).toBe(true);
    await expect(grid).toHaveAttribute('data-glide-hidden-columns', '0');
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(pastBefore);
  });

  test('toolbar View and More Escape return focus to the grid and Shift+F10 reopens the row menu', async ({ page }) => {
    const grid = await openGlide(page);
    const sr = (await page.locator('.dvn-scroller').boundingBox())!;
    const gridFocused = () => page.evaluate(() =>
      !!document.activeElement?.closest('[data-presence-grid="breakdown-glide"]'));

    // Select the first scene cell so Shift+F10 opens the contextual scene menu.
    await page.mouse.click(sr.x + 50 + 60 + 30, sr.y + glideRowCenter(0));
    await expect.poll(gridFocused).toBe(true);

    // View: Escape closes the menu and hands focus to the grid, not the View trigger.
    const viewBtn = page.getByRole('button', { name: /^View/ }).first();
    await viewBtn.click();
    await expect(page.getByRole('menuitem', { name: 'Wrap descriptions' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menuitem', { name: 'Wrap descriptions' })).toHaveCount(0);
    await expect.poll(gridFocused).toBe(true);
    await expect(viewBtn).not.toBeFocused();
    // The very next Shift+F10 reopens the scene menu because the grid kept focus.
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menuitem', { name: 'Open Scene Sheet' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect.poll(gridFocused).toBe(true);

    // More: same Escape-to-grid contract and next Shift+F10 reopen.
    const moreBtn = page.getByRole('button', { name: 'More actions' });
    await moreBtn.click();
    await expect(page.getByRole('menuitem', { name: 'Copy table' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menuitem', { name: 'Copy table' })).toHaveCount(0);
    await expect.poll(gridFocused).toBe(true);
    await expect(moreBtn).not.toBeFocused();
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menuitem', { name: 'Open Scene Sheet' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect.poll(gridFocused).toBe(true);

    // View → Display submenu: per Radix's menu contract Escape closes the whole
    // menu (not just the submenu) and still hands focus to the grid.
    await viewBtn.click();
    await page.getByRole('menuitem', { name: 'Display', exact: true }).hover();
    await expect(page.getByRole('menuitem', { name: 'Bigger', exact: true })).toBeVisible({ timeout: 3000 });
    await waitForOverlaySettle(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menuitem', { name: 'Bigger', exact: true })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Wrap descriptions' })).toHaveCount(0);
    await expect.poll(gridFocused).toBe(true);
    await expect(viewBtn).not.toBeFocused();
    await page.keyboard.press('Shift+F10');
    await expect(page.getByRole('menuitem', { name: 'Open Scene Sheet' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect.poll(gridFocused).toBe(true);
    await expect(grid).toBeVisible();
  });

  test('finds a value in a hidden column, reveals it and restores All', async ({ page }) => {
    const grid = await openGlide(page);
    const all = await visibleColumns(grid);
    const propValue = await page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      for (const s of p.scenes || []) {
        const raw = String(s.props || '').trim();
        if (raw) return raw.split(',')[0].trim();
      }
      return '';
    });
    test.skip(!propValue, 'seed has no props values to search');

    await applyView(page, 'Essential');
    const essential = await visibleColumns(grid);
    expect(essential).not.toContain('props');
    expect(Number(await grid.getAttribute('data-glide-hidden-columns'))).toBeGreaterThan(0);

    // The row filter still searches hidden data fields; the active-filter cue is
    // unmistakable (banner + status bar + hidden column count).
    const trigger = page.locator('[data-glide-filter-root] [data-morph-search-trigger]');
    await trigger.click();
    await page.locator('[data-glide-filter-root] [data-morph-search-input]').fill(propValue!);
    const total = Number(await grid.getAttribute('data-glide-total-rows'));
    await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows'))).toBeLessThan(total);
    const shown = Number(await grid.getAttribute('data-glide-visible-rows'));
    expect(shown).toBeGreaterThan(0);
    await expect(grid).toHaveAttribute('data-glide-filtered', 'true');
    const banner = page.locator('[data-glide-filter-banner]');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(propValue!);
    await expect(banner).toContainText(`${shown} of ${total}`);
    await expect(page.locator('[data-glide-filter-state]')).toContainText(`Filtered · ${shown} of ${total}`);

    // Search the column manager for the hidden field and turn its visibility
    // checkbox on — hidden rows stay listed muted; the filter and row selection
    // survive restoring the column.
    await openView(page);
    await page.getByRole('menuitem', { name: /Manage columns/ }).click();
    const dialog = page.getByRole('dialog').filter({ has: page.locator('[data-glide-column-manager]') });
    await expect(dialog).toBeVisible();
    await dialog.locator('[data-glide-column-search]').fill('Props');
    const propsRow = dialog.locator('[data-glide-column-row="props"]');
    await expect(propsRow).toHaveAttribute('data-column-visible', 'false');
    await expect(propsRow).toContainText('Hidden');
    await propsRow.locator('label').click();
    await expect(propsRow).toHaveAttribute('data-column-visible', 'true');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();
    expect(await visibleColumns(grid)).toContain('props');
    expect(Number(await grid.getAttribute('data-glide-visible-rows'))).toBe(shown);

    // Clear filter via the banner; rows return and the cue disappears.
    await page.locator('[data-glide-filter-clear]').click();
    await expect(banner).toHaveCount(0);
    await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows'))).toBe(total);
    await expect(grid).toHaveAttribute('data-glide-filtered', 'false');

    // Restore All: every available field again, hidden count 0.
    await applyView(page, 'All columns');
    expect(await visibleColumns(grid)).toEqual(all);
    expect(await grid.getAttribute('data-glide-hidden-columns')).toBe('0');
  });

  test('All includes new custom categories; project hidden categories never enter the grid or manager', async ({ page }) => {
    await openSeededProject(page, p => {
      p.customCategories = [...(p.customCategories || []), { key: 'smokeTest', label: 'Smoke Test', multiValue: true }];
      if (p.scenes?.[0]) p.scenes[0].smokeTest = 'CUSTOM PROP';
    });
    await page.getByRole('button', { name: 'Glide Breakdown' }).click();
    const grid = page.locator('[data-presence-grid="breakdown-glide"]');
    await expect(grid).toBeVisible();
    expect(await visibleColumns(grid)).toContain('smokeTest');
    const labels = await page.evaluate(() => (window as any).__lemonSchedule.getProject().scenes[0].smokeTest);
    expect(labels).toBe('CUSTOM PROP');

    // Project-hidden category: never a column in All or a row in the manager.
    await page.evaluate(() => (window as any).__lemonSchedule.dispatch({ type: 'HIDE_CATEGORY', payload: 'props' }));
    await expect.poll(async () => (await visibleColumns(grid)).includes('props')).toBe(false);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.getProject().hiddenCategories)).toContain('props');
    await openView(page);
    await page.getByRole('menuitem', { name: /Manage columns/ }).click();
    const dialog = page.getByRole('dialog').filter({ has: page.locator('[data-glide-column-manager]') });
    await dialog.locator('[data-glide-column-search]').fill('Props');
    await expect(dialog.locator('[data-glide-column-search-empty]')).toContainText('No columns match');
    await dialog.getByRole('button', { name: 'Done' }).click();
    // Restore All still never resurrects the hidden category.
    await applyView(page, 'All columns');
    expect(await visibleColumns(grid)).not.toContain('props');
    expect(await visibleColumns(grid)).toContain('smokeTest');
  });

  test('Alt+Delete and contextual delete ask for confirmation, and undo restores one step', async ({ page }) => {
    const grid = await openGlide(page);
    const scroller = page.locator('.dvn-scroller');
    const sr = (await scroller.boundingBox())!;
    const sceneCount = () => page.evaluate(() => (window as any).__lemonSchedule.getProject().scenes.length);
    const initial = await sceneCount();
    const pastBefore = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
    const cell = (row: number) => ({ x: sr.x + 50 + 30, y: sr.y + glideRowCenter(row) });
    const clickCell = async (row: number) => {
      const t0 = await page.evaluate(() => Date.now());
      await page.waitForFunction((t) => Date.now() - t >= 650, t0, { polling: 50 });
      const p = cell(row);
      await page.mouse.click(p.x, p.y);
      await waitForGlideCellSelected(page, glideCellId(1, row));
    };

    // Alt+Delete asks first; Cancel keeps the scene and adds no undo entry.
    const p0 = cell(0);
    await clickCell(0);
    await page.keyboard.press('Alt+Delete');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Delete Scene');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(sceneCount).toBe(initial);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(pastBefore);

    // Confirmed Alt+Delete deletes the scene; undo restores it.
    await clickCell(0);
    await page.keyboard.press('Alt+Delete');
    await expect(page.getByRole('dialog')).toContainText('Delete Scene');
    await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await expect.poll(sceneCount).toBe(initial - 1);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBeGreaterThan(pastBefore);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(sceneCount).toBe(initial);

    // Keyboard contextual menu: Shift+F10 opens the row menu; Delete Scene works.
    await clickCell(0);
    await page.keyboard.press('Shift+F10');
    const deleteItem = page.getByText('Delete Scene', { exact: true }).last();
    await expect(deleteItem).toBeVisible({ timeout: 3000 });
    await deleteItem.click();
    await expect(page.getByRole('dialog')).toContainText('Delete Scene');
    await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await expect.poll(sceneCount).toBe(initial - 1);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(sceneCount).toBe(initial);

    // Range selection: one contextual delete + ONE undo entry for 2 scenes.
    const pastBeforeRange = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
    const dragT0 = await page.evaluate(() => Date.now());
    await page.waitForFunction((t) => Date.now() - t >= 650, dragT0, { polling: 50 });
    await page.mouse.move(p0.x, p0.y);
    await page.mouse.down();
    await page.mouse.move(p0.x, p0.y + GLIDE_ROW_HEIGHT, { steps: 6 });
    await page.mouse.up();
    await expect(page.locator(`#${glideCellId(1, 1)}[aria-selected="true"]`)).toBeAttached({ timeout: 5000 });
    await page.keyboard.press('Shift+F10');
    const deleteRangeItem = page.getByText('Delete Scenes', { exact: true }).last();
    await expect(deleteRangeItem).toBeVisible({ timeout: 3000 });
    await deleteRangeItem.click();
    await expect(page.getByRole('dialog')).toContainText('Delete Scenes');
    await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await expect.poll(sceneCount).toBe(initial - 2);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(pastBeforeRange + 1);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(sceneCount).toBe(initial);
    await expect(grid).toBeVisible();
  });

  test('locked project: Delete/Cut/Paste/Clear, Shift+Enter/Alt+Delete and contextual delete are no-ops', async ({ page }) => {
    // navigator.onLine=false makes the connectivity lock active for the session.
    await page.addInitScript(() => {
      try { Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }); } catch { /* ignore */ }
    });
    const seed = loadSeedProject();
    await page.addInitScript(seedProjectScript(seed));
    await page.goto(`${APP_URL}/lemon_schedule/`);
    const offlineDialog = page.getByRole('dialog').filter({ hasText: "You're offline" });
    const title = page.getByText(seed.data.title, { exact: true }).first();
    await expect.poll(async () => (await offlineDialog.isVisible().catch(() => false)) || (await title.isVisible().catch(() => false)), { timeout: 10000 }).toBe(true);
    if (await offlineDialog.isVisible().catch(() => false)) await offlineDialog.getByRole('button', { name: 'OK', exact: true }).click();
    if (await title.isVisible().catch(() => false)) await title.click();
    await expect.poll(async () => {
      if (await offlineDialog.isVisible().catch(() => false)) await offlineDialog.getByRole('button', { name: 'OK', exact: true }).click().catch(() => {});
      return page.getByRole('button', { name: 'Breakdown', exact: true }).isVisible().catch(() => false);
    }, { timeout: 10000 }).toBe(true);
    await page.getByRole('button', { name: 'Glide Breakdown' }).click();
    const grid = page.locator('[data-presence-grid="breakdown-glide"]');
    await expect(grid).toBeVisible();
    const sceneCount = () => page.evaluate(() => (window as any).__lemonSchedule.getProject().scenes.length);
    const totalBefore = await sceneCount();
    const before = await page.evaluate(() => JSON.stringify((window as any).__lemonSchedule.getProject().scenes.slice(0, 2)));
    const pastBefore = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
    const sr = (await page.locator('.dvn-scroller').boundingBox())!;
    // Viewer/locked guard: sorting (a project write) is disabled in the header
    // menu while user-local Hide/Show all still work.
    const visibleColumns = async () => ((await grid.getAttribute('data-glide-visible-columns')) || '').split(',').filter(Boolean);
    await page.mouse.click(sr.x + 50 + 60 + 80 + 80 + 80 + 180 + 90, sr.y + 18, { button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Sort A to Z' })).toHaveAttribute('aria-disabled', 'true');
    const hideLocation = page.getByRole('menuitem', { name: 'Hide “Location”' });
    await expect(hideLocation).not.toHaveAttribute('aria-disabled', 'true');
    await hideLocation.click();
    await expect.poll(async () => (await visibleColumns()).includes('location')).toBe(false);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(pastBefore);
    await page.mouse.click(sr.x + 50 + 60 + 80 + 80 + 80 + 90, sr.y + 18, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Show all columns' }).click();
    await expect.poll(async () => (await visibleColumns()).includes('location')).toBe(true);
    const x = sr.x + 50 + 30;
    const y = sr.y + glideRowCenter(0);
    await page.mouse.click(x, y);
    await waitForGlideCellSelected(page, glideCellId(1, 0));
    await page.keyboard.press('Delete');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+x' : 'Control+x');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData('text/plain', 'HACKED\t99');
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    // Cmd/Ctrl+Enter and Shift+Enter must not add a scene while locked.
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter');
    await page.keyboard.press('Shift+Enter');
    // Alt+Delete must neither ask for nor perform a scene deletion while locked.
    await page.keyboard.press('Alt+Delete');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(sceneCount).toBe(totalBefore);
    await expect.poll(() => page.evaluate(() => JSON.stringify((window as any).__lemonSchedule.getProject().scenes.slice(0, 2)))).toBe(before);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(pastBefore);
    // Keyboard context menu still opens (view/read-only safe) but delete is disabled.
    await page.keyboard.press('Shift+F10');
    const deleteItem = page.getByRole('menuitem', { name: 'Delete Scene' }).last();
    await expect(deleteItem).toBeVisible({ timeout: 3000 });
    await expect(deleteItem).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');
    // The trailing add row is suppressed: narrow to one/few visible rows and
    // click the trailing-row strip below them — no scene is appended.
    const firstNum = await page.evaluate(() =>
      String((window as any).__lemonSchedule.getProject().scenes[0]?.sceneNumber ?? ''));
    if (firstNum) {
      await page.locator('[data-glide-filter-root] [data-morph-search-trigger]').click();
      await page.locator('[data-glide-filter-root] [data-morph-search-input]').fill(firstNum);
      await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows'))).toBeGreaterThan(0);
      const visible = Number(await grid.getAttribute('data-glide-visible-rows'));
      if (visible < 12) {
        await page.mouse.click(sr.x + 50 + 30, sr.y + glideRowCenter(visible));
      }
    }
    await expect.poll(sceneCount).toBe(totalBefore);
  });
});

test('Breakdown pop-out: grid and Manage Columns dialog stay light (V2)', async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
  const glideTab = page.getByRole('button', { name: 'Glide Breakdown' });
  await expect(glideTab).toBeVisible({ timeout: 5000 });
  const [popup] = await Promise.all([
    context.waitForEvent('page'),
    glideTab.click({ modifiers: ['Shift'] }),
  ]);
  await expect(popup.locator('[data-presence-grid="breakdown-glide"]')).toBeVisible({ timeout: 8000 });
  const rootMode = await popup.locator('[data-glide-status-bar]').evaluate(
    el => el.closest('[data-mode]')?.getAttribute('data-mode') ?? null,
  );
  expect(rootMode).toBe('light');
  await popup.getByRole('button', { name: /^View/ }).first().click();
  await popup.getByRole('menuitem', { name: /Manage columns/ }).click();
  const dialog = popup.getByRole('dialog').filter({ has: popup.locator('[data-glide-column-manager]') });
  await expect(dialog).toBeVisible();
  const chain = await dialog.evaluate((el) => {
    const out: { tag: string; mode: string | null; bg: string }[] = [];
    let node: Element | null = el;
    while (node && node !== document.body) {
      const s = getComputedStyle(node);
      out.push({ tag: node.tagName, mode: node.getAttribute('data-mode'), bg: s.backgroundColor });
      node = node.parentElement;
    }
    return out;
  });
  expect(chain.some(entry => entry.mode === 'light')).toBe(true);
  const dark = chain.find((entry) => {
    const m = entry.bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (!m) return false;
    return (Number(m[1]) + Number(m[2]) + Number(m[3])) / 3 < 100;
  });
  expect(dark).toBeUndefined();
  await popup.close();
});

test.describe('Glide Breakdown R4 guards', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const p of ['clipboard-read', 'clipboard-write']) {
      try { await page.context().grantPermissions([p], { origin: APP_URL }); } catch { /* unsupported */ }
    }
  });

  const pastCount = (page: any) => page.evaluate(() => (window as any).__lemonSchedule.pastCount());
  const hasScene = (page: any, id: string) => page.evaluate(
    (sid) => (window as any).__lemonSchedule.getProject().scenes.some((s: any) => s.id === sid),
    id,
  );
  const firstTwoFields = (page: any) => page.evaluate(() => {
    const scenes = (window as any).__lemonSchedule.getProject().scenes;
    return scenes.slice(0, 2).map((s: any) => ({ cast: s.cast || '', props: s.props || '' }));
  });

  test('Remove empty scenes keeps scenes with any breakdown/custom data, confirms, and deletes truly empty scenes in ONE undo step', async ({ page }) => {
    await openSeededProject(page);
    const ids = await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      b.dispatch({ type: 'ADD_CUSTOM_CATEGORY', payload: { key: 'smokeTest', label: 'Smoke Test', icon: 'Tag', multiValue: true } });
      const make = (partial: Record<string, any>) => b.makeBlankScene({ sceneNumber: '', ...partial });
      const items = {
        propsOnly: make({ props: 'LAMP' }),
        propsTime: make({ props: 'LAMP', scriptDay: '4' }),
        customOnly: make({ smokeTest: 'CUSTOM PROP' }),
        bgOnly: make({ backgroundActors: 'CROWD' }),
        empty1: make({}),
        empty2: make({ pageCountDecimal: 0 }),
      };
      b.batch(() => {
        for (const scene of Object.values(items)) b.dispatch({ type: 'ADD_SCENE', payload: scene });
      });
      return Object.fromEntries(Object.entries(items).map(([key, scene]) => [key, scene.id]));
    });
    await page.getByRole('button', { name: 'Glide Breakdown' }).click();
    const grid = page.locator('[data-presence-grid="breakdown-glide"]');
    await expect(grid).toBeVisible({ timeout: 5000 });
    const before = await pastCount(page);

    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: /Remove empty scenes/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(/empty scene/i);
    await page.locator('[data-modal-confirm]').click();
    await expect(dialog).toHaveCount(0, { timeout: 4000 });

    for (const key of ['propsOnly', 'propsTime', 'customOnly', 'bgOnly']) {
      await expect.poll(() => hasScene(page, ids[key]), { timeout: 5000 }).toBe(true);
    }
    await expect.poll(() => hasScene(page, ids.empty1)).toBe(false);
    await expect.poll(() => hasScene(page, ids.empty2)).toBe(false);
    // Both deletions are one batch (one undo entry).
    expect(await pastCount(page)).toBe(before + 1);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(() => hasScene(page, ids.empty1)).toBe(true);
    await expect.poll(() => hasScene(page, ids.empty2)).toBe(true);
  });

  test('column-only selection never offers or executes scene deletion', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Glide Breakdown' }).click();
    const grid = page.locator('[data-presence-grid="breakdown-glide"]');
    await expect(grid).toBeVisible({ timeout: 5000 });
    const sr = (await page.locator('.dvn-scroller').boundingBox())!;
    const sceneCount = () => page.evaluate(() => (window as any).__lemonSchedule.getProject().scenes.length);
    const totalBefore = await sceneCount();
    const before = await page.evaluate(() => JSON.stringify((window as any).__lemonSchedule.getProject().scenes));

    // Click the Scene # column header: Glide selects the whole column, not rows.
    await page.mouse.click(sr.x + 50 + 30, sr.y + 18);
    // Keyboard Delete and Alt+Delete on a column selection must not clear or
    // delete scenes (and Alt+Delete must not open a confirmation).
    await page.keyboard.press('Delete');
    await page.keyboard.press('Alt+Delete');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(sceneCount).toBe(totalBefore);
    expect(await page.evaluate(() => JSON.stringify((window as any).__lemonSchedule.getProject().scenes))).toBe(before);

    // More no longer carries a scene-actions block at all (row commands live
    // on the selected scene / right-click menu), so a column-only selection
    // can never offer deletion there.
    await page.getByRole('button', { name: 'More actions' }).click();
    await expect(page.getByRole('menuitem', { name: 'Copy table' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /^Delete/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  const setupLinkedRows = async (page: any) => {
    await openSeededProject(page);
    const anchor = await seedLeadCast(page);
    const { other } = await page.evaluate((aId: string) => {
      const b: any = (window as any).__lemonSchedule;
      if (!(b.getProject().breakdownElements?.props || []).some((e: any) => e.name === 'LINKED RIBBON')) {
        b.dispatch({ type: 'ADD_ELEMENT', payload: { category: 'props', element: { id: 'LINKED RIBBON', name: 'LINKED RIBBON' } } });
      }
      b.dispatch({
        type: 'UPDATE_PROJECT',
        payload: {
          links: [{
            id: 'link-r4', anchorKind: 'element', anchorCategory: 'cast', anchorValue: String(aId),
            linkedKind: 'element', linkedCategory: 'props', linkedValue: 'LINKED RIBBON',
          }],
        },
      });
      const p = b.getProject();
      const otherCast = (p.castMembers || []).map((m: any) => String(m.id)).find((id: string) => id !== String(aId)) || '';
      const ids = p.scenes.slice(0, 2).map((s: any) => s.id);
      b.batch(() => {
        for (const id of ids) {
          b.dispatch({ type: 'UPDATE_SCENE', payload: { id, cast: String(aId), props: 'LINKED RIBBON' } });
        }
      });
      return { other: otherCast };
    }, anchor.id);
    await page.getByRole('button', { name: 'Glide Breakdown' }).click();
    await expect(page.locator('[data-presence-grid="breakdown-glide"]')).toBeVisible({ timeout: 5000 });
    return { anchor, other };
  };

  const gridCastGeo = async (page: any) => {
    const sr = (await page.locator('.dvn-scroller').boundingBox())!;
    return {
      sr,
      castX: sr.x + 1100 + 60,
      y0: sr.y + glideRowCenter(0),
      y1: sr.y + glideRowCenter(1),
    };
  };

  const selectTwoCastRows = async (page: any) => {
    const g = await gridCastGeo(page);
    await page.mouse.move(g.castX, g.y0);
    await page.mouse.down();
    await page.mouse.move(g.castX, g.y1, { steps: 8 });
    await page.mouse.up();
    await waitForGlideCellSelected(page, glideCellId(9, 0));
    return g;
  };

  const openCastMenu = async (page: any, g: any, itemLabel: string) => {
    await page.mouse.click(g.castX, g.y0, { button: 'right' });
    const item = page.getByText(itemLabel, { exact: true }).last();
    await expect(item).toBeVisible({ timeout: 3000 });
    await item.click();
  };

  test('multi-cell guarded Clear shows ONE confirm; cancel keeps all cells/anchor, confirm cascades in one undo', async ({ page }) => {
    await setupLinkedRows(page);
    const g = await selectTwoCastRows(page);
    const before = await firstTwoFields(page);
    const pastBefore = await pastCount(page);

    await openCastMenu(page, g, 'Clear');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('linked elements', { timeout: 4000 });
    await expect(page.locator('[data-modal-confirm]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0, { timeout: 4000 });
    await expect.poll(() => firstTwoFields(page)).toEqual(before);
    expect(await pastCount(page)).toBe(pastBefore);

    await openCastMenu(page, g, 'Clear');
    await expect(page.getByRole('dialog')).toContainText('linked elements', { timeout: 4000 });
    await expect(page.locator('[data-modal-confirm]')).toHaveCount(1);
    await page.locator('[data-modal-confirm]').click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 4000 });
    await expect.poll(async () => (await firstTwoFields(page)).map((f: any) => [f.cast, f.props]))
      .toEqual([['', ''], ['', '']]);
    expect(await pastCount(page)).toBe(pastBefore + 1);
  });

  test('multi-cell guarded Cut shows ONE confirm and clears/cascades in one undo', async ({ page }) => {
    await setupLinkedRows(page);
    const g = await selectTwoCastRows(page);
    const pastBefore = await pastCount(page);

    await openCastMenu(page, g, 'Cut');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('linked elements', { timeout: 4000 });
    await expect(page.locator('[data-modal-confirm]')).toHaveCount(1);
    await page.locator('[data-modal-confirm]').click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 4000 });
    await expect.poll(async () => (await firstTwoFields(page)).map((f: any) => [f.cast, f.props]))
      .toEqual([['', ''], ['', '']]);
    expect(await pastCount(page)).toBe(pastBefore + 1);
  });

  test('outside click clears the selected cell while a toolbar control keeps it (RM-464)', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Glide Breakdown' }).click();
    const grid = page.locator('[data-presence-grid="breakdown-glide"]');
    await expect(grid).toBeVisible({ timeout: 5000 });
    const scroller = grid.locator('.dvn-scroller').first();
    const box = (await scroller.boundingBox())!;
    // Row marker 50px, then Scene # column: click the first scene cell.
    await page.mouse.click(box.x + 50 + 30, box.y + glideRowCenter(0));
    await waitForGlideCellSelected(page, glideCellId(1, 0));
    // The status bar is outside the grid: a primary click clears the selection.
    await page.locator('[data-glide-status-bar]').click({ position: { x: 8, y: 8 } });
    await expect.poll(() => page.locator('[data-presence-grid="breakdown-glide"] [role="gridcell"][aria-selected="true"]').count()).toBe(0);
    // A toolbar control is not an outside click: selection stays while the menu opens.
    await page.mouse.click(box.x + 50 + 30, box.y + glideRowCenter(0));
    await waitForGlideCellSelected(page, glideCellId(1, 0));
    await page.getByRole('button', { name: /^View/ }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(page.locator('[data-presence-grid="breakdown-glide"] [role="gridcell"][aria-selected="true"]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await waitForGlideCellSelected(page, glideCellId(1, 0));
  });

  test('multi-cell guarded Paste shows ONE confirm; cancel keeps cells, confirm replaces/cascades in one undo', async ({ page }) => {
    const { other } = await setupLinkedRows(page);
    const g = await gridCastGeo(page);
    await page.mouse.click(g.castX, g.y0);
    await waitForGlideCellSelected(page, glideCellId(9, 0));
    const pasteValue = other ? `${other}\n${other}` : '\n';
    await page.evaluate(async (text: string) => { await navigator.clipboard.writeText(text); }, pasteValue);
    const before = await firstTwoFields(page);
    const pastBefore = await pastCount(page);
    const pasteKey = process.platform === 'darwin' ? 'Meta+v' : 'Control+v';

    await page.keyboard.press(pasteKey);
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('linked elements', { timeout: 4000 });
    await expect(page.locator('[data-modal-confirm]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0, { timeout: 4000 });
    await expect.poll(() => firstTwoFields(page)).toEqual(before);
    expect(await pastCount(page)).toBe(pastBefore);

    await page.keyboard.press(pasteKey);
    await expect(page.getByRole('dialog')).toContainText('linked elements', { timeout: 4000 });
    await page.locator('[data-modal-confirm]').click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 4000 });
    const expected = other || '';
    await expect.poll(async () => (await firstTwoFields(page)).map((f: any) => f.cast)).toEqual([expected, expected]);
    await expect.poll(async () => (await firstTwoFields(page)).map((f: any) => f.props)).toEqual(['', '']);
    expect(await pastCount(page)).toBe(pastBefore + 1);
  });
});
