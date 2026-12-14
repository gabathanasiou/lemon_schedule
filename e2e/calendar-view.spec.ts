import { test, expect } from '@playwright/test';
import { openSeededProject, reloadProject, waitForOverlaySettle, clickMenuText } from './helpers';

/** WebKit quirk: clicking a fixed kit-menu item over a deep-scrolled calendar
 *  grid can miss (Playwright's hit-test finds the grid underneath even though
 *  the menu is the painted top layer). A DOM click on the item is semantically
 *  identical — the menu IS on top and the item IS the target. */
/** Calendar View prefs: "Expand Day Cells" (default ON) sizes strips-mode day
 *  cells to their content; turning it off returns the fixed 170px rows. */
test('calendar view: day cells expand by default; Expand Day Cells toggle restores fixed height', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();

  // Pick the section with the most strips — its cell is the tallest.
  const richDate = await page.evaluate(() => {
    const rows = (window as any).__lemonSchedule.getRows();
    const secs = (rows?.sections || []).filter((s: any) => !s.isPinned);
    let best: any = null;
    for (const s of secs) {
      if (s.rows.length > (best?.rows.length ?? 0)) best = s;
    }
    return best ? best.date : '';
  });
  expect(richDate).toBeTruthy();

  // The grid virtualizes months — scroll to the bottom so the richest day's
  // cell mounts (its month may be beyond the initial viewport).
  await page.locator('[data-cal-grid]').evaluate(el => { el.scrollTop = el.scrollHeight; });
  const cell = page.locator(`[data-date-key="${richDate}"]`).first();
  await expect(cell).toBeVisible();

  const height = async () => (await cell.boundingBox())!.height;

  // Default = expanded: the cell grows past the fixed 170px.
  const expandedH = await height();
  expect(expandedH).toBeGreaterThan(170);

  // View menu → Expand Day Cells (on) → off: fixed 170px rows.
  await page.getByRole('button', { name: 'View' }).click();
  // The menu morphs open (~220ms) — a mid-morph item is at a transformed
  // position and the click can land on whatever is underneath it.
  await waitForOverlaySettle(page);
  await clickMenuText(page, 'Expand Day Cells');
  await page.keyboard.press('Escape');
  await expect.poll(height).toBe(170);

  // Toggle back on: expands again, and the pref persisted.
  await page.getByRole('button', { name: 'View' }).click();
  await waitForOverlaySettle(page);
  await clickMenuText(page, 'Expand Day Cells');
  await page.keyboard.press('Escape');
  await expect.poll(height).toBeGreaterThan(170);

  await reloadProject(page);
  // The route restores Calendar; scope to the header so the identical-named
  // Calendar sub-tab can't make the locator ambiguous.
  await page.locator('header').getByRole('button', { name: 'Calendar', exact: true }).click();
  await page.getByRole('button', { name: 'View' }).click();
  await waitForOverlaySettle(page);
  await expect(page.getByText('Expand Day Cells', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem('lemon_schedule_calendar_view') || '{}').expandDays);
  expect(persisted).toBe(true);
});

test('calendar cards stay compact (pixel-equal to content) with no added buttons/handles; scroll grid is keyboard focusable', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });

  const state = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('[data-row-id]')) as HTMLElement[];
    const cardsCompact = cards.every(el => {
      const r = el.getBoundingClientRect();
      const child = el.firstElementChild?.getBoundingClientRect();
      return !!child && Math.abs(r.height - child.height) < 0.6 && Math.abs(r.width - child.width) < 0.6;
    });
    const grid = document.querySelector('[data-cal-grid]');
    return {
      cardCount: cards.length,
      cardsCompact,
      cardButtons: cards.filter(el => el.tagName === 'BUTTON').length,
      cardRoleButtons: cards.filter(el => el.getAttribute('role') === 'button').length,
      handles: document.querySelectorAll('[data-row-drag-handle]').length,
      gridButtons: document.querySelectorAll('[data-cal-grid] button').length,
      gridTabIndex: grid?.getAttribute('tabindex'),
      gridLabel: grid?.getAttribute('aria-label'),
    };
  });
  expect(state.cardCount).toBeGreaterThan(0);
  expect(state.cardsCompact).toBe(true);
  expect(state.cardButtons).toBe(0);
  expect(state.cardRoleButtons).toBe(0);
  expect(state.handles).toBe(0);
  expect(state.gridButtons).toBe(0);
  expect(state.gridTabIndex).toBe('0');
  expect(state.gridLabel).toBe('Calendar days');
});

test('calendar keyboard: Up/Down stay in the day, Shift extends in day, Left/Right crosses days, Tab toggles boneyard, Alt+Arrow moves days', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });

  const readCards = () => page.evaluate(() => {
    const days = Array.from(document.querySelectorAll('[data-cal-grid] [data-date-key]')).map(el => ({
      dateKey: el.getAttribute('data-date-key') || '',
      rowIds: Array.from(el.querySelectorAll('[data-row-id]')).map(r => r.getAttribute('data-row-id') || ''),
    })).filter(d => d.rowIds.length > 0);
    const boneyardIds = Array.from(document.querySelectorAll('[data-row-id]'))
      .filter(el => !el.closest('[data-cal-grid]'))
      .map(el => el.getAttribute('data-row-id') || '');
    return { days, boneyardIds };
  });
  const selectedIds = () => page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-row-id]'))
      .filter(el => el.classList.contains('z-10'))
      .map(el => el.getAttribute('data-row-id') || ''),
  );
  const selectedInCalendar = () => page.evaluate(() => {
    const grid = document.querySelector('[data-cal-grid]');
    return Array.from(grid?.querySelectorAll('[data-row-id]') || [])
      .filter(el => el.classList.contains('z-10'))
      .map(el => el.getAttribute('data-row-id') || '');
  });
  const selectedInBoneyard = () => page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-row-id]'))
      .filter(el => !el.closest('[data-cal-grid]') && el.classList.contains('z-10'))
      .map(el => el.getAttribute('data-row-id') || ''),
  );

  // Seed-agnostic: ensure at least one rendered day cell has two ribbons.
  let inv = await readCards();
  if (!inv.days.some(d => d.rowIds.length >= 2)) {
    await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const snap = b.getRows();
      const daybreaks = snap.rows.filter((r: any) => r.type === 'DAYBREAK');
      const prod = snap.sections.filter((s: any) => !s.isPinned && s.rows.length > 0).sort((a: any, c: any) => a.index - c.index);
      const target = prod[0];
      if (!target) return;
      const inTarget = new Set(target.rows);
      const extra = snap.rows.find((r: any) => r.type !== 'DAYBREAK' && !r.pinned && !inTarget.has(r.id) && r.containerId === null)
        || snap.rows.find((r: any) => r.type !== 'DAYBREAK' && !r.pinned && !inTarget.has(r.id));
      const closing = daybreaks[target.index];
      if (extra && closing) b.moveRows({ rowIds: [extra.id], beforeRowId: closing.id });
    });
    await expect.poll(async () => (await readCards()).days.some(d => d.rowIds.length >= 2)).toBe(true);
    inv = await readCards();
  }
  // Ensure a boneyard ribbon exists for the Tab toggle.
  if (inv.boneyardIds.length === 0) {
    await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      b.insertRow({ row: { id: crypto.randomUUID(), type: 'NOTE', noteText: 'A11Y BONEYARD', breakLabel: null }, container: 'boneyard' });
    });
    await expect.poll(async () => (await readCards()).boneyardIds.length).toBeGreaterThan(0);
    inv = await readCards();
  }

  expect(inv.days.length).toBeGreaterThan(1);
  const multiIdx = inv.days.findIndex((d, i) => d.rowIds.length >= 2 && i < inv.days.length - 1);
  const sourceIdx = multiIdx >= 0 ? multiIdx : inv.days.findIndex(d => d.rowIds.length >= 2);
  const sourceDay = inv.days[sourceIdx];
  const moveDir = sourceIdx < inv.days.length - 1 ? 1 : -1;
  const neighborDay = inv.days[sourceIdx + moveDir];
  expect(neighborDay).toBeTruthy();

  const sourceCard = (rowId: string) => page.locator(`[data-cal-grid] [data-date-key="${sourceDay.dateKey}"] [data-row-id="${rowId}"]`).first();
  await sourceCard(sourceDay.rowIds[0]).click();
  await expect.poll(selectedIds).toEqual([sourceDay.rowIds[0]]);

  // Plain Up/Down stay within the same day cell and clamp at its ends.
  await page.keyboard.press('ArrowDown');
  await expect.poll(selectedIds).toEqual([sourceDay.rowIds[1]]);
  for (let i = 0; i < sourceDay.rowIds.length + 1; i++) await page.keyboard.press('ArrowDown');
  await expect.poll(selectedIds).toEqual([sourceDay.rowIds[sourceDay.rowIds.length - 1]]);
  expect(await selectedInBoneyard()).toEqual([]);
  for (let i = 0; i < sourceDay.rowIds.length + 1; i++) await page.keyboard.press('ArrowUp');
  await expect.poll(selectedIds).toEqual([sourceDay.rowIds[0]]);

  // Shift+Up/Down: contiguous range anchored inside the day; clamp + collapse back toward anchor.
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(selectedIds).toEqual(sourceDay.rowIds.slice(0, 2));
  for (let i = 0; i < sourceDay.rowIds.length + 1; i++) await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(selectedIds).toEqual(sourceDay.rowIds);
  expect(await selectedInBoneyard()).toEqual([]);
  const fullCount = sourceDay.rowIds.length;
  await page.keyboard.press('Shift+ArrowUp');
  await expect.poll(selectedIds).toEqual(sourceDay.rowIds.slice(0, fullCount - 1));
  for (let i = 0; i < sourceDay.rowIds.length + 1; i++) await page.keyboard.press('Shift+ArrowUp');
  await expect.poll(selectedIds).toEqual([sourceDay.rowIds[0]]);
  expect(await selectedInBoneyard()).toEqual([]);

  // Plain Left/Right cross day cells visually, clamp the row index, and scroll into view.
  const forwardKey = moveDir > 0 ? 'ArrowRight' : 'ArrowLeft';
  const backKey = moveDir > 0 ? 'ArrowLeft' : 'ArrowRight';
  await page.keyboard.press(forwardKey);
  await expect.poll(selectedIds).toEqual([neighborDay.rowIds[0]]);
  expect(await selectedInCalendar()).toEqual([neighborDay.rowIds[0]]);
  const neighborVisible = await page.evaluate((id) => {
    const row = document.querySelector(`[data-cal-grid] [data-row-id="${id}"]`);
    const grid = document.querySelector('[data-cal-grid]');
    if (!row || !grid) return false;
    const r = row.getBoundingClientRect();
    const g = grid.getBoundingClientRect();
    return r.bottom > g.top && r.top < g.bottom;
  }, neighborDay.rowIds[0]);
  expect(neighborVisible).toBe(true);
  await page.keyboard.press(backKey);
  await expect.poll(selectedIds).toEqual([sourceDay.rowIds[0]]);

  // Tab toggles selection calendar <-> boneyard, restoring each pane's remembered row.
  const firstBoneyard = inv.boneyardIds[0];
  await page.keyboard.press('Tab');
  await expect.poll(selectedInBoneyard).toEqual([firstBoneyard]);
  await expect.poll(selectedInCalendar).toEqual([]);
  if (inv.boneyardIds.length >= 2) {
    await page.keyboard.press('Shift+ArrowDown');
    await expect.poll(selectedInBoneyard).toEqual(inv.boneyardIds.slice(0, 2));
    await expect.poll(selectedInCalendar).toEqual([]);
    await page.keyboard.press('Shift+ArrowUp');
    await expect.poll(selectedInBoneyard).toEqual([firstBoneyard]);
  }
  await page.keyboard.press('Tab');
  await expect.poll(selectedInCalendar).toEqual([sourceDay.rowIds[0]]);
  await expect.poll(selectedInBoneyard).toEqual([]);
  await page.keyboard.press('Shift+Tab');
  await expect.poll(selectedInBoneyard).toEqual([firstBoneyard]);
  await page.keyboard.press('Shift+Tab');
  await expect.poll(selectedInCalendar).toEqual([sourceDay.rowIds[0]]);

  // Normal Tab is not hijacked without a selection.
  await page.keyboard.press('Escape');
  await expect.poll(selectedIds).toEqual([]);
  const beforeTab = await page.evaluate(() => document.activeElement?.tagName || '');
  if (beforeTab === 'BODY' || beforeTab === '') {
    await page.keyboard.press('Tab');
    const after = await page.evaluate(() => ({
      tag: document.activeElement?.tagName || '',
      selected: Array.from(document.querySelectorAll('[data-row-id]')).filter(el => el.classList.contains('z-10')).length,
    }));
    expect(after.selected).toBe(0);
    expect(after.tag).not.toBe('BODY');
  }

  // Normal Tab is not hijacked from a button control (selection stays scheduled).
  await sourceCard(sourceDay.rowIds[0]).click();
  await expect.poll(selectedInCalendar).toEqual([sourceDay.rowIds[0]]);
  const viewBtn = page.getByRole('button', { name: 'View', exact: true });
  await viewBtn.focus();
  await page.keyboard.press('Tab');
  await expect.poll(selectedInCalendar).toEqual([sourceDay.rowIds[0]]);
  await expect.poll(selectedInBoneyard).toEqual([]);

  // Alt+Left/Right still moves the selected ribbon to the next production day.
  const moveCandidate = await page.evaluate(() => {
    const b: any = (window as any).__lemonSchedule;
    const snap = b.getRows();
    const sections = snap.sections;
    for (const sec of sections) {
      if (sec.isPinned || sec.rows.length === 0) continue;
      const later = sections.find((x: any) => !x.isPinned && x.index > sec.index);
      if (later) return { date: sec.date, rowId: sec.rows[0], index: sec.index, nextIndex: later.index };
    }
    return null;
  });
  expect(moveCandidate).toBeTruthy();
  await page.locator(`[data-cal-grid] [data-date-key="${moveCandidate!.date}"] [data-row-id="${moveCandidate!.rowId}"]`).first().click();
  await expect.poll(selectedIds).toEqual([moveCandidate!.rowId]);
  await page.keyboard.press('Alt+ArrowRight');
  await expect.poll(async () => page.evaluate((rowId) => {
    const snap = (window as any).__lemonSchedule.getRows();
    return snap.sections.find((s: any) => s.rows.includes(rowId))?.index ?? -1;
  }, moveCandidate!.rowId)).toBe(moveCandidate!.nextIndex);
  await expect.poll(selectedIds).toEqual([moveCandidate!.rowId]);
});

test('calendar View menu is a single-card kit menu: Display Field options are flat and selecting one updates cards', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });

  const target = await page.evaluate(() => {
    const b: any = (window as any).__lemonSchedule;
    const p = b.getProject();
    const v = p.versions.find((x: any) => x.id === p.activeVersionId);
    for (const card of Array.from(document.querySelectorAll('[data-cal-grid] [data-row-id]'))) {
      const rowId = card.getAttribute('data-row-id') || '';
      const row = v.rows.find((r: any) => r.id === rowId);
      const scene = row && p.scenes.find((s: any) => s.id === row.sceneId);
      if (scene && scene.set && scene.description && scene.description !== scene.set) {
        return { rowId, set: scene.set, description: scene.description, text: card.textContent || '' };
      }
    }
    return null;
  });
  expect(target).toBeTruthy();
  expect(target!.text).toContain(target!.set);

  await page.getByRole('button', { name: 'View', exact: true }).click();
  const fieldItem = page.getByRole('menuitem', { name: 'Description', exact: true });
  await expect(fieldItem).toBeVisible();
  await expect(page.getByText('Display Field', { exact: true })).toBeVisible();
  const menuState = await page.evaluate(() => {
    const menu = document.querySelector('.ui-menu');
    return {
      menuCount: document.querySelectorAll('.ui-menu').length,
      hasNestedTrigger: !!menu?.querySelector('[aria-haspopup="menu"]'),
      scrolls: menu ? ['auto', 'scroll'].includes(getComputedStyle(menu).overflowY) : false,
    };
  });
  expect(menuState.menuCount).toBe(1);
  expect(menuState.hasNestedTrigger).toBe(false);
  expect(menuState.scrolls).toBe(true);

  await fieldItem.click();
  await expect(fieldItem).toHaveCount(0);
  const after = await page.evaluate((rowId) => {
    const card = document.querySelector(`[data-cal-grid] [data-row-id="${rowId}"]`);
    return { text: card?.textContent || '' };
  }, target!.rowId);
  expect(after.text).toContain(target!.description);
  await expect.poll(async () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('lemon_schedule_calendar_view') || '{}').displayField,
  )).toBe('description');
});

test('calendar Tab restores each pane’s remembered ribbon and scroll position', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });

  const readInventory = () => page.evaluate(() => ({
    days: Array.from(document.querySelectorAll('[data-cal-grid] [data-date-key]')).map(el => ({
      dateKey: el.getAttribute('data-date-key') || '',
      rowIds: Array.from(el.querySelectorAll('[data-row-id]')).map(r => r.getAttribute('data-row-id') || ''),
    })).filter(d => d.rowIds.length > 0),
    boneyardIds: Array.from(document.querySelectorAll('[data-row-id]'))
      .filter(el => !el.closest('[data-cal-grid]'))
      .map(el => el.getAttribute('data-row-id') || ''),
  }));
  const selectedIn = (scope: 'calendar' | 'boneyard') => page.evaluate((which) => {
    const els = Array.from(document.querySelectorAll('[data-row-id]'));
    return els
      .filter(el => (which === 'calendar' ? !!el.closest('[data-cal-grid]') : !el.closest('[data-cal-grid]')) && el.classList.contains('z-10'))
      .map(el => el.getAttribute('data-row-id') || '');
  }, scope);

  let inv = await readInventory();
  if (inv.boneyardIds.length < 2) {
    await page.evaluate((count) => {
      const b: any = (window as any).__lemonSchedule;
      for (let i = 0; i < count; i++) {
        b.insertRow({ row: { id: crypto.randomUUID(), type: 'NOTE', noteText: `A11Y BONEYARD ${i}` }, container: 'boneyard' });
      }
    }, 2 - inv.boneyardIds.length);
    await expect.poll(async () => (await readInventory()).boneyardIds.length).toBeGreaterThanOrEqual(2);
    inv = await readInventory();
  }
  expect(inv.days.length).toBeGreaterThan(0);

  const sourceDay = inv.days[inv.days.length - 1];
  const rowA = sourceDay.rowIds[0];
  const rowB = inv.boneyardIds[1];
  await page.locator(`[data-cal-grid] [data-date-key="${sourceDay.dateKey}"] [data-row-id="${rowA}"]`).first().click();
  await expect.poll(() => selectedIn('calendar')).toEqual([rowA]);
  const scheduledScroll = await page.evaluate(() => document.querySelector<HTMLElement>('[data-cal-grid]')?.scrollTop ?? 0);

  // Tab -> boneyard (no memory yet: first boneyard row), then select a different boneyard ribbon B.
  await page.keyboard.press('Tab');
  await expect.poll(() => selectedIn('boneyard')).toEqual([inv.boneyardIds[0]]);
  await page.locator(`[data-row-id="${rowB}"]`).first().click();
  await expect.poll(() => selectedIn('boneyard')).toEqual([rowB]);
  const boneyardScroll = await page.evaluate(() => document.querySelector<HTMLElement>('[data-boneyard-scroll]')?.scrollTop ?? 0);

  // Tab back restores scheduled ribbon A, then Tab again restores boneyard ribbon B.
  await page.keyboard.press('Tab');
  await expect.poll(() => selectedIn('calendar')).toEqual([rowA]);
  await expect.poll(() => selectedIn('boneyard')).toEqual([]);
  const restoredScheduledScroll = await page.evaluate(() => document.querySelector<HTMLElement>('[data-cal-grid]')?.scrollTop ?? 0);
  expect(Math.abs(restoredScheduledScroll - scheduledScroll)).toBeLessThan(2);
  await page.keyboard.press('Tab');
  await expect.poll(() => selectedIn('boneyard')).toEqual([rowB]);
  await expect.poll(() => selectedIn('calendar')).toEqual([]);
  const restoredBoneyardScroll = await page.evaluate(() => document.querySelector<HTMLElement>('[data-boneyard-scroll]')?.scrollTop ?? 0);
  expect(Math.abs(restoredBoneyardScroll - boneyardScroll)).toBeLessThan(2);
});
