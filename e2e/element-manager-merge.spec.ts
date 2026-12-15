import { test, expect, type Page } from '@playwright/test';
import {
  openSeededProject, bridgeProject, seedLeadCast, seedTitle, seedProjectScript,
  loadSeedProject, openGlideCellEditor, glideCellId, waitForPersistedProject,
  waitForGlideCellSelected, APP_URL,
} from './helpers';

type Project = any;

const getProject = bridgeProject;

/** Default Element Manager Glide widths, including the fixed actions lane:
 *  actions (48) · Board ID (68) · Lock (44) · Name (190) · Scenes (66) ·
 *  Work Days (80) · Total Days (84) · Start (104) · Finish (104). */
const ELEMENT_GLIDE_WIDTHS = [48, 68, 44, 190, 66, 80, 84, 104, 104];
const BOOKING_DETAILS_WIDTHS = [48, 68, 44, 190, 150, 120, 170, 160, 120, 170, 200, 70, 56, 200];

async function seedControlledData(page: Page) {
  await page.evaluate(() => {
    const b = (window as any).__lemonSchedule;
    const p = b.getProject();
    const vehicles = [
      { id: 'FISHING BOAT', name: 'FISHING BOAT' },
      { id: 'fishing boat', name: 'fishing boat' },
      { id: 'boat', name: 'boat' },
      { id: 'ship', name: 'ship' },
      { id: 'car', name: 'car' },
      { id: 'CAR', name: 'CAR' },
    ];
    const props = [
      { id: 'gun', name: 'gun' },
      { id: 'rope', name: 'rope' },
    ];
    const next = {
      ...p,
      breakdownElements: { ...(p.breakdownElements || {}), vehicles, props },
      scenes: p.scenes.map((s: any, i: number) => {
        let v = '';
        if (i < 3) v = 'fishing boat';
        else if (i < 8) v = 'boat';
        else if (i === 8) v = 'ship';
        else if (i === 9) v = 'car';
        else if (i === 10) v = 'CAR';
        return { ...s, vehicles: v, props: i < 15 ? 'gun' : '' };
      }),
    };
    b.dispatch({ type: 'LOAD', payload: next });
  });
}

async function seedGlideVehicles(page: Page) {
  await page.evaluate(() => {
    const b = (window as any).__lemonSchedule;
    const p = b.getProject();
    const vehicles = [
      { id: 'BOAT', name: 'BOAT', boardId: '3' },
      { id: 'CAR', name: 'CAR', boardId: '2' },
      { id: 'SHIP', name: 'SHIP', boardId: '1' },
    ];
    b.dispatch({
      type: 'LOAD',
      payload: {
        ...p,
        breakdownElements: { ...(p.breakdownElements || {}), vehicles },
        lockedElementIds: {},
        scenes: p.scenes.map((sc: any, i: number) => ({
          ...sc,
          vehicles: i < 2 ? 'BOAT' : i < 4 ? 'CAR' : i < 5 ? 'SHIP' : '',
        })),
      },
    });
  });
}

async function seedSmallCast(page: Page) {
  await page.evaluate(() => {
    const b = (window as any).__lemonSchedule;
    const p = b.getProject();
    b.dispatch({
      type: 'LOAD',
      payload: {
        ...p,
        castMembers: [
          { id: '1', name: 'ALICE' },
          { id: '2', name: 'BOB' },
        ],
        lockedElementIds: {},
        scenes: p.scenes.map((sc: any) => ({ ...sc, cast: '' })),
      },
    });
  });
}

async function openElementManagerCategory(page: Page, category: 'Vehicles' | 'Props') {
  await openSeededProject(page);
  await seedControlledData(page);
  const key = category.toLowerCase();
  await openElementManagerForGlide(page, new RegExp(category), key);
}

async function openElementManagerForGlide(page: Page, category: RegExp, key?: string) {
  await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
  await page.getByRole('button', { name: 'Element Manager' }).click();
  await page.locator('aside').getByRole('button', { name: category }).click();
  const grid = page.locator(key ? `[data-presence-grid="element-manager:${key}"]` : '[data-presence-grid^="element-manager:"]');
  await expect(grid).toBeVisible({ timeout: 8000 });
}

async function glideGeo(
  page: Page,
  category: string,
  widths: number[] = ELEMENT_GLIDE_WIDTHS,
) {
  const grid = page.locator(`[data-presence-grid="element-manager:${category}"]`);
  await expect(grid).toBeVisible({ timeout: 8000 });
  const sr = await grid.locator('.dvn-scroller').boundingBox();
  if (!sr) throw new Error('Glide grid has no bounds');
  const fs = await page.evaluate(() => {
    const v = parseFloat(localStorage.getItem('lemon_schedule_ss_font_size') || '');
    return Number.isFinite(v) ? v : 11;
  });
  const headerH = Math.round((36 * fs) / 11);
  const rowH = Math.round((34 * fs) / 11);
  const scaled = widths.map(w => Math.round((w * fs) / 11));
  return {
    grid,
    sr,
    headerH,
    rowH,
    widths: scaled,
    colX: (i: number) => sr.x + scaled.slice(0, i).reduce((a, b) => a + b, 0) + scaled[i] / 2,
    colRight: (i: number) => sr.x + scaled.slice(0, i + 1).reduce((a, b) => a + b, 0),
    rowY: (r: number) => sr.y + headerH + r * rowH + rowH / 2,
  };
}

async function editGlideCell(
  page: Page,
  category: string,
  row: number,
  colIndex: number,
  text: string,
  widths: number[] = ELEMENT_GLIDE_WIDTHS,
) {
  const g = await glideGeo(page, category, widths);
  const x = g.colX(colIndex);
  const y = g.rowY(row);
  const editor = await openGlideCellEditor(page, { x, y }, glideCellId(colIndex, row));
  await editor.fill(text);
  await editor.press('Enter');
}

async function glideColumnTexts(page: Page, colIndex: number): Promise<string[]> {
  return page.locator(`[id^="glide-cell-${colIndex}-"]`).evaluateAll((els, col) => {
    const re = new RegExp(`^glide-cell-${col}-\\d+$`);
    return els
      .filter((e: Element) => re.test(e.id))
      .map((e: Element) => ({ id: e.id, text: (e.textContent || '').trim() }))
      .sort((a, b) => Number(a.id.split('-').pop()) - Number(b.id.split('-').pop()))
      .map(x => x.text);
  }, colIndex);
}

async function rowNames(page: Page): Promise<string[]> {
  return glideColumnTexts(page, 3);
}

async function rowIndexByName(page: Page, name: string): Promise<number> {
  await expect.poll(async () => (await rowNames(page)).includes(name), { timeout: 5000 }).toBe(true);
  return (await rowNames(page)).indexOf(name);
}

async function renameElementName(page: Page, category: string, from: string, to: string) {
  const row = await rowIndexByName(page, from);
  await editGlideCell(page, category, row, 3, to);
}

async function glideColumnHeaders(page: Page): Promise<string[]> {
  return page.locator('th[role="columnheader"]').evaluateAll(els => els.map(e => (e.textContent || '').trim()));
}

async function selectedNameCells(page: Page): Promise<string[]> {
  return page.locator('[id^="glide-cell-3-"][aria-selected="true"]').evaluateAll(els => els.map(e => (e.textContent || '').trim()));
}

async function clickMoreMenuItem(page: Page, label: string) {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: label, exact: true }).click();
}

async function runAutoId(page: Page) {
  await clickMoreMenuItem(page, 'Auto-ID');
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
}

async function openManageColumns(page: Page) {
  await page.getByRole('button', { name: /^View/ }).first().click();
  await page.getByRole('menuitem', { name: /Manage columns/ }).click();
  const dlg = page.getByRole('dialog').filter({ has: page.locator('[data-glide-column-manager]') });
  await expect(dlg).toBeVisible();
  return dlg;
}

async function applyColumnView(page: Page, name: string) {
  await page.getByRole('button', { name: /^View/ }).first().click();
  const trigger = page.getByRole('menuitem', { name: 'Column views' });
  await expect(trigger).toBeVisible();
  await trigger.hover();
  const item = page.getByRole('menuitem', { name, exact: true });
  await expect(item).toBeVisible({ timeout: 3000 });
  await item.evaluate(el => (el as HTMLElement).click());
}

function sceneCounts(project: Project): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const s of project.scenes) {
    if (!s.vehicles) continue;
    for (const item of s.vehicles.split(',').map((x: string) => x.trim().toLowerCase()).filter(Boolean)) {
      counts[item] = (counts[item] || 0) + 1;
    }
  }
  return counts;
}

function vehicleNames(project: Project): string[] {
  return (project.breakdownElements?.vehicles || []).map((e: any) => e.name);
}

function parseTsv(text: string): string[][] {
  return text.split(/\r?\n/).filter(Boolean).map(line => line.split('\t'));
}

async function readClipboard(page: Page): Promise<string> {
  return page.evaluate(async () => {
    try { return await navigator.clipboard.readText(); } catch { return ''; }
  });
}

async function copyTableScope(page: Page, scope: 'view' | 'all'): Promise<string[][]> {
  await page.locator('[data-copy-table-trigger]').click();
  const item = page.getByRole('menuitem', {
    name: scope === 'view' ? /Copy table \(current view\)/ : /Copy all data columns/,
  });
  await expect(item).toBeVisible();
  await item.click();
  await expect.poll(async () => (await readClipboard(page)).length, { timeout: 5000 }).toBeGreaterThan(0);
  return parseTsv(await readClipboard(page));
}

async function canvasPixel(page: Page, x: number, y: number): Promise<number[] | null> {
  return page.evaluate(({ x, y }) => {
    const c = Array.from(document.querySelectorAll('canvas')).find(cv => cv.width > 500 && cv.height > 100);
    if (!c) return null;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    return Array.from(ctx.getImageData(x, y, 1, 1).data);
  }, { x, y });
}

async function canvasColorAtRow(page: Page, category: string, rowIndex: number): Promise<string> {
  const g = await glideGeo(page, category);
  const scrollTop = await page.locator('.dvn-scroller').evaluate(el => el.scrollTop);
  const y = Math.round(g.headerH + rowIndex * g.rowH - scrollTop + g.rowH / 2);
  const px = await canvasPixel(page, 100, y);
  return px ? px.slice(0, 3).join(',') : '';
}

test.describe('Element Manager commit-on-blur', () => {
  test.describe.configure({ mode: 'serial' });

  test('there is no Save/Revert button anymore and the toolbar is Sort · Copy · View · More', async ({ page }) => {
    await openElementManagerCategory(page, 'Vehicles');
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Saved', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Revert', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sort', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^View columns/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'More', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Details', exact: true })).toHaveCount(0);
  });

  test('renaming an element to an existing name commits and asks to merge', async ({ page }) => {
    await openElementManagerCategory(page, 'Vehicles');

    // FISHING BOAT (element, 0 scenes) -> fishing boat (element, 3 scenes).
    // Enter commits the Glide edit and the collision asks to merge.
    await renameElementName(page, 'vehicles', 'FISHING BOAT', 'fishing boat');

    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('dialog')).toContainText('Merge Elements');
    await expect(page.getByRole('dialog')).toContainText('fishing boat');

    await page.getByRole('button', { name: 'Merge', exact: true }).click();

    const project = await getProject(page);
    const ids = vehicleNames(project);
    expect(ids.some(i => i.toLowerCase() === 'fishing boat')).toBe(true);
    expect(ids.filter(i => i.toLowerCase() === 'fishing boat').length).toBe(1);
    const counts = sceneCounts(project);
    expect(counts['fishing boat']).toBe(3);
    expect(Object.keys(counts).some(k => k === 'fishing boat')).toBe(true);
  });

  test('a plain unique rename commits on Enter without the merge dialog', async ({ page }) => {
    await openElementManagerCategory(page, 'Props');

    await renameElementName(page, 'props', 'gun', 'cannon');

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(async () => (await rowNames(page)).includes('cannon'), { timeout: 5000 }).toBe(true);
    expect(await rowNames(page)).not.toContain('gun');

    const project = await getProject(page);
    const names = (project.breakdownElements?.props || []).map((e: any) => e.name);
    expect(names).toContain('cannon');
    expect(names).not.toContain('gun');
    const counts: Record<string, number> = {};
    for (const s of project.scenes) {
      if (!s.props) continue;
      for (const item of s.props.split(',').map((x: string) => x.trim().toLowerCase()).filter(Boolean)) {
        counts[item] = (counts[item] || 0) + 1;
      }
    }
    expect(counts['cannon']).toBe(15);
    expect(counts['gun']).toBeUndefined();
  });

  test('tabbing out of the name field commits it too', async ({ page }) => {
    await openElementManagerCategory(page, 'Vehicles');

    const row = await rowIndexByName(page, 'ship');
    const g = await glideGeo(page, 'vehicles');
    const editor = await openGlideCellEditor(page, { x: g.colX(3), y: g.rowY(row) }, glideCellId(3, row));
    await editor.fill('schooner');
    await editor.press('Tab');

    await expect.poll(async () => vehicleNames(await getProject(page)), { timeout: 5000 }).toContain('schooner');
    const project = await getProject(page);
    expect(vehicleNames(project)).not.toContain('ship');
    expect((project.scenes || []).some((s: any) => (s.vehicles || '').includes('schooner'))).toBe(true);
  });

  test('cancelling the merge restores the committed name', async ({ page }) => {
    await openElementManagerCategory(page, 'Vehicles');

    await renameElementName(page, 'vehicles', 'FISHING BOAT', 'fishing boat');
    await expect(page.getByRole('dialog')).toContainText('Merge Elements');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    const project = await getProject(page);
    expect(vehicleNames(project)).toContain('FISHING BOAT');
    await expect.poll(async () => (await rowNames(page)).includes('FISHING BOAT'), { timeout: 5000 }).toBe(true);
  });

  test('switching sub-tabs no longer prompts — the rename already committed', async ({ page }) => {
    await openElementManagerCategory(page, 'Vehicles');

    await renameElementName(page, 'vehicles', 'FISHING BOAT', 'ski boat');

    await expect.poll(async () => vehicleNames(await getProject(page)), { timeout: 5000 }).toContain('ski boat');

    await page.getByRole('button', { name: 'Sheet', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('Sheet Order')).toBeVisible({ timeout: 5000 });

    await page.getByRole('button', { name: 'Element Manager' }).click();
    await expect(page.locator('[data-presence-grid="element-manager:vehicles"]')).toBeVisible({ timeout: 8000 });
    await expect.poll(async () => (await rowNames(page)).includes('ski boat'), { timeout: 5000 }).toBe(true);
  });

  test('Cmd+Z / Cmd+Shift+Z undo and redo the committed rename (one step)', async ({ page }) => {
    await openElementManagerCategory(page, 'Vehicles');

    await renameElementName(page, 'vehicles', 'FISHING BOAT', 'ski boat');
    await expect.poll(async () => vehicleNames(await getProject(page))).toContain('ski boat');

    const undoBtn = page.getByRole('button', { name: 'Undo (Cmd+Z)' });
    const redoBtn = page.getByRole('button', { name: 'Redo (Cmd+Shift+Z)' });
    await expect(undoBtn).toBeEnabled();

    await page.keyboard.press('Meta+z');
    await expect.poll(async () => (await rowNames(page)).includes('FISHING BOAT'), { timeout: 5000 }).toBe(true);
    expect(vehicleNames(await getProject(page))).not.toContain('ski boat');

    // Real keyboards report key:'Z' (uppercase) with Shift — press the real
    // payload so the handler's normalization is what is under test (roadmap 238).
    await page.keyboard.press('Meta+Shift+Z');
    await expect.poll(async () => (await rowNames(page)).includes('ski boat'), { timeout: 5000 }).toBe(true);
    await expect(redoBtn).toBeDisabled();
    await expect(undoBtn).toBeEnabled();
  });

  test('adding and deleting rows commit immediately and undo as one step each', async ({ page }) => {
    await openElementManagerCategory(page, 'Props');
    const grid = page.locator('[data-presence-grid="element-manager:props"]');
    const undoBtn = page.getByRole('button', { name: 'Undo (Cmd+Z)' });
    const beforeCount = Number(await grid.getAttribute('data-glide-visible-rows'));

    // Trailing add row creates a local blank row; naming it commits it.
    const g = await glideGeo(page, 'props');
    await page.mouse.click(g.colX(1), g.rowY(beforeCount));
    await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows'))).toBe(beforeCount + 1);
    const addEditor = page.locator('#portal textarea, #portal input').first();
    await expect(addEditor).toBeAttached({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await expect(page.locator('#portal textarea, #portal input')).toHaveCount(0);

    await editGlideCell(page, 'props', beforeCount, 3, 'torch');
    await expect.poll(async () => (await rowNames(page)).includes('torch'), { timeout: 5000 }).toBe(true);
    expect((await getProject(page)).breakdownElements?.props?.some((e: any) => e.name === 'torch')).toBe(true);

    await undoBtn.click();
    await expect.poll(async () => (await rowNames(page)).includes('torch'), { timeout: 5000 }).toBe(false);
    expect((await getProject(page)).breakdownElements?.props?.some((e: any) => e.name === 'torch')).toBe(false);

    // Delete the 'gun' row: removal commits at once; undo brings it back.
    const gunRow = await rowIndexByName(page, 'gun');
    const gDel = await glideGeo(page, 'props');
    await page.mouse.click(gDel.colX(0), gDel.rowY(gunRow));
    await expect.poll(async () => (await rowNames(page)).includes('gun'), { timeout: 5000 }).toBe(false);
    expect((await getProject(page)).breakdownElements?.props?.some((e: any) => e.name === 'gun')).toBe(false);

    await undoBtn.click();
    await expect.poll(async () => (await rowNames(page)).includes('gun'), { timeout: 5000 }).toBe(true);
    expect((await getProject(page)).breakdownElements?.props?.some((e: any) => e.name === 'gun')).toBe(true);
    await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows'))).toBe(beforeCount);
  });

  test('sorting is a view-only op — no undo entry, order kept', async ({ page }) => {
    await openElementManagerCategory(page, 'Vehicles');
    // Give the controlled vehicles explicit Board IDs whose numeric order is
    // the reverse of their names, through LOAD so history stays empty.
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const boardIds: Record<string, string> = { ship: '1', 'FISHING BOAT': '2', 'fishing boat': '3', CAR: '4', car: '5', boat: '6' };
      const vehicles = (p.breakdownElements?.vehicles || []).map((e: any) => ({ ...e, boardId: boardIds[e.name] || e.boardId }));
      b.dispatch({ type: 'LOAD', payload: { ...p, breakdownElements: { ...p.breakdownElements, vehicles } } });
    });

    await expect.poll(async () => (await rowNames(page)).length).toBe(6);
    const namesByName = await rowNames(page);
    // Roadmap 404: non-cast categories default to By Name and actually apply it
    // (the controlled Vehicles fixture is stored FISHING BOAT first, boat is alphabetically first).
    expect(namesByName[0]).toBe('boat');
    const undoBtn = page.getByRole('button', { name: 'Undo (Cmd+Z)' });
    await expect(undoBtn).toBeDisabled();

    await page.getByRole('button', { name: 'Sort', exact: true }).click();
    await page.getByRole('menuitem', { name: 'By Board ID' }).click();
    await expect.poll(async () => (await rowNames(page))[0], { timeout: 5000 }).toBe('ship');
    const namesById = await rowNames(page);
    expect(namesById).not.toEqual(namesByName);

    await page.getByRole('button', { name: 'Sort', exact: true }).click();
    await page.getByRole('menuitem', { name: 'By Name' }).click();
    await expect.poll(async () => (await rowNames(page))[0], { timeout: 5000 }).toBe('boat');
    expect(await rowNames(page)).toEqual(namesByName);

    // the seed LOAD cleared history and sorting dispatches nothing → no undo
    await expect(undoBtn).toBeDisabled();
  });

  test('Board IDs: Auto-ID numbers the category; renumbering never touches scenes', async ({ page }) => {
    await openElementManagerCategory(page, 'Props');
    const before = await getProject(page);
    const scenesBefore = before.scenes.map((s: any) => ({ id: s.id, props: s.props || '' }));

    await runAutoId(page);

    await expect.poll(async () => {
      const props = (await getProject(page)).breakdownElements?.props || [];
      return props.every((e: any) => /^\d+$/.test(e.boardId || ''));
    }).toBe(true);

    const numbered = (await getProject(page)).breakdownElements.props;
    expect(new Set(numbered.map((e: any) => e.boardId)).size).toBe(numbered.length);

    // Renumber one element to a fresh number: the registry changes, scenes don't.
    const gun = numbered.find((e: any) => e.name === 'gun');
    const nextFree = String(Math.max(...numbered.map((e: any) => parseInt(e.boardId, 10))) + 1);
    const row = await rowIndexByName(page, 'gun');
    await editGlideCell(page, 'props', row, 1, nextFree);

    await expect.poll(async () => {
      const props = (await getProject(page)).breakdownElements?.props || [];
      return props.find((e: any) => e.id === gun.id)?.boardId;
    }).toBe(nextFree);

    const after = await getProject(page);
    expect(after.scenes.map((s: any) => ({ id: s.id, props: s.props || '' }))).toEqual(scenesBefore);
  });

  test('Board IDs: a duplicate number is rejected and the cell reverts', async ({ page }) => {
    await openElementManagerCategory(page, 'Props');
    await runAutoId(page);

    let props: any[] = [];
    await expect.poll(async () => {
      props = (await getProject(page)).breakdownElements?.props || [];
      return props.every((e: any) => /^\d+$/.test(e.boardId || ''));
    }).toBe(true);

    const [first, second] = props.filter((e: any) => /^[A-Za-z0-9 ]+$/.test(e.id));
    const row = await rowIndexByName(page, second.name);
    await editGlideCell(page, 'props', row, 1, first.boardId);

    // The edit never lands: the stored number and the cell both keep the old value.
    await expect.poll(async () => {
      const list = (await getProject(page)).breakdownElements?.props || [];
      return list.find((e: any) => e.id === second.id)?.boardId;
    }).toBe(second.boardId);
    await expect.poll(async () => (await glideColumnTexts(page, 1))[row], { timeout: 5000 }).toBe(second.boardId);
  });

  test('cast Details: performer columns are hidden by default, reachable via Column views and edits commit (roadmap 157)', async ({ page }) => {
    await openSeededProject(page);
    await openElementManagerForGlide(page, /Cast/, 'cast');

    const headers0 = await glideColumnHeaders(page);
    expect(headers0).not.toContain('Artiste');
    await expect.poll(async () => (await glideColumnTexts(page, 3))[0]).toBeTruthy();
    const castId = (await glideColumnTexts(page, 1))[0];
    expect(castId).toBeTruthy();

    await applyColumnView(page, 'Booking details');
    await expect.poll(async () => (await glideColumnHeaders(page)).includes('Artiste'), { timeout: 5000 }).toBe(true);
    await editGlideCell(page, 'cast', 0, 4, 'James Stewart', BOOKING_DETAILS_WIDTHS);
    await expect.poll(async () => {
      const member = (await getProject(page)).castMembers.find((c: any) => String(c.id) === castId);
      return member?.performer;
    }, { timeout: 5000 }).toBe('James Stewart');

    // Named views Day counts and Summary apply through the same View → Column views menu.
    await applyColumnView(page, 'Day counts');
    await expect.poll(async () => {
      const h = await glideColumnHeaders(page);
      return h.includes('Total Days') && h.includes('Work Days') && !h.includes('Artiste') && !h.includes('Start');
    }, { timeout: 5000 }).toBe(true);

    await applyColumnView(page, 'Summary');
    await expect.poll(async () => await glideColumnHeaders(page), { timeout: 5000 })
      .toEqual(['', 'Board ID', 'Lock', 'Name', 'Scenes', 'Work Days', 'Total Days', 'Start', 'Finish']);
  });
});

/** Roadmap 306 — the Element View panel (manager-launched). */
test.describe('Element View', () => {
  test('picker navigation + property edits persist', async ({ page }) => {
    await openSeededProject(page);
    await openElementManagerForGlide(page, /Cast/, 'cast');

    await expect.poll(async () => (await rowNames(page))[0]).toBeTruthy();
    const castName = (await rowNames(page))[0];
    const castId = (await glideColumnTexts(page, 1))[0];

    // The info lane beside Name reveals on the active row; select then click it.
    const g = await glideGeo(page, 'cast');
    await page.mouse.click(g.colX(3), g.rowY(0));
    await waitForGlideCellSelected(page, glideCellId(3, 0));
    await page.mouse.click(g.colRight(3) - 10, g.rowY(0));
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible({ timeout: 5000 });
    await expect(modal.getByRole('tab', { name: 'Properties' })).toHaveAttribute('aria-selected', 'true');
    await expect(modal.locator('input[data-element-view-field="name"]')).toHaveValue(castName);

    // Property edits go through the same UPDATE_CAST_MEMBER path as the grid.
    const performer = modal.locator('input[data-element-view-field="performer"]');
    await performer.fill('Panel Artiste');
    await performer.press('Enter');
    await expect.poll(async () => {
      const member = (await getProject(page)).castMembers.find((c: any) => String(c.id) === castId);
      return member?.performer;
    }).toBe('Panel Artiste');

    // Prev/next move the panel to another element and back.
    await modal.getByRole('button', { name: 'Next element' }).click();
    await expect(modal.locator('input[data-element-view-field="name"]')).not.toHaveValue(castName);
    await modal.getByRole('button', { name: 'Previous element' }).click();
    await expect(modal.locator('input[data-element-view-field="name"]')).toHaveValue(castName);
  });
});

test('manager search: exact clicked hit jumps, keeps its selection highlight and flashes other matches', async ({ page }) => {
  await openSeededProject(page);
  const lead = await seedLeadCast(page);
  const other = await page.evaluate(({ id, name }) => {
    const b = (window as any).__lemonSchedule;
    b.dispatch({
      type: 'UPDATE_CAST_MEMBER',
      payload: { id, name, performer: 'ZZZ AUDIT' },
    });
    const p = b.getProject();
    const otherMember = (p.castMembers || []).find((m: any) => String(m.id) !== String(id) && m.name);
    if (otherMember) {
      b.dispatch({
        type: 'UPDATE_CAST_MEMBER',
        payload: { id: String(otherMember.id), name: otherMember.name, performer: 'ZZZ AUDIT' },
      });
      return { id: String(otherMember.id), name: otherMember.name };
    }
    return null;
  }, { id: lead.id, name: lead.name });

  await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
  await page.getByRole('button', { name: 'Element Manager' }).click();
  const search = page.locator('[data-search-input]');
  await search.click();
  await search.fill('ZZZ AUDIT');

  const hit = page.locator(`[data-search-item="cast::${lead.id}"]`);
  await expect(hit).toContainText('Artiste: ZZZ AUDIT');

  // Field titles are not searchable: the old "Board ID: n" subtitle made
  // "board id" list every element (roadmap 305).
  await search.fill('board id');
  await expect(page.locator('[data-search-empty]')).toBeVisible();
  await expect(page.locator('[data-search-item]')).toHaveCount(0);
  await search.fill(lead.name.toUpperCase());
  const named = page.locator(`[data-search-item="cast::${lead.id}"]`);
  await expect(named).toContainText(`${lead.id}. ${lead.name.toUpperCase()}`);
  await expect(named).toContainText('ZZZ AUDIT');

  // Query both matching performers again, then click the exact lead result.
  await search.fill('ZZZ AUDIT');
  await hit.click();

  // It opens Cast and selects the EXACT clicked record (Glide selection by key).
  await expect(page.locator('[data-presence-grid="element-manager:cast"]')).toBeVisible({ timeout: 8000 });
  await expect.poll(async () => (await selectedNameCells(page)).join('|'), { timeout: 5000 }).toContain(lead.name);
  const selectedId = await page.locator('[id^="glide-cell-3-"][aria-selected="true"]').first().getAttribute('id');
  const targetRow = Number(selectedId!.split('-').pop());

  // All matches flash red first; the clicked row then settles on the persistent
  // accent selection tint (other matches return to their normal row stripes).
  await expect.poll(async () => canvasColorAtRow(page, 'cast', targetRow), { timeout: 3000 }).toBe('254,226,226');
  let otherRow = -1;
  if (other) {
    const names = await glideColumnTexts(page, 3);
    otherRow = names.indexOf(other.name);
    if (otherRow >= 0) {
      await expect.poll(async () => canvasColorAtRow(page, 'cast', otherRow), { timeout: 3000 }).toBe('254,226,226');
    }
  }
  await expect.poll(async () => canvasColorAtRow(page, 'cast', targetRow), { timeout: 4000 }).toBe('232,240,254');
  if (otherRow >= 0) {
    const stripe = otherRow % 2 === 0 ? '255,255,255' : '250,250,250';
    await expect.poll(async () => canvasColorAtRow(page, 'cast', otherRow), { timeout: 4000 }).toBe(stripe);
  }
});

// ---------------------------------------------------------------------------
// Roadmap 330/434 — Element Manager Glide view (the only manager view)
// ---------------------------------------------------------------------------

test.describe('Element Manager Glide view (roadmap 330/434)', () => {
  test('is Glide-only: no Classic/Glide switch, no top Add/Details, default columns and no row-number gutter', async ({ page }) => {
    await openSeededProject(page);
    await seedGlideVehicles(page);
    await openElementManagerForGlide(page, /Vehicles/, 'vehicles');

    await expect(page.getByRole('button', { name: 'Classic', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Glide', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Details', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sort', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^View columns/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'More', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Auto-ID', exact: true })).toHaveCount(0);

    // Links and Auto-ID live inside More.
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Links', exact: true })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Auto-ID', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');

    // No remembered Classic/Glide view pref exists anymore.
    const viewPrefs = await page.evaluate(() =>
      Object.keys(localStorage).filter(k => k.startsWith('lemon_schedule_element_manager_view_v1:')),
    );
    expect(viewPrefs).toEqual([]);

    // Default Glide column order (actions lane + Board ID, Lock, Name, Scenes,
    // Work Days, Total Days, Start, Finish).
    await expect.poll(async () => await glideColumnHeaders(page), { timeout: 5000 })
      .toEqual(['', 'Board ID', 'Lock', 'Name', 'Scenes', 'Work Days', 'Total Days', 'Start', 'Finish']);

    // No row-number gutter: the actions lane is the first grid column (col 0).
    await expect(page.locator('#glide-cell-0-0')).toContainText('Delete ');
    await expect(page.locator('th[role="columnheader"]')).toHaveCount(9);

    // Reload keeps the Glide-only manager (no Classic fallback).
    await page.reload();
    await page.getByText(seedTitle(), { exact: true }).first().click({ timeout: 8000 });
    await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
    await page.getByRole('button', { name: 'Element Manager' }).click();
    await expect(page.locator('[data-presence-grid^="element-manager:"]')).toBeVisible({ timeout: 8000 });
    await expect(page.getByRole('button', { name: 'Classic', exact: true })).toHaveCount(0);
  });

  test('Glide edits feed the row buffer: merge confirmation, duplicate Board ID rejection, lock + Auto-ID + sort', async ({ page }) => {
    await openSeededProject(page);
    await seedGlideVehicles(page);
    await openElementManagerForGlide(page, /Vehicles/, 'vehicles');

    // Default non-cast sort is By Name: BOAT, CAR, SHIP.
    await expect.poll(async () => rowNames(page)).toEqual(['BOAT', 'CAR', 'SHIP']);

    // Merge confirmation: BOAT -> car collides with CAR (case-insensitive).
    await editGlideCell(page, 'vehicles', 0, 3, 'car');
    const mergeDialog = page.getByRole('dialog').filter({ hasText: 'Merge Elements' });
    await expect(mergeDialog).toBeVisible({ timeout: 5000 });
    await mergeDialog.getByRole('button', { name: 'Merge', exact: true }).click();
    await expect(mergeDialog).toBeHidden();
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.breakdownElements?.vehicles || []).map((e: any) => String(e.name).toLowerCase());
    }).toEqual(['car', 'ship']);

    // Duplicate Board ID: edit CAR (boardId 2) to 1 (SHIP owns 1) -> rejected, stays 2.
    // Rows now: CAR (row0), SHIP (row1). Sort By Board ID first so CAR row0.
    await page.getByRole('button', { name: 'Sort', exact: true }).click();
    await page.getByRole('menuitem', { name: 'By Board ID' }).click();
    await expect.poll(async () => rowNames(page)).toEqual(['SHIP', 'CAR']);
    // CAR is row1 with boardId 2; SHIP row0 boardId 1. Board ID is col 1.
    await editGlideCell(page, 'vehicles', 1, 1, '1');
    await expect(page.locator('#portal textarea, #portal input')).toHaveCount(0);
    // The edit never lands: the stored Board ID stays 2 (the cell repaints red
    // via the config's rejected theme override — unit-tested in elementGlideConfig).
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.breakdownElements?.vehicles || []).find((e: any) => e.name === 'CAR')?.boardId;
    }).toBe('2');

    // Lock column (col 2): click toggles lockedElementIds for CAR.
    const gLock = await glideGeo(page, 'vehicles');
    await page.mouse.click(gLock.colX(2), gLock.rowY(1));
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.lockedElementIds?.vehicles || []).includes('CAR');
    }).toBe(true);
    await page.mouse.click(gLock.colX(2), gLock.rowY(1));
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.lockedElementIds?.vehicles || []).includes('CAR');
    }).toBe(false);

    // Clear SHIP's Board ID (row0, col1), lock SHIP, Auto-ID skips it; unlock + Auto-ID numbers it.
    await editGlideCell(page, 'vehicles', 0, 1, '');
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.breakdownElements?.vehicles || []).find((e: any) => e.name === 'SHIP')?.boardId;
    }).toBe('');
    // By Board ID: a blank Board ID sorts last, so SHIP is now the last row.
    await expect.poll(async () => rowNames(page)).toEqual(['CAR', 'SHIP']);
    const rowOf = async (name: string) => (await rowNames(page)).indexOf(name);
    const g2 = await glideGeo(page, 'vehicles');
    const shipRow = await rowOf('SHIP');
    expect(shipRow).toBeGreaterThanOrEqual(0);
    await page.mouse.click(g2.colX(2), g2.rowY(shipRow));
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.lockedElementIds?.vehicles || []).includes('SHIP');
    }).toBe(true);
    await runAutoId(page);
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.breakdownElements?.vehicles || []).find((e: any) => e.name === 'SHIP')?.boardId;
    }).toBe('');
    const g2b = await glideGeo(page, 'vehicles');
    await page.mouse.click(g2b.colX(2), g2b.rowY(await rowOf('SHIP')));
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.lockedElementIds?.vehicles || []).includes('SHIP');
    }).toBe(false);
    await runAutoId(page);
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.breakdownElements?.vehicles || []).find((e: any) => e.name === 'SHIP')?.boardId;
    }).toBe('3');

    // Sort drives the row list and stays view-only (no undo entry).
    const undoBtn = page.getByRole('button', { name: 'Undo (Cmd+Z)' });
    const beforeUndo = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
    await page.getByRole('button', { name: 'Sort', exact: true }).click();
    await page.getByRole('menuitem', { name: 'By Name' }).click();
    await expect.poll(async () => rowNames(page)).toEqual(['CAR', 'SHIP']);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(beforeUndo);
    await expect(undoBtn).toBeVisible();
  });

  test('trailing add row on Cast appends a record and naming it focuses the canvas for edit-on-type', async ({ page }) => {
    await openSeededProject(page);
    await seedSmallCast(page);
    await openElementManagerForGlide(page, /Cast/, 'cast');
    const grid = page.locator('[data-presence-grid="element-manager:cast"]');
    const canvas = grid.locator('canvas[data-testid="data-grid-canvas"]').first();
    const before = Number(await grid.getAttribute('data-glide-total-rows'));
    expect(before).toBe(2);

    // Trailing phantom row on Board ID appends a blank cast row.
    const g = await glideGeo(page, 'cast');
    await page.mouse.click(g.colX(1), g.rowY(before));
    await expect.poll(async () => Number(await grid.getAttribute('data-glide-total-rows'))).toBe(before + 1);
    await expect(page.locator('#portal textarea, #portal input').first()).toBeAttached({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await expect(page.locator('#portal textarea, #portal input')).toHaveCount(0);

    // Name the new row: the commit swaps the local key for the store row key.
    await editGlideCell(page, 'cast', before, 3, 'NEW GLIDE CAST');
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.castMembers || []).some((m: any) => m.name === 'NEW GLIDE CAST');
    }, { timeout: 5000 }).toBe(true);
    await waitForPersistedProject(page, `(p.castMembers || []).some(m => m.name === 'NEW GLIDE CAST')`);
    await expect(canvas).toBeFocused();
    await expect.poll(async () => (await selectedNameCells(page)).join('|'), { timeout: 5000 }).toContain('NEW GLIDE CAST');

    // Typing again starts a fresh edit immediately (no click, no selection reset).
    await page.keyboard.press('A');
    const editor = page.locator('#portal textarea, #portal input').first();
    await expect(editor).toBeAttached({ timeout: 5000 });
    await expect(editor).toHaveValue('A');
    await page.keyboard.type('GAIN', { delay: 15 });
    await expect(editor).toHaveValue('AGAIN');
    await page.keyboard.press('Enter');
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      const cast: any[] = p.castMembers || [];
      return cast.some((m: any) => m.name === 'AGAIN') && !cast.some((m: any) => m.name === 'NEW GLIDE CAST');
    }, { timeout: 5000 }).toBe(true);
    await expect(canvas).toBeFocused();
  });

  test('Glide actions: View opens Element View, Delete removes, and the trailing phantom row adds', async ({ page }) => {
    await openSeededProject(page);
    await seedGlideVehicles(page);
    await openElementManagerForGlide(page, /Vehicles/, 'vehicles');

    // View = info lane beside the Name (revealed on the active row, right edge
    // of the Name cell); Delete = the fixed actions lane at the leading edge.
    let g = await glideGeo(page, 'vehicles');
    await page.mouse.click(g.colX(3), g.rowY(0));
    await waitForGlideCellSelected(page, glideCellId(3, 0));
    await page.mouse.click(g.colRight(3) - 10, g.rowY(0));
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible({ timeout: 5000 });
    await modal.getByRole('button', { name: 'Close', exact: true }).last().click();
    await expect(modal).toBeHidden();

    // Delete BOAT? Row0 is BOAT (By Name). Delete row0 -> BOAT removed; undo restores it.
    g = await glideGeo(page, 'vehicles');
    await page.mouse.click(g.colX(0), g.rowY(0));
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.breakdownElements?.vehicles || []).map((e: any) => e.name);
    }).toEqual(['CAR', 'SHIP']);
    await page.getByRole('button', { name: 'Undo (Cmd+Z)' }).click();
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.breakdownElements?.vehicles || []).map((e: any) => e.name).length;
    }).toBe(3);

    // Trailing phantom row on Board ID appends a blank row and opens its editor.
    g = await glideGeo(page, 'vehicles');
    await expect(g.grid).toHaveAttribute('data-glide-visible-rows', '3');
    await page.mouse.click(g.colX(1), g.rowY(3));
    await expect.poll(async () => g.grid.getAttribute('data-glide-visible-rows')).toBe('4');
    const addEditor = page.locator('#portal textarea, #portal input').first();
    await expect(addEditor).toBeAttached({ timeout: 5000 });
    await addEditor.focus();
    await addEditor.fill('9');
    await addEditor.press('Enter');
    await expect(page.locator('#portal textarea, #portal input')).toHaveCount(0);

    // Name the new row: it commits through the buffer with the typed Board ID.
    await editGlideCell(page, 'vehicles', 3, 3, 'TUG');
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      const tug = (p.breakdownElements?.vehicles || []).find((e: any) => e.name === 'TUG');
      return tug ? { name: tug.name, boardId: tug.boardId } : null;
    }).toEqual({ name: 'TUG', boardId: '9' });
  });

  test('search jump in Glide scrolls/selects by element key and flashes the row; performer hits switch category', async ({ page }) => {
    await openSeededProject(page);
    await seedGlideVehicles(page);
    const late = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const member = p.castMembers[p.castMembers.length - 1];
      b.dispatch({ type: 'UPDATE_CAST_MEMBER', payload: { id: member.id, name: member.name, performer: 'ZZZ AUDIT' } });
      return { id: String(member.id), name: member.name };
    });
    await openElementManagerForGlide(page, /Vehicles/, 'vehicles');

    // Clicking a result focuses the exact record clicked; other matches of
    // the same query flash only as secondary feedback. BOAT is row0 and CAR
    // row1 (By Name); clicking CAR must select CAR, not the earlier BOAT.
    const search = page.locator('[data-search-input]');
    await search.click();
    await search.fill('a');
    await page.locator('[data-search-item="vehicles::CAR"]').click();
    await expect.poll(async () => (await selectedNameCells(page)).join('|'), { timeout: 5000 }).toContain('CAR');
    await expect.poll(async () => {
      // BOAT (row0, even/white) is the secondary match and flashes red.
      const px = await canvasPixel(page, 500, 36 + 0 * 34 + 17);
      return px ? px.slice(0, 3).join(',') : '';
    }, { timeout: 3000 }).toBe('254,226,226');
    await expect.poll(async () => {
      const px = await canvasPixel(page, 500, 36 + 0 * 34 + 17);
      return px ? px.slice(0, 3).join(',') : '';
    }, { timeout: 4000 }).toBe('255,255,255');

    // Performer hit (computed/booking detail) jumps to Cast, scrolls to the late member, selects by key.
    await search.click();
    await search.fill('ZZZ AUDIT');
    const castHit = page.locator(`[data-search-item="cast::${late.id}"]`);
    await expect(castHit).toContainText('Artiste: ZZZ AUDIT');
    await castHit.click();
    const castGrid = page.locator('[data-presence-grid="element-manager:cast"]');
    await expect(castGrid).toBeVisible({ timeout: 8000 });
    await expect.poll(async () => castGrid.locator('.dvn-scroller').evaluate(el => el.scrollTop), { timeout: 5000 }).toBeGreaterThan(0);
    await expect.poll(async () => (await selectedNameCells(page)).join('|'), { timeout: 5000 }).toContain(late.name);
  });

  test('cast Details columns are hidden by default in Glide, editable, and presets restore them', async ({ page }) => {
    await openSeededProject(page);
    await openElementManagerForGlide(page, /Cast/, 'cast');

    const openManageColumnsDialog = async () => {
      await page.getByRole('button', { name: /^View/ }).first().click();
      await page.getByRole('menuitem', { name: /Manage columns/ }).click();
      const dlg = page.getByRole('dialog').filter({ has: page.locator('[data-glide-column-manager]') });
      await expect(dlg).toBeVisible();
      return dlg;
    };

    let dialog = await openManageColumnsDialog();
    // One-list column manager: no tabs, visibility checkboxes and drag grips,
    // no "Move X up" buttons; the View row names the active built-in.
    await expect(dialog.getByRole('tab')).toHaveCount(0);
    await expect(dialog.locator('[data-glide-column-list]')).toBeVisible();
    await expect(dialog.locator('[data-glide-current-view-trigger]'))
      .toHaveAttribute('data-glide-current-view', 'element-named-summary');
    await expect(dialog.getByRole('button', { name: /^Move .* up$/ })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Drag Artiste to reorder' })).toBeVisible();

    const performerRow = dialog.locator('[data-glide-column-row="performer"]');
    await expect(performerRow).toHaveAttribute('data-column-visible', 'false');
    await performerRow.locator('label').click();
    await expect(performerRow).toHaveAttribute('data-column-visible', 'true');

    // Save the current layout as a personal view from the one-list View row.
    const viewTrigger = dialog.locator('[data-glide-current-view-trigger]');
    await viewTrigger.click();
    await page.getByRole('menuitem', { name: 'New view', exact: true }).click();
    const viewNameInput = page.getByLabel('Name new view');
    await expect(viewNameInput).toBeVisible();
    await viewNameInput.fill('Booking');
    await viewNameInput.press('Enter');
    const bookingPreset = page.getByRole('menuitem', { name: 'Booking', exact: true });
    await expect(bookingPreset).toHaveCount(1);
    await bookingPreset.click();
    await expect(page.locator('[data-im-list]')).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(viewTrigger).toContainText('Booking');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();

    // Edit the revealed performer cell. Layout: actions, boardId, lock, name,
    // performer, occ, work, total, start, finish.
    await editGlideCell(page, 'cast', 0, 4, 'Jimmy Glide', [48, 68, 44, 190, 150, 66, 80, 84, 104, 104]);
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.castMembers || []).some((m: any) => m.performer === 'Jimmy Glide');
    }).toBe(true);

    // Personal preset is local to user/project/category and re-applies the revealed column.
    dialog = await openManageColumnsDialog();
    await expect(dialog.locator('[data-glide-column-row="performer"]')).toHaveAttribute('data-column-visible', 'true');
    await dialog.locator('[data-glide-column-row="performer"] label').click();
    await expect(dialog.locator('[data-glide-column-row="performer"]')).toHaveAttribute('data-column-visible', 'false');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();
    const glideStore = await page.evaluate(() => Object.entries(localStorage).find(([k]) => k.startsWith('glide-column-view:v1:')) ?? null);
    expect(glideStore?.[0]).toMatch(/element-manager(%3A|:)cast/);
    expect(glideStore?.[1]).toContain('Booking');

    await applyColumnView(page, 'Booking');
    dialog = await openManageColumnsDialog();
    await expect(dialog.locator('[data-glide-column-row="performer"]')).toHaveAttribute('data-column-visible', 'true');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();
  });

  test('whole-table copy: current view and all data columns over the same rows (Glide)', async ({ page }) => {
    await openSeededProject(page);
    const lead = await seedLeadCast(page);
    for (const p of ['clipboard-read', 'clipboard-write']) {
      try { await page.context().grantPermissions([p], { origin: APP_URL }); } catch { /* unsupported */ }
    }
    await openElementManagerForGlide(page, /Cast/, 'cast');
    const project: Project = await bridgeProject(page);
    const castCount = (project.castMembers || []).length;
    expect(castCount).toBeGreaterThan(0);

    const view = await copyTableScope(page, 'view');
    expect(view[0]).toEqual(['Board ID', 'Name', 'Scenes', 'Work Days', 'Total Days', 'Start', 'Finish']);
    expect(view[0]).not.toContain('Artiste');
    expect(view[0]).not.toContain('Lock');
    expect(view.length).toBe(castCount + 1);
    expect(view.some(r => r[0] === lead.id && r[1] === lead.name)).toBe(true);
    const all = await copyTableScope(page, 'all');
    expect(all[0]).toContain('Artiste');
    expect(all[0]).toContain('Phone');
    expect(all[0]).toContain('Total Days');
    expect(all[0]).not.toContain('Lock');
    expect(all.length).toBe(castCount + 1);
    expect(all.find(r => r[0] === lead.id && r[1] === lead.name)).toBeTruthy();
  });

  test('Glide paste rejects duplicate Board IDs, keeps Board-ID-only rows, and selects the lock-lane row (R4 #3/#10)', async ({ page }) => {
    await openSeededProject(page);
    await seedGlideVehicles(page);
    await openElementManagerForGlide(page, /Vehicles/, 'vehicles');

    const paste = async (text: string) => {
      await page.evaluate((t) => {
        const dt = new DataTransfer();
        dt.setData('text/plain', t);
        document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      }, text);
    };
    const vehicle = async (name: string) => {
      const p: Project = await bridgeProject(page);
      return (p.breakdownElements?.vehicles || []).find((e: any) => e.name === name) || null;
    };

    // Rows (By Name): BOAT (3), CAR (2), SHIP (1). Board ID = col 1, Name = col 3.
    // Valid paste into CAR's Board ID cell proves the target cell.
    let g = await glideGeo(page, 'vehicles');
    await page.mouse.click(g.colX(1), g.rowY(1));
    await waitForGlideCellSelected(page, glideCellId(1, 1));
    await paste('4');
    await expect.poll(async () => (await vehicle('CAR'))?.boardId, { timeout: 5000 }).toBe('4');

    // Duplicate Board ID paste (SHIP owns 1): rejected whole, CAR keeps 4.
    g = await glideGeo(page, 'vehicles');
    await page.mouse.click(g.colX(1), g.rowY(1));
    await waitForGlideCellSelected(page, glideCellId(1, 1));
    await paste('1');
    await expect.poll(async () => (await vehicle('CAR'))?.boardId, { timeout: 3000 }).toBe('4');
    const afterDupe: Project = await bridgeProject(page);
    expect((afterDupe.breakdownElements?.vehicles || []).filter((e: any) => e.boardId === '1')).toHaveLength(1);

    // Board-ID-only new row: pasting two rows from SHIP's Board ID cell edits
    // SHIP (5) and appends a new row carrying only boardId 6 (not dropped).
    g = await glideGeo(page, 'vehicles');
    await page.mouse.click(g.colX(1), g.rowY(2));
    await waitForGlideCellSelected(page, glideCellId(1, 2));
    await paste('5\n6');
    await expect.poll(async () => (await vehicle('SHIP'))?.boardId, { timeout: 5000 }).toBe('5');
    await expect.poll(async () => g.grid.getAttribute('data-glide-visible-rows')).toBe('4');
    // Name the new Board-ID-only row: it commits with its Board ID 6.
    const names = () => rowNames(page);
    await expect.poll(async () => (await names()).length, { timeout: 5000 }).toBe(4);
    const newRow = (await names()).findIndex(n => n === '');
    expect(newRow).toBeGreaterThanOrEqual(0);
    await editGlideCell(page, 'vehicles', newRow, 3, 'TUG');
    await expect.poll(async () => {
      const tug = await vehicle('TUG');
      return tug ? { name: tug.name, boardId: tug.boardId } : null;
    }, { timeout: 5000 }).toEqual({ name: 'TUG', boardId: '6' });
    await expect.poll(async () => (await names()).includes('TUG'), { timeout: 5000 }).toBe(true);

    // Lock column click selects its row/cell FIRST (the lock cell col 2 of that row).
    g = await glideGeo(page, 'vehicles');
    const targetRow = (await names()).indexOf('CAR');
    expect(targetRow).toBeGreaterThanOrEqual(0);
    // Move the selection elsewhere first.
    await page.mouse.click(g.colX(3), g.rowY(0));
    await waitForGlideCellSelected(page, glideCellId(3, 0));
    await page.mouse.click(g.colX(2), g.rowY(targetRow));
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.lockedElementIds?.vehicles || []).includes('CAR');
    }).toBe(true);
    await expect.poll(async () =>
      page.locator('[id^="glide-cell-"][aria-selected="true"]').evaluateAll(els => els.map(e => e.id)),
    { timeout: 5000 }).toContain(`glide-cell-2-${targetRow}`);
  });

  test('Glide paste parses quoted multiline fields without splitting rows (R4 #12)', async ({ page }) => {
    await openSeededProject(page);
    await seedGlideVehicles(page);
    await openElementManagerForGlide(page, /Vehicles/, 'vehicles');

    const g = await glideGeo(page, 'vehicles');
    await page.mouse.click(g.colX(3), g.rowY(1));
    await waitForGlideCellSelected(page, glideCellId(3, 1));
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData('text/plain', '"line one\nline two"');
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.breakdownElements?.vehicles || []).find((e: any) => e.name === 'line one line two')?.boardId;
    }, { timeout: 5000 }).toBe('2');
    await expect.poll(async () => g.grid.getAttribute('data-glide-visible-rows')).toBe('3');
  });

  test('Glide multi-row Delete removes each row once (no duplicate trash) and undoes in one step (R4 #9)', async ({ page }) => {
    await openSeededProject(page);
    await seedGlideVehicles(page);
    await openElementManagerForGlide(page, /Vehicles/, 'vehicles');

    // Drag a range across BOAT and CAR (rows 0-1) on Name col 3, then context-menu Delete.
    const g = await glideGeo(page, 'vehicles');
    await page.mouse.move(g.colX(3), g.rowY(0));
    await page.mouse.down();
    await page.mouse.move(g.colX(3), g.rowY(1), { steps: 6 });
    await page.mouse.up();
    await waitForGlideCellSelected(page, glideCellId(3, 0));
    await page.mouse.click(g.colX(3), g.rowY(0), { button: 'right' });
    await page.getByText(/Delete Rows?/).last().click();

    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.breakdownElements?.vehicles || []).map((e: any) => e.name);
    }, { timeout: 5000 }).toEqual(['SHIP']);
    const p1: Project = await bridgeProject(page);
    const trash = (p1.elementsTrash || []).filter((t: any) => t.category === 'vehicles');
    expect(trash.map((t: any) => t.element?.name ?? t.element?.id).sort()).toEqual(['BOAT', 'CAR']);
    const pastBeforeUndo = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
    expect(pastBeforeUndo).toBe(1);

    // One undo restores both rows (and clears the trash entries).
    await page.getByRole('button', { name: 'Undo (Cmd+Z)' }).click();
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.breakdownElements?.vehicles || []).map((e: any) => e.name).sort();
    }, { timeout: 5000 }).toEqual(['BOAT', 'CAR', 'SHIP']);
    const p2: Project = await bridgeProject(page);
    expect((p2.elementsTrash || []).filter((t: any) => t.category === 'vehicles')).toHaveLength(0);
  });

  test('search jump selects rows by identity in Glide (R4 #18)', async ({ page }) => {
    await openSeededProject(page);
    await seedGlideVehicles(page);
    await openElementManagerForGlide(page, /Vehicles/, 'vehicles');

    // Glide jump selects SHIP by stable row key.
    const search = page.locator('[data-search-input]');
    await search.click();
    await search.fill('SHIP');
    await page.locator('[data-search-item="vehicles::SHIP"]').click();
    await expect.poll(async () => (await selectedNameCells(page)).join('|'), { timeout: 5000 }).toContain('SHIP');
  });

  test('read-only locked project: edits/locks/delete/Add are inert while View and search still work', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    });
    await page.addInitScript(seedProjectScript(loadSeedProject()));
    await page.goto(`${APP_URL}/lemon_schedule/`);
    await page.getByText(seedTitle(), { exact: true }).first().click({ timeout: 8000 });
    const offlineOk = page.getByRole('button', { name: 'OK', exact: true });
    await expect(offlineOk).toBeVisible({ timeout: 5000 });
    await offlineOk.click();
    await expect(page.getByRole('button', { name: 'Breakdown', exact: true })).toBeVisible({ timeout: 8000 });
    await openElementManagerForGlide(page, /Vehicles/, 'vehicles');

    // Auto-ID lives in More and is disabled read-only; search/View remain live.
    await page.getByRole('button', { name: 'More', exact: true }).click();
    const autoIdItem = page.getByRole('menuitem', { name: 'Auto-ID', exact: true });
    await expect(autoIdItem).toBeVisible();
    await expect(autoIdItem).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0);

    const before: Project = await bridgeProject(page);
    const vehiclesBefore = (before.breakdownElements?.vehicles || []).map((e: any) => e.name);
    const visibleBefore = await page.locator('[data-presence-grid="element-manager:vehicles"]').getAttribute('data-glide-visible-rows');
    const g = await glideGeo(page, 'vehicles');
    // Double-click the Name cell: no editor opens.
    await page.mouse.click(g.colX(3), g.rowY(0));
    await page.mouse.dblclick(g.colX(3), g.rowY(0));
    await page.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    await expect(page.locator('#portal textarea, #portal input')).toHaveCount(0);
    // Trailing phantom row click is inert.
    await page.mouse.click(g.colX(1), g.rowY(Number(visibleBefore)));
    await expect(page.locator('[data-presence-grid="element-manager:vehicles"]')).toHaveAttribute('data-glide-visible-rows', String(visibleBefore));
    // Lock column click is inert.
    await page.mouse.click(g.colX(2), g.rowY(0));
    // Delete lane click is inert.
    await page.mouse.click(g.colX(0), g.rowY(0));
    // View lane beside the Name still opens Element View.
    await page.mouse.click(g.colX(3), g.rowY(0));
    await waitForGlideCellSelected(page, glideCellId(3, 0));
    await page.mouse.click(g.colRight(3) - 10, g.rowY(0));
    const glideModal = page.getByRole('dialog');
    await expect(glideModal).toBeVisible({ timeout: 5000 });
    await glideModal.getByRole('button', { name: 'Close', exact: true }).last().click();
    await expect(glideModal).toBeHidden();

    // Search still jumps and selects; View menu still opens.
    const targetName = vehiclesBefore[0];
    const search = page.locator('[data-search-input]');
    await search.click();
    await search.fill(targetName);
    await page.locator('[data-search-item^="vehicles::"]').first().click();
    await expect.poll(async () => (await selectedNameCells(page)).join('|'), { timeout: 5000 }).toContain(targetName);
    await page.getByRole('button', { name: /^View/ }).first().click();
    await expect(page.getByRole('menuitem', { name: /Manage columns/ })).toBeVisible();
    await page.keyboard.press('Escape');

    const after: Project = await bridgeProject(page);
    expect((after.breakdownElements?.vehicles || []).map((e: any) => e.name)).toEqual(vehiclesBefore);
    expect(after.lockedElementIds?.vehicles || []).toEqual([]);
  });
});
