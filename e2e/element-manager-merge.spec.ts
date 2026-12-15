import { test, expect } from '@playwright/test';
import { openSeededProject, nameCell, bridgeProject, seedLeadCast, seedElement, seedTitle, seedProjectScript, loadSeedProject, openGlideCellEditor, glideCellId, waitForPersistedProject, waitForGlideCellSelected, APP_URL } from './helpers';

type Project = any;

const getProject = bridgeProject;

async function openElementManagerCategory(page: import('@playwright/test').Page, category: string) {
  await openSeededProject(page);
  await seedControlledData(page);
  await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
  await page.getByRole('button', { name: 'Element Manager' }).click();
  await page.locator('aside').getByRole('button', { name: new RegExp(category) }).click();
}

/** Replace a row's name: Enter commits the field (commit-on-blur, roadmap 250). */
async function renameRow(page: import('@playwright/test').Page, from: string, to: string) {
  const input = nameCell(page, from);
  await input.click();
  await page.keyboard.press('Meta+A');
  await page.keyboard.type(to, { delay: 20 });
  await page.keyboard.press('Enter');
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

/** Replaces the seed's vehicles/props with a CONTROLLED dataset so the merge
 *  behavior is deterministic regardless of the seed project: vehicle elements
 *  with known scene counts (fishing boat×3, boat×5, ship×1, car×2, CAR×1,
 *  FISHING BOAT×0) and a 'gun' prop in 15 scenes. Uses LOAD (which clears
 *  undo history) so the reset never pollutes the tests' undo assertions. */
async function seedControlledData(page: import('@playwright/test').Page) {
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
      // Drop the seed's case-variant 'Gun' too: two stored ids ('Gun'/'gun')
      // collapse case-insensitively on update and would fake a duplicate.
      ...(p.breakdownElements?.props || []).filter((e: any) => !['cannon', 'gun'].includes(e.name.toLowerCase())),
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

test.describe('Element Manager commit-on-blur', () => {
  test.describe.configure({ mode: 'serial' });

  test('there is no Save/Revert button anymore', async ({ page }) => {
    await openElementManagerCategory(page, 'Vehicles');
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Saved', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Revert', exact: true })).toHaveCount(0);
  });

  test('renaming an element to an existing name commits and asks to merge', async ({ page }) => {
    await openElementManagerCategory(page, 'Vehicles');

    // FISHING BOAT (element, 0 scenes) -> fishing boat (element, 3 scenes).
    // Enter blurs the field: the commit fires and the collision asks to merge.
    await renameRow(page, 'FISHING BOAT', 'fishing boat');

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
    // Props has no pre-existing duplicates — a unique rename commits directly
    await openElementManagerCategory(page, 'Props');

    await renameRow(page, 'gun', 'cannon');

    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(nameCell(page, 'cannon')).toBeVisible({ timeout: 5000 });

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

    const input = nameCell(page, 'ship');
    await input.click();
    await page.keyboard.press('Meta+A');
    await page.keyboard.type('schooner', { delay: 20 });
    await page.keyboard.press('Tab');

    const project = await getProject(page);
    expect(vehicleNames(project)).toContain('schooner');
    expect(vehicleNames(project)).not.toContain('ship');
    expect((project.scenes || []).some((s: any) => (s.vehicles || '').includes('schooner'))).toBe(true);
  });

  test('cancelling the merge restores the committed name', async ({ page }) => {
    await openElementManagerCategory(page, 'Vehicles');

    await renameRow(page, 'FISHING BOAT', 'fishing boat');
    await expect(page.getByRole('dialog')).toContainText('Merge Elements');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();

    // The edit was never committed; the store and the field show the old name.
    const project = await getProject(page);
    expect(vehicleNames(project)).toContain('FISHING BOAT');
    await expect(nameCell(page, 'FISHING BOAT')).toBeVisible({ timeout: 5000 });
  });

  test('switching sub-tabs no longer prompts — the rename already committed', async ({ page }) => {
    await openElementManagerCategory(page, 'Vehicles');

    await renameRow(page, 'FISHING BOAT', 'ski boat');

    const project0 = await getProject(page);
    expect(vehicleNames(project0)).toContain('ski boat');

    await page.getByRole('button', { name: 'Sheet', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // the Sheet sub-tab is showing (the rename left without a prompt)
    await expect(page.getByText('Sheet Order')).toBeVisible({ timeout: 5000 });

    // and the committed rename survived the round trip
    await page.getByRole('button', { name: 'Element Manager' }).click();
    await expect(nameCell(page, 'ski boat')).toBeVisible({ timeout: 5000 });
  });

  test('Cmd+Z / Cmd+Shift+Z undo and redo the committed rename (one step)', async ({ page }) => {
    await openElementManagerCategory(page, 'Vehicles');

    await renameRow(page, 'FISHING BOAT', 'ski boat');

    const undoBtn = page.getByRole('button', { name: 'Undo (Cmd+Z)' });
    const redoBtn = page.getByRole('button', { name: 'Redo (Cmd+Shift+Z)' });
    await expect(undoBtn).toBeEnabled();

    await page.keyboard.press('Meta+z');
    await expect(nameCell(page, 'FISHING BOAT')).toBeVisible({ timeout: 5000 });

    // Real keyboards report key:'Z' (uppercase) with Shift — press the real
    // payload so the handler's normalization is what is under test (roadmap 238).
    await page.keyboard.press('Meta+Shift+Z');
    await expect(nameCell(page, 'ski boat')).toBeVisible({ timeout: 5000 });
    // the redo consumed the future stack
    await expect(redoBtn).toBeDisabled();
    await expect(undoBtn).toBeEnabled();
  });

  test('adding and deleting rows commit immediately and undo as one step each', async ({ page }) => {
    await openElementManagerCategory(page, 'Props');

    const undoBtn = page.getByRole('button', { name: 'Undo (Cmd+Z)' });
    const beforeCount = await page.locator('tbody tr').count();

    // A new row is local until it gets a name — naming it commits it.
    await page.getByRole('button', { name: 'Add Props' }).click();
    const blank = page.locator('tbody textarea[data-manager-name]').last();
    await blank.fill('torch');
    await blank.press('Enter');
    await expect(nameCell(page, 'torch')).toBeVisible({ timeout: 5000 });
    expect((await getProject(page)).breakdownElements?.props?.some((e: any) => e.name === 'torch')).toBe(true);

    await undoBtn.click();
    await expect(nameCell(page, 'torch')).toHaveCount(0);
    expect((await getProject(page)).breakdownElements?.props?.some((e: any) => e.name === 'torch')).toBe(false);

    // delete the 'gun' row: the removal commits at once; undo brings it back
    const gunRow = page.locator('tr', { has: nameCell(page, 'gun') });
    await gunRow.locator('button').last().click();
    await expect(nameCell(page, 'gun')).toHaveCount(0);
    expect((await getProject(page)).breakdownElements?.props?.some((e: any) => e.name === 'gun')).toBe(false);

    await undoBtn.click();
    await expect(nameCell(page, 'gun')).toBeVisible({ timeout: 5000 });
    expect((await getProject(page)).breakdownElements?.props?.some((e: any) => e.name === 'gun')).toBe(true);

    await expect(page.locator('tbody tr')).toHaveCount(beforeCount);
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

    const namesByName = await page.locator('tbody textarea[data-manager-name]').evaluateAll(inputs => inputs.map(i => (i as HTMLTextAreaElement).value));
    // Roadmap 404: non-cast categories default to By Name and actually apply it
    // (the controlled Vehicles fixture is stored FISHING BOAT first, boat is alphabetically first).
    expect(namesByName[0]).toBe('boat');
    const undoBtn = page.getByRole('button', { name: 'Undo (Cmd+Z)' });
    await expect(undoBtn).toBeDisabled();

    await page.getByRole('button', { name: 'Sort', exact: true }).click();
    await page.getByRole('menuitem', { name: 'By Board ID' }).click();
    const first = page.locator('tbody textarea[data-manager-name]').first();
    await expect(first).toHaveValue('ship', { timeout: 5000 });
    const namesById = await page.locator('tbody textarea[data-manager-name]').evaluateAll(inputs => inputs.map(i => (i as HTMLTextAreaElement).value));
    expect(namesById).not.toEqual(namesByName);

    await page.getByRole('button', { name: 'Sort', exact: true }).click();
    await page.getByRole('menuitem', { name: 'By Name' }).click();
    await expect(page.locator('tbody textarea[data-manager-name]').first()).toHaveValue('boat', { timeout: 5000 });
    expect(await page.locator('tbody textarea[data-manager-name]').evaluateAll(inputs => inputs.map(i => (i as HTMLTextAreaElement).value))).toEqual(namesByName);

    // the seed LOAD cleared history and sorting dispatches nothing → no undo
    await expect(undoBtn).toBeDisabled();
  });

  test('Board IDs: Auto-ID numbers the category; renumbering never touches scenes', async ({ page }) => {
    await openElementManagerCategory(page, 'Props');
    const before = await getProject(page);
    const scenesBefore = before.scenes.map((s: any) => ({ id: s.id, props: s.props || '' }));

    await page.getByRole('button', { name: 'Auto-ID', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();

    await expect.poll(async () => {
      const props = (await getProject(page)).breakdownElements?.props || [];
      return props.every((e: any) => /^\d+$/.test(e.boardId || ''));
    }).toBe(true);

    const numbered = (await getProject(page)).breakdownElements.props;
    expect(new Set(numbered.map((e: any) => e.boardId)).size).toBe(numbered.length);

    // Renumber one element to a fresh number: the registry changes, scenes don't.
    const gun = numbered.find((e: any) => e.name === 'gun');
    const nextFree = String(Math.max(...numbered.map((e: any) => parseInt(e.boardId, 10))) + 1);
    const input = page.locator(`input[data-manager-board-id="${gun.id}"]`);
    await input.click();
    await page.keyboard.press('Meta+A');
    await page.keyboard.type(nextFree, { delay: 20 });
    await page.keyboard.press('Enter');

    await expect.poll(async () => {
      const props = (await getProject(page)).breakdownElements?.props || [];
      return props.find((e: any) => e.id === gun.id)?.boardId;
    }).toBe(nextFree);

    const after = await getProject(page);
    expect(after.scenes.map((s: any) => ({ id: s.id, props: s.props || '' }))).toEqual(scenesBefore);
  });

  test('Board IDs: a duplicate number is rejected and the cell reverts', async ({ page }) => {
    await openElementManagerCategory(page, 'Props');
    await page.getByRole('button', { name: 'Auto-ID', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();

    let props: any[] = [];
    await expect.poll(async () => {
      props = (await getProject(page)).breakdownElements?.props || [];
      return props.every((e: any) => /^\d+$/.test(e.boardId || ''));
    }).toBe(true);

    // Pick ids that are valid CSS attribute values (some seed prop names carry quotes).
    const [first, second] = props.filter((e: any) => /^[A-Za-z0-9 ]+$/.test(e.id));
    const input = page.locator(`input[data-manager-board-id="${second.id}"]`);
    await input.click();
    await page.keyboard.press('Meta+A');
    await page.keyboard.type(first.boardId, { delay: 20 });
    await page.keyboard.press('Enter');

    // The edit never lands: the stored number and the cell both keep the old value.
    await expect.poll(async () => {
      const list = (await getProject(page)).breakdownElements?.props || [];
      return list.find((e: any) => e.id === second.id)?.boardId;
    }).toBe(second.boardId);
    await expect(input).toHaveValue(second.boardId);
  });

  test('cast Details: performer columns are hidden by default and edits commit (roadmap 157)', async ({ page }) => {
    await openSeededProject(page);
    const lead = await seedLeadCast(page);
    await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
    await page.getByRole('button', { name: 'Element Manager' }).click();
    await page.locator('aside').getByRole('button', { name: /Cast/ }).click();

    const detail = page.locator('input[data-manager-cast-detail="performer"]');
    await expect(detail).toHaveCount(0);

    await page.getByRole('button', { name: 'Details', exact: true }).click();
    const input = page.locator('tr', { has: nameCell(page, lead.name) }).locator('input[data-manager-cast-detail="performer"]');
    await input.fill('James Stewart');
    await input.press('Enter');

    await expect.poll(async () => {
      const member = (await getProject(page)).castMembers.find((c: any) => c.id === lead.id);
      return member?.performer;
    }).toBe('James Stewart');
  });
});

/** Roadmap 306 — the Element View panel (manager-launched). */
test.describe('Element View', () => {
  test('picker navigation + property edits persist', async ({ page }) => {
    await openSeededProject(page);
    const lead = await seedLeadCast(page);
    await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
    await page.getByRole('button', { name: 'Element Manager' }).click();
    await page.locator('aside').getByRole('button', { name: /Cast/ }).click();

    const row = page.locator('tr', { has: nameCell(page, lead.name) }).first();
    await row.locator('button[title^="Element view"]').click();
    const modal = page.getByRole('dialog');
    await expect(modal.getByRole('tab', { name: 'Properties' })).toHaveAttribute('aria-selected', 'true');
    await expect(modal.locator('input[data-element-view-field="name"]')).toHaveValue(lead.name);

    // Property edits go through the same UPDATE_CAST_MEMBER path as the table.
    const performer = modal.locator('input[data-element-view-field="performer"]');
    await performer.fill('Panel Artiste');
    await performer.press('Enter');
    await expect.poll(async () => {
      const member = (await getProject(page)).castMembers.find((c: any) => c.id === lead.id);
      return member?.performer;
    }).toBe('Panel Artiste');

    // Prev/next move the panel to another element and back.
    await modal.getByRole('button', { name: 'Next element' }).click();
    await expect(modal.locator('input[data-element-view-field="name"]')).not.toHaveValue(lead.name);
    await modal.getByRole('button', { name: 'Previous element' }).click();
    await expect(modal.locator('input[data-element-view-field="name"]')).toHaveValue(lead.name);
  });
});

test('manager search: a performer hit jumps to Cast and flashes the row', async ({ page }) => {
  await openSeededProject(page);
  const lead = await seedLeadCast(page);
  await page.evaluate(({ id, name }) => {
    (window as any).__lemonSchedule.dispatch({
      type: 'UPDATE_CAST_MEMBER',
      payload: { id, name, performer: 'ZZZ AUDIT' },
    });
  }, { id: lead.id, name: lead.name });

  await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
  await page.getByRole('button', { name: 'Element Manager' }).click();
  const search = page.locator('[data-search-input]');
  await search.click();
  await search.fill('ZZZ AUDIT');

  const hit = page.locator(`[data-search-item="cast::${lead.id}"]`);
  await expect(hit).toContainText('Artiste: ZZZ AUDIT');

  // Field titles are not searchable: the old "Board ID: n" subtitle made
  // "board id" list every element (roadmap 305). The row face is the
  // board-numbered identity.
  await search.fill('board id');
  await expect(page.locator('[data-search-empty]')).toBeVisible();
  await expect(page.locator('[data-search-item]')).toHaveCount(0);
  await search.fill(lead.name.toUpperCase());
  const named = page.locator(`[data-search-item="cast::${lead.id}"]`);
  await expect(named).toContainText(`${lead.id}. ${lead.name.toUpperCase()}`);
  // …and the subtitle is the artiste, not "Board ID: n".
  await expect(named).toContainText('ZZZ AUDIT');

  await hit.click();

  // It opens the record's category and flashes the row (roadmap 172).
  const row = page.locator(`[data-manager-row="${lead.id}"]`);
  await expect(row).toBeVisible();
  await expect.poll(() => row.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(254, 226, 226)');
});


// ---------------------------------------------------------------------------
// Roadmap 330 — Element Manager Glide view (classic table stays the peer)
// ---------------------------------------------------------------------------

const GLIDE_DEFAULT_WIDTHS = [66, 96, 240, 66, 104, 104, 80];

async function glideGeo(
  page: import('@playwright/test').Page,
  category: string,
  widths: number[] = GLIDE_DEFAULT_WIDTHS,
) {
  const grid = page.locator(`[data-presence-grid="element-manager:${category}"]`);
  await expect(grid).toBeVisible({ timeout: 8000 });
  const sr = await grid.locator('.dvn-scroller').boundingBox();
  if (!sr) throw new Error('Glide grid has no bounds');
  const fs = await page.evaluate(() => {
    const v = parseFloat(localStorage.getItem('lemon_schedule_glide_font_size') || '');
    return Number.isFinite(v) ? v : 11;
  });
  const headerH = Math.round((36 * fs) / 11);
  const rowH = Math.round((34 * fs) / 11);
  const markerW = 50;
  const scaled = widths.map(w => Math.round((w * fs) / 11));
  return {
    grid,
    sr,
    headerH,
    rowH,
    markerW,
    widths: scaled,
    colX: (i: number) => sr.x + markerW + scaled.slice(0, i).reduce((a, b) => a + b, 0) + scaled[i] / 2,
    rowY: (r: number) => sr.y + headerH + r * rowH + rowH / 2,
  };
}

async function editGlideCell(
  page: import('@playwright/test').Page,
  category: string,
  row: number,
  colIndex: number,
  text: string,
  widths: number[] = GLIDE_DEFAULT_WIDTHS,
) {
  const g = await glideGeo(page, category, widths);
  const x = g.colX(colIndex);
  const y = g.rowY(row);
  const editor = await openGlideCellEditor(page, { x, y }, glideCellId(colIndex + 1, row));
  await editor.fill(text);
  await editor.press('Enter');
}

async function openElementManagerForGlide(page: import('@playwright/test').Page, category: RegExp) {
  await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
  await page.getByRole('button', { name: 'Element Manager' }).click();
  await page.locator('aside').getByRole('button', { name: category }).click();
}

async function switchToGlideView(page: import('@playwright/test').Page, category: string) {
  await page.getByRole('button', { name: 'Glide', exact: true }).click();
  await expect(page.locator(`[data-presence-grid="element-manager:${category}"]`)).toBeVisible({ timeout: 8000 });
}

async function seedGlideVehicles(page: import('@playwright/test').Page) {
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

function parseTsv(text: string): string[][] {
  return text.split(/\r?\n/).filter(Boolean).map(line => line.split('\t'));
}

async function readClipboard(page: import('@playwright/test').Page): Promise<string> {
  return page.evaluate(async () => {
    try { return await navigator.clipboard.readText(); } catch { return ''; }
  });
}

async function copyTableScope(page: import('@playwright/test').Page, scope: 'view' | 'all'): Promise<string[][]> {
  await page.locator('[data-copy-table-trigger]').click();
  const item = page.getByRole('menuitem', {
    name: scope === 'view' ? /Copy table \(current view\)/ : /Copy all data columns/,
  });
  await expect(item).toBeVisible();
  await item.click();
  await expect.poll(async () => (await readClipboard(page)).length, { timeout: 5000 }).toBeGreaterThan(0);
  return parseTsv(await readClipboard(page));
}

async function canvasPixel(page: import('@playwright/test').Page, x: number, y: number): Promise<number[] | null> {
  return page.evaluate(({ x, y }) => {
    const c = Array.from(document.querySelectorAll('canvas')).find(cv => cv.width > 500 && cv.height > 100);
    if (!c) return null;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    return Array.from(ctx.getImageData(x, y, 1, 1).data);
  }, { x, y });
}

test.describe('Element Manager Glide view (roadmap 330)', () => {
  test('switching views finishes pending edits, keeps the selected record and remembers the view', async ({ page }) => {
    await openSeededProject(page);
    const vehicle = await seedElement(page, 'vehicles');
    await openElementManagerForGlide(page, /Vehicles/);
    const newName = `${vehicle.name} GLIDE`;

    // Type in the classic table without Enter, then click Glide: blur commits first.
    const input = nameCell(page, vehicle.name);
    await input.click();
    await page.keyboard.press('Meta+A');
    await page.keyboard.type(newName, { delay: 10 });
    await switchToGlideView(page, 'vehicles');

    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.breakdownElements?.vehicles || []).some((e: any) => e.name === newName);
    }, { timeout: 5000 }).toBe(true);
    await waitForPersistedProject(page, `(p.breakdownElements.vehicles || []).some(e => e.name === ${JSON.stringify(newName)})`);

    // Selection travels by element identity (not row index): the renamed row is selected.
    await expect.poll(async () =>
      page.locator('[id^="glide-cell-"][aria-selected="true"]').evaluateAll(els => els.map(e => (e.textContent || '').trim())),
    { timeout: 5000 }).toContain(newName);

    // The view choice is a local per-user/project pref and survives a reload.
    const pref = await page.evaluate(() =>
      Object.entries(localStorage).find(([k]) => k.startsWith('lemon_schedule_element_manager_view_v1:')) ?? null,
    );
    expect(pref?.[1]).toBe('glide');

    await page.reload();
    await page.getByText(seedTitle(), { exact: true }).first().click({ timeout: 8000 });
    await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
    await page.getByRole('button', { name: 'Element Manager' }).click();
    await expect(page.locator('[data-presence-grid^="element-manager:"]')).toBeVisible({ timeout: 8000 });

    // Back to the classic editable table.
    await page.getByRole('button', { name: 'Classic', exact: true }).click();
    await expect(page.locator('table.manager-table')).toBeVisible();
    await expect(page.locator('[data-presence-grid^="element-manager:"]')).toHaveCount(0);
  });

  test('Glide edits feed the row buffer: merge confirmation, duplicate Board ID rejection, lock + Auto-ID + sort', async ({ page }) => {
    await openSeededProject(page);
    await seedGlideVehicles(page);
    await openElementManagerForGlide(page, /Vehicles/);
    await switchToGlideView(page, 'vehicles');

    // Default non-cast sort is By Name: BOAT, CAR, SHIP.
    const rowNames = () => page.locator('[id^="glide-cell-3-"]').evaluateAll(els =>
      els.map(e => ({ id: e.id, text: (e.textContent || '').trim() })).filter(x => /^glide-cell-3-\d+$/.test(x.id))
        .sort((a, b) => Number(a.id.split('-').pop()) - Number(b.id.split('-').pop())).map(x => x.text),
    );
    await expect.poll(rowNames).toEqual(['BOAT', 'CAR', 'SHIP']);

    // Merge confirmation: BOAT -> car collides with CAR (case-insensitive).
    await editGlideCell(page, 'vehicles', 0, 2, 'car');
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
    await expect.poll(rowNames).toEqual(['SHIP', 'CAR']);
    // CAR is row1 with boardId 2; SHIP row0 boardId 1.
    await editGlideCell(page, 'vehicles', 1, 1, '1');
    await expect(page.locator('#portal textarea, #portal input')).toHaveCount(0);
    // The edit never lands: the stored Board ID stays 2 (the cell repaints red
    // via the config's rejected theme override — unit-tested in elementGlideConfig).
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.breakdownElements?.vehicles || []).find((e: any) => e.name === 'CAR')?.boardId;
    }).toBe('2');

    // Lock lane click on CAR's Board ID cell toggles lockedElementIds.
    const gLock = await glideGeo(page, 'vehicles');
    const xLane = gLock.sr.x + gLock.markerW + gLock.widths[0] + gLock.widths[1] - 10;
    await page.mouse.click(xLane, gLock.rowY(1));
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.lockedElementIds?.vehicles || []).includes('CAR');
    }).toBe(true);
    await page.mouse.click(xLane, gLock.rowY(1));
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.lockedElementIds?.vehicles || []).includes('CAR');
    }).toBe(false);

    // Clear SHIP's Board ID (row0), lock SHIP, Auto-ID skips it; unlock + Auto-ID numbers it.
    await editGlideCell(page, 'vehicles', 0, 1, '');
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.breakdownElements?.vehicles || []).find((e: any) => e.name === 'SHIP')?.boardId;
    }).toBe('');
    // By Board ID: a blank Board ID sorts last, so SHIP is now the last row.
    await expect.poll(rowNames).toEqual(['CAR', 'SHIP']);
    const rowOf = async (name: string) => (await rowNames()).indexOf(name);
    const g2 = await glideGeo(page, 'vehicles');
    const xLane2 = g2.sr.x + g2.markerW + g2.widths[0] + g2.widths[1] - 10;
    const shipRow = await rowOf('SHIP');
    expect(shipRow).toBeGreaterThanOrEqual(0);
    await page.mouse.click(xLane2, g2.rowY(shipRow));
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.lockedElementIds?.vehicles || []).includes('SHIP');
    }).toBe(true);
    await page.getByRole('button', { name: 'Auto-ID', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.breakdownElements?.vehicles || []).find((e: any) => e.name === 'SHIP')?.boardId;
    }).toBe('');
    const g2b = await glideGeo(page, 'vehicles');
    await page.mouse.click(xLane2, g2b.rowY(await rowOf('SHIP')));
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.lockedElementIds?.vehicles || []).includes('SHIP');
    }).toBe(false);
    await page.getByRole('button', { name: 'Auto-ID', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.breakdownElements?.vehicles || []).find((e: any) => e.name === 'SHIP')?.boardId;
    }).toBe('3');

    // Sort drives the row list and stays view-only (no undo entry).
    const undoBtn = page.getByRole('button', { name: 'Undo (Cmd+Z)' });
    const beforeUndo = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
    await page.getByRole('button', { name: 'Sort', exact: true }).click();
    await page.getByRole('menuitem', { name: 'By Name' }).click();
    await expect.poll(rowNames).toEqual(['CAR', 'SHIP']);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(beforeUndo);
    await expect(undoBtn).toBeVisible();
  });

  test('Glide actions: View opens Element View, Delete removes, and the trailing phantom row adds', async ({ page }) => {
    await openSeededProject(page);
    await seedGlideVehicles(page);
    await openElementManagerForGlide(page, /Vehicles/);
    await switchToGlideView(page, 'vehicles');

    // View = left half of the fixed actions lane (info glyph); Delete = right half (trash glyph).
    let g = await glideGeo(page, 'vehicles');
    const actionsX = (fraction: number) => g.sr.x + g.markerW + g.widths[0] * fraction;
    await page.mouse.click(actionsX(0.25), g.rowY(0));
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible({ timeout: 5000 });
    await modal.getByRole('button', { name: 'Close', exact: true }).last().click();
    await expect(modal).toBeHidden();

    // Delete BOAT? Row0 is BOAT (By Name). Delete row0 -> BOAT removed; undo restores it.
    g = await glideGeo(page, 'vehicles');
    await page.mouse.click(actionsX(0.75), g.rowY(0));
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
    const addX = g.sr.x + g.markerW + g.widths[0] + g.widths[1] / 2;
    await page.mouse.click(addX, g.rowY(3));
    await expect.poll(async () => g.grid.getAttribute('data-glide-visible-rows')).toBe('4');
    const addEditor = page.locator('#portal textarea, #portal input').first();
    await expect(addEditor).toBeAttached({ timeout: 5000 });
    await addEditor.focus();
    await addEditor.fill('9');
    await addEditor.press('Enter');
    await expect(page.locator('#portal textarea, #portal input')).toHaveCount(0);

    // Name the new row: it commits through the buffer with the typed Board ID.
    await editGlideCell(page, 'vehicles', 3, 2, 'TUG');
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
    await openElementManagerForGlide(page, /Vehicles/);
    await switchToGlideView(page, 'vehicles');

    // Vehicles hit: jump scrolls/selects SHIP (row2 By Name) and flashes its row red.
    const search = page.locator('[data-search-input]');
    await search.click();
    await search.fill('SHIP');
    await page.locator('[data-search-item="vehicles::SHIP"]').click();
    await expect.poll(async () =>
      page.locator('[id^="glide-cell-"][aria-selected="true"]').evaluateAll(els => els.map(e => (e.textContent || '').trim())),
    { timeout: 5000 }).toContain('SHIP');
    await expect.poll(async () => {
      // SHIP row is row2 (By Name BOAT, CAR, SHIP); sample an unselected cell of its row.
      const px = await canvasPixel(page, 500, 36 + 2 * 34 + 17);
      return px ? px.slice(0, 3).join(',') : '';
    }, { timeout: 3000 }).toBe('254,226,226');
    await expect.poll(async () => {
      const px = await canvasPixel(page, 500, 36 + 2 * 34 + 17);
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
    await expect.poll(async () =>
      page.locator('[id^="glide-cell-"][aria-selected="true"]').evaluateAll(els => els.map(e => (e.textContent || '').trim())),
    { timeout: 5000 }).toContain(late.name);
  });

  test('cast Details columns are hidden by default in Glide, editable, and presets restore them', async ({ page }) => {
    await openSeededProject(page);
    await seedLeadCast(page);
    await openElementManagerForGlide(page, /Cast/);
    await switchToGlideView(page, 'cast');

    const openManageColumns = async () => {
      await page.getByRole('button', { name: /^View columns/ }).click();
      await page.getByRole('menuitem', { name: /Manage columns/ }).click();
      const dlg = page.getByRole('dialog').filter({ hasText: 'Manage columns' });
      await expect(dlg).toBeVisible();
      await dlg.getByRole('tab', { name: 'Columns' }).click();
      return dlg;
    };

    let dialog = await openManageColumns();
    const performerRow = dialog.locator('[data-glide-column-row="performer"]');
    await expect(performerRow).toHaveAttribute('data-column-visible', 'false');
    await performerRow.locator('label').click();
    await expect(performerRow).toHaveAttribute('data-column-visible', 'true');
    await dialog.getByRole('tab', { name: 'Presets' }).click();
    await dialog.getByLabel('Preset name').fill('Booking');
    await dialog.getByRole('button', { name: 'Save preset' }).click();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();

    // Edit the revealed performer cell (layout now: actions, boardId, name, performer, occ, …).
    await editGlideCell(page, 'cast', 0, 3, 'Jimmy Glide', [66, 96, 240, 150, 66, 104, 104, 80]);
    await expect.poll(async () => {
      const p: Project = await bridgeProject(page);
      return (p.castMembers || []).some((m: any) => m.performer === 'Jimmy Glide');
    }).toBe(true);

    // Personal preset is local to user/project/category and re-applies the revealed column.
    dialog = await openManageColumns();
    await expect(dialog.locator('[data-glide-column-row="performer"]')).toHaveAttribute('data-column-visible', 'true');
    await dialog.locator('[data-glide-column-row="performer"] label').click();
    await expect(dialog.locator('[data-glide-column-row="performer"]')).toHaveAttribute('data-column-visible', 'false');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();
    const glideStore = await page.evaluate(() => Object.entries(localStorage).find(([k]) => k.startsWith('glide-column-view:v1:')) ?? null);
    expect(glideStore?.[0]).toMatch(/element-manager(%3A|:)cast/);
    expect(glideStore?.[1]).toContain('Booking');

    await page.getByRole('button', { name: /^View columns/ }).click();
    await page.getByRole('menuitem', { name: 'Booking' }).click();
    dialog = await openManageColumns();
    await expect(dialog.locator('[data-glide-column-row="performer"]')).toHaveAttribute('data-column-visible', 'true');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();
  });

  test('whole-table copy parity: classic and Glide offer current-view + all-data columns over the same rows', async ({ page }) => {
    await openSeededProject(page);
    const lead = await seedLeadCast(page);
    for (const p of ['clipboard-read', 'clipboard-write']) {
      try { await page.context().grantPermissions([p], { origin: APP_URL }); } catch { /* unsupported */ }
    }
    await openElementManagerForGlide(page, /Cast/);
    const project: Project = await bridgeProject(page);
    const castCount = (project.castMembers || []).length;
    expect(castCount).toBeGreaterThan(0);

    const classicView = await copyTableScope(page, 'view');
    expect(classicView[0].slice(0, 3)).toEqual(['Board ID', 'Name', 'Occ']);
    expect(classicView[0]).not.toContain('Artiste');
    expect(classicView.length).toBe(castCount + 1);
    expect(classicView.some(r => r[0] === lead.id && r[1] === lead.name)).toBe(true);
    const classicAll = await copyTableScope(page, 'all');
    expect(classicAll[0]).toContain('Artiste');
    expect(classicAll[0]).toContain('Phone');
    expect(classicAll.length).toBe(castCount + 1);
    expect(classicAll.find(r => r[0] === lead.id && r[1] === lead.name)).toBeTruthy();

    await switchToGlideView(page, 'cast');
    const workLabel = (project.dayTypes || []).find((t: any) => t.key === 'work')?.label || 'Work';
    const glideView = await copyTableScope(page, 'view');
    expect(glideView[0]).toEqual(['Board ID', 'Name', 'Occ', 'Start Date', 'Finish Date', workLabel]);
    expect(glideView[0]).not.toContain('Artiste');
    expect(glideView.length).toBe(castCount + 1);
    expect(glideView.find(r => r[0] === lead.id && r[1] === lead.name)).toBeTruthy();
    const glideAll = await copyTableScope(page, 'all');
    expect(glideAll[0]).toContain('Artiste');
    expect(glideAll[0]).toContain('Phone');
    expect(glideAll[0]).toContain('Total Days');
    expect(glideAll.length).toBe(castCount + 1);
    // All-data copy carries the SAME columns and raw values as the classic table.
    expect(glideAll[0]).toEqual(classicAll[0]);
    expect(glideAll).toEqual(classicAll);
  });

  test('Glide paste rejects duplicate Board IDs, keeps Board-ID-only rows, and selects the lock-lane row (R4 #3/#10)', async ({ page }) => {
    await openSeededProject(page);
    await seedGlideVehicles(page);
    await openElementManagerForGlide(page, /Vehicles/);
    await switchToGlideView(page, 'vehicles');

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

    // Rows (By Name): BOAT (3), CAR (2), SHIP (1).
    // Valid paste into CAR's Board ID cell proves the target cell.
    let g = await glideGeo(page, 'vehicles');
    await page.mouse.click(g.colX(1), g.rowY(1));
    await waitForGlideCellSelected(page, glideCellId(2, 1));
    await paste('4');
    await expect.poll(async () => (await vehicle('CAR'))?.boardId, { timeout: 5000 }).toBe('4');

    // Duplicate Board ID paste (SHIP owns 1): rejected whole, CAR keeps 4.
    g = await glideGeo(page, 'vehicles');
    await page.mouse.click(g.colX(1), g.rowY(1));
    await waitForGlideCellSelected(page, glideCellId(2, 1));
    await paste('1');
    await expect.poll(async () => (await vehicle('CAR'))?.boardId, { timeout: 3000 }).toBe('4');
    const afterDupe: Project = await bridgeProject(page);
    expect((afterDupe.breakdownElements?.vehicles || []).filter((e: any) => e.boardId === '1')).toHaveLength(1);

    // Board-ID-only new row: pasting two rows from SHIP's Board ID cell edits
    // SHIP (5) and appends a new row carrying only boardId 6 (not dropped).
    g = await glideGeo(page, 'vehicles');
    await page.mouse.click(g.colX(1), g.rowY(2));
    await waitForGlideCellSelected(page, glideCellId(2, 2));
    await paste('5\n6');
    await expect.poll(async () => (await vehicle('SHIP'))?.boardId, { timeout: 5000 }).toBe('5');
    await expect.poll(async () => g.grid.getAttribute('data-glide-visible-rows')).toBe('4');
    // Name the new Board-ID-only row: it commits with its Board ID 6.
    const rowNames = () => page.locator('[id^="glide-cell-3-"]').evaluateAll(els =>
      els.filter(e => /^glide-cell-3-\d+$/.test(e.id)).map(e => (e.textContent || '').trim()),
    );
    await expect.poll(async () => (await rowNames()).length, { timeout: 5000 }).toBe(4);
    const newRow = (await rowNames()).findIndex(n => n === '');
    expect(newRow).toBeGreaterThanOrEqual(0);
    await editGlideCell(page, 'vehicles', newRow, 2, 'TUG');
    await expect.poll(async () => {
      const tug = await vehicle('TUG');
      return tug ? { name: tug.name, boardId: tug.boardId } : null;
    }, { timeout: 5000 }).toEqual({ name: 'TUG', boardId: '6' });
    await expect.poll(async () => (await rowNames()).includes('TUG'), { timeout: 5000 }).toBe(true);

    // Lock lane click selects its row/cell FIRST (Board ID cell of that row).
    g = await glideGeo(page, 'vehicles');
    const targetRow = (await rowNames()).indexOf('CAR');
    expect(targetRow).toBeGreaterThanOrEqual(0);
    // Move the selection elsewhere first.
    await page.mouse.click(g.colX(2), g.rowY(0));
    await waitForGlideCellSelected(page, glideCellId(3, 0));
    await page.mouse.click(g.sr.x + g.markerW + g.widths[0] + g.widths[1] - 10, g.rowY(targetRow));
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
    await openElementManagerForGlide(page, /Vehicles/);
    await switchToGlideView(page, 'vehicles');

    const g = await glideGeo(page, 'vehicles');
    await page.mouse.click(g.colX(2), g.rowY(1));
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
    await openElementManagerForGlide(page, /Vehicles/);
    await switchToGlideView(page, 'vehicles');

    // Drag a range across BOAT and CAR (rows 0-1), then context-menu Delete.
    const g = await glideGeo(page, 'vehicles');
    await page.mouse.move(g.colX(2), g.rowY(0));
    await page.mouse.down();
    await page.mouse.move(g.colX(2), g.rowY(1), { steps: 6 });
    await page.mouse.up();
    await waitForGlideCellSelected(page, glideCellId(3, 0));
    await page.mouse.click(g.colX(2), g.rowY(0), { button: 'right' });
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

  test('search jump selects rows by identity in Glide and Classic (R4 #18)', async ({ page }) => {
    await openSeededProject(page);
    await seedGlideVehicles(page);
    await openElementManagerForGlide(page, /Vehicles/);
    await switchToGlideView(page, 'vehicles');

    // Glide jump selects SHIP by stable row key.
    const search = page.locator('[data-search-input]');
    await search.click();
    await search.fill('SHIP');
    await page.locator('[data-search-item="vehicles::SHIP"]').click();
    await expect.poll(async () =>
      page.locator('[id^="glide-cell-"][aria-selected="true"]').evaluateAll(els => els.map(e => (e.textContent || '').trim())),
    { timeout: 5000 }).toContain('SHIP');

    // Classic jump selects the target row by identity (data-selected).
    await page.getByRole('button', { name: 'Classic', exact: true }).click();
    await expect(page.locator('table.manager-table')).toBeVisible();
    await search.click();
    await search.fill('CAR');
    await page.locator('[data-search-item="vehicles::CAR"]').click();
    await expect.poll(async () => page.locator('[data-manager-row="CAR"]').getAttribute('data-selected'), { timeout: 5000 }).toBe('true');
  });

  test('read-only locked project: both views disable edits/locks/trash/Add while View and search still work', async ({ page }) => {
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
    await openElementManagerForGlide(page, /Vehicles/);

    // Classic read-only: inputs readOnly, lock/trash/Add/Auto-ID disabled, View still live.
    await expect(page.getByRole('button', { name: 'Auto-ID', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Add Vehicles' })).toBeDisabled();
    const firstRow = page.locator('tbody tr').first();
    await expect(firstRow.locator('textarea[data-manager-name]')).toHaveJSProperty('readOnly', true);
    await expect(firstRow.locator('input[data-manager-board-id]')).toHaveJSProperty('readOnly', true);
    await expect(firstRow.locator('button[title*="Board ID"]')).toBeDisabled();
    await expect(firstRow.locator('button').last()).toBeDisabled();
    await firstRow.locator('button[title^="Element view"]').click();
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible({ timeout: 5000 });
    await modal.getByRole('button', { name: 'Close', exact: true }).last().click();
    await expect(modal).toBeHidden();

    // Glide read-only: no overlay editors, lock/delete inert, View live.
    await switchToGlideView(page, 'vehicles');
    await expect(page.getByRole('button', { name: 'Auto-ID', exact: true })).toBeDisabled();
    const before: Project = await bridgeProject(page);
    const vehiclesBefore = (before.breakdownElements?.vehicles || []).map((e: any) => e.name);
    const g = await glideGeo(page, 'vehicles');
    // Double-click the Name cell: no editor opens.
    await page.mouse.click(g.colX(2), g.rowY(0));
    await page.mouse.dblclick(g.colX(2), g.rowY(0));
    await page.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    await expect(page.locator('#portal textarea, #portal input')).toHaveCount(0);
    // Lock lane click is inert.
    await page.mouse.click(g.sr.x + g.markerW + g.widths[0] + g.widths[1] - 10, g.rowY(0));
    // Delete half click is inert.
    await page.mouse.click(g.sr.x + g.markerW + g.widths[0] * 0.75, g.rowY(0));
    // View half click still opens Element View.
    await page.mouse.click(g.sr.x + g.markerW + g.widths[0] * 0.25, g.rowY(0));
    const glideModal = page.getByRole('dialog');
    await expect(glideModal).toBeVisible({ timeout: 5000 });
    await glideModal.getByRole('button', { name: 'Close', exact: true }).last().click();
    await expect(glideModal).toBeHidden();
    const after: Project = await bridgeProject(page);
    expect((after.breakdownElements?.vehicles || []).map((e: any) => e.name)).toEqual(vehiclesBefore);
    expect(after.lockedElementIds?.vehicles || []).toEqual([]);
  });
});
