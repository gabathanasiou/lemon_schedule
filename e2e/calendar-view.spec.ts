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
