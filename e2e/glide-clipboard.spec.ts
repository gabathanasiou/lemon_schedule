import { test, expect } from '@playwright/test';
import {
  openSeededProject, APP_URL, openCrewGlide, openCallTimesSection, day1CastIds,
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
    // Column 0 is the actions (delete) column, then sceneNumber (60 wide)
    const actionsW = Math.round(((coarse ? 48 : 36) * size) / 11);
    return { x: sr!.x, y: sr!.y, headerH, rowH, markerW: coarse ? 72 : 50, actionsW, colW: Math.round((60 * size) / 11) };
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
    await tapAt(page, g.x + g.markerW + g.actionsW + colIndex * g.colW + g.colW / 2, g.y + g.headerH + row * g.rowH + g.rowH / 2);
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
   *  (seed-agnostic). Row layout: `num pages <present> intExt set dayNight …` —
   *  the <present> column may be empty or "Present". */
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
    new RegExp(`^${esc(c.num)}\\t${esc(c.pages)}\\t[^\\t]*\\t${esc(c.intExt)}\\t${esc(c.set)}\\t${esc(c.dayNight)}\\t`);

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
    await expect(page.getByRole('menuitem', { name: /Copy table \(current view\)/ })).toBeVisible();
  };
  const rowWord = (n: number) => `${n} ${n === 1 ? 'row' : 'rows'}`;

  const clickMenuItem = async (page: any, name: RegExp) => {
    await page.getByRole('menuitem', { name }).click();
  };

  test('Copy table on a full-height Glide shell: current view, filter scope, hidden/reordered columns, all data columns + HTML', async ({ page }) => {
    await openSeededProject(page);
    await openCrewGlide(page);
    const grid = page.locator('[data-presence-grid="crew-glide"]');
    await expect(grid).toBeVisible();
    const total = Number(await grid.getAttribute('data-glide-total-rows'));
    expect(total).toBeGreaterThan(0);
    expect(Number(await grid.getAttribute('data-glide-visible-rows'))).toBe(total);

    const firstName = await page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      for (const role of p.crewRoles || []) {
        for (const person of p.crew?.[role.key] || []) {
          if (person?.name) return person.name;
        }
      }
      return '';
    });
    expect(firstName).toBeTruthy();

    // Current view: headers + all rows, in view order, no action columns.
    await openViewMenu(page);
    const viewItem = page.getByRole('menuitem', { name: /Copy table \(current view\)/ });
    await expect(viewItem).toContainText(rowWord(total));
    await viewItem.click();
    await expect.poll(() => clipRead(page)).toContain('Name\tRole\tElement Categories\tPhone\tEmail');
    const fullTsv = await clipRead(page);
    const fullRows = parseTsv(fullTsv);
    expect(fullRows[0]).toEqual(['Name', 'Role', 'Element Categories', 'Phone', 'Email']);
    expect(fullRows.length).toBe(total + 1);
    expect(fullRows.every(r => r.length === 5)).toBe(true);

    // Filter scope: only matching rows are copied, label discloses counts.
    await page.getByRole('button', { name: 'Filter', exact: true }).click();
    await page.getByPlaceholder('Filter rows…').fill(firstName);
    await expect.poll(async () => Number(await grid.getAttribute('data-glide-visible-rows'))).toBeLessThan(total);
    const shown = Number(await grid.getAttribute('data-glide-visible-rows'));
    expect(shown).toBeGreaterThan(0);
    await openViewMenu(page);
    const filteredItem = page.getByRole('menuitem', { name: /Copy table \(current view\)/ });
    await expect(filteredItem).toContainText(`${shown} of ${total} filtered`);
    await filteredItem.click();
    await expect.poll(async () => parseTsv(await clipRead(page)).length).toBe(shown + 1);
    const filteredText = await clipRead(page);
    const filteredRows = parseTsv(filteredText);
    expect(filteredRows[0]).toEqual(['Name', 'Role', 'Element Categories', 'Phone', 'Email']);
    for (const row of filteredRows.slice(1)) {
      expect(row.join('\t').toLowerCase()).toContain(firstName.toLowerCase());
    }

    // Hide Role + reorder via Manage Columns: current view excludes Role and
    // reflects the new order; all data columns restores Role + same row set.
    await openViewMenu(page);
    await clickMenuItem(page, /Manage columns/);
    const dialog = page.getByRole('dialog').filter({ hasText: 'Manage columns' });
    await expect(dialog).toBeVisible();
    await dialog.locator('[data-glide-column-row="role"] label').click();
    await dialog.getByRole('tab', { name: 'Order' }).click();
    await dialog.getByRole('button', { name: 'Move Phone up' }).click();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();

    await openViewMenu(page);
    const viewAfter = page.getByRole('menuitem', { name: /Copy table \(current view\)/ });
    const allAfter = page.getByRole('menuitem', { name: /Copy all data columns/ });
    await expect(allAfter).toContainText('1 hidden');
    await expect(allAfter).toContainText(`${shown} of ${total} filtered`);
    await viewAfter.click();
    await expect.poll(async () => parseTsv(await clipRead(page))[0]).toEqual(['Name', 'Phone', 'Element Categories', 'Email']);
    const reordered = parseTsv(await clipRead(page));
    expect(reordered.length).toBe(shown + 1);
    expect(reordered.every(r => r.length === 4)).toBe(true);

    await openViewMenu(page);
    await clickMenuItem(page, /Copy all data columns/);
    await expect.poll(async () => parseTsv(await clipRead(page))[0].includes('Role')).toBe(true);
    const allRows = parseTsv(await clipRead(page));
    expect(allRows.length).toBe(shown + 1);
    expect(allRows[0]).toHaveLength(5);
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

  test('Copy table on an embedded InlineGlideTable: view + all data columns include virtualised rows and calculated cells', async ({ page }) => {
    await openCallTimesSection(page);
    const grid = page.locator('[data-day-times-glide]').first();
    await expect(grid).toBeVisible();
    const cast = await day1CastIds(page);
    expect(cast.length).toBeGreaterThan(0);

    await openViewMenu(page, grid);
    const viewItem = page.getByRole('menuitem', { name: /Copy table \(current view\)/ });
    await expect(viewItem).toContainText(rowWord(cast.length));
    await viewItem.click();
    await expect.poll(async () => parseTsv(await clipRead(page)).length).toBe(cast.length + 1);
    const rows = parseTsv(await clipRead(page));
    expect(rows[0].slice(0, 4)).toEqual(['ID', 'Character', 'Artiste', 'SWF']);
    const stageIdx = rows[0].indexOf('Pickup') >= 0 ? rows[0].indexOf('Pickup') : 4;
    expect(rows[0].length).toBeGreaterThan(4);
    // Calculated stage times are copied (not empty) for unstored/default cells.
    expect(String(rows[1][stageIdx] ?? '')).toMatch(/\d{1,2}:\d{2}/);

    // Hide Artiste in the personal layout: view copy omits it, all data
    // columns includes it for the same rows.
    await openViewMenu(page, grid);
    await clickMenuItem(page, /Manage columns/);
    const dialog = page.getByRole('dialog').filter({ hasText: 'Manage columns' });
    await dialog.locator('[data-glide-column-row="artiste"] label').click();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();

    await openViewMenu(page, grid);
    const allItem = page.getByRole('menuitem', { name: /Copy all data columns/ });
    await expect(allItem).toContainText('1 hidden');
    await page.getByRole('menuitem', { name: /Copy table \(current view\)/ }).click();
    await expect.poll(async () => parseTsv(await clipRead(page))[0]).not.toContain('Artiste');
    const viewRows = parseTsv(await clipRead(page));
    expect(viewRows.length).toBe(cast.length + 1);
    expect(viewRows.every(r => r.length === rows[0].length - 1)).toBe(true);

    await openViewMenu(page, grid);
    await clickMenuItem(page, /Copy all data columns/);
    await expect.poll(async () => parseTsv(await clipRead(page))[0]).toContain('Artiste');
    const allRows = parseTsv(await clipRead(page));
    expect(allRows.length).toBe(cast.length + 1);
    expect(allRows[0]).toEqual(rows[0]);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(0);
  });

  test('hiding the cursor column clears selection after Manage Columns closes (no clipboard retarget)', async ({ page }) => {
    // InlineGlideTable (Day Times cast grid): select Artiste, hide it, close modal.
    await openCallTimesSection(page);
    const grid = page.locator('[data-day-times-glide]').first();
    await expect(grid).toBeVisible();
    const widths: number[] = JSON.parse(await grid.getAttribute('data-column-widths') || '[]');
    const box = (await grid.locator('.dvn-scroller').first().boundingBox())!;
    const artisteX = box.x + widths.slice(0, 2).reduce((s, w) => s + w, 0) + widths[2] / 2;
    await page.mouse.click(artisteX, box.y + 30 + 14);
    await waitForGlideCellSelected(page, glideCellId(2, 0));

    await openViewMenu(page, grid);
    await clickMenuItem(page, /Manage columns/);
    const dialog = page.getByRole('dialog').filter({ hasText: 'Manage columns' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await dialog.locator('[data-glide-column-row="artiste"] label').click();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();

    // The hidden cursor column leaves NO selection; Cmd+C must not copy cell (0,0).
    await expect.poll(() => page.locator('[role="gridcell"][aria-selected="true"]').count()).toBe(0);
    expect(await clipWrite(page, 'SENTINEL')).toBe('ok');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+c' : 'Control+c');
    await expect.poll(() => clipRead(page), { timeout: 4000 }).toBe('SENTINEL');

    // Full Glide shell (Crew): same behavior after hiding the selected Name column.
    await openCrewGlide(page);
    const shellBox = (await page.locator('.dvn-scroller').first().boundingBox())!;
    await page.mouse.click(shellBox.x + 50 + 36 + 100, shellBox.y + 36 + 17);
    await waitForGlideCellSelected(page, glideCellId(2, 0));
    await page.getByRole('button', { name: /^View/ }).first().click();
    await clickMenuItem(page, /Manage columns/);
    const shellDialog = page.getByRole('dialog').filter({ hasText: 'Manage columns' });
    await expect(shellDialog).toBeVisible();
    await shellDialog.locator('[data-glide-column-row="name"] label').click();
    await shellDialog.getByRole('button', { name: 'Done' }).click();
    await expect(shellDialog).toBeHidden();
    await expect.poll(() => page.locator('[role="gridcell"][aria-selected="true"]').count()).toBe(0);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+c' : 'Control+c');
    await expect.poll(() => clipRead(page), { timeout: 4000 }).toBe('SENTINEL');
  });

  test('Copy table on classic manager tables: Element Manager (hidden cast details in all data columns) and Crew Manager', async ({ page }) => {
    await openSeededProject(page);
    const lead = await seedLeadCast(page);
    await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
    await page.getByRole('button', { name: 'Element Manager' }).click();
    await page.locator('aside').getByRole('button', { name: /Cast/ }).click();
    const project = await bridgeProject(page);
    const castCount = (project.castMembers || []).length;
    expect(castCount).toBeGreaterThan(0);

    // Current view excludes hidden cast details.
    await page.locator('[data-copy-table-trigger]').click();
    await expect(page.getByRole('menuitem', { name: /Copy table \(current view\)/ })).toContainText(rowWord(castCount));
    await clickMenuItem(page, /Copy table \(current view\)/);
    await expect.poll(async () => parseTsv(await clipRead(page)).length).toBe(castCount + 1);
    const viewRows = parseTsv(await clipRead(page));
    expect(viewRows[0].slice(0, 3)).toEqual(['Board ID', 'Name', 'Occ']);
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
    const sceneCount = await page.evaluate(() => (window as any).__lemonSchedule.getProject().scenes.length);
    await openViewMenu(page);
    const viewItem = page.getByRole('menuitem', { name: /Copy table \(current view\)/ });
    await expect(viewItem).toContainText(rowWord(sceneCount));
    await viewItem.click();
    await expect.poll(async () => parseTsv(await clipRead(page)).length).toBe(sceneCount + 1);
    const rows = parseTsv(await clipRead(page));
    expect(rows[0][0]).toBe('Scene #');
    expect(rows[0]).not.toContain('');
    expect(rows[0]).toContain('Description');
    expect(rows[1][0]).toBe('007');
    expect(rows[1][rows[0].indexOf('Description')]).toBe('Line one\nLine two');
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(1);
  });
});
