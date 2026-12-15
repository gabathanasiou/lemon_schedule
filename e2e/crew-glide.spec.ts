import { test, expect } from '@playwright/test';
import { openSeededProject, nameCell, openCrewGlide, openGlideCellEditor, glideCellId, waitForGlideCellSelected, clickSubmenuItem } from './helpers';

type AnyPage = any;

const crewState = (page: AnyPage) =>
  page.evaluate(() => {
    try {
      const key = Object.keys(localStorage).find(k => k.startsWith('lemon_schedule_project_v1'));
      if (!key) return null;
      const p = (window as any).__lemonSchedule.decodeProject(localStorage.getItem(key)!);
      return { crew: p.crew || {}, roles: (p.crewRoles || []).map((r: any) => r.key), roleLabels: Object.fromEntries((p.crewRoles || []).map((r: any) => [r.key, r.label])) };
    } catch { return null; }
  });

const memberCount = (page: AnyPage) => page.evaluate(() => {
  try {
    const key = Object.keys(localStorage).find(k => k.startsWith('lemon_schedule_project_v1'));
    if (!key) return 0;
    const p = (window as any).__lemonSchedule.decodeProject(localStorage.getItem(key)!);
    return Object.values(p.crew || {}).reduce((n: number, list: any) => n + list.length, 0);
  } catch { return 0; }
});

test.describe('Crew Glide', () => {
  test('range fill writes one value down the selected Name rows in one undo (roadmap 139)', async ({ page }) => {
    await openSeededProject(page);
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({ type: 'UPDATE_PROJECT', payload: { crew: {} } });
    });
    await expect.poll(() => memberCount(page)).toBe(0);

    await page.getByRole('button', { name: 'Production', exact: true }).click();
    await openCrewGlide(page);

    const isCoarse = () => page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
    test.skip(await isCoarse(), 'range-fill drag is a desktop (mouse) interaction');

    // Name column: row marker 50 + actions → its centre (desktop font 11 → header 36, row 34).
    const namePoint = async (row: number) => {
      const sr = await page.locator('.dvn-scroller').boundingBox();
      const size = await page.evaluate(() => {
        const v = parseFloat(localStorage.getItem('lemon_schedule_glide_font_size') || '');
        return Number.isFinite(v) ? v : 11;
      });
      const headerH = Math.round((36 * size) / 11);
      const rowH = Math.round((34 * size) / 11);
      const actionsW = Math.round((36 * size) / 11);
      const nameW = Math.round((200 * size) / 11);
      return { x: sr!.x + 50 + actionsW + nameW / 2, y: sr!.y + headerH + row * rowH + rowH / 2 };
    };
    const addMember = async (row: number, text: string) => {
      const p = await namePoint(row);
      // §E select-first open — the synthetic dblclick race lives in
      // `openGlideCellEditor` (docs/KNOWN-TEST-FAILURES.md). Name column td
      // = `glide-cell-2-{row}` (a11y col 1 = actions, row marker excluded).
      const input = await openGlideCellEditor(page, p, glideCellId(2, row));
      await input.fill(text);
      await input.press('Enter');
    };

    await addMember(0, 'A One');
    await addMember(1, 'B Two');
    await addMember(2, 'C Three');
    await expect.poll(() => memberCount(page), { timeout: 8000 }).toBe(3);
    const before = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());

    // Drag a 3-row range down the Name column, then overwrite with one value.
    const a = await namePoint(0);
    const c = await namePoint(2);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(c.x, c.y, { steps: 8 });
    await page.mouse.up();
    await page.keyboard.type('X');
    const input = page.locator('#portal textarea, #portal input').first();
    await expect(input).toBeAttached({ timeout: 4000 });
    await input.fill('X');
    await input.press('Enter');

    await expect.poll(async () => {
      const s: any = await crewState(page);
      return s!.crew[s!.roles[0]].map((p: any) => p.name);
    }, { timeout: 8000 }).toEqual(['X', 'X', 'X']);
    // The whole spread is ONE undo entry.
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(before + 1);
  });

  test('add via add-row, create roles in cells, sort, go-to-manager, CSV round trip @quarantine', async ({ page }) => {
    await openSeededProject(page);

    // The seed ships crew members — start from an empty crew (persisted).
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({ type: 'UPDATE_PROJECT', payload: { crew: {} } });
    });
    await expect.poll(() => memberCount(page)).toBe(0);

    await openCrewGlide(page);
    // Glide keeps the sidebar's chosen filter; All roles shows every role.
    await page.locator('[data-sidebar-row="__all__"]').click();
    
    // Unified manager toolbar (roadmap 434): Sort · Copy · View · More; the
    // standalone Edit dropdown, top Filter and Info button are gone.
    await expect(page.getByRole('button', { name: 'Sort ▾' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy ▾' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^View/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'More ▾' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Info', exact: true })).toHaveCount(0);
    await expect(page.locator('[data-glide-filter-root]')).toHaveCount(0);

    const isCoarse = () => page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
    const gridGeo = async () => {
      const scroller = page.locator('.dvn-scroller');
      const sr = await scroller.boundingBox();
      const coarse = await isCoarse();
      const fs = await page.evaluate(() => {
        const v = parseFloat(localStorage.getItem('lemon_schedule_glide_font_size') || '');
        return Number.isFinite(v) ? v : null;
      });
      const size = fs ?? (coarse ? 12.5 : 11);
      const headerH = Math.round((36 * size) / 11);
      const rowH = Math.round((34 * size) / 11);
      const markerW = coarse ? 72 : 50;
      const actionsW = Math.round(((coarse ? 48 : 36) * size) / 11);
      // Visible default columns: actions, Name, Role, Phone, Email, Role Categories.
      const widths = [actionsW, 200, 160, 130, 220, 220].map(w => Math.round((w * size) / 11));
      const colX = (i: number) => markerW + widths.slice(0, i).reduce((a, b) => a + b, 0) + widths[i] / 2;
      return { x: sr!.x, y: sr!.y, headerH, rowH, colX };
    };
    const tapAt = async (x: number, y: number, button: 'left' | 'right' = 'left') => {
      if (await isCoarse()) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y, { button });
    };
    const editCell = async (row: number, colIndex: number, text: string, opts: { addRow?: boolean } = {}) => {
      const g = await gridGeo();
      const x = g.x + g.colX(colIndex);
      const y = g.y + g.headerH + row * g.rowH + g.rowH / 2;
      if (opts.addRow) {
        // The trailing add row appends on the FIRST click/tap and opens the
        // clicked cell on the new row; do not double-click (it would toggle
        // the editor).
        if (await isCoarse()) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
        const editor = page.locator('#portal input, #portal textarea').first();
        await expect(editor).toBeAttached({ timeout: 5000 });
        await editor.focus();
      } else if (await isCoarse()) {
        // iPad: two taps open the editor; the mount settle keeps the first
        // keystroke off the canvas.
        await page.touchscreen.tap(x, y);
        await page.touchscreen.tap(x, y);
        await page.waitForTimeout(350);
      } else {
        // Desktop: the §E select-first open (openGlideCellEditor) — the
        // editor is attached (and focused) before the first keystroke.
        await openGlideCellEditor(page, { x, y }, glideCellId(colIndex + 1, row));
      }
      await page.keyboard.type(text, { delay: 30 });
      await page.keyboard.press('Enter');
    };

    // --- Add two members via the add-row Name cell (falls back to the first role) ---
    const base = await memberCount(page);
    await editCell(base, 1, 'ZED ZED', { addRow: true });
    await expect.poll(() => memberCount(page), { timeout: 8000 }).toBe(base + 1);
    await editCell(base + 1, 1, 'ALICE SMITH', { addRow: true });
    await expect.poll(() => memberCount(page), { timeout: 8000 }).toBe(base + 2);

    let st = await crewState(page);
    const firstRole = st!.roles[0];
    const secondRole = st!.roles[1];
    const secondRoleLabel = st!.roleLabels[secondRole];
    expect(st!.crew[firstRole].map((p: any) => p.name)).toEqual(['ZED ZED', 'ALICE SMITH']);

    // --- Add a third member and assign an EXISTING role from the add-row Role
    // cell (the Role picker is a fixed, department-grouped catalogue — new
    // roles come from the Crew Manager, not the grid) ---
    await editCell(base + 2, 2, secondRoleLabel, { addRow: true });
    await expect.poll(() => memberCount(page), { timeout: 8000 }).toBe(base + 3); // dedupe: exactly one member added
    expect((await crewState(page))!.roles).toEqual(st!.roles);

    // --- Move Alice to that role via her Role cell ---
    await editCell(1, 2, secondRoleLabel);
    await expect.poll(async () => {
      const s = await crewState(page);
      return s!.crew[secondRole]?.some((p: any) => p.name === 'ALICE SMITH') ?? false;
    }, { timeout: 8000 }).toBe(true);

    // --- Header right-click sort: Name A to Z sorts the table locally ---
    {
      const g = await gridGeo();
      await tapAt(g.x + g.colX(1), g.y + g.headerH / 2, 'right');
            await page.getByText('Sort A to Z', { exact: true }).click();
      // Empty sorts last; the sorted row order is local (project order is not rewritten).
      await tapAt(g.x + g.colX(1), g.y + g.headerH + g.rowH / 2);
      await waitForGlideCellSelected(page, glideCellId(2, 0));
      await expect(page.locator('#glide-cell-2-0')).toContainText('ALICE SMITH');
    }
    // The second role still holds the empty add-row member before Alice in project order.
    await expect.poll(async () => {
      const s = await crewState(page);
      return s!.crew[secondRole]?.map((p: any) => p.name) ?? [];
    }, { timeout: 8000 }).toEqual(['', 'ALICE SMITH']);

    // New members always land at the bottom (unless manually sorted)
    await editCell(base + 3, 1, 'BOTTOM PERSON', { addRow: true });
    await expect.poll(async () => {
      const s = await crewState(page);
      return s!.crew[firstRole]?.map((p: any) => p.name) ?? [];
    }, { timeout: 8000 }).toEqual(['ZED ZED', 'BOTTOM PERSON']);

    // --- Right-click a row -> Go to Crew Manager → role ---
    // Local A–Z rows: 0=Alice (second role), 1=Bottom Person, 2=Zed, 3=empty
    {
      const g = await gridGeo();
      await tapAt(g.x + g.colX(1), g.y + g.headerH + g.rowH / 2, 'right');
            const item = page.getByText(`Go to Crew Manager → ${secondRoleLabel}`, { exact: true });
      await expect(item).toBeVisible();
      await item.click();
    }
    // Lands on the Crew manager with that role selected
    await expect(page.getByText('Roles', { exact: true })).toBeVisible();
    await expect(page.locator('button[aria-current="true"]', { hasText: secondRoleLabel })).toBeVisible();
    await expect(nameCell(page, 'ALICE SMITH')).toBeVisible();

    // --- Back to the glide: CSV export lives under More → Import / Export ---
    await openCrewGlide(page);
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'More ▾' }).click();
    await clickSubmenuItem(
      page,
      page.getByRole('menuitem', { name: 'Import / Export' }),
      page.getByRole('menuitem', { name: 'Export Crew to CSV' }),
    );
    const download = await downloadPromise;
    const csvPath = await download.path();
    const csvText = (await import('node:fs')).readFileSync(csvPath!, 'utf8');
    expect(csvText.split('\n')[0]).toBe('Role,Name,Phone,Email');
    expect(csvText).toContain(`"${secondRoleLabel}","ALICE SMITH"`);

    // --- CSV import: new role + members merge ---
    const importCsv = [
      'Role,Name,Phone,Email',
      'Green Team,Stunt One,555-0001,stunt@test.com',
      'Green Team,Stunt Two,,stunt2@test.com',
      'Grip,ALICE SMITH,555-9999,alice@new.test',
    ].join('\n');
    const [fileChooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      (async () => {
        await page.getByRole('button', { name: 'More ▾' }).click();
        await clickSubmenuItem(
          page,
          page.getByRole('menuitem', { name: 'Import / Export' }),
          page.getByRole('menuitem', { name: 'Import Crew CSV' }),
        );
      })(),
    ]);
    await fileChooser.setFiles({
      name: 'crew-import.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(importCsv, 'utf8'),
    });
    await expect(page.getByRole('heading', { name: 'Import Crew CSV' })).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('3 crew members')).toBeVisible();
    await expect(page.getByText('Green Team', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    
    await expect.poll(async () => {
      const s = await crewState(page);
      return s!.roles.includes('greenteam');
    }, { timeout: 8000 }).toBe(true);
    await expect.poll(async () => {
      const s = await crewState(page);
      const stunt = s!.crew['greenteam'];
      return stunt?.map((p: any) => p.name) ?? [];
    }, { timeout: 8000 }).toEqual(['STUNT ONE', 'STUNT TWO']);
    // Merge: Alice's phone/email updated from the import (non-empty values)
    await expect.poll(async () => {
      const s = await crewState(page);
      return s!.crew['grip']?.find((p: any) => p.name === 'ALICE SMITH');
    }, { timeout: 8000 }).toEqual(expect.objectContaining({ phone: '555-9999', email: 'alice@new.test' }));

    // --- Strict MULTI cell: a stray key keeps the committed categories ---
    // Role Categories edits as a multi-select: typing a key to open the
    // cell is a search query, never a replacement for the committed list.
    const firstRoleKey = (await crewState(page))!.roles[0];
    await page.locator(`[data-sidebar-row="${firstRoleKey}"]`).click();
    // The sidebar role jump filters + selects the role's first record on a
    // rAF; wait for that selection to settle before clicking a grid cell
    // (otherwise the jump can overwrite the cell selection we just made).
    await expect.poll(async () =>
      page.locator('[id^="glide-cell-"][aria-selected="true"]').evaluateAll(els => els.map(e => e.id)),
    { timeout: 5000 }).toContain('glide-cell-2-0');
    await page.evaluate((role) => {
      (window as any).__lemonSchedule.dispatch({
        type: 'SET_CREW_ROLE_CATEGORIES',
        payload: { key: role, categories: ['cast', 'set'] },
      });
    }, firstRoleKey);
    const roleCats = () => page.evaluate((role) => {
      const p = (window as any).__lemonSchedule.getProject();
      const r = (p.crewRoles || []).find((x: any) => x.key === role);
      return r?.categories ?? null;
    }, firstRoleKey);
    {
      const g = await gridGeo();
      const catsX = g.x + g.colX(5);
      const nameX = g.x + g.colX(1);
      const y0 = g.y + g.headerH + g.rowH / 2;
      await page.mouse.click(catsX, y0);
      await waitForGlideCellSelected(page, glideCellId(6, 0));
      await page.keyboard.type('zz');
      await expect(page.locator('[data-search-panel]')).toContainText('No matches');
      await page.mouse.click(nameX, y0);
      await expect.poll(roleCats).toEqual(['cast', 'set']);

      // A full catalogue value still REPLACES the cell (normal table
      // behaviour) — only an unknown query is protected.
      await page.mouse.click(catsX, y0);
      await waitForGlideCellSelected(page, glideCellId(6, 0));
      await page.keyboard.type('Sound');
      await page.mouse.click(nameX, y0);
      await expect.poll(roleCats).toEqual(['sound']);
    }
  });

  test('Delete and Cut clear once (one undo entry, no Glide double-commit) (R3 #1)', async ({ page }) => {
    await openSeededProject(page);
    // Controlled 2-row crew so geometry/values are seed-agnostic and stable.
    const roleKey = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const role = (p.crewRoles || [])[0]?.key;
      b.dispatch({
        type: 'UPDATE_PROJECT',
        payload: {
          crew: {
            [role]: [
              { id: 'e2e-clear-1', name: 'CLEAR ONE', phone: '555-0101', email: 'one@test.com' },
              { id: 'e2e-clear-2', name: 'CUT TWO', phone: '555-0102', email: 'two@test.com' },
            ],
          },
          crewOrder: ['e2e-clear-1', 'e2e-clear-2'],
        },
      });
      return role as string;
    });
    expect(roleKey).toBeTruthy();
    await openCrewGlide(page);

    const isCoarse = () => page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
    const geo = async () => {
      const sr = await page.locator('.dvn-scroller').boundingBox();
      const coarse = await isCoarse();
      const fs = await page.evaluate(() => {
        const v = parseFloat(localStorage.getItem('lemon_schedule_glide_font_size') || '');
        return Number.isFinite(v) ? v : null;
      });
      const size = fs ?? (coarse ? 12.5 : 11);
      const headerH = Math.round((36 * size) / 11);
      const rowH = Math.round((34 * size) / 11);
      const markerW = coarse ? 72 : 50;
      const actionsW = Math.round(((coarse ? 48 : 36) * size) / 11);
      // Visible default columns: actions, Name, Role, Phone, Email, Role Categories.
      const widths = [actionsW, 200, 160, 130, 220, 220].map(w => Math.round((w * size) / 11));
      const colX = (i: number) => markerW + widths.slice(0, i).reduce((a, b) => a + b, 0) + widths[i] / 2;
      return { x: sr!.x, y: sr!.y, headerH, rowH, colX };
    };
    const cellPoint = async (row: number, colIndex: number) => {
      const g = await geo();
      return { x: g.x + g.colX(colIndex), y: g.y + g.headerH + row * g.rowH + g.rowH / 2 };
    };
    const selectCell = async (row: number, colIndex: number) => {
      const p = await cellPoint(row, colIndex);
      await page.mouse.click(p.x, p.y);
      // Crew glide has a row-marker column: a11y col = app col + 1.
      await waitForGlideCellSelected(page, glideCellId(colIndex + 1, row));
    };
    const person = (id: string) => page.evaluate((pid) => {
      const p = (window as any).__lemonSchedule.getProject();
      return Object.values(p.crew || {}).flat().find((x: any) => x.id === pid) as any;
    }, id);

    // Delete on a Phone cell (col 3: actions/name/role/phone/email/categories):
    // exactly ONE undo entry and no second per-cell Glide commit.
    const past0 = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
    await selectCell(0, 3);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await person('e2e-clear-1'))?.phone, { timeout: 5000 }).toBe('');
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(past0 + 1);
    await page.evaluate(() => new Promise<void>(resolve => setTimeout(resolve, 120)));
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(past0 + 1);

    // Cut on a Name cell (col 1) also clears in one batched commit.
    const past1 = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
    await selectCell(1, 1);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+x' : 'Control+x');
    await expect.poll(async () => (await person('e2e-clear-2'))?.name, { timeout: 5000 }).toBe('');
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(past1 + 1);
  });
});

test('sidebar role filter narrows the crew grid and All roles restores every row (roadmap 172/434)', async ({ page }) => {
  await openSeededProject(page);
  await openCrewGlide(page);
  const grid = page.locator('[data-presence-grid="crew-glide"]');

  // Pick a role with some but not all crew members — seed-agnostic.
  const probe = await page.evaluate(() => {
    const p = (window as any).__lemonSchedule.getProject();
    const counts: Record<string, number> = {};
    for (const r of p.crewRoles || []) counts[r.key] = ((p.crew || {})[r.key] || []).length;
    const total = Object.values(counts).reduce((a, n) => a + n, 0);
    const role = (p.crewRoles || []).find((r: any) => counts[r.key] > 0 && counts[r.key] < total);
    return role ? { key: role.key as string, count: counts[role.key], total } : null;
  });
  test.skip(!probe, 'seed needs a role with a partial crew count');

  // All roles shows everyone.
  await page.locator('[data-sidebar-row="__all__"]').click();
  await expect(page.locator('[data-sidebar-row="__all__"]')).toHaveAttribute('aria-current', 'true');
  await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows')), { timeout: 5000 }).toBe(probe!.total);

  // Selecting a role filters the grid to only that role's members.
  await page.locator(`[data-sidebar-row="${probe!.key}"]`).click();
  await expect(page.locator(`[data-sidebar-row="${probe!.key}"]`)).toHaveAttribute('aria-current', 'true');
  await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows')), { timeout: 5000 }).toBe(probe!.count);

  // All roles restores every row and nothing was deleted.
  await page.locator('[data-sidebar-row="__all__"]').click();
  await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows')), { timeout: 5000 }).toBe(probe!.total);
  const membersAfter = await page.evaluate(() =>
    Object.values((window as any).__lemonSchedule.getProject().crew || {}).flat().length);
  expect(membersAfter).toBe(probe!.total);
});

test('Crew Glide Per is a single-select Hour/Day/Flat picker opened from its chevron lane (RM-434)', async ({ page }) => {
  await openSeededProject(page);
  const roleKey = await page.evaluate(() => {
    const b = (window as any).__lemonSchedule;
    const p = b.getProject();
    const role = p.crewRoles[0].key;
    const person = {
      id: 'pay-picker-1', name: 'PAY PICKER', phone: '555-0100', email: 'pay@test.com',
      rateCents: 50000, rateUnit: 'day', guaranteeHours: 10,
    };
    b.dispatch({ type: 'UPDATE_PROJECT', payload: { crew: { [role]: [person] }, crewOrder: [person.id] } });
    return role as string;
  });
  const person = () => page.evaluate((role) => {
    const p = (window as any).__lemonSchedule.getProject();
    return ((p.crew || {})[role] || []).find((x: any) => x.id === 'pay-picker-1') as any;
  }, roleKey);

  await openCrewGlide(page);
  await page.locator('[data-sidebar-row="__all__"]').click();

  // Show the hidden Pay > Per column (and hide Role Categories so it fits without scrolling).
  await page.getByRole('button', { name: /^View/ }).first().click();
  await page.getByRole('menuitem', { name: /Manage columns/ }).click();
  const dialog = page.getByRole('dialog').filter({ has: page.locator('[data-glide-column-manager]') });
  await expect(dialog).toBeVisible();
  const perRow = dialog.locator('[data-glide-column-row="rateUnit"]');
  await expect(perRow).toHaveAttribute('data-column-visible', 'false');
  await dialog.locator('[data-glide-column-row="categories"] label').click();
  await perRow.locator('label').click();
  await expect(perRow).toHaveAttribute('data-column-visible', 'true');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();

  const isCoarse = () => page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
  const perLanePoint = async () => {
    const sr = await page.locator('.dvn-scroller').boundingBox();
    const coarse = await isCoarse();
    const fs = await page.evaluate(() => {
      const v = parseFloat(localStorage.getItem('lemon_schedule_glide_font_size') || '');
      return Number.isFinite(v) ? v : null;
    });
    const size = fs ?? (coarse ? 12.5 : 11);
    const headerH = Math.round((36 * size) / 11);
    const rowH = Math.round((34 * size) / 11);
    const markerW = coarse ? 72 : 50;
    const widths = [coarse ? 48 : 36, 200, 160, 130, 220, 90].map(w => Math.round((w * size) / 11));
    const right = sr!.x + markerW + widths.reduce((a, b) => a + b, 0);
    return {
      x: right - Math.round((12 * size) / 11),
      y: sr!.y + headerH + rowH / 2,
      bodyX: right - widths[widths.length - 1] / 2,
      yBody: sr!.y + headerH + rowH / 2,
    };
  };

  const openPerPicker = async () => {
    const p = await perLanePoint();
    await page.mouse.click(p.x, p.y);
    const panel = page.locator('[data-search-panel]');
    await expect(panel).toBeVisible();
    return panel;
  };

  // One click on the painted chevron lane opens the single-value catalogue.
  let panel = await openPerPicker();
  await expect(panel.getByRole('option', { name: 'Hour', exact: true })).toBeVisible();
  await panel.getByRole('option', { name: 'Hour', exact: true }).click();
  await expect.poll(async () => (await person())?.rateUnit).toBe('hour');
  await expect(page.locator('#glide-cell-6-0')).toContainText('Hour');

  // Choosing another option REPLACES it (never a comma list) and commits.
  const secondPickerAt = await page.evaluate(() => Date.now());
  panel = await openPerPicker();
  await panel.getByRole('option', { name: 'Flat', exact: true }).click();
  await expect.poll(async () => (await person())?.rateUnit).toBe('flat');

  // Glide treats any two pointerups on the same cell <500ms apart as one
  // double-click (see openGlideCellEditor). Pace the body click past that
  // window so it selects the cell instead of reopening the picker overlay —
  // otherwise Delete goes to the overlay input and never reaches the grid.
  await page.waitForFunction((t) => Date.now() - t >= 650, secondPickerAt, { polling: 50 });
  const p = await perLanePoint();
  await page.mouse.click(p.bodyX, p.yBody);
  await waitForGlideCellSelected(page, glideCellId(6, 0));
  await page.keyboard.press('Delete');
  await expect.poll(async () => !(await person())?.rateUnit).toBe(true);
});
