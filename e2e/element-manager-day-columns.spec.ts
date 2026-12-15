import { test, expect, type Page } from '@playwright/test';
import { openSeededProject, seedLeadCast, waitForOverlaySettle } from './helpers';

// Element Manager day columns (roadmap 42): Start/Finish Date, Total Days +
// one column per day type — derived from `project.dayTypes` so custom Calendar
// day types appear automatically. Company travel shows under the Travel type
// column (no separate "Co. Tra" column). Production counts come from section
// dates (scene → stripboard section → date); statused days from the element's
// `nonShootDates.lists` attachment. Element Manager is Glide-only: the grid's
// a11y table exposes the visible headers/cells (raw values), while the canvas
// paints the formatted display text. Default Summary shows Board ID, Lock,
// Name, Scenes, Work Days, Total Days, Start, Finish; all day-type columns
// live in the View → Column views → Day counts named view.

async function headers(page: Page): Promise<string[]> {
  return page.locator('[role="columnheader"]').evaluateAll(els =>
    els.map(e => (e.textContent || '').trim()),
  );
}

async function findRowByName(page: Page, name: string): Promise<number> {
  let found = -1;
  await expect.poll(async () => {
    const cells = await page.locator('[id^="glide-cell-3-"]').evaluateAll(els =>
      els.map(e => ({ id: e.id, text: (e.textContent || '').trim() }))
        .filter(x => /^glide-cell-3-\d+$/.test(x.id)),
    );
    const hit = cells.find(c => c.text === name);
    found = hit ? Number(hit.id.split('-').pop()) : -1;
    return found;
  }, { timeout: 8000 }).toBeGreaterThanOrEqual(0);
  return found;
}

async function applyColumnView(page: Page, name: string, waitLabel: string) {
  await page.getByRole('button', { name: /^View/ }).first().click();
  const trigger = page.getByRole('menuitem', { name: 'Column views', exact: true });
  await expect(trigger).toBeVisible({ timeout: 3000 });
  await trigger.hover();
  const item = page.getByRole('menuitem', { name, exact: true });
  await expect(item).toBeVisible({ timeout: 3000 });
  await waitForOverlaySettle(page);
  await item.evaluate(el => (el as HTMLElement).click());
  await expect.poll(async () => (await headers(page)).includes(waitLabel), { timeout: 8000 }).toBe(true);
}

test('element manager: date range, total days and per-day-type columns', async ({ page }) => {
  await openSeededProject(page);
  const member = await seedLeadCast(page);
  const dayTypeLabel = (t: { key: string; label: string }) => (t.key === 'work' ? 'Work Days' : t.label);

  // Custom day type + statused days attached to the lead cast member —
  // through the same dispatches the UI uses (SET_DAY_TYPES /
  // UPDATE_CALENDAR_VERSION with nonShootDates).
  const seedInfo = await page.evaluate(({ fid, fname }) => {
    const b = (window as any).__lemonSchedule;
    const p = b.getProject();
    const rows = b.getRows();
    const sections = (rows?.sections || []).filter((s: any) => s.isPinned === false);
    const lastSectionDate = sections[sections.length - 1]?.date ?? '';
    const addDays = (date: string, n: number) => {
      const [y, m, d] = date.split('-').map(Number);
      return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
    };
    b.dispatch({ type: 'SET_DAY_TYPES', payload: { dayTypes: [...(p.dayTypes || []), { key: 'rehearsal', label: 'Rehearsal', color: '#16a34a', icon: 'Music', attachable: true }] } });
    const cal = (p.calendarVersions || []).find((c: any) => c.id === p.activeCalendarVersionId) || (p.calendarVersions || [])[0];
    b.dispatch({
      type: 'UPDATE_CALENDAR_VERSION', payload: {
        id: cal.id,
        nonShootDates: [...(cal.nonShootDates || []),
          { date: lastSectionDate, status: 'rehearsal', lists: { rehearsal: { cast: [fid] } } },
          { date: addDays(lastSectionDate, 1), status: 'travel', lists: { travel: { cast: [fid] } } },
          { date: addDays(lastSectionDate, 2), status: 'rehearsal', lists: { rehearsal: { cast: [fid] } } },
        ],
      },
    });
    return { fid, fname };
  }, { fid: member.id, fname: member.name });
  expect(seedInfo.fid).toBeTruthy();

  // Expected numbers straight from the store (the section cursor skips statused
  // dates, so work dates are whatever the shifted schedule says — never assumed).
  const expected = await page.evaluate((fisherId) => {
    const b = (window as any).__lemonSchedule;
    const p = b.getProject();
    const rows = b.getRows();
    const cal = (p.calendarVersions || []).find((c: any) => c.id === p.activeCalendarVersionId) || (p.calendarVersions || [])[0];
    const workDates: string[] = [];
    const sceneIdByRowId = new Map(
      (rows.rows || []).filter((r: any) => r.type === 'SCENE' && r.sceneId).map((r: any) => [r.id, r.sceneId]),
    );
    for (const s of rows.sections) {
      if (s.isPinned) continue;
      for (const rid of s.rows) {
        const sceneId = sceneIdByRowId.get(rid);
        if (!sceneId) continue;
        const scene = p.scenes.find((sc: any) => sc.id === sceneId);
        if (scene && (scene.cast || '').split(',').map((x: string) => x.trim()).includes(String(fisherId))) {
          workDates.push(s.date);
          break;
        }
      }
    }
    const statuses: Record<string, string[]> = {};
    for (const n of cal?.nonShootDates || []) {
      const cat = n.lists?.[n.status]?.cast;
      if (cat && (cat.includes('*') || cat.includes(String(fisherId)))) {
        (statuses[n.status] = statuses[n.status] || []).push(n.date);
      }
    }
    const all = [...new Set([...workDates, ...Object.values(statuses).flat()])].sort();
    const leadScenes = p.scenes.filter((sc: any) =>
      String(sc.cast || '').split(',').map((x: string) => x.trim()).includes(fisherId),
    ).length;
    return {
      workDays: workDates.length,
      statusCounts: Object.fromEntries(Object.entries(statuses).map(([k, d]) => [k, d.length])),
      totalDays: all.length,
      startDate: all[0] || '',
      finishDate: all[all.length - 1] || '',
      dayTypes: p.dayTypes.map((t: any) => t.key),
      dayTypeLabels: p.dayTypes.map((t: any) => t.label),
      leadOcc: leadScenes,
    };
  }, seedInfo.fid);

  await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
  await page.getByRole('button', { name: 'Element Manager' }).click();
  await page.locator('aside').getByRole('button', { name: /Cast/ }).click();

  const grid = page.locator('[data-presence-grid="element-manager:cast"]');
  await expect(grid).toBeVisible({ timeout: 8000 });

  // Default Summary view (Glide): Board ID · Lock · Name · Scenes · Work Days ·
  // Total Days · Start · Finish (separate leading Lock column, no row-marker
  // gutter; the fixed actions lane is the empty first header).
  await expect.poll(async () => (await headers(page)).includes('Finish'), { timeout: 8000 }).toBe(true);
  expect(await headers(page)).toEqual(['', 'Board ID', 'Lock', 'Name', 'Scenes', 'Work Days', 'Total Days', 'Start', 'Finish']);

  const rowIndex = await findRowByName(page, member.name);
  const summaryCols = await headers(page);
  const col = (label: string) => summaryCols.indexOf(label);
  await expect(grid.locator(`#glide-cell-${col('Scenes')}-${rowIndex}`)).toHaveText(String(expected.leadOcc));
  await expect(grid.locator(`#glide-cell-${col('Work Days')}-${rowIndex}`)).toHaveText(String(expected.workDays));
  await expect(grid.locator(`#glide-cell-${col('Total Days')}-${rowIndex}`)).toHaveText(String(expected.totalDays));
  // Glide's a11y cell mirror carries the raw ISO date; the canvas paints the
  // short formatted date (formatDateShort).
  await expect(grid.locator(`#glide-cell-${col('Start')}-${rowIndex}`)).toHaveText(expected.startDate);
  await expect(grid.locator(`#glide-cell-${col('Finish')}-${rowIndex}`)).toHaveText(expected.finishDate);

  // Every day type (including the custom Rehearsal) has its own count column
  // in the Day counts named view.
  await applyColumnView(page, 'Day counts', 'Rehearsal');
  const dayCols = await headers(page);
  for (let i = 0; i < expected.dayTypes.length; i++) {
    const label = dayTypeLabel({ key: expected.dayTypes[i], label: expected.dayTypeLabels[i] });
    expect(dayCols).toContain(label);
  }
  expect(dayCols).toContain('Rehearsal');
  expect(dayCols).toContain('Total Days');
  const dayCol = (label: string) => dayCols.indexOf(label);
  for (let i = 0; i < expected.dayTypes.length; i++) {
    const key = expected.dayTypes[i];
    const label = dayTypeLabel({ key, label: expected.dayTypeLabels[i] });
    const val = key === 'work' ? expected.workDays : (expected.statusCounts[key] || 0);
    await expect(grid.locator(`#glide-cell-${dayCol(label)}-${rowIndex}`)).toHaveText(String(val));
  }
  await expect(grid.locator(`#glide-cell-${dayCol('Total Days')}-${rowIndex}`)).toHaveText(String(expected.totalDays));

  // Sanity: FISHERMAN has rehearsals + travel attached and appears on the schedule.
  expect(expected.statusCounts['rehearsal']).toBe(2);
  expect(expected.statusCounts['travel']).toBe(1);
  expect(expected.workDays).toBeGreaterThan(0);

  // Other categories get the same columns (elements appear on schedule days too).
  await page.locator('aside').getByRole('button', { name: /Vehicles/ }).click();
  const vehiclesGrid = page.locator('[data-presence-grid="element-manager:vehicles"]');
  await expect(vehiclesGrid).toBeVisible({ timeout: 8000 });
  await expect.poll(async () => (await headers(page)).includes('Total Days'), { timeout: 8000 }).toBe(true);
  await applyColumnView(page, 'Day counts', 'Rehearsal');
  const vehicleCols = await headers(page);
  expect(vehicleCols).toContain('Total Days');
  expect(vehicleCols).toContain('Rehearsal');
});
