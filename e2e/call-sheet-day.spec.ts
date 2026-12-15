import { test, expect, Page } from '@playwright/test';
import { openDayManager, openCallSheetEdit } from './helpers';

// Call Sheet Designer completion (roadmap 10): day-scoped per-day zone editing
// and rendering. The editor is reached from the Days header's "Call Sheet"
// button; its Preview toggle shows the paginated day report.

const readPinnedMeta = (page: Page, designId: string) => page.evaluate((id) => {
  const b: any = (window as any).__lemonSchedule;
  const p = b.getProject();
  const v = p.versions.find((x: any) => x.id === p.activeVersionId);
  const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
  return gov?.daybreakMeta?.callSheets?.[id] || null;
}, designId);

test.describe('Call Sheet Designer (roadmap 10)', () => {
  test('zone-less designs render the day page; per-day zone edit writes daybreakMeta.callSheets and resets to template', async ({ page }) => {
    await openDayManager(page, project => {
      const firstScene = project.scenes[0].id;
      project.reportDesigns = [
        // zone-less (legacy shape) — must render the same day page, never blank (211)
        {
          id: 'cs-ro', name: 'Call Sheet', createdAt: Date.now(), page: 'portrait',
          blocks: [{ id: 'ro-days', type: 'repeat', collection: 'days', children: [{ id: 'ro-t', type: 'text', text: 'RO TEMPLATE' }] }],
          header: [], footer: [],
        },
        // proper shape: days repeat → callSheetEdit zone holding a free table
        {
          id: 'cs-zone', name: 'Call Sheet Zone', createdAt: Date.now(), page: 'portrait',
          blocks: [{
            id: 'z-days', type: 'repeat', collection: 'days', children: [{
              id: 'z-zone', type: 'callSheetEdit', children: [{
                id: 'z-table', type: 'table', custom: true, collection: 'days', showHeader: true,
                columns: [
                  { id: 'c1', field: '', label: 'A', width: 34 },
                  { id: 'c2', field: '', label: 'B', width: 33 },
                  { id: 'c3', field: '', label: 'C', width: 33 },
                ],
                customRows: [{ id: 'r1', cells: ['', `<p>{{lookup.scenes.sceneLabel.${firstScene}}}</p>`, ''] }],
              }],
            }],
          }],
          header: [], footer: [],
        },
      ];
      project.activeReportId = 'cs-zone';
    });

    await openCallSheetEdit(page);

    // Default = the first name match (cs-ro, zone-less): it renders the SAME
    // WYSIWYG day page as zone-bearing designs — no blank canvas, no notice
    // (roadmap 211). There is simply no editable zone area.
    await expect(page.locator('[data-call-sheet-page]')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('[data-call-sheet-page]').getByText('RO TEMPLATE')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('[data-call-sheet-readonly]')).toHaveCount(0);

    // Switch designs (Settings → Design) to the zone-bearing one.
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Design' }).click();
    await page.getByRole('menuitem', { name: 'Call Sheet Zone', exact: true }).click();
    await expect(page.locator('[data-call-sheet-page]')).toBeVisible({ timeout: 8000 });

    // Roadmap 212 — the zone is the REAL Reports Designer in zone mode: the
    // docked rail's palette is present by default.
    const editor = page.locator('[data-call-sheet-edit]');
    const railPalette = editor.getByPlaceholder('Search blocks & attributes…');
    await expect(railPalette).toBeVisible({ timeout: 8000 });

    // Day-grid blocks only work as TEMPLATE blocks (the page renders them live
    // there) — the zone refuses them with the shared placement guard.
    await editor.locator('aside').first().getByRole('button', { name: 'Call Times', exact: true }).click();
    await expect(page.getByText('Can’t drop that here')).toBeVisible({ timeout: 5000 });
    await page.getByRole('button', { name: 'OK' }).click();

    const formulaCell = page.locator('[data-cell="r1:c3"]');
    await expect(formulaCell).toBeVisible({ timeout: 8000 });

    // Roadmap 208: the `=` menu is a React portal INSIDE the block card — its
    // click used to bubble to the card, exit Values editing and lose the pick.
    await formulaCell.dblclick();
    await expect(page.locator('[data-cell="r1:c3"] .report-cell-editor-active')).toBeVisible({ timeout: 5000 });
    // Selecting a zone block swaps the rail from the palette to its inspector.
    await expect(railPalette).toHaveCount(0);
    await page.locator('[data-cell="r1:c3"] .tiptap').first().click();
    await page.keyboard.type('=');
    await page.getByRole('option', { name: '← Cell left' }).click();
    await expect(page.locator('[data-cell="r1:c3"] .rt-token')).toHaveCount(1);

    // The `.` stage still answers after the portal pick (item ref target).
    await page.keyboard.type('.');
    const attr = page.locator('.ui-menu').last().getByRole('option').filter({ hasText: 'Scene #' }).first();
    await expect(attr).toBeVisible({ timeout: 3000 });
    await attr.click();
    await expect(page.locator('[data-cell="r1:c3"] .rt-token')).toHaveCount(2);

    // Changing surfaces must keep the active cell and its uncommitted text.
    await page.keyboard.type(' zone edit');
    await editor.getByRole('button', { name: 'Float inspector' }).click();
    await page.locator('.table-cell-chrome').getByRole('button', { name: 'Dock inspector' }).click();
    await expect(formulaCell).toContainText('zone edit');

    // The cell edit landed in the day's per-design zone storage.
    await expect.poll(async () => {
      const blocks = await readPinnedMeta(page, 'cs-zone');
      return Array.isArray(blocks) && blocks.length === 1 && JSON.stringify(blocks).includes('zone edit');
    }, { timeout: 5000 }).toBe(true);

    // Reset to template clears the override (Settings → Reset to template).
    // The zone's floating block chrome can sit over the toolbar — activate the
    // trigger by keyboard so the overlay can't intercept the click.
    await page.getByRole('button', { name: 'Settings', exact: true }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Reset to template' }).click();
    await expect.poll(async () => (await readPinnedMeta(page, 'cs-zone')) === null, { timeout: 5000 }).toBe(true);

    // Roadmap 212 — a store change UNDER the editor re-syncs the live canvas
    // (undo / a peer's save). Simulate a peer writing the day's zone: the
    // canvas swaps to the new content and the stale selection clears.
    await page.evaluate((designId) => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      const meta = { ...(gov.daybreakMeta || {}) };
      meta.callSheets = { ...(meta.callSheets || {}), [designId]: [{ id: 'peer-zone-text', type: 'text', text: 'PEER ZONE' }] };
      b.dispatch({ type: 'UPDATE_ROW', payload: { versionId: v.id, rowId: gov.id, updates: { daybreakMeta: meta } } });
    }, 'cs-zone');
    await expect(page.locator('[data-call-sheet-page]').getByText('PEER ZONE', { exact: true })).toBeVisible({ timeout: 5000 });
    await expect(railPalette).toBeVisible({ timeout: 5000 });
  });

  test('custom-rows table renders literal cells and resolves tokens', async ({ page }) => {
    await openDayManager(page, project => {
      project.reportDesigns = [{
        id: 'cs-custom', name: 'Call Sheet', createdAt: Date.now(), page: 'portrait',
        blocks: [{
          id: 'days', type: 'repeat', collection: 'days', children: [{
            id: 't', type: 'table', custom: true, showHeader: true, collection: 'days',
            columns: [
              { id: 'c1', field: '', label: 'TRANSPORT', width: 50, align: 'left' },
              { id: 'c2', field: '', label: 'TIME', width: 50, align: 'center' },
            ],
            customRows: [
              { id: 'r1', cells: ['Van 1', '07:30'] },
              { id: 'r2', cells: ['{{title}}', '08:00'] },
            ],
          }],
        }],
        header: [], footer: [],
      }];
      project.activeReportId = 'cs-custom';
    });

    await openCallSheetEdit(page);
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    const editor = page.locator('[data-call-sheet-edit]');
    await expect(editor.getByText('TRANSPORT', { exact: true }).first()).toBeVisible({ timeout: 10000 });
    await expect(editor.getByText('Van 1', { exact: true }).first()).toBeVisible({ timeout: 10000 });
    await expect(editor.getByText('07:30', { exact: true }).first()).toBeVisible({ timeout: 10000 });
    await expect(editor.getByText('{{title}}')).toHaveCount(0);
  });

  test('call-sheet edit shows the full day page read-only with an editable zone (header-hosted, item 213)', async ({ page }) => {
    await openDayManager(page, project => {
      project.reportDesigns = [{
        id: 'cs-wysiwyg', name: 'Call Sheet', createdAt: Date.now(), page: 'portrait',
        blocks: [{
          id: 'days', type: 'repeat', collection: 'days', children: [
            { id: 'hdr', type: 'text', text: 'DAY HEADER {{dayNumber}} {{dayDate}}' },
            {
              // Roadmap 151 — the +1 Advance must resolve the NEXT day even
              // though the day scope filters the parent days list to one day.
              id: 'adv', type: 'relative', relativeOffset: 1, relativeCount: 1, gap: 8,
              children: [{ id: 'adv-text', type: 'text', text: 'NEXTDAY {{dayNumber}}' }],
            },
          ],
        }],
        // Item 213: the zone lives in the HEADER — it must stay editable in
        // place while the rest of the header stays read-only.
        header: [
          { id: 'hdr-title', type: 'text', text: 'HEADER TEMPLATE' },
          { id: 'zone', type: 'callSheetEdit', children: [] },
        ],
        footer: [],
      }];
      project.activeReportId = 'cs-wysiwyg';
    });

    await openCallSheetEdit(page);

    // WYSIWYG page: read-only template resolved for the day; the header's
    // non-zone content renders read-only.
    await expect(page.locator('[data-call-sheet-page]')).toBeVisible({ timeout: 8000 });
    await expect(page.getByText(/^DAY HEADER /).first()).toBeVisible({ timeout: 8000 });
    await expect(page.getByText('HEADER TEMPLATE', { exact: true })).toBeVisible({ timeout: 8000 });
    await expect(page.getByText('{{dayNumber}}')).toHaveCount(0);

    // Roadmap 212: the zone is the REAL Reports Designer — the docked rail's
    // palette is here, and selecting a zone block swaps it to its inspector.
    const editor = page.locator('[data-call-sheet-edit]');
    const railPalette = editor.getByPlaceholder('Search blocks & attributes…');
    await expect(railPalette).toBeVisible({ timeout: 8000 });

    // The header-hosted empty zone is the designer's drop target — click it.
    await page.getByText(/No blocks yet/).click();
    await expect(page.locator('[data-call-sheet-page] [data-block-id]').first()).toBeAttached({ timeout: 8000 });
    await expect(railPalette).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const d = (p.reportDesigns || []).find((x: any) => x.id === 'cs-wysiwyg');
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      const blocks = gov?.daybreakMeta?.callSheets?.[d?.id] || [];
      return Array.isArray(blocks) && blocks.length === 1;
    }), { timeout: 5000 }).toBe(true);

    // Preview toggles to the paginated day-scoped report and back.
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    const preview = page.locator('[data-call-sheet-edit]');
    await expect(preview.locator('.report-page').first()).toBeAttached({ timeout: 8000 });
    await expect(page.getByText(/^DAY HEADER /).first()).toBeVisible({ timeout: 8000 });
    await expect(preview.getByText('NEXTDAY 2', { exact: true })).toBeVisible({ timeout: 8000 });
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.locator('[data-call-sheet-page]')).toBeVisible({ timeout: 8000 });

    // The day switcher lists every production day (dark dropdown).
    const dayCount = await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const rows = b.getRows();
      return (rows.sections || []).filter((s: any) => !s.isPinned).length;
    });
    await page.getByRole('button', { name: /Select day/ }).first().click();
    // The picker is the kit SearchMenu (accordion weeks, roadmap 324
    // follow-up); a query lists every production day, so the catalogue is
    // still fully assertable.
    await page.getByPlaceholder('Search days…').first().fill('day');
    await expect(page.getByRole('option').filter({ hasText: /^DAY \d/ })).toHaveCount(dayCount, { timeout: 4000 });
    await page.keyboard.press('Escape');
  });

  test('palette drag-and-drop adds a zone block in the page editor', async ({ page }) => {
    await openDayManager(page, project => {
      project.reportDesigns = [{
        id: 'cs-dnd', name: 'Call Sheet', createdAt: Date.now(), page: 'portrait',
        blocks: [{
          id: 'days', type: 'repeat', collection: 'days', children: [
            { id: 'hdr', type: 'text', text: 'DAY HEADER {{dayNumber}}' },
            { id: 'zone', type: 'callSheetEdit', children: [] },
          ],
        }],
        header: [], footer: [],
      }];
      project.activeReportId = 'cs-dnd';
    });

    await openCallSheetEdit(page);
    await expect(page.locator('[data-call-sheet-page]')).toBeVisible({ timeout: 8000 });

    // Drag the palette's Text block onto the empty zone drop target.
    await page.getByRole('button', { name: 'Text', exact: true }).first().dragTo(page.getByText(/No blocks yet/));

    await expect(page.locator('[data-call-sheet-page] [data-block-id]').first()).toBeAttached({ timeout: 8000 });
    await expect.poll(() => page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const d = (p.reportDesigns || []).find((x: any) => x.id === 'cs-dnd');
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      const blocks = gov?.daybreakMeta?.callSheets?.[d?.id] || [];
      return Array.isArray(blocks) && blocks.length === 1;
    }), { timeout: 5000 }).toBe(true);
  });

  test('stored per-day zone content renders in the editor preview', async ({ page }) => {
    await openDayManager(page, project => {
      const design = {
        id: 'cs-store', name: 'Call Sheet', createdAt: Date.now(), page: 'portrait' as const,
        blocks: [{
          id: 'days', type: 'repeat', collection: 'days', children: [
            { id: 'zone', type: 'callSheetEdit', children: [{ id: 'tpl', type: 'text', text: 'TEMPLATE ZONE' }] },
          ],
        }],
        header: [], footer: [],
      };
      project.reportDesigns = [design];
      project.activeReportId = design.id;
      const version = project.versions.find((v: any) => v.id === project.activeVersionId) || project.versions[0];
      const pinned = version.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      pinned.daybreakMeta = { ...(pinned.daybreakMeta || {}), callSheets: { [design.id]: [{ id: 'day-t', type: 'text', text: 'PER-DAY CONTENT' }] } };
    });

    await openCallSheetEdit(page);
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(page.locator('[data-call-sheet-edit]').getByText('PER-DAY CONTENT', { exact: false }).first()).toBeVisible({ timeout: 8000 });
    await expect(page.locator('[data-call-sheet-edit]').getByText('TEMPLATE ZONE', { exact: false })).toHaveCount(0);
  });

  test('header right-click on a live call-sheet grid opens the stages settings modal (roadmap 110)', async ({ page }) => {
    await openDayManager(page, project => {
      project.reportDesigns = [{
        id: 'cs-grids', name: 'Call Sheet', createdAt: Date.now(), page: 'portrait',
        blocks: [{
          id: 'days', type: 'repeat', collection: 'days', children: [
            { id: 'ct', type: 'callTimes', collection: 'elementCallsOfDay' },
            { id: 'zone', type: 'callSheetEdit', children: [] },
          ],
        }],
        header: [], footer: [],
      }];
      project.activeReportId = 'cs-grids';
    });

    await openCallSheetEdit(page);
    const grid = page.locator('[data-call-sheet-page] [data-day-times-glide]').first();
    await expect(grid).toBeVisible({ timeout: 10000 });
    await grid.scrollIntoViewIfNeeded();
    // The wrapper also carries the View menu bar (roadmap 402); measure the
    // canvas itself so +15px lands in the painted header row.
    const box = (await grid.locator('canvas').first().boundingBox())!;
    await page.mouse.click(box.x + 120, box.y + 15, { button: 'right' });

    const item = page.getByRole('menuitem', { name: 'Edit Call Time Stages…' });
    await expect(item).toBeVisible({ timeout: 4000 });
    await item.click();

    const modal = page.getByRole('dialog').last();
    await expect(modal).toBeVisible({ timeout: 5000 });
    await expect(modal.getByRole('button', { name: 'Call stages' })).toBeVisible();
  });

  // ---- items 113-117: editor polish, times toggle, tooltip + strip highlight --

  async function seedEditorDesign(page: Page) {
    await openDayManager(page, project => {
      project.reportDesigns = [{
        id: 'cs-editor', name: 'Call Sheet', createdAt: Date.now(), page: 'portrait',
        blocks: [{
          id: 'days', type: 'repeat', collection: 'days', children: [
            { id: 'hdr', type: 'text', text: 'DAY {{dayNumber}} · {{dayDate}}' },
            { id: 'rib', type: 'ribbon' },
            { id: 'ct', type: 'callTimes', collection: 'elementCallsOfDay' },
            { id: 'ctbl', type: 'crewTable', collection: 'crewOfDay' },
            { id: 'zone', type: 'callSheetEdit', children: [{ id: 'zt', type: 'text', text: 'ZONE {{dayNumber}}' }] },
          ],
        }],
        header: [], footer: [],
      }];
      project.activeReportId = 'cs-editor';
    });
  }

  test('stays in Preview when switching days (item 113)', async ({ page }) => {
    await seedEditorDesign(page);
    await openCallSheetEdit(page);

    const dayCount = await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      return (b.getRows().sections || []).filter((s: any) => !s.isPinned).length;
    });
    test.skip(dayCount < 2, 'needs 2+ production days');

    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(page.locator('[data-call-sheet-edit] .report-page').first()).toBeAttached({ timeout: 8000 });

    await page.getByRole('button', { name: /Select day/ }).first().click();
    await page.getByPlaceholder('Search days…').first().fill('day 2');
    await page.getByRole('option').filter({ hasText: /^DAY 2/ }).first().click();

    // Still previewing — the canvas stays gone, the paginated report stays.
    await expect(page.locator('[data-call-sheet-edit] .report-page').first()).toBeAttached({ timeout: 8000 });
    await expect(page.locator('[data-call-sheet-page]')).toHaveCount(0);
  });

  test('Times toggle is on by default and hides ribbon call times when off (item 114)', async ({ page }) => {
    await seedEditorDesign(page);
    await openCallSheetEdit(page);

    const strip = page.locator('[data-call-sheet-page] [data-rm-scene]').first();
    await expect(strip).toBeAttached({ timeout: 8000 });
    await expect(strip).toContainText(/\d{1,2}:\d{2}/);

    await page.getByRole('button', { name: 'Times', exact: true }).click();
    await expect(strip).not.toContainText(/\d{1,2}:\d{2}/);
  });

  test('grid row hover shows the first-scene tooltip and highlights the strip (item 115)', async ({ page }) => {
    await seedEditorDesign(page);
    await openCallSheetEdit(page);

    const grid = page.locator('[data-report-grid="elementCalls"] [data-day-times-glide]').first();
    await expect(grid).toBeAttached({ timeout: 8000 });
    await grid.scrollIntoViewIfNeeded();
    // Measure the canvas below the wrapper's View menu bar (roadmap 402) so
    // +45px lands on the first data row under the header.
    const box = (await grid.locator('canvas').first().boundingBox())!;
    await page.mouse.move(box.x + 100, box.y + 45);

    const tip = page.getByTestId('first-scene-tooltip').first();
    await expect(tip).toBeVisible({ timeout: 4000 });
    await expect(tip).toContainText(/—/);          // INT. SET — NIGHT heading
    await expect(page.locator('[data-rm-highlight="1"]')).toHaveCount(1, { timeout: 4000 });
  });

  test('zone {{tokens}} resolve against the selected day (item 118)', async ({ page }) => {
    await seedEditorDesign(page);
    await openCallSheetEdit(page);
    await expect(page.locator('[data-call-sheet-page]').getByText(/^ZONE \d+/)).toBeVisible({ timeout: 8000 });
    await expect(page.getByText('ZONE {{dayNumber}}')).toHaveCount(0);
  });

  // Roadmap 380 — the printed/previewed page resolves header/footer blocks and
  // zone content against the SAME day the editor shows. These blocks sit
  // OUTSIDE the days repeat, so before the fix their day tokens printed blank.
  test('header/footer zones resolve the scoped day in preview (roadmap 380)', async ({ page }) => {
    await openDayManager(page, project => {
      project.reportDesigns = [{
        id: 'cs-parity', name: 'Call Sheet', createdAt: Date.now(), page: 'portrait',
        blocks: [{ id: 'p-days', type: 'repeat', collection: 'days', children: [{ id: 'p-body', type: 'text', text: 'BODY DAY {{dayNumber}}' }] }],
        header: [
          { id: 'p-hdr', type: 'text', text: 'HEADER DAY {{dayNumber}}' },
          { id: 'p-zone', type: 'callSheetEdit', children: [{ id: 'p-zt', type: 'text', text: 'ZONE DAY {{dayNumber}}' }] },
        ],
        footer: [{ id: 'p-ftr', type: 'text', text: 'FOOTER DAY {{dayNumber}}' }],
      }];
      project.activeReportId = 'cs-parity';
    });

    await openCallSheetEdit(page);
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(page.locator('[data-call-sheet-edit] .report-page').first()).toBeAttached({ timeout: 8000 });
    const preview = page.locator('[data-call-sheet-edit]');
    await expect(preview.getByText(/^HEADER DAY 1\b/).first()).toBeVisible({ timeout: 8000 });
    await expect(preview.getByText(/^FOOTER DAY 1\b/).first()).toBeVisible({ timeout: 8000 });
    await expect(preview.getByText(/^ZONE DAY 1\b/).first()).toBeVisible({ timeout: 8000 });
    await expect(preview.getByText('{{dayNumber}}')).toHaveCount(0);

    // Picking another day re-scopes the page context.
    const dayCount = await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      return (b.getRows().sections || []).filter((s: any) => !s.isPinned).length;
    });
    test.skip(dayCount < 2, 'needs 2+ production days');
    await page.getByRole('button', { name: /Select day/ }).first().click();
    await page.getByPlaceholder('Search days…').first().fill('day 2');
    await page.getByRole('option').filter({ hasText: /^DAY 2/ }).first().click();
    await expect(preview.getByText(/^HEADER DAY 2\b/).first()).toBeVisible({ timeout: 8000 });
  });
});
