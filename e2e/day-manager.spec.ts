import { test, expect } from '@playwright/test';
import { openDayManager, openCallSheetEdit, seedDayDates, openSeededProject, gotoDayManager, openGlideCellEditor, glideCellId } from './helpers';

test.describe('Day Manager (roadmap 98)', () => {
  test('renders the sections and persists day notes on the governing daybreak', async ({ page }) => {
    await openDayManager(page);

    await expect(page.locator('[data-section="details"]')).toBeVisible();
    await expect(page.locator('[data-section="locations"]')).toBeVisible();
    await expect(page.locator('[data-section="scenes"]')).toBeVisible();
    await expect(page.locator('[data-section="breaksNotes"]')).toBeVisible();
    await expect(page.locator('[data-section="callTimes"]')).toBeVisible();
    await expect(page.locator('[data-section="events"]')).toBeVisible();
    await expect(page.locator('[data-section="conflicts"]')).toBeVisible();

    const note = 'Parking behind the diner';
    const ta = page.locator('[data-section="breaksNotes"] textarea');
    await ta.fill(note);
    await ta.blur();

    await expect.poll(async () => page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      return v.rows.some((r: any) => r.type === 'DAYBREAK' && r.daybreakMeta?.note === 'Parking behind the diner');
    }), { timeout: 5000 }).toBe(true);
  });

  test('header opens the call-sheet editor and its Preview renders the day report', async ({ page }) => {
    await openDayManager(page);
    await openCallSheetEdit(page);
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(page.locator('[data-call-sheet-edit] .report-page').first()).toBeVisible({ timeout: 10000 });
  });

  test('daily report: explicit start freezes a baseline; cancel and no-op writes stay clean', async ({ page }) => {
    await openSeededProject(page);
    await gotoDayManager(page);
    await page.getByRole('button', { name: 'Daily Report view' }).click();
    await expect(page.locator('[data-daily-report-mode="preview"]')).toBeVisible({ timeout: 8000 });

    // Cancel writes nothing.
    await page.locator('[data-daily-report-start]').click();
    const modal = page.getByRole('dialog').last();
    await expect(modal.getByText('Keep today’s plan and start reporting?')).toBeVisible();
    await modal.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__lemonSchedule.getProject().dailyReports || null)).toBeNull();

    // Confirm creates exactly one Draft and captures the current plan.
    await page.locator('[data-daily-report-start]').click();
    await page.getByRole('dialog').last().getByRole('button', { name: 'Start report' }).click();
    await expect(page.locator('[data-daily-report-mode="draft"]')).toBeVisible({ timeout: 8000 });
    const started = await page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      return { count: (p.dailyReports || []).length, status: p.dailyReports?.[0]?.status, call: p.dailyReports?.[0]?.baseline?.generalCall };
    });
    expect(started.count).toBe(1);
    expect(started.status).toBe('draft');
    const baselineCall = started.call;

    // A later live plan edit never rewrites the captured baseline.
    await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const report = p.dailyReports[0];
      b.dispatch({
        type: 'UPDATE_ROW',
        payload: {
          versionId: report.source.scheduleVersionId,
          rowId: report.source.governingRowId,
          updates: { daybreakCallTime: '23:45' },
        },
      });
    });
    await expect.poll(() => page.evaluate(() => (window as any).__lemonSchedule.getProject().dailyReports[0].baseline.generalCall)).toBe(baselineCall);

    // One sparse actual edit inherits to crew; undo clears it without touching the report.
    const summary = page.locator('[data-daily-report-day-summary] .dvn-scroller');
    const box = (await summary.boundingBox())!;
    const wrap = await openGlideCellEditor(page, { x: box.x + box.width * 0.45, y: box.y + 72 }, glideCellId(2, 1));
    await wrap.fill('20:00');
    await wrap.press('Enter');
    await expect.poll(() => page.evaluate(() => (window as any).__lemonSchedule.getProject().dailyReports[0].actuals.day?.wrap)).toBe('20:00');
    const crew = page.locator('[data-daily-report-dept] .dvn-scroller').first();
    await crew.scrollIntoViewIfNeeded();
    const person = (await crew.boundingBox())!;
    const finish = await openGlideCellEditor(page, { x: person.x + person.width * 0.58, y: person.y + 72 }, glideCellId(3, 1));
    await expect(finish).toHaveValue('20:00');
    await finish.press('Enter');
    await expect(finish).not.toBeAttached();
    // The crew grid retains its cursor. A summary paste must not write there
    // as well or leave a second undo entry.
    await summary.scrollIntoViewIfNeeded();
    const target = (await summary.boundingBox())!;
    await page.mouse.click(target.x + target.width * 0.25, target.y + 72);
    await expect(page.locator('[data-daily-report-day-summary] #glide-cell-1-1')).toHaveAttribute('aria-selected', 'true');
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData('text/plain', '07:30\t22:15\tMissed');
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    const actuals = () => page.evaluate(() => (window as any).__lemonSchedule.getProject().dailyReports[0].actuals);
    await expect.poll(actuals).toEqual({ day: { call: '07:30', wrap: '22:15', lunch: { kind: 'missed' } } });
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(actuals).toEqual({ day: { wrap: '20:00' } });
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(actuals).toEqual({});
  });

  test('master location flows into the call-sheet editor preview (report seam)', async ({ page }) => {
    await openDayManager(page);

    await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      b.dispatch({ type: 'ADD_LOCATION', payload: { location: { id: 'loc-test-stage', name: 'Test Stage 7', type: 'set', address: '7 Stage Way' } } });
      b.dispatch({ type: 'ADD_LOCATION', payload: { location: { id: 'loc-test-base', name: 'Test Base', type: 'unitBase', address: '7 Base Way' } } });
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned) || v.rows.find((r: any) => r.type === 'DAYBREAK');
      b.dispatch({
        type: 'UPDATE_ROW',
        payload: {
          versionId: v.id,
          rowId: gov.id,
          updates: { daybreakMeta: { locationId: 'loc-test-base', locationIds: ['loc-test-stage', 'loc-test-base'] } },
        },
      });
    });

    // The Day Details catalogue picker writes the master (grouped by location type).
    const masterField = page.locator('[data-master-location]');
    const masterMenu = masterField.locator('[data-search-menu]');
    await expect(masterMenu.getByRole('button', { name: /^Test Base/ })).toBeVisible();
    await masterMenu.getByRole('button', { name: /^Test Base/ }).click();
    // Search matches the TYPE header too: "set" keeps every Set location.
    const masterSearch = masterMenu.locator('[data-search-input]');
    await masterSearch.fill('set');
    const panel = page.locator('[data-search-panel]');
    await expect(panel.getByRole('option', { name: /^Test Stage 7/ })).toBeVisible();
    await expect(panel.getByRole('option', { name: /^Test Base/ })).toHaveCount(0);
    await panel.getByRole('option', { name: /^Test Stage 7/ }).click();
    await expect(masterMenu.getByRole('button', { name: /^Test Stage 7/ })).toBeVisible();
    await expect.poll(async () => page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned) || v.rows.find((r: any) => r.type === 'DAYBREAK');
      return gov.daybreakMeta?.locationId;
    }), { timeout: 5000 }).toBe('loc-test-stage');

    await openCallSheetEdit(page);
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(page.locator('[data-call-sheet-edit]').getByText('Test Stage 7').first()).toBeVisible({ timeout: 12000 });
  });

  test('copy from day applies the source note in one undo entry', async ({ page }) => {
    await openDayManager(page);

    // Note on DAY 1.
    await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned) || v.rows.find((r: any) => r.type === 'DAYBREAK');
      b.dispatch({ type: 'UPDATE_ROW', payload: { versionId: v.id, rowId: gov.id, updates: { daybreakMeta: { note: 'Copy me over' } } } });
    });

    // Select DAY 2 via the toolbar day dropdown, then copy from day (Settings menu).
    await page.getByRole('main').getByRole('button', { name: /Select day/ }).first().click();
    await page.getByPlaceholder('Search days…').first().fill('day 2');
    await page.getByRole('option', { name: /^DAY 2 / }).click();
    await page.getByRole('main').getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Copy from day' }).click();
    await page.getByText('Breaks & Notes', { exact: true }).last().click();
    await page.getByRole('button', { name: 'Copy to this day' }).click();

    // DAY 2's governing daybreak is the first non-pinned break.
    await expect.poll(async () => page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const nonPinned = v.rows.filter((r: any) => r.type === 'DAYBREAK' && !r.pinned);
      return nonPinned.some((r: any) => r.daybreakMeta?.note === 'Copy me over');
    }), { timeout: 5000 }).toBe(true);
  });

  test('deleting a daybreak with details warns first and cancel keeps it', async ({ page }) => {
    await openDayManager(page);
    const dates = await seedDayDates(page);
    expect(dates.length).toBeGreaterThan(1);

    // Put details on the FIRST non-pinned daybreak via the bridge.
    const withMeta = await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const row = v.rows.find((r: any) => r.type === 'DAYBREAK' && !r.pinned);
      b.dispatch({ type: 'UPDATE_ROW', payload: { versionId: v.id, rowId: row.id, updates: { daybreakMeta: { note: 'Keep me' } } } });
      return row.id as string;
    });

    await page.getByRole('button', { name: 'Schedule', exact: true }).click();
    const row = page.locator(`[data-row-id="${withMeta}"]`).first();
    await expect(row).toBeVisible({ timeout: 8000 });
    await row.click({ button: 'right' });

    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await expect(page.getByText('This day has details')).toBeVisible({ timeout: 5000 });
    await page.getByRole('button', { name: 'Cancel' }).click();

    const rows = await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      return v.rows.filter((r: any) => r.type === 'DAYBREAK');
    });
    expect(rows.some(r => r.id === withMeta)).toBe(true);
  });
});
