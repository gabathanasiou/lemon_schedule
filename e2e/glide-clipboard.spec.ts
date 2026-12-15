import { test, expect } from '@playwright/test';
import {
  openSeededProject, APP_URL, openCrewGlide, openCallTimesSection,
  seedLeadCast, bridgeProject, waitForGlideCellSelected, glideCellId,
} from './helpers';

/**
 * Glide Breakdown copy/cut/paste must behave 1:1 on iPad (touch + hardware
 * keyboard) and desktop:
 *  - Context menu Copy/Cut/Paste (row-marker tap on iPad, right-click desktop)
 *  - Physical keyboard Cmd/Ctrl+C/X/V with a selected cell
 *
 * iPad project = WebKit + iPad Pro 11 touch. A Magic Keyboard is emulated by
 * stubbing the hover/fine media queries the app uses for hardware-keyboard
 * detection (primary pointer stays coarse/touch — the broken path where
 * tapping the grid never focuses the canvas, which is exactly why Glide's own
 * shortcuts are dead there).
 */
test.describe('Glide Breakdown clipboard', () => {
  test.beforeEach(async ({ page, browserName }) => {
    for (const p of ['clipboard-read', 'clipboard-write']) {
      try {
        await page.context().grantPermissions([p], { origin: APP_URL });
      } catch {
        /* unsupported permission — skip */
      }
    }
    if (browserName === 'webkit') {
      await page.addInitScript(() => {
        const real = window.matchMedia.bind(window);
        const TRUE_QUERIES = new Set(['(any-hover: hover)', '(any-pointer: fine)', '(hover: hover)', '(pointer: fine)']);
        window.matchMedia = (q: string): MediaQueryList => {
          if (TRUE_QUERIES.has(q)) {
            return {
              matches: true,
              media: q,
              onchange: null,
              addListener() {},
              removeListener() {},
              addEventListener() {},
              removeEventListener() {},
              dispatchEvent: () => false,
            } as unknown as MediaQueryList;
          }
          return real(q);
        };
      });
    }
  });

  const openGlide = async (page: any) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Glide Breakdown' }).click();
    };

  const isCoarse = (page: any) => page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);

  /** Geometry of grid cells, recomputed like the app does from its font size. */
  const gridGeo = async (page: any) => {
    const scroller = page.locator('.dvn-scroller');
    const sr = await scroller.boundingBox();
    const coarse = await isCoarse(page);
    const fs = await page.evaluate(() => {
      const v = parseFloat(localStorage.getItem('lemon_schedule_glide_font_size') || '');
      return Number.isFinite(v) ? v : null;
    });
    const size = fs ?? (coarse ? 12.5 : 11);
    const headerH = Math.round((36 * size) / 11);
    const rowH = Math.round((34 * size) / 11);
    // Column 0 is sceneNumber (60 wide); the old per-row actions column is gone.
    return { x: sr!.x, y: sr!.y, headerH, rowH, markerW: coarse ? 72 : 50, colW: Math.round((60 * size) / 11) };
  };

  const tapAt = async (page: any, x: number, y: number, button: 'left' | 'right' = 'left') => {
    if (await isCoarse(page)) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y, { button });
  };

  const tapRowMarker = async (page: any, row: number) => {
    const g = await gridGeo(page);
    const coarse = await isCoarse(page);
    if (coarse) {
      await page.touchscreen.tap(g.x + g.markerW / 2, g.y + g.headerH + row * g.rowH + g.rowH / 2);
    } else {
      await page.mouse.click(g.x + g.markerW / 2, g.y + g.headerH + row * g.rowH + g.rowH / 2, { button: 'right' });
    }
    };

  const tapCell = async (page: any, row: number, colIndex: number) => {
    const g = await gridGeo(page);
    await tapAt(page, g.x + g.markerW + colIndex * g.colW + g.colW / 2, g.y + g.headerH + row * g.rowH + g.rowH / 2);
    };

  const clipRead = (page: any) =>
    page.evaluate(async () => {
      try {
        return await navigator.clipboard.readText();
      } catch (e: any) {
        return `ERROR:${e?.name ?? e}`;
      }
    });

  const clipWrite = (page: any, text: string) =>
    page.evaluate(async (t) => {
      try {
        await navigator.clipboard.writeText(t);
        return 'ok';
      } catch (e: any) {
        return `ERROR:${e?.name ?? e}`;
      }
    }, text);

  const sceneData = (page: any, row: number) =>
    page.evaluate((r) => {
      try {
        const key = Object.keys(localStorage).find(k => k.startsWith('lemon_schedule_project_v1'));
        if (!key) return null;
        const project = (window as any).__lemonSchedule.decodeProject(localStorage.getItem(key)!);
        const s = project.scenes?.[r];
        return s ? { num: s.sceneNumber, set: s.set, pages: s.pageCount } : null;
      } catch { return null; }
    }, row);

  /** Waits for the debounced localStorage save to land (poll instead of sleep). */
  const expectSceneNum = async (page: any, row: number, num: string) => {
    await expect.poll(async () => (await sceneData(page, row))?.num, { timeout: 8000 }).toBe(num);
  };

  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /** Builds the clipboard regex for the FIRST scene row from the live project
   *  (seed-agnostic). Row layout: `num pages <scriptDay> intExt set location
   *  dayNight …` — scriptDay/location may be empty. */
  const firstRowClip = (page: any) => page.evaluate(() => {
    const p = (window as any).__lemonSchedule.getProject();
    const s = p.scenes[0];
    return {
      num: String(s.sceneNumber),
      pages: String(s.pageCount || ''),
      intExt: s.intExt || '',
      set: s.set || '',
      dayNight: s.dayNight || '',
    };
  });

  const FIRST_ROW_RE = (c: { num: string; pages: string; intExt: string; set: string; dayNight: string }) =>
    new RegExp(`^${esc(c.num)}\\t${esc(c.pages)}\\t[^\\t]*\\t${esc(c.intExt)}\\t${esc(c.set)}\\t[^\\t]*\\t${esc(c.dayNight)}\\t`);

  test('CTX: Copy row', async ({ page }) => {
    await openGlide(page);
    const first = await firstRowClip(page);
    await tapRowMarker(page, 0);
    const copyItem = page.getByText('Copy', { exact: true }).last();
    await expect(copyItem).toBeVisible();
    await copyItem.click();
        await expect.poll(() => clipRead(page), { timeout: 5000 }).toMatch(FIRST_ROW_RE(first));
  });

  test('CTX: Cut row clears it and copies to clipboard', async ({ page }) => {
    await openGlide(page);
    const first = await firstRowClip(page);
    await tapRowMarker(page, 0);
    const cutItem = page.getByText('Cut', { exact: true }).last();
    await expect(cutItem).toBeVisible();
    await cutItem.click();
        await expect.poll(() => clipRead(page), { timeout: 5000 }).toMatch(FIRST_ROW_RE(first));
    await expectSceneNum(page, 0, '');
  });

  test('CTX: Paste overwrites the row', async ({ page }) => {
    await openGlide(page);
    expect(await clipWrite(page, '42\t2\tEXT\tCITY STREET\tDAY\tA pasted row\t9\t')).toBe('ok');
    await tapRowMarker(page, 0);
    const pasteItem = page.getByText('Paste', { exact: true }).last();
    await expect(pasteItem).toBeVisible();
    await pasteItem.click();
    await expectSceneNum(page, 0, '42');
  });

  test('CTX: Copy then Paste round-trips', async ({ page }) => {
    await openGlide(page);
    await tapRowMarker(page, 0);
    await page.getByText('Copy', { exact: true }).last().click();
    await tapRowMarker(page, 1);
    await page.getByText('Paste', { exact: true }).last().click();
    const src = await sceneData(page, 0);
    await expect.poll(async () => (await sceneData(page, 1))?.num, { timeout: 8000 }).toBe(src?.num);
    await expect.poll(async () => (await sceneData(page, 1))?.set, { timeout: 8000 }).toBe(src?.set);
  });

  test('KB: Cmd+C copies the focused cell', async ({ page }) => {
    await openGlide(page);
    const first = await firstRowClip(page);
    await tapCell(page, 0, 0);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+c' : 'Control+c');
        await expect.poll(() => clipRead(page), { timeout: 5000 }).toBe(first.num);
  });

  test('KB: Cmd+V pastes into the focused cell', async ({ page }) => {
    await openGlide(page);
    expect(await clipWrite(page, '42\t2\tEXT\tCITY STREET\tDAY\tA pasted row\t9\t')).toBe('ok');
    await tapCell(page, 0, 0);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
    await expectSceneNum(page, 0, '42');
  });

  test('KB: Cmd+X cuts the focused cell', async ({ page }) => {
    await openGlide(page);
    const first = await firstRowClip(page);
    await tapCell(page, 0, 0);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+x' : 'Control+x');
        await expect.poll(() => clipRead(page), { timeout: 5000 }).toBe(first.num);
    await expectSceneNum(page, 0, '');
  });

  test('KB: native paste event path also works (clipboardData)', async ({ page }) => {
    await openGlide(page);
    await tapCell(page, 0, 0);
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData('text/plain', '77\t1\tINT\tOFFICE\tNIGHT\tPasted via event\t3\t');
      const evt = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      document.dispatchEvent(evt);
    });
    await expectSceneNum(page, 0, '77');
  });

  // ---- Roadmap 403: whole-table copy (current view + all data columns) -----

  const parseTsv = (text: string): string[][] => {
    const out: string[][] = [];
    let row: string[] = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
        } else field += ch;
      } else if (ch === '"' && field === '') {
        quoted = true;
      } else if (ch === '\t') {
        row.push(field); field = '';
      } else if (ch === '\n') {
        row.push(field); out.push(row); row = []; field = '';
      } else field += ch;
    }
    row.push(field);
    out.push(row);
    return out;
  };

  const clipReadBoth = (page: any) =>
    page.evaluate(async () => {
      const out: { text?: string; html?: string; error?: string } = {};
      try {
        if (navigator.clipboard?.read) {
          const items = await navigator.clipboard.read();
          for (const item of items) {
            if (item.types.includes('text/plain')) out.text = await (await item.getType('text/plain')).text();
            if (item.types.includes('text/html')) out.html = await (await item.getType('text/html')).text();
          }
        }
      } catch (e: any) {
        out.error = String(e?.name ?? e);
      }
      return out;
    });

  const openViewMenu = async (page: any, scope?: any) => {
    const root = scope ?? page;
    await root.getByRole('button', { name: /^View/ }).first().click();
    await expect(page.getByRole('menuitem', { name: /Manage columns/ })).toBeVisible();
  };
  const openCopyMenu = async (page: any) => {
    await page.locator('[data-copy-table-trigger]').click();
    await expect(page.getByRole('menuitem', { name: /Copy table \(current view\)/ })).toBeVisible();
  };
  const openBreakdownCopyMenu = async (page: any) => {
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Copy table' }).click();
    await expect(page.getByRole('menuitem', { name: /Copy table \(current view\)/ })).toBeVisible();
  };
  /** Click a row in the already-open Copy table flyout. The flyout flips to
   *  the left of the More menu; a single mouse teleport from the parent row
   *  leaves Radix's submenu grace direction unset and closes the flyout, so
   *  traverse the gap in steps like a real pointer. */
  const clickBreakdownSubmenuItem = async (page: any, item: any) => {
    const trigger = page.getByRole('menuitem', { name: 'Copy table', exact: true });
    const tb = await trigger.boundingBox();
    const box = await item.boundingBox();
    if (tb) await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
    if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
    await item.click();
  };
  const openElementManagerGlideCast = async (page: any) => {
    await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
    await page.getByRole('button', { name: 'Element Manager' }).click();
    await page.locator('aside').getByRole('button', { name: /Cast/ }).click();
    await expect(page.locator('[data-presence-grid="element-manager:cast"]')).toBeVisible({ timeout: 8000 });
  };
  const rowWord = (n: number) => `${n} ${n === 1 ? 'row' : 'rows'}`;

  const clickMenuItem = async (page: any, name: RegExp) => {
    await page.getByRole('menuitem', { name }).click();
  };

  test('Copy table on a full-height Glide shell: current view, category scope, hidden/reordered columns, all data columns + HTML', async ({ page }) => {
    await openSeededProject(page);
    await openCrewGlide(page);
    const grid = page.locator('[data-presence-grid="crew-glide"]');
    await expect(grid).toBeVisible();
    // Unified Crew Glide filters by the sidebar role; All roles shows everyone.
    await page.locator('[data-sidebar-row="__all__"]').click();
    await expect.poll(async () => Number(await grid.getAttribute('data-glide-total-rows'))).toBeGreaterThan(0);
    const total = Number(await grid.getAttribute('data-glide-total-rows'));
    expect(total).toBeGreaterThan(0);
    expect(Number(await grid.getAttribute('data-glide-visible-rows'))).toBe(total);

    // Current view: headers + all rows, in view order, no action columns.
    await openCopyMenu(page);
    const viewItem = page.getByRole('menuitem', { name: /Copy table \(current view\)/ });
    await expect(viewItem).toContainText(rowWord(total));
    await viewItem.click();
    await expect.poll(() => clipRead(page)).toContain('Name\tRole\tPhone\tEmail\tRole Categories');
    const fullTsv = await clipRead(page);
    const fullRows = parseTsv(fullTsv);
    expect(fullRows[0]).toEqual(['Name', 'Role', 'Phone', 'Email', 'Role Categories']);
    expect(fullRows.length).toBe(total + 1);
    expect(fullRows.every(r => r.length === 5)).toBe(true);

    // Category scope: choosing a sidebar role narrows the copied rows to that role.
    const probe = await page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      const counts: Record<string, number> = {};
      for (const r of p.crewRoles || []) counts[r.key] = ((p.crew || {})[r.key] || []).length;
      const totalCrew = Object.values(counts).reduce((a, n) => a + n, 0);
      const role = (p.crewRoles || []).find((r: any) => counts[r.key] > 0 && counts[r.key] < totalCrew);
      return role ? { key: role.key as string, label: role.label as string, count: counts[role.key] } : null;
    });
    test.skip(!probe, 'seed needs a role with a partial crew count');
    await page.locator(`[data-sidebar-row="${probe!.key}"]`).click();
    await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows'))).toBe(probe!.count);
    await openCopyMenu(page);
    const scopedItem = page.getByRole('menuitem', { name: /Copy table \(current view\)/ });
    await expect(scopedItem).toContainText(rowWord(probe!.count));
    await scopedItem.click();
    await expect.poll(async () => parseTsv(await clipRead(page)).length).toBe(probe!.count + 1);
    const scopedRows = parseTsv(await clipRead(page));
    expect(scopedRows[0]).toEqual(['Name', 'Role', 'Phone', 'Email', 'Role Categories']);
    for (const row of scopedRows.slice(1)) {
      expect(row[1]).toBe(probe!.label);
    }
    await page.locator('[data-sidebar-row="__all__"]').click();
    await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows'))).toBe(total);

    // Reorder Phone via the drag grip and hide Role on the Columns page:
    // current view reflects the new order/visibility; all data columns restores Role.
    await openViewMenu(page);
    await clickMenuItem(page, /Manage columns/);
    const dialog = page.getByRole('dialog').filter({ has: page.locator('[data-glide-column-manager]') });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('tab')).toHaveCount(0);
    await expect(dialog.locator('[data-glide-column-list]')).toBeVisible();
    await expect(dialog.locator('[data-glide-current-view-trigger]')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Move Phone up' })).toHaveCount(0);
    const phoneGrip = dialog.getByRole('button', { name: 'Drag Phone to reorder' });
    await expect(phoneGrip).toBeVisible();
    await phoneGrip.focus();
    await page.keyboard.press('ArrowUp');
    await expect.poll(async () => dialog.locator('[data-glide-order-row]').evaluateAll(els => els.map(e => e.getAttribute('data-glide-order-row'))))
      .toEqual(['name', 'phone', 'role', 'email', 'categories', 'rate', 'rateUnit', 'guarantee']);
    await dialog.locator('[data-glide-column-row="role"] label').click();
    await expect(dialog.locator('[data-glide-column-row="role"]')).toHaveAttribute('data-column-visible', 'false');
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();

    await openCopyMenu(page);
    const viewAfter = page.getByRole('menuitem', { name: /Copy table \(current view\)/ });
    const allAfter = page.getByRole('menuitem', { name: /Copy all data columns/ });
    await expect(allAfter).toContainText('4 hidden');
    await expect(viewAfter).toContainText(rowWord(total));
    await viewAfter.click();
    await expect.poll(async () => parseTsv(await clipRead(page))[0]).toEqual(['Name', 'Phone', 'Email', 'Role Categories']);
    const reordered = parseTsv(await clipRead(page));
    expect(reordered.length).toBe(total + 1);
    expect(reordered.every(r => r.length === 4)).toBe(true);

    await openCopyMenu(page);
    await clickMenuItem(page, /Copy all data columns/);
    await expect.poll(async () => parseTsv(await clipRead(page))[0].includes('Role')).toBe(true);
    const allRows = parseTsv(await clipRead(page));
    expect(allRows.length).toBe(total + 1);
    expect(allRows[0]).toHaveLength(8);
    const roleIdx = allRows[0].indexOf('Role');
    expect(roleIdx).toBeGreaterThanOrEqual(0);
    expect(allRows.slice(1).every(r => r[roleIdx].length > 0)).toBe(true);
    const both = await clipReadBoth(page);
    expect(both.text).toContain('\t');
    expect(both.html ?? '').toContain('<table');
    expect(both.html ?? '').toContain('<th>Role</th>');
    // Whole-table copy performs no store edits / undo entries.
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(0);
  });

  test('Copy table on a full Glide grid with View controls: hidden columns, calculated cells and virtualised rows', async ({ page }) => {
    await openSeededProject(page);
    const lead = await seedLeadCast(page);
    await openElementManagerGlideCast(page);
    const grid = page.locator('[data-presence-grid="element-manager:cast"]');
    await expect(grid).toBeVisible();
    const project = await bridgeProject(page);
    const castCount = (project.castMembers || []).length;
    expect(castCount).toBeGreaterThan(0);
    const expectedLeadOcc = project.scenes.filter((scene: any) =>
      String(scene.cast || '').split(',').map((id: string) => id.trim()).includes(lead.id),
    ).length;
    expect(expectedLeadOcc).toBeGreaterThan(0);

    // Whole-table Copy lives once in the Element Manager toolbar (not repeated
    // in the View menu); the View menu still owns Manage columns.
    const openElementCopyMenu = async () => {
      await page.locator('[data-copy-table-trigger]').click();
      await expect(page.getByRole('menuitem', { name: /Copy table \(current view\)/ })).toBeVisible();
    };
    await page.getByRole('button', { name: /^View columns/ }).click();
    await expect(page.getByRole('menuitem', { name: /Copy table \(current view\)/ })).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Current view: virtualised rows are all copied; default order/labels are
    // Board ID · Name · Scenes · Work Days · Total Days · Start · Finish.
    await openElementCopyMenu();
    const viewItem = page.getByRole('menuitem', { name: /Copy table \(current view\)/ });
    await expect(viewItem).toContainText(rowWord(castCount));
    await viewItem.click();
    await expect.poll(async () => parseTsv(await clipRead(page)).length).toBe(castCount + 1);
    const rows = parseTsv(await clipRead(page));
    expect(rows[0]).toEqual(['Board ID', 'Name', 'Scenes', 'Work Days', 'Total Days', 'Start', 'Finish']);
    expect(rows[0]).not.toContain('Artiste');
    const leadRow = rows.find(r => r[0] === lead.id && r[1] === lead.name);
    expect(leadRow).toBeTruthy();
    expect(leadRow![rows[0].indexOf('Scenes')]).toBe(String(expectedLeadOcc));

    // All data columns include the default-hidden cast details for the same rows.
    await openElementCopyMenu();
    await clickMenuItem(page, /Copy all data columns/);
    await expect.poll(async () => parseTsv(await clipRead(page))[0].includes('Artiste')).toBe(true);
    const allBefore = parseTsv(await clipRead(page));
    expect(allBefore.length).toBe(castCount + 1);
    expect(allBefore[0]).toContain('Phone');
    expect(allBefore[0]).toContain('Total Days');
    expect(allBefore.find(r => r[0] === lead.id && r[1] === lead.name)).toBeTruthy();

    // Hide Finish in the personal layout: view copy omits it, all data
    // columns still restores it (and the default-hidden details) for the same rows.
    await page.getByRole('button', { name: /^View columns/ }).click();
    await clickMenuItem(page, /Manage columns/);
    const dialog = page.getByRole('dialog').filter({ has: page.locator('[data-glide-column-manager]') });
    await expect(dialog).toBeVisible();
    await dialog.locator('[data-glide-column-row="finishDate"] label').click();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();

    await openElementCopyMenu();
    const allItem = page.getByRole('menuitem', { name: /Copy all data columns/ });
    await expect(allItem).toContainText('hidden');
    await page.getByRole('menuitem', { name: /Copy table \(current view\)/ }).click();
    await expect.poll(async () => parseTsv(await clipRead(page))[0]).not.toContain('Finish');
    const viewRows = parseTsv(await clipRead(page));
    expect(viewRows.length).toBe(castCount + 1);
    expect(viewRows[0]).toEqual(['Board ID', 'Name', 'Scenes', 'Work Days', 'Total Days', 'Start']);
    expect(viewRows.every(r => r.length === rows[0].length - 1)).toBe(true);

    await openElementCopyMenu();
    await clickMenuItem(page, /Copy all data columns/);
    await expect.poll(async () => parseTsv(await clipRead(page))[0]).toContain('Finish');
    const allRows = parseTsv(await clipRead(page));
    expect(allRows.length).toBe(castCount + 1);
    expect(allRows[0]).toEqual(allBefore[0]);
    expect(allRows).toEqual(allBefore);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(0);
  });

  test('embedded grids keep selection + cell copy without View controls; hiding the cursor column clears selection (no clipboard retarget)', async ({ page }) => {
    // InlineGlideTable (Day Times cast grid): no View bar/menu, but normal
    // selection and Cmd+C copy of that cell stay live.
    await openCallTimesSection(page);
    const grid = page.locator('[data-day-times-glide]').first();
    await expect(grid).toBeVisible();
    await expect(grid.locator('[data-glide-view-bar]')).toHaveCount(0);
    await expect(grid.getByRole('button', { name: /^View/ })).toHaveCount(0);
    const widths: number[] = JSON.parse(await grid.getAttribute('data-column-widths') || '[]');
    const box = (await grid.locator('.dvn-scroller').first().boundingBox())!;
    const characterX = box.x + widths[0] + widths[1] / 2;
    await page.mouse.click(characterX, box.y + 30 + 14);
    await waitForGlideCellSelected(page, glideCellId(1, 0));
    const selectedText = ((await grid.locator('#glide-cell-1-0[aria-selected="true"]').first().textContent()) || '').trim();
    expect(selectedText).toBeTruthy();
    expect(await clipWrite(page, 'SENTINEL')).toBe('ok');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+c' : 'Control+c');
    await expect.poll(() => clipRead(page), { timeout: 4000 }).toBe(selectedText);

    // Full Glide shell (Crew): hiding the selected Name column leaves NO
    // selection; Cmd+C must not retarget cell (0,0).
    await openCrewGlide(page);
    const shellBox = (await page.locator('.dvn-scroller').first().boundingBox())!;
    await page.mouse.click(shellBox.x + 50 + 36 + 100, shellBox.y + 36 + 17);
    await waitForGlideCellSelected(page, glideCellId(2, 0));
    await page.getByRole('button', { name: /^View/ }).first().click();
    await clickMenuItem(page, /Manage columns/);
    const shellDialog = page.getByRole('dialog').filter({ has: page.locator('[data-glide-column-manager]') });
    await expect(shellDialog).toBeVisible();
    await expect(shellDialog).toHaveAttribute('aria-modal', 'true');
    await shellDialog.locator('[data-glide-column-row="name"] label').click();
    await shellDialog.getByRole('button', { name: 'Done' }).click();
    await expect(shellDialog).toBeHidden();
    await expect.poll(() => page.locator('[role="gridcell"][aria-selected="true"]').count()).toBe(0);
    expect(await clipWrite(page, 'SENTINEL')).toBe('ok');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+c' : 'Control+c');
    await expect.poll(() => clipRead(page), { timeout: 4000 }).toBe('SENTINEL');
  });

  test('Copy table on classic manager tables: Element Manager (hidden cast details in all data columns) and Crew Manager', async ({ page }) => {
    await openSeededProject(page);
    const lead = await seedLeadCast(page);
    await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
    await page.getByRole('button', { name: 'Element Manager' }).click();
    await page.locator('aside').getByRole('button', { name: /Cast/ }).click();
    await expect(page.locator('[data-presence-grid="element-manager:cast"]')).toBeVisible({ timeout: 8000 });
    const project = await bridgeProject(page);
    const castCount = (project.castMembers || []).length;
    expect(castCount).toBeGreaterThan(0);

    // Current view excludes hidden cast details.
    await page.locator('[data-copy-table-trigger]').click();
    await expect(page.getByRole('menuitem', { name: /Copy table \(current view\)/ })).toContainText(rowWord(castCount));
    await clickMenuItem(page, /Copy table \(current view\)/);
    await expect.poll(async () => parseTsv(await clipRead(page)).length).toBe(castCount + 1);
    const viewRows = parseTsv(await clipRead(page));
    expect(viewRows[0].slice(0, 3)).toEqual(['Board ID', 'Name', 'Scenes']);
    expect(viewRows[0]).not.toContain('Artiste');
    const leadRow = viewRows.find(r => r[0] === lead.id && r[1] === lead.name);
    expect(leadRow).toBeTruthy();

    // All data columns include the hidden cast Details columns for the same rows.
    await page.locator('[data-copy-table-trigger]').click();
    const allItem = page.getByRole('menuitem', { name: /Copy all data columns/ });
    await expect(allItem).toContainText('hidden');
    await allItem.click();
    await expect.poll(async () => parseTsv(await clipRead(page))[0]).toContain('Artiste');
    const allRows = parseTsv(await clipRead(page));
    expect(allRows.length).toBe(castCount + 1);
    expect(allRows[0]).toContain('Phone');
    expect(allRows.find(r => r[0] === lead.id && r[1] === lead.name)).toBeTruthy();

    // Classic Crew Manager (shared DatabaseManagerView) exposes the same menu.
    await page.getByRole('button', { name: 'Production', exact: true }).click();
    await page.getByRole('button', { name: 'Crew', exact: true }).click();
    await page.locator('button', { hasText: 'Producer' }).first().click();
    const producer = ((await bridgeProject(page)).crew?.producer || []);
    await page.locator('[data-copy-table-trigger]').click();
    await expect(page.getByRole('menuitem', { name: /Copy table \(current view\)/ })).toContainText(rowWord(producer.length));
    await clickMenuItem(page, /Copy table \(current view\)/);
    await expect.poll(async () => parseTsv(await clipRead(page)).length).toBe(producer.length + 1);
    const crewRows = parseTsv(await clipRead(page));
    expect(crewRows[0]).toEqual(['Name', 'Phone', 'Email', 'Rate', 'Per', 'Guarantee']);
    if (producer[0]?.name) expect(crewRows.some(r => r[0] === producer[0].name)).toBe(true);
  });

  test('Copy table on Glide Breakdown: raw multiline/leading-zero scene data round-trips with headers, no action column', async ({ page }) => {
    await openSeededProject(page);
    // Controlled first scene: leading-zero scene number + multiline description.
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const first = p.scenes[0];
      b.dispatch({ type: 'UPDATE_SCENE', payload: { id: first.id, sceneNumber: '007', description: 'Line one\nLine two' } });
    });
    await page.getByRole('button', { name: 'Glide Breakdown' }).click();
    const grid = page.locator('[data-presence-grid="breakdown-glide"]');
    await expect(grid).toBeVisible({ timeout: 8000 });
    const sceneCount = await page.evaluate(() => (window as any).__lemonSchedule.getProject().scenes.length);
    await openBreakdownCopyMenu(page);
    const viewItem = page.getByRole('menuitem', { name: /Copy table \(current view\)/ });
    await expect(viewItem).toContainText(rowWord(sceneCount));
    await clickBreakdownSubmenuItem(page, viewItem);
    await expect.poll(async () => parseTsv(await clipRead(page)).length).toBe(sceneCount + 1);
    const rows = parseTsv(await clipRead(page));
    expect(rows[0][0]).toBe('Scene #');
    expect(rows[0]).not.toContain('');
    expect(rows[0]).toContain('Description');
    expect(rows[1][0]).toBe('007');
    expect(rows[1][rows[0].indexOf('Description')]).toBe('Line one\nLine two');
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(1);

    // Filter scope: only matching rows are copied, and the menu label discloses
    // the filtered row count.
    const filter = page.locator('[data-glide-filter-root]');
    await filter.locator('[data-morph-search-trigger]').click();
    await filter.locator('[data-morph-search-input]').fill('007');
    await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows'))).toBeGreaterThan(0);
    await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows'))).toBeLessThan(sceneCount);
    const shown = Number(await grid.getAttribute('data-glide-visible-rows'));
    await openBreakdownCopyMenu(page);
    const filteredItem = page.getByRole('menuitem', { name: /Copy table \(current view\)/ });
    await expect(filteredItem).toContainText(`${shown} of ${sceneCount} filtered`);
    await clickBreakdownSubmenuItem(page, filteredItem);
    await expect.poll(async () => parseTsv(await clipRead(page)).length).toBe(shown + 1);
    expect(parseTsv(await clipRead(page))[0][0]).toBe('Scene #');
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(1);
  });
});
