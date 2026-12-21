import { test, expect, type Page } from '@playwright/test';
import {
  ensureProject, gotoDayManager, openCallSheetEdit,
  openDayManager, expandDaySection as expand, loadSeedProject, waitForPersistedProject,
  day1CastIds, stageCellPoint, openGlideCellEditor, callsFor, glideCellId, selectGlideCell,
} from './helpers';
import { crewRoleGroup } from '../src/lib/crewCatalog';

test.describe('Day call times + crew (roadmap 99)', () => {
  test('call-times and crew sections render inline Glide grids sized to content', async ({ page }) => {
    await openDayManager(page);

    const callTimes = await expand(page, 'callTimes', '[data-day-times-glide]');
    const ctGrid = callTimes.locator('[data-day-times-glide]').first();
    await expect(ctGrid).toBeVisible({ timeout: 8000 });
    await expect(ctGrid.locator('.dvn-scroller')).toBeAttached();
    await expect.poll(
      () => ctGrid.locator('.dvn-scroller').evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight),
      { timeout: 5000 },
    ).toBe(true);

    const crew = await expand(page, 'crew', '[data-crew-calls]');
    await expect(crew.locator('[data-crew-calls] .dvn-scroller').first()).toBeAttached({ timeout: 8000 });
  
    // Roadmap 149 — typing in the crew Person cell survives a Shift-triggered
    // app re-render (the editor used to remount and snap back to the seed).
    const roster = crew.locator('[data-crew-roster-glide] .dvn-scroller').first();
    await expect(roster).toBeAttached({ timeout: 8000 });
    await crew.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-crew-roster-glide] .dvn-scroller') as HTMLElement | null;
      if (!el) return false;
      const w = el.clientWidth;
      const prev = (window as any).__crewPersonWidth;
      (window as any).__crewPersonWidth = w;
      return w > 0 && prev === w;
    }, undefined, { timeout: 5000 });
    const personBox = (await roster.boundingBox())!;
    const personTarget = Math.max(120, Math.floor(personBox.width) - 1) - 34;
    const personCols = [150, 170, 90].map(w => Math.max(40, Math.floor((w / (150 + 170 + 90)) * personTarget)));
    personCols[1] += personTarget - personCols.reduce((a, b) => a + b, 0);
    await page.mouse.dblclick(personBox.x + personCols[0] + personCols[1] / 2, personBox.y + 30 + 14);
    const personInput = page.locator('#portal input').first();
    await expect(personInput).toBeAttached({ timeout: 4000 });
    await personInput.click();
    await personInput.fill('ZZ');
    await expect(personInput).toHaveValue('ZZ', { timeout: 4000 });
    await page.keyboard.press('Shift');
    await expect(personInput).toHaveValue('ZZ', { timeout: 4000 });
  });


  test('call-times settings modal — tabbed redesign, removable category defaults, Add role (roadmaps 110/218)', async ({ page }) => {
    await openDayManager(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Call Times' }).click();

    const modal = page.getByRole('dialog').last();
    await expect(modal).toBeVisible({ timeout: 5000 });

    // Four tabs, one concern each.
    await expect(modal.getByRole('button', { name: 'Call stages' })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Category defaults' })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Department precalls' })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Crew template' })).toBeVisible();

    // Stage list is the contained Import-style table (default: 5 stages).
    await expect(modal.locator('table tbody tr')).toHaveCount(5);

    // Category defaults: cast is locked, Background Actors is removable.
    await modal.getByRole('button', { name: 'Category defaults' }).click();
    await expect(modal.getByRole('button', { name: 'Remove Cast default' })).toHaveCount(0);
    const castRow = modal.locator('[data-call-category="cast"]');
    const bgRow = modal.locator('[data-call-category="backgroundActors"]');
    await expect(bgRow).toBeVisible();
    await expect(bgRow.getByRole('button', { name: /Remove .* default/ })).toHaveCount(1);

    // Add-category picker is the shared kit CategoryDropdown (menu items with icons).
    await modal.getByRole('button', { name: 'Add category…' }).click();
    await expect(page.getByRole('menuitem').first()).toBeVisible();
    await page.keyboard.press('Escape');

    // Multi-select stage dropdown (GroupedSelect → shared PickerField) toggles
    // a stage off cast; clicking away commits the draft.
    await castRow.locator('[data-picker-field] button').click();
    await page.locator('[data-search-item]').filter({ hasText: /^Pickup$/ }).click();
    await modal.getByRole('heading', { name: 'Call Times' }).click();
    await expect.poll(() => page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      return (p.productionInfo?.callTimes?.categoryStages?.cast || []).includes('pickup');
    }), { timeout: 4000 }).toBe(false);

    // Removing a non-cast default stores an explicit empty list -> the row
    // disappears (it falls back to the DOOD + first-scene grid on the day).
    await bgRow.getByRole('button', { name: /Remove .* default/ }).click();
    await expect.poll(() => page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      return (p.productionInfo?.callTimes?.categoryStages?.backgroundActors || ['x']).length;
    }), { timeout: 4000 }).toBe(0);
    await expect(bgRow).toHaveCount(0);
  
    // Crew template (roadmap 155): the person editor opens ABOVE the modal with
    // its dropdown; Esc dismisses ONLY the dropdown; "Add new crew member…"
    // opens the shared modal and assigns the created person to the slot.
    await modal.getByRole('button', { name: 'Crew template' }).click();
    const tmplScroller = modal.locator('[data-crew-template-editor] .dvn-scroller').first();
    await expect(tmplScroller).toBeAttached({ timeout: 8000 });
    await tmplScroller.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-crew-template-editor] .dvn-scroller') as HTMLElement | null;
      if (!el) return false;
      const w = el.clientWidth;
      const prev = (window as any).__crewTemplatePersonWidth;
      (window as any).__crewTemplatePersonWidth = w;
      return w > 0 && prev === w;
    }, undefined, { timeout: 5000 });
    const tBox = (await tmplScroller.boundingBox())!;
    const tTarget = Math.max(120, Math.floor(tBox.width) - 1) - 34;
    // Role 150 · Person 170 · Report To 150 (item 156) · Call 90.
    const tCols = [150, 170, 150, 90].map(w => Math.max(40, Math.floor((w / (150 + 170 + 150 + 90)) * tTarget)));
    tCols[1] += tTarget - tCols.reduce((a, b) => a + b, 0);
    await page.mouse.dblclick(tBox.x + tCols[0] + tCols[1] / 2, tBox.y + 30 + 14);
    const layer = page.locator('[data-glide-overlay-layer]');
    await expect(layer.locator('input').first()).toBeAttached({ timeout: 4000 });
    const addItem = layer.getByText('Add new crew member…');
    await expect(addItem).toBeVisible({ timeout: 4000 });
    await page.keyboard.press('Escape');
    await expect(addItem).toBeHidden();
    // Escape closes the whole editing session: the cell editor box goes too.
    await expect(layer.locator('input')).toHaveCount(0);
    await expect(modal).toBeVisible();
    // Reopen the person editor for the Add-new flow (click to re-select, then
    // edit-on-type — dblclick is flaky right after an overlay-cancel).
    await page.mouse.click(tBox.x + tCols[0] + tCols[1] / 2, tBox.y + 30 + 14);
    await page.keyboard.press('a');
    await expect(addItem).toBeVisible({ timeout: 4000 });
    await addItem.click();
    const addModal = page.getByRole('dialog').filter({ hasText: 'Add Crew Member' });
    await expect(addModal).toBeVisible({ timeout: 4000 });
    const nameBox = addModal.getByPlaceholder('Full name');
    await expect(nameBox).toBeFocused();
    await nameBox.fill('TEST NEWBIE');
    await page.keyboard.press('Enter');
    await expect(addModal).toBeHidden();
    await expect.poll(() => page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      const person = Object.values(p.crew || {}).flat().find((x: any) => x.name === 'TEST NEWBIE');
      if (!person) return false;
      return (p.crewTemplate?.slots || []).some((s: any) => s.personId === (person as any).id);
    }), { timeout: 5000 }).toBe(true);

    // Roadmap 218 — the "Add role…" menu reaches a department that has no
    // card (a stored arrangement predating the roster role), so its first
    // unused person can be placed and the slot persists.
    const seed = loadSeedProject().data;
    const staffed = new Set(Object.entries(seed.crew || {})
      .filter(([, list]) => ((list as any[]) || []).length > 0)
      .map(([key]) => key));
    const staffedDepts = new Set((seed.crewRoles || [])
      .filter((r: any) => staffed.has(r.key))
      .map((r: any) => crewRoleGroup(r)));
    const role = (seed.crewRoles || []).find((r: any) => !staffed.has(r.key) && !staffedDepts.has(crewRoleGroup(r)));
    expect(role).toBeTruthy();
    const dept = crewRoleGroup(role);
    const card = modal.locator(`[data-crew-dept="${dept}"]`);
    await expect(card).toHaveCount(0);
    const addRoleMenu = modal.locator('[data-crew-add-role]');
    await addRoleMenu.getByRole('button', { name: 'Add roles…' }).click();
    const roleSearch = addRoleMenu.locator('[data-search-input]');
    await expect(roleSearch).toBeVisible({ timeout: 4000 });
    // Multi-select bulk add (roadmap 322): a row click TOGGLES and the panel
    // stays open until the footer hero commits — one undo entry for the batch.
    await roleSearch.fill(role.label);
    await page.locator('[data-search-panel]').getByRole('option', { name: role.label }).first().click();
    const picked: string[] = [role.key];
    const other = (seed.crewRoles || []).find((r: any) =>
      r.key !== role.key && !(seed.crewTemplate?.slots || []).some((s: any) => s.role === r.key));
    if (other) {
      await roleSearch.fill(other.label);
      await page.locator('[data-search-panel]').getByRole('option', { name: other.label }).first().click();
      picked.push(other.key);
    }
    const undoBefore = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
    await page.locator('[data-search-panel]').getByRole('button', { name: `Add ${picked.length} role${picked.length === 1 ? '' : 's'}` }).click();
    await expect(card).toBeVisible({ timeout: 5000 });
    await expect.poll(() => page.evaluate((keys) => {
      const p = (window as any).__lemonSchedule.getProject();
      const roles = new Set((p.crewTemplate?.slots || []).map((s: any) => s.role));
      return keys.every(key => roles.has(key));
    }, picked), { timeout: 5000 }).toBe(true);
    // The whole batch is ONE undo entry.
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(undoBefore + 1);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(() => page.evaluate((key) => {
      const p = (window as any).__lemonSchedule.getProject();
      return (p.crewTemplate?.slots || []).some((s: any) => s.role === key);
    }, role.key), { timeout: 5000 }).toBe(false);
    await page.evaluate(() => (window as any).__lemonSchedule.redo());
    await expect.poll(() => page.evaluate((key) => {
      const p = (window as any).__lemonSchedule.getProject();
      return (p.crewTemplate?.slots || []).some((s: any) => s.role === key);
    }, role.key), { timeout: 5000 }).toBe(true);
    await waitForPersistedProject(page, `(p.crewTemplate?.slots || []).some(s => s.role === '${role.key}')`);
  });


  test('right-click the call-times grid header opens the stages settings modal (roadmap 110)', async ({ page }) => {
    await openDayManager(page);
    const section = await expand(page, 'callTimes', '[data-day-times-glide]');
    const grid = section.locator('[data-day-times-glide]').first();
    await expect(grid).toBeVisible({ timeout: 8000 });
    await grid.scrollIntoViewIfNeeded();
    // The wrapper also carries the View menu bar (roadmap 402); measure the
    // canvas itself so +15px lands in the painted header row.
    const box = (await grid.locator('canvas').first().boundingBox())!;
    await page.mouse.click(box.x + 200, box.y + 15, { button: 'right' });

    const item = page.getByRole('menuitem', { name: 'Edit Call Time Stages…' });
    await expect(item).toBeVisible({ timeout: 4000 });
    await item.click();

    const modal = page.getByRole('dialog').last();
    await expect(modal).toBeVisible({ timeout: 5000 });
    await expect(modal.getByRole('button', { name: 'Call stages' })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Category defaults' })).toBeVisible();
  });

  test('crew call override writes through the shared day-meta path', async ({ page }) => {
    await openDayManager(page);
    const crew = await expand(page, 'crew', '[data-crew-roster-glide]');
    const scroller = crew.locator('[data-crew-roster-glide] .dvn-scroller').first();
    await expect(scroller).toBeAttached({ timeout: 8000 });
    await crew.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-crew-roster-glide] .dvn-scroller') as HTMLElement | null;
      if (!el) return false;
      const w = el.clientWidth;
      const prev = (window as any).__crewGridWidth;
      (window as any).__crewGridWidth = w;
      return w > 0 && prev === w;
    }, undefined, { timeout: 5000 });

    // Auto-fit geometry: Role(150) | Person(170) | Call(90) + delete(34),
    // flexing on Person.
    const box = (await scroller.boundingBox())!;
    const target = Math.max(120, Math.floor(box.width) - 1) - 34;
    const total = 150 + 170 + 90;
    const widths = [150, 170, 90].map(w => Math.max(40, Math.floor((w / total) * target)));
    const sum = widths.reduce((s, w) => s + w, 0);
    widths[1] += target - sum;
    const callX = box.x + widths[0] + widths[1] + widths[2] / 2;
    const callY = box.y + 30 + 14;

    await page.mouse.dblclick(callX, callY);
    const ta = page.locator('#portal input, #portal textarea').first();
    await expect(ta).toBeAttached({ timeout: 4000 });
    await ta.click();
    await ta.fill('07:30');
    await expect(ta).toHaveValue('07:30', { timeout: 4000 });
    await ta.press('Enter');

    await expect.poll(() => page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      return (gov?.daybreakMeta?.crewSlots || []).some((s: any) => s.callTime === '07:30');
    }), { timeout: 5000 }).toBe(true);
  });

  test('crew template call override accepts typing (roadmap 155)', async ({ page }) => {
    await openDayManager(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Call Times' }).click();

    const modal = page.getByRole('dialog').filter({ hasText: 'Call Times' });
    await expect(modal).toBeVisible({ timeout: 5000 });
    await modal.getByRole('button', { name: 'Crew template' }).click();

    const scroller = modal.locator('[data-crew-template-editor] .dvn-scroller').first();
    await expect(scroller).toBeAttached({ timeout: 8000 });
    await scroller.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-crew-template-editor] .dvn-scroller') as HTMLElement | null;
      if (!el) return false;
      const w = el.clientWidth;
      const prev = (window as any).__crewTemplateGridWidth;
      (window as any).__crewTemplateGridWidth = w;
      return w > 0 && prev === w;
    }, undefined, { timeout: 5000 });

    // Auto-fit geometry: Role(150) | Person(170) | Call(90) + delete(34).
    const box = (await scroller.boundingBox())!;
    const target = Math.max(120, Math.floor(box.width) - 1) - 34;
    const total = 150 + 170 + 90;
    const widths = [150, 170, 90].map(w => Math.max(40, Math.floor((w / total) * target)));
    const sum = widths.reduce((s, w) => s + w, 0);
    widths[1] += target - sum;
    const callX = box.x + widths[0] + widths[1] + widths[2] / 2;
    const callY = box.y + 30 + 14;

    // Escape cancels JUST the edit: the editor closes, nothing commits, and
    // the Call Times modal stays open.
    await page.mouse.dblclick(callX, callY);
    const ta = page.locator('[data-glide-overlay-layer] input, [data-glide-overlay-layer] textarea').first();
    await expect(ta).toBeAttached({ timeout: 4000 });
    await ta.click();
    await ta.fill('06:00');
    await expect(ta).toHaveValue('06:00', { timeout: 4000 });
    await page.keyboard.press('Escape');
    await expect(ta).toHaveCount(0, { timeout: 4000 });
    await expect(modal).toBeVisible();
    expect(await page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      return (p.crewTemplate?.slots || []).some((s: any) => s.callTime === '06:00');
    })).toBe(false);

    // A relative default still commits on a blank template cell even though
    // there is no shoot-day clock to resolve against (structural validation
    // only, on a neutral placeholder).
    await page.mouse.click(callX, callY);
    const clickAt = await page.evaluate(() => Date.now());
    await page.waitForFunction(t => Date.now() - t >= 650, clickAt, { polling: 50 });
    await page.keyboard.type('+2h');
    const taRelative = page.locator('[data-glide-overlay-layer] input, [data-glide-overlay-layer] textarea').first();
    await expect(taRelative).toBeAttached({ timeout: 4000 });
    await expect(taRelative).toHaveValue('+2h');
    await expect(page.locator('[data-glide-overlay-layer] [data-call-inline-mode="math"]')).toBeVisible();
    await taRelative.press('Enter');
    await expect.poll(() => page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      return (p.crewTemplate?.slots || []).some((s: any) => s.callTime === '+2h');
    }), { timeout: 5000 }).toBe(true);
    await expect(page.locator('[data-formula-popover]')).toHaveCount(0);

    // Reopen (edit-on-type) and commit for real.
    await page.mouse.click(callX, callY);
    await page.keyboard.press('0');
    const ta2 = page.locator('[data-glide-overlay-layer] input, [data-glide-overlay-layer] textarea').first();
    await expect(ta2).toBeAttached({ timeout: 4000 });
    await ta2.click();
    await ta2.fill('07:30');
    await expect(ta2).toHaveValue('07:30', { timeout: 4000 });
    await ta2.press('Enter');

    await expect.poll(() => page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      return (p.crewTemplate?.slots || []).some((s: any) => s.callTime === '07:30');
    }), { timeout: 5000 }).toBe(true);
  });

  test('clearing a crew pre-call returns the department to the day call, even with a template pre-call', async ({ page }) => {
    await openDayManager(page, project => {
      const v = project.versions.find((x: any) => x.id === project.activeVersionId);
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      gov.daybreakCallTime = '08:00';
      gov.daybreakMeta = { ...(gov.daybreakMeta || {}), departmentPrecalls: { Production: '-30m' } };
      project.crewTemplate = { ...(project.crewTemplate || {}), departmentPrecalls: { Camera: '-2h' } };
    });
    const dayMetaPrecalls = () => page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      return gov?.daybreakMeta?.departmentPrecalls || {};
    });
    const deptCall = (dept: string) => page.evaluate(async (name) => {
      const day = await (window as any).__lemonSchedule.getDay({ chronoDay: 1 });
      return day.crewGroups.find((g: any) => g.dept === name)?.deptCall;
    }, dept);

    // Template-inherited pre-call shows the resolved clock; clearing stores an
    // explicit none so the department falls back to the normal day call.
    const camera = page.getByLabel('Camera pre-call');
    await camera.scrollIntoViewIfNeeded();
    await expect(camera).toHaveValue('06:00');
    await camera.click();
    await expect(camera).toHaveValue('-2h');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    await expect.poll(dayMetaPrecalls).toEqual({ Production: '-30m', Camera: '' });
    await expect(camera).toHaveValue('');
    await expect(camera).toHaveAttribute('placeholder', '-');
    await expect.poll(() => deptCall('Camera')).toBe('08:00');

    // A plain day override (no template pre-call) still prunes its key.
    const production = page.getByLabel('Production pre-call');
    await expect(production).toHaveValue('07:30');
    await production.click();
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    await expect.poll(dayMetaPrecalls).toEqual({ Camera: '' });
    await expect(production).toHaveValue('');
    await expect(production).toHaveAttribute('placeholder', '-');
    await expect.poll(() => deptCall('Production')).toBe('08:00');

    // Typing a pre-call again replaces the explicit none.
    await camera.click();
    await camera.fill('-1h');
    await page.keyboard.press('Enter');
    await expect.poll(dayMetaPrecalls).toEqual({ Camera: '-1h' });
    await expect(camera).toHaveValue('07:00');
    await expect.poll(() => deptCall('Camera')).toBe('07:00');
  });
});

const readDay = (page: Page) => page.evaluate(() =>
  (window as any).__lemonSchedule.getDay({ chronoDay: 1 }),
);

const readMeta = (page: Page) => page.evaluate(() => {
  const b: any = (window as any).__lemonSchedule;
  const p = b.getProject();
  const v = p.versions.find((x: any) => x.id === p.activeVersionId);
  const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
  return gov?.daybreakMeta || {};
});

const fieldOf = (input: ReturnType<Page['getByLabel']>) =>
  input.locator('xpath=ancestor::*[@data-call-expression-field]');

/** Kit `FormulaInput` live preview popover (portaled to the body, anchored to
 *  the focused field). Errors expose the shared `data-formula-error` hook. */
const formulaPreview = (page: Page) =>
  page.locator('[data-formula-popover] [data-formula-preview]');
const formulaError = (page: Page) =>
  page.locator('[data-formula-popover] [data-formula-preview][data-formula-error="true"]');

const setPinnedMeta = (page: Page, patch: Record<string, unknown>) => page.evaluate((p) => {
  const b: any = (window as any).__lemonSchedule;
  const proj = b.getProject();
  const v = proj.versions.find((x: any) => x.id === proj.activeVersionId);
  const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
  const meta = { ...(gov?.daybreakMeta || {}), ...p };
  b.dispatch({
    type: 'UPDATE_ROW',
    payload: { versionId: v.id, rowId: gov.id, updates: { daybreakMeta: meta } },
  });
}, patch);

async function waitForGrid(page: Page, scope: ReturnType<Page['locator']>) {
  const grid = scope.locator('[data-day-times-glide]').first();
  await expect(grid).toBeVisible({ timeout: 8000 });
  await expect(grid.locator('.dvn-scroller').first()).toBeAttached({ timeout: 8000 });
  await grid.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-day-times-glide] .dvn-scroller') as HTMLElement | null;
    if (!el) return false;
    const w = el.clientWidth;
    const prev = (window as any).__callExprGridWidth;
    (window as any).__callExprGridWidth = w;
    return w > 0 && prev === w;
  }, undefined, { timeout: 5000 });
  return grid;
}

test.describe('Call-time live expressions (roadmap 479)', () => {
  test('day call → department pre-call → element stage update live and store canonical tokens', async ({ page }) => {
    await openDayManager(page);

    // Day general call 07:00 via the shared TimeField.
    const general = page.getByLabel('General call');
    await expect(general).toBeVisible({ timeout: 8000 });
    await general.click();
    await general.fill('07:00');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await readDay(page)).callTime).toBe('07:00');

    // Camera pre-call: insert @Crew call through the token picker, then -30m.
    const camera = page.getByLabel('Camera pre-call');
    await camera.scrollIntoViewIfNeeded();
    await camera.click();
    await camera.fill('@');
    const crewOption = page.getByRole('option', { name: 'Crew call', exact: true });
    await expect(crewOption).toBeVisible({ timeout: 4000 });
    await crewOption.click();
    await expect(camera).toHaveValue('@Crew call ');
    await page.keyboard.type('- 30m');
    await expect(formulaPreview(page)).toHaveText('→ 06:30');
    await page.keyboard.press('Enter');

    await expect.poll(async () => (await readMeta(page)).departmentPrecalls?.Camera).toBe('@day - 30m');
    await expect.poll(async () =>
      (await readDay(page)).crewGroups.find((g: any) => g.dept === 'Camera')?.deptCall,
    ).toBe('06:30');
    await expect(camera).toHaveValue('06:30');
    await expect(fieldOf(camera).locator('[data-call-formula-cue]')).toHaveCount(1);

    // Pickup stage of the first cast row references Camera's call − 20m.
    const castIds = await day1CastIds(page);
    expect(castIds.length).toBeGreaterThan(0);
    const callTimes = page.locator('[data-section="callTimes"]');
    await configCallTimes(page, callTimes);
    const cell = await stageCellPoint(page, 0, 0, callTimes);
    const pickup = await openGlideCellEditor(page, cell, glideCellId(4, 0));
    await pickup.click();
    await pickup.fill('@');
    const cameraOption = page.getByRole('option', { name: 'Camera · Call time', exact: true });
    await expect(cameraOption).toBeVisible({ timeout: 4000 });
    await cameraOption.click();
    await expect(pickup).toHaveValue('@Camera ');
    await page.keyboard.type('- 20m');
    await expect(formulaPreview(page)).toHaveText('→ 06:10');
    await page.keyboard.press('Enter');

    await expect.poll(() => callsFor(page, castIds[0])).toEqual({ pickup: '@dept:Camera - 20m' });

    // Move the general call to 08:00: Camera resolves 07:30, Pickup 07:10.
    await setPinnedMeta(page, {});
    await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      b.dispatch({
        type: 'UPDATE_ROW',
        payload: { versionId: v.id, rowId: gov.id, updates: { daybreakCallTime: '08:00' } },
      });
    });
    await expect.poll(async () =>
      (await readDay(page)).crewGroups.find((g: any) => g.dept === 'Camera')?.deptCall,
    ).toBe('07:30');
    await expect(camera).toHaveValue('07:30');

    // Reopen the element stage normally (Enter/double-click = plain cell edit):
    // its stored token label is readable and no formula box/preview appears.
    const pickup2 = await openGlideCellEditor(page, cell, glideCellId(4, 0));
    await expect(pickup2).toHaveValue('@Camera - 20m');
    await expect(page.locator('[data-formula-popover]')).toHaveCount(0);
    await pickup2.press('Escape');
  });

  test('call-time cells edit normally; =, == and leading operators open the coloured formula box with ghost/no preselection', async ({ page }) => {
    await openDayManager(page, project => {
      const v = project.versions.find((x: any) => x.id === project.activeVersionId);
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      gov.daybreakCallTime = '08:00';
      gov.daybreakMeta = {
        ...(gov.daybreakMeta || {}),
        departmentPrecalls: { Camera: '@day - 30m' },
      };
    });
    const castIds = await day1CastIds(page);
    expect(castIds.length).toBeGreaterThan(0);
    const callTimes = page.locator('[data-section="callTimes"]');
    await configCallTimes(page, callTimes);
    const cell = await stageCellPoint(page, 0, 0, callTimes);
    const cellId = glideCellId(4, 0);

    // Normal activation = plain cell editor (no formula box, prefix, ghost or popover).
    const normal = await openGlideCellEditor(page, cell, cellId);
    await expect(normal.locator('xpath=ancestor::*[@data-formula-field]')).toHaveCount(0);
    await expect(normal.locator('xpath=ancestor::*[@data-call-inline-mode]')).toHaveCount(0);
    await expect(page.locator('[data-formula-popover]')).toHaveCount(0);
    await normal.press('Escape');
    await expect(normal).toHaveCount(0);

    // Typing `=` opens formula mode: blue ring, `=` prefix, empty draft.
    await selectGlideCell(page, cell, cellId);
    await page.keyboard.type('=');
    const formulaBox = page.locator('[data-call-inline-mode="formula"]');
    await expect(formulaBox).toBeVisible({ timeout: 4000 });
    const formulaInput = formulaBox.locator('input, textarea').first();
    await expect(formulaInput).toBeFocused();
    await expect(formulaInput).toHaveValue('');
    await expect(formulaBox.locator('[data-formula-mode-prefix="formula"]')).toHaveText('=');
    await expect(formulaBox).toHaveCSS('box-shadow', /rgb\(37, 99, 235\)/);
    // Budget-style autocomplete: typing a plain label fragment opens the
    // reference menu without needing `@`; selecting inserts the @ token.
    await page.keyboard.type('cam');
    const camOption = page.getByRole('option', { name: 'Camera · Call time', exact: true });
    await expect(camOption).toBeVisible({ timeout: 4000 });
    await camOption.click();
    await expect(formulaInput).toHaveValue('@Camera ');
    await expect(formulaInput).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(formulaBox).toHaveCount(0);

    // Typing a leading operator opens math mode: amber ring, base-value ghost,
    // caret AFTER the operator (typing appends instead of replacing it), and
    // the adjustment is relative to the cell's current displayed clock.
    await selectGlideCell(page, cell, cellId);
    await page.keyboard.type('+');
    const mathBox = page.locator('[data-call-inline-mode="math"]');
    await expect(mathBox).toBeVisible({ timeout: 4000 });
    const mathInput = mathBox.locator('input, textarea').first();
    await expect(mathInput).toHaveValue('+');
    await expect(mathBox).toHaveCSS('box-shadow', /rgb\(217, 119, 6\)/);
    const ghostText = (await mathBox.locator('[data-formula-equation-left]').textContent())?.trim() ?? '';
    expect(ghostText).toMatch(/^\d{2}:\d{2}$/);
    await expect.poll(() => mathInput.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]))
      .toEqual([1, 1]);
    await page.keyboard.type('30m');
    await expect(mathInput).toHaveValue('+30m');
    const [gh, gm] = ghostText.split(':').map(Number);
    const expectedTotal = (gh * 60 + gm + 30) % (24 * 60);
    const expectedClock = `${String(Math.floor(expectedTotal / 60)).padStart(2, '0')}:${String(expectedTotal % 60).padStart(2, '0')}`;
    await expect(formulaPreview(page)).toHaveText(`→ ${expectedClock}`);
    await page.keyboard.press('Enter');
    await expect.poll(() => callsFor(page, castIds[0])).toEqual({ pickup: expectedClock });

    // Two `=` presses (`==`) enter replace/absolute mode: green ring + base ghost →.
    await selectGlideCell(page, cell, cellId);
    await page.keyboard.type('==');
    const absBox = page.locator('[data-call-inline-mode="absolute"]');
    await expect(absBox).toBeVisible({ timeout: 4000 });
    await expect(absBox).toHaveCSS('box-shadow', /rgb\(5, 150, 105\)/);
    await expect(absBox.locator('[data-formula-equation-left]')).toHaveText(/^\d{2}:\d{2}$/);
    await expect(absBox.locator('[data-formula-equation-arrow]')).toHaveText('→');
    await page.keyboard.press('Escape');
    await expect(absBox).toHaveCount(0);
  });

  test('shows cross-midnight offsets, rejects cycles/missing sources with the path, and keeps the last valid override', async ({ page }) => {
    await openDayManager(page);
    // Seed day call 00:15 and Camera pre-call @day - 30m, Production depends on Camera.
    await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      const meta = {
        ...(gov?.daybreakMeta || {}),
        departmentPrecalls: {
          Camera: '@day - 30m',
          Production: '@dept:Camera - 15m',
        },
      };
      b.batch(() => {
        b.dispatch({ type: 'UPDATE_ROW', payload: { versionId: v.id, rowId: gov.id, updates: { daybreakCallTime: '00:15' } } });
        b.dispatch({ type: 'UPDATE_ROW', payload: { versionId: v.id, rowId: gov.id, updates: { daybreakMeta: meta } } });
      });
    });

    const camera = page.getByLabel('Camera pre-call');
    await camera.scrollIntoViewIfNeeded();
    await expect(camera).toHaveValue('23:45');
    await expect(fieldOf(camera).locator('[data-call-formula-cue]')).toHaveCount(1);
    const offset = fieldOf(camera).locator('[data-call-day-offset]');
    await expect(offset).toHaveText('-1d');
    await expect(offset).toHaveAttribute('title', 'Previous day');

    // Editing Camera to reference Production closes a cycle: preview shows the
    // offending path; Enter rejects and the last valid stored override stays.
    await camera.click();
    await camera.fill('@');
    const productionOption = page.getByRole('option', { name: 'Production · Call time', exact: true });
    await expect(productionOption).toBeVisible({ timeout: 4000 });
    await productionOption.click();
    await page.keyboard.type('- 30m');
    const cycleError = formulaError(page);
    await expect(cycleError).toContainText('Call reference cycle: Camera → Production → Camera');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await readMeta(page)).departmentPrecalls?.Camera).toBe('@day - 30m');
    await expect(formulaError(page)).toContainText('Camera → Production → Camera');

    // Missing source on Production likewise rejects without replacing its override.
    const production = page.getByLabel('Production pre-call');
    await production.scrollIntoViewIfNeeded();
    await production.click();
    await production.fill('@dept:Missing - 10m');
    await expect(formulaError(page))
      .toContainText('Call reference source “Missing” was not found');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await readMeta(page)).departmentPrecalls?.Production).toBe('@dept:Camera - 15m');

    // Next-day rollover in the same surface: 23:45 + 45m resolves to 00:30 +1d.
    await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      b.dispatch({
        type: 'UPDATE_ROW',
        payload: { versionId: v.id, rowId: gov.id, updates: { daybreakCallTime: '23:45' } },
      });
    });
    await camera.click();
    await camera.fill('@Crew call + 45m');
    await expect(formulaPreview(page)).toHaveText('→ 00:30 +1d');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await readMeta(page)).departmentPrecalls?.Camera).toBe('@day + 45m');
    await expect(camera).toHaveValue('00:30');
    const nextOffset = fieldOf(camera).locator('[data-call-day-offset]');
    await expect(nextOffset).toHaveText('+1d');
    await expect(nextOffset).toHaveAttribute('title', 'Next day');
  });

  test('template department precalls reject cycles and missing sources without replacing stored values', async ({ page }) => {
    await openDayManager(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Call Times' }).click();
    const modal = page.getByRole('dialog').filter({ hasText: 'Call Times' });
    await expect(modal).toBeVisible({ timeout: 5000 });
    const storedPrecalls = () => page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      return p.crewTemplate?.departmentPrecalls || {};
    });

    await modal.getByRole('button', { name: 'Department precalls' }).click();
    const camera = modal.getByLabel('Camera template pre-call', { exact: true });
    await expect(camera).toBeVisible();
    await camera.click();
    await camera.fill('-30m');
    await page.keyboard.press('Enter');
    await expect.poll(storedPrecalls).toMatchObject({ Camera: '-30m' });

    // Self-cycle rejects and keeps the last valid template value.
    await camera.click();
    await camera.fill('@dept:Camera');
    await expect(formulaError(page))
      .toContainText('Camera → Camera');
    await page.keyboard.press('Enter');
    await expect.poll(storedPrecalls).toMatchObject({ Camera: '-30m' });

    // Missing source rejects too.
    const production = modal.getByLabel('Production template pre-call', { exact: true });
    await production.scrollIntoViewIfNeeded();
    await production.click();
    await production.fill('@dept:Missing - 10m');
    await expect(formulaError(page))
      .toContainText('Missing');
    await page.keyboard.press('Enter');
    await expect.poll(storedPrecalls).not.toHaveProperty('Production');

    // A valid cross-department reference stores, then closing the loop rejects.
    await production.click();
    await production.fill('@Camera - 15m');
    await page.keyboard.press('Enter');
    await expect.poll(storedPrecalls).toMatchObject({ Camera: '-30m', Production: '@dept:Camera - 15m' });
    await camera.click();
    await camera.fill('@Production - 30m');
    await expect(formulaError(page))
      .toContainText('Camera → Production → Camera');
    await page.keyboard.press('Enter');
    await expect.poll(storedPrecalls).toMatchObject({ Camera: '-30m', Production: '@dept:Camera - 15m' });

    // The Crew template tab's pre-call fields use the same graph validation.
    await modal.getByRole('button', { name: 'Crew template' }).click();
    const templateCamera = modal.getByLabel('Camera pre-call', { exact: true });
    await templateCamera.scrollIntoViewIfNeeded();
    await templateCamera.click();
    await templateCamera.fill('@dept:Camera');
    await expect(formulaError(page))
      .toContainText('Camera → Camera');
    await page.keyboard.press('Enter');
    await expect.poll(storedPrecalls).toMatchObject({ Camera: '-30m', Production: '@dept:Camera - 15m' });
  });

  test('offline lock keeps live call values read-only and suppresses call-time overlays', async ({ page }) => {
    await openDayManager(page, project => {
      const v = project.versions.find((x: any) => x.id === project.activeVersionId);
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      gov.daybreakCallTime = '07:00';
      gov.daybreakMeta = {
        ...(gov.daybreakMeta || {}),
        departmentPrecalls: { Camera: '@day - 30m' },
      };
    });
    // Baseline: online resolution shows the live clock.
    const camera = page.getByLabel('Camera pre-call');
    await camera.scrollIntoViewIfNeeded();
    await expect(camera).toHaveValue('06:30');

    await page.addInitScript(() => {
      try { Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }); } catch { /* ignore */ }
    });
    await page.reload();
    await page.waitForFunction(() => !!(window as any).__lemonSchedule, undefined, { timeout: 10000 });
    const offlineOk = page.getByRole('button', { name: 'OK', exact: true });
    await expect.poll(async () =>
      (await offlineOk.isVisible().catch(() => false)) || (await page.getByRole('button', { name: 'Breakdown', exact: true }).isVisible().catch(() => false)),
    { timeout: 10000 }).toBe(true);
    if (await offlineOk.isVisible().catch(() => false)) await offlineOk.click();
    await ensureProject(page);
    await expect.poll(async () => page.evaluate(() => (window as any).__lemonSchedule.diagnostics().readOnly)).toBe(true);
    await gotoDayManager(page);
    await page.locator('[data-day-tab="all"]').click();

    // Day Details General call is rendered as a read-only value, never an input.
    const details = page.locator('[data-section="details"]');
    await expect(details).toBeVisible({ timeout: 8000 });
    await expect(page.getByRole('textbox', { name: 'General call' })).toHaveCount(0);
    await expect(details).toContainText('07:00');
    // Crew pre-call resolves and renders read-only too (no field/overlay).
    await expect(page.getByRole('textbox', { name: 'Camera pre-call' })).toHaveCount(0);
    await expect(page.locator('[data-section="crew"]')).toContainText('06:30');

    // Double-clicking the call-times canvas opens no editor and writes nothing.
    const callTimes = await expand(page, 'callTimes', '[data-day-times-glide]');
    const grid = await configCallTimes(page, callTimes);
    await grid.locator('.dvn-scroller').first().scrollIntoViewIfNeeded();
    const pt = await stageCellPoint(page, 0, 0, callTimes);
    const past = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
    await page.mouse.dblclick(pt.x, pt.y);
    await page.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    await expect(page.locator('#portal textarea, #portal input')).toHaveCount(0);
    await expect(page.locator('[data-glide-overlay-layer] input, [data-glide-overlay-layer] textarea')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(past);
    const day = await page.evaluate(() => (window as any).__lemonSchedule.getDay({ chronoDay: 1 }));
    expect(day.callTime).toBe('07:00');
    expect(day.crewGroups.find((g: any) => g.dept === 'Camera')?.deptCall).toBe('06:30');
  });

  test('reference browser inserts a readable label at the caret without committing, and Escape closes it before the edit', async ({ page }) => {
    await openDayManager(page, project => {
      const v = project.versions.find((x: any) => x.id === project.activeVersionId);
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      gov.daybreakCallTime = '07:00';
      gov.daybreakMeta = { ...(gov.daybreakMeta || {}), departmentPrecalls: { Camera: '@day - 30m' } };
    });
    const camera = page.getByLabel('Camera pre-call');
    await camera.scrollIntoViewIfNeeded();
    await expect(camera).toHaveValue('06:30');
    await camera.click();
    await expect(camera).toHaveValue('@Crew call - 30m');
    await expect.poll(() => camera.evaluate((el: any) => el.selectionStart === 0 && el.selectionEnd === el.value.length)).toBe(true);

    // F1 opens the kit FormulaBrowserDialog; Insert puts the readable label at
    // the caret, keeps focus, and never commits.
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => camera.evaluate((el: any) => el.selectionStart === el.value.length && el.selectionEnd === el.value.length)).toBe(true);
    await page.keyboard.press('F1');
    const browser = page.getByRole('dialog').filter({ hasText: 'Call references' });
    await expect(browser).toBeVisible({ timeout: 4000 });
    await browser.getByRole('button', { name: /Production · Call time/ }).first().click();
    await expect(browser).toBeHidden({ timeout: 4000 });
    await expect(camera).toBeFocused();
    await expect(camera).toHaveValue('@Crew call - 30m@Production ');
    const stored = () => page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      return gov?.daybreakMeta?.departmentPrecalls?.Camera ?? null;
    });
    expect(await stored()).toBe('@day - 30m');

    // Escape cancels the edit and restores the rest display.
    await page.keyboard.press('Escape');
    await expect(camera).toHaveValue('06:30');
    expect(await stored()).toBe('@day - 30m');

    // Book button opens the browser without blurring; first Escape closes the
    // dialog only, second Escape cancels the field edit.
    await camera.click();
    await expect(camera).toHaveValue('@Crew call - 30m');
    await expect.poll(() => camera.evaluate((el: any) => el.selectionStart === 0 && el.selectionEnd === el.value.length)).toBe(true);
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => camera.evaluate((el: any) => el.selectionStart === el.value.length && el.selectionEnd === el.value.length)).toBe(true);
    await fieldOf(camera).locator('[data-formula-book]').click();
    await expect(browser).toBeVisible({ timeout: 4000 });
    await page.keyboard.press('Escape');
    await expect(browser).toBeHidden({ timeout: 4000 });
    await expect(camera).toBeFocused();
    await expect(camera).toHaveValue('@Crew call - 30m');
    await page.keyboard.press('Escape');
    await expect(camera).toHaveValue('06:30');
    expect(await stored()).toBe('@day - 30m');
  });

  test('copy-from-day and moved-day keep canonical live references resolving against their own day', async ({ page }) => {
    await openDayManager(page, project => {
      const v = project.versions.find((x: any) => x.id === project.activeVersionId);
      const pinned = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      pinned.daybreakCallTime = '07:00';
      pinned.daybreakMeta = {
        ...(pinned.daybreakMeta || {}),
        departmentPrecalls: { Camera: '@day - 30m', Production: '@dept:Camera - 15m' },
      };
      const nonPinned = v.rows
        .filter((r: any) => r.type === 'DAYBREAK' && !r.pinned)
        .sort((a: any, c: any) => a.order - c.order);
      nonPinned[0].daybreakCallTime = '08:30';
      nonPinned[1].daybreakCallTime = '09:00';
      project.reportDesigns = [{
        id: 'cs-479', name: 'Call Sheet', createdAt: Date.now(), page: 'portrait',
        blocks: [{
          id: 'days', type: 'repeat', collection: 'days', children: [
            { id: 'ct', type: 'callTimes', collection: 'elementCallsOfDay' },
            { id: 'crew', type: 'crewTable', collection: 'crewOfDay' },
            { id: 'pre', type: 'precalls', collection: 'departmentCallsOfDay', precallsLayout: 'vertical' },
            { id: 'zone', type: 'callSheetEdit', children: [] },
          ],
        }],
        header: [], footer: [],
      }];
      project.activeReportId = 'cs-479';
    });
    const dayCount = await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      return (b.getRows().sections || []).filter((s: any) => !s.isPinned).length;
    });
    test.skip(dayCount < 3, 'needs 3+ production days');
    const leadCast = (await day1CastIds(page))[0];
    expect(leadCast).toBeTruthy();
    await setPinnedMeta(page, { elementCalls: { cast: { [leadCast]: { pickup: '@dept:Camera - 20m' } } } });

    const day1 = await page.evaluate(() => (window as any).__lemonSchedule.getDay({ chronoDay: 1 }));
    expect(day1.crewGroups.find((g: any) => g.dept === 'Camera')?.deptCall).toBe('06:30');
    expect(day1.crewGroups.find((g: any) => g.dept === 'Production')?.deptCall).toBe('06:15');

    // Select DAY 2, then copy Crew + Call Times from DAY 1.
    await page.getByRole('main').getByRole('button', { name: /Select day/ }).first().click();
    await page.getByPlaceholder('Search days…').first().fill('day 2');
    await page.getByRole('option').filter({ hasText: /^DAY 2/ }).first().click();
    await page.getByRole('main').getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Copy from day' }).click();
    const copyModal = page.getByRole('dialog').last();
    await expect(copyModal).toBeVisible({ timeout: 5000 });
    for (const title of ['Call Times', 'Crew']) {
      const row = copyModal.locator('label').filter({ hasText: new RegExp('^' + title) }).first();
      const box = row.locator('input[type="checkbox"]');
      if (!(await box.isChecked())) await row.click();
      await expect(box).toBeChecked();
    }
    await copyModal.getByRole('button', { name: 'Copy to this day' }).click();
    await expect(copyModal).toHaveCount(0);

    const day2AfterCopy = await page.evaluate(() => (window as any).__lemonSchedule.getDay({ chronoDay: 2 }));
    expect(day2AfterCopy.callTime).toBe('08:30');
    expect(day2AfterCopy.meta.departmentPrecalls).toMatchObject({
      Camera: '@day - 30m', Production: '@dept:Camera - 15m',
    });
    expect(day2AfterCopy.meta.elementCalls?.cast?.[leadCast]?.pickup).toBe('@dept:Camera - 20m');
    expect(day2AfterCopy.crewGroups.find((g: any) => g.dept === 'Camera')?.deptCall).toBe('08:00');
    expect(day2AfterCopy.crewGroups.find((g: any) => g.dept === 'Production')?.deptCall).toBe('07:45');

    // Call Sheet preview/print renders the same resolved live values on DAY 2.
    await openCallSheetEdit(page);
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    const preview = page.locator('[data-call-sheet-edit]');
    await expect(preview.locator('.report-page').first()).toBeAttached({ timeout: 8000 });
    await expect(preview).toContainText('08:00');
    await expect(preview).toContainText('07:45');

    // Move/swap DAY 2 with DAY 3 on the Calendar: the copied expressions travel
    // with their day's call time + meta and still resolve from the new day.
    const day2Index = day2AfterCopy.sectionIndex as number;
    const day3 = await page.evaluate(() => (window as any).__lemonSchedule.getDay({ chronoDay: 3 }));
    const day3Index = day3.sectionIndex as number;
    await page.getByRole('button', { name: 'Calendar' }).click();
    await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });
    const headers = await page.evaluate(() => Array.from(document.querySelectorAll('[data-cal-grid] [data-date-key]')).map(el => {
      const header = el.querySelector('[data-day-header]') as HTMLElement | null;
      if (!header) return null;
      const hr = header.getBoundingClientRect();
      const cr = el.getBoundingClientRect();
      return {
        sectionIndex: Number(header.getAttribute('data-section-index')),
        hx: hr.x + hr.width / 2,
        hy: hr.y + hr.height / 2,
        cx: cr.x + cr.width / 2,
        cy: cr.y + cr.height / 2,
      };
    }).filter((x): x is NonNullable<typeof x> => !!x && Number.isFinite(x.sectionIndex)));
    const src = headers.find(h => h.sectionIndex === day2Index);
    const tgt = headers.find(h => h.sectionIndex === day3Index);
    expect(src).toBeTruthy();
    expect(tgt).toBeTruthy();
    await page.mouse.move(src!.hx, src!.hy);
    await page.mouse.down();
    await page.mouse.move(src!.hx + 4, src!.hy + 2);
    await page.mouse.move(tgt!.cx, tgt!.cy, { steps: 20 });
    await expect.poll(async () => page.evaluate(() =>
      Array.from(document.querySelectorAll('div')).some(e => /^DAY \d+/.test(e.textContent || '') && e.children.length === 0),
    )).toBe(true);
    await page.mouse.up();
    await expect.poll(async () => page.evaluate((index) => {
      const d = (window as any).__lemonSchedule.getDay({ sectionIndex: index });
      return {
        tokens: d?.meta?.departmentPrecalls || null,
        camera: d?.crewGroups?.find((g: any) => g.dept === 'Camera')?.deptCall || null,
        production: d?.crewGroups?.find((g: any) => g.dept === 'Production')?.deptCall || null,
      };
    }, day3Index), { timeout: 6000 }).toEqual({
      tokens: { Camera: '@day - 30m', Production: '@dept:Camera - 15m' },
      camera: '08:00',
      production: '07:45',
    });
  });
});

async function configCallTimes(page: Page, section: ReturnType<Page['locator']>) {
  await section.scrollIntoViewIfNeeded();
  const probe = section.locator('[data-day-times-glide]');
  if ((await probe.count()) === 0) {
    // expanded in All tab already; if a category list is collapsed, open it
    const header = section.getByRole('button').first();
    if (await header.count()) await header.click();
  }
  return waitForGrid(page, section);
}
