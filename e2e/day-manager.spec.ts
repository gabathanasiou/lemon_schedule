import { test, expect } from '@playwright/test';
import { openDayManager, openCallSheetEdit, seedDayDates, openSeededProject, gotoDayManager, openGlideCellEditor, glideCellId, reloadProject, waitForPersistedProject, loadSeedProject, APP_URL, seedProjectScript, seedTitle } from './helpers';
import { buildNonShootSet, computeRowData } from '../src/lib/daybreakUtils';
import { buildDayViews } from '../src/lib/dayViewModel';
import { createDailyReport } from '../src/lib/dailyReport';
import { attachProductionDayId } from '../src/lib/dailyReportIdentity';

function seedProductionDays(project: any) {
  const version = project.versions.find((v: any) => v.id === project.activeVersionId) || project.versions[0];
  const calendar = project.calendarVersions.find((c: any) => c.id === project.activeCalendarVersionId) || project.calendarVersions?.[0];
  const containerRows = version.rows
    .filter((r: any) => r.containerId != null && r.containerId !== -1)
    .sort((a: any, b: any) => (a.containerId || 0) - (b.containerId || 0) || a.order - b.order);
  const nonShootSet = buildNonShootSet(calendar?.nonShootDates);
  const startDate = calendar?.productionStart || new Date().toISOString().slice(0, 10);
  const callTimeBase = containerRows.find((r: any) => r.type === 'DAYBREAK')?.daybreakCallTime || '08:00';
  const rowData = computeRowData(containerRows, project.scenes, startDate, nonShootSet, callTimeBase);
  const productionSections = rowData.sections[0]?.isPinned
    ? rowData.sections.filter((_, i) => !(i === 0 && rowData.sections[i].isPinned))
    : rowData.sections;
  return buildDayViews({
    project,
    sections: rowData.sections,
    productionSections,
    sectionDateMap: rowData.sectionDateMap,
    computedRows: rowData.computedRows,
    sectionSums: rowData.sectionSums,
    calendarVersion: calendar,
  });
}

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

  test('daily report: offline lock disables preview Start and blocks Draft editing', async ({ page }) => {
    // Seed a valid Draft for the second production day from the fixture's own plan.
    const project = JSON.parse(loadSeedProject().raw);
    const days = seedProductionDays(project);
    expect(days.length).toBeGreaterThan(1);
    const activeVersion = project.versions.find((v: any) => v.id === project.activeVersionId) || project.versions[0];
    const activeCalendarVersion = project.calendarVersions.find((c: any) => c.id === project.activeCalendarVersionId) || project.calendarVersions?.[0];
    const reportDay = days.slice(1).find(d => d.crew.length > 0) || days[1];
    const report = createDailyReport(project, reportDay, {
      id: 'rm361-offline-draft',
      createdAt: '2026-01-01T08:00:00.000Z',
      activeVersion,
      activeCalendarVersion,
    });
    report.actuals = { day: { wrap: '20:00' } };
    const seeded = attachProductionDayId(project, report);
    seeded.dailyReports = [report];

    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    });
    await page.addInitScript(seedProjectScript({ raw: JSON.stringify(seeded) }));
    await page.goto(`${APP_URL}/lemon_schedule/`);
    await page.getByText(seedTitle(), { exact: true }).first().click({ timeout: 8000 });
    const offlineOk = page.getByRole('button', { name: 'OK', exact: true });
    await expect(offlineOk).toBeVisible({ timeout: 5000 });
    await offlineOk.click();
    await expect(page.getByRole('button', { name: 'Breakdown', exact: true })).toBeVisible({ timeout: 8000 });
    await gotoDayManager(page);
    await page.getByRole('button', { name: 'Daily Report view' }).click();

    // Preview on the day with no report: Start is locked.
    await expect(page.locator('[data-daily-report-mode="preview"]')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('[data-daily-report-start]')).toBeDisabled();
    await expect(page.locator('[data-daily-report-locked]')).toHaveText('View only — starting and editing are locked.');

    // Switch to the pre-seeded Draft day: editing stays locked, no overlays open, no writes land.
    await page.getByRole('main').getByRole('button', { name: /Select day/ }).first().click();
    await page.getByPlaceholder('Search days…').first().fill(`day ${reportDay.chronoDay}`);
    await page.getByRole('option', { name: new RegExp(`^DAY ${reportDay.chronoDay} `) }).click();
    await expect(page.locator('[data-daily-report-mode="draft"]')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('[data-daily-report-locked]')).toHaveText('View only — editing is locked.');
    const nextFrame = () => page.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

    const summary = page.locator('[data-daily-report-day-summary] .dvn-scroller');
    await expect(summary).toBeVisible();
    const sbox = (await summary.boundingBox())!;
    await page.mouse.click(sbox.x + sbox.width * 0.45, sbox.y + 72);
    await page.mouse.dblclick(sbox.x + sbox.width * 0.45, sbox.y + 72);
    await nextFrame();
    await expect(page.locator('#portal textarea, #portal input')).toHaveCount(0);
    // Even a paste onto the selected actual cell must leave the seeded actual untouched.
    await page.mouse.click(sbox.x + sbox.width * 0.25, sbox.y + 72);
    await expect(page.locator('[data-daily-report-day-summary] #glide-cell-1-1')).toHaveAttribute('aria-selected', 'true');
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData('text/plain', '07:30\t22:15\tMissed');
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    const crew = page.locator('[data-daily-report-dept] .dvn-scroller').first();
    if (await crew.count()) {
      await crew.scrollIntoViewIfNeeded();
      const cbox = (await crew.boundingBox())!;
      await page.mouse.click(cbox.x + cbox.width * 0.54, cbox.y + 42);
      await page.mouse.dblclick(cbox.x + cbox.width * 0.58, cbox.y + 72);
      await nextFrame();
      await expect(page.locator('#portal textarea, #portal input')).toHaveCount(0);
    }
    await nextFrame();
    const after = await page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      return {
        count: (p.dailyReports || []).length,
        revision: p.dailyReports?.[0]?.revision,
        actuals: p.dailyReports?.[0]?.actuals,
      };
    });
    expect(after).toEqual({ count: 1, revision: 1, actuals: { day: { wrap: '20:00' } } });
  });

  test('daily report: explicit start freezes a baseline; cancel and no-op writes stay clean', async ({ page }) => {
    await openSeededProject(page);
    await gotoDayManager(page);
    await page.getByRole('button', { name: 'Daily Report view' }).click();
    await expect(page.locator('[data-daily-report-mode="preview"]')).toBeVisible({ timeout: 8000 });

    // Cancel writes nothing: the full report-relevant saved state is unchanged.
    const savedState = () => page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      return JSON.stringify({
        activeVersionId: p.activeVersionId,
        activeCalendarVersionId: p.activeCalendarVersionId,
        versions: p.versions,
        calendarVersions: p.calendarVersions,
        dailyReports: p.dailyReports ?? null,
      });
    });
    const beforeCancel = await savedState();
    expect(JSON.parse(beforeCancel).dailyReports).toBeNull();
    await page.locator('[data-daily-report-start]').click();
    const modal = page.getByRole('dialog').last();
    await expect(modal.getByText(/^Start a draft for .+\?$/)).toBeVisible();
    await modal.getByRole('button', { name: 'Cancel' }).click();
    await expect(modal).not.toBeVisible();
    await expect.poll(savedState).toBe(beforeCancel);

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
    const finish = await openGlideCellEditor(page, { x: person.x + person.width * 0.54, y: person.y + 42 }, glideCellId(3, 0));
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

  test('daily report regeneration keeps or resets actuals and preserves history across undo and reload', async ({ page }) => {
    test.setTimeout(60_000);
    // Seed ONCE per context: openSeededProject's per-navigation init script would
    // overwrite the app's saved project on reload and hide persistence failures.
    const seed = loadSeedProject().data;
    await page.addInitScript((project) => {
      const key = 'lemon_schedule_project_v1_' + project.id;
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(project));
      if (!localStorage.getItem('lemon_schedule_project_index')) {
        localStorage.setItem('lemon_schedule_project_index', JSON.stringify([{
          id: project.id, title: project.title, lastModified: Date.now(), createdAt: Date.now(),
        }]));
      }
    }, seed);
    await page.goto(`${APP_URL}/lemon_schedule/`);
    await page.getByText(seed.title, { exact: true }).first().click({ timeout: 8000 });
    await gotoDayManager(page);
    await page.getByRole('button', { name: 'Daily Report view' }).click();
    await expect(page.locator('[data-daily-report-mode="preview"]')).toBeVisible({ timeout: 8000 });
    await page.locator('[data-daily-report-start]').click();
    await page.getByRole('dialog').last().getByRole('button', { name: 'Start report' }).click();
    await expect(page.locator('[data-daily-report-mode="draft"]')).toBeVisible({ timeout: 8000 });

    const reportState = () => page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      const report = (p.dailyReports || [])[0];
      if (!report) return null;
      return {
        count: p.dailyReports.length,
        revision: report.revision,
        baselineCall: report.baseline.generalCall,
        actuals: report.actuals,
        history: [...(report.history || [])]
          .map((h: any) => ({ revision: h.revision, baselineCall: h.baseline.generalCall, actuals: h.actuals }))
          .sort((a: any, b: any) => a.revision - b.revision),
      };
    });

    const originalCall = (await reportState())!.baselineCall;
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const report = b.getProject().dailyReports[0];
      b.dispatch({
        type: 'SET_DAILY_REPORT_ACTUAL',
        payload: { reportId: report.id, scope: 'day', field: 'wrap', value: '20:00' },
      });
    });
    const retainedActuals = { day: { wrap: '20:00' } };
    await expect.poll(reportState).toMatchObject({ actuals: retainedActuals });

    const planEdit = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const report = b.getProject().dailyReports[0];
      const nextCall = report.baseline.generalCall === '23:45' ? '23:30' : '23:45';
      b.dispatch({
        type: 'UPDATE_ROW',
        payload: {
          versionId: report.source.scheduleVersionId,
          rowId: report.source.governingRowId,
          updates: { daybreakCallTime: nextCall },
        },
      });
      return { nextCall, sectionIndex: report.source.sectionIndex };
    });
    await expect.poll(() => page.evaluate(
      (sectionIndex) => (window as any).__lemonSchedule.getDay({ sectionIndex })?.callTime ?? null,
      planEdit.sectionIndex,
    )).toBe(planEdit.nextCall);

    await expect(page.locator('[data-daily-report-plan-changed]')).toBeVisible({ timeout: 8000 });

    const regenerate = async (mode: 'keep' | 'fresh') => {
      if (mode === 'keep') {
        // First plan change: the banner's Review changes opens the comparison.
        await page.locator('[data-daily-report-plan-changed]')
          .getByRole('button', { name: 'Review changes', exact: true }).click();
      } else {
        await page.locator('[data-daily-report-controls]')
          .getByRole('button', { name: 'Reports', exact: true }).click();
        await page.getByRole('menuitem', { name: 'Regenerate daily report…', exact: true }).click();
      }
      const dialog = page.getByRole('dialog').filter({ has: page.locator('[data-daily-report-regenerate]') });
      await expect(dialog).toBeVisible({ timeout: 5000 });
      if (mode === 'keep') {
        await expect(dialog.getByRole('button', { name: 'Keep recorded values', exact: true })).toBeEnabled();
        await dialog.getByRole('button', { name: 'Keep recorded values', exact: true }).click();
      } else {
        await dialog.getByRole('radiogroup', { name: 'Regeneration choice' })
          .getByText('Start fresh', { exact: true }).click();
        const freshBox = dialog.locator('[data-regeneration-fresh]');
        await expect(freshBox).toBeVisible();
        await freshBox.getByText('I understand — set aside 1 recorded entry and start fresh.', { exact: true }).click();
        await expect(freshBox.getByRole('checkbox')).toBeChecked();
        await expect(dialog.getByRole('button', { name: 'Start fresh', exact: true })).toBeEnabled();
        await dialog.getByRole('button', { name: 'Start fresh', exact: true }).click();
      }
      await expect(dialog).not.toBeVisible({ timeout: 8000 });
    };

    const kept = {
      count: 1,
      revision: 2,
      baselineCall: planEdit.nextCall,
      actuals: retainedActuals,
      history: [{ revision: 1, baselineCall: originalCall, actuals: retainedActuals }],
    };
    await regenerate('keep');
    await expect.poll(reportState).toEqual(kept);

    // Undo restores the pre-regeneration plan and removes the new history entry.
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(reportState).toEqual({
      count: 1, revision: 1, baselineCall: originalCall, actuals: retainedActuals, history: [],
    });

    // Re-apply Keep, persist and reload; history + retained actuals survive.
    await regenerate('keep');
    await expect.poll(reportState).toEqual(kept);
    await waitForPersistedProject(page, `(p.dailyReports || [])[0]?.history?.length === 1 && (p.dailyReports || [])[0]?.actuals?.day?.wrap === '20:00'`);
    await reloadProject(page);
    await expect.poll(reportState).toEqual(kept);
    await expect(page.locator('[data-daily-report-mode="draft"]')).toBeVisible({ timeout: 8000 });

    const fresh = {
      count: 1,
      revision: 3,
      baselineCall: planEdit.nextCall,
      actuals: {},
      history: [
        { revision: 1, baselineCall: originalCall, actuals: retainedActuals },
        { revision: 2, baselineCall: planEdit.nextCall, actuals: retainedActuals },
      ],
    };
    await regenerate('fresh');
    await expect.poll(reportState).toEqual(fresh);

    // Undo of Start fresh restores the kept revision and its actuals.
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(reportState).toEqual(kept);

    // Start fresh persists both prior revisions and empty actuals across reload.
    await regenerate('fresh');
    await expect.poll(reportState).toEqual(fresh);
    // Flush the lifecycle save path as well as the debounced autosave so the
    // assertion below tests persisted content deterministically after undo.
    await page.evaluate(() => { window.dispatchEvent(new Event('pagehide')); });
    await waitForPersistedProject(page, `(p.dailyReports || [])[0]?.revision === 3 && (p.dailyReports || [])[0]?.history?.length === 2 && Object.keys((p.dailyReports || [])[0]?.actuals || {}).length === 0`);
    await reloadProject(page);
    await expect.poll(reportState).toEqual(fresh);
  });

  test('daily report: removed day stays reachable in History and Back returns to the empty day workspace without writes', async ({ page }) => {
    await openSeededProject(page);
    await gotoDayManager(page);
    await page.getByRole('button', { name: 'Daily Report view' }).click();
    await expect(page.locator('[data-daily-report-mode="preview"]')).toBeVisible({ timeout: 8000 });
    await page.locator('[data-daily-report-start]').click();
    await page.getByRole('dialog').last().getByRole('button', { name: 'Start report' }).click();
    await expect(page.locator('[data-daily-report-mode="draft"]')).toBeVisible({ timeout: 8000 });

    const report = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const r = b.getProject().dailyReports[0];
      b.dispatch({ type: 'SET_DAILY_REPORT_ACTUAL', payload: { reportId: r.id, scope: 'day', field: 'wrap', value: '20:00' } });
      b.deleteAllDaybreaks();
      return {
        id: r.id,
        date: r.baseline.date,
        revision: r.revision,
      };
    });
    await expect.poll(() => page.evaluate(() => (window as any).__lemonSchedule.getDays().days.length)).toBe(0);
    await expect(page.getByText('No production days yet', { exact: true })).toBeVisible({ timeout: 8000 });
    const beforeHistory = await page.evaluate(() => JSON.stringify((window as any).__lemonSchedule.getProject()));

    // History from the empty day workspace reaches the deleted day's saved report.
    await page.locator('[data-daily-report-history-open]').click();
    const historyModal = page.getByRole('dialog').filter({ has: page.locator('[data-report-history-modal]') });
    await expect(historyModal).toBeVisible();
    const search = historyModal.locator('[data-search-input]');
    await search.click();
    await search.fill(report.date);
    const saved = page.locator('[data-search-panel] [data-search-item]').filter({ has: page.locator('[data-report-history-kind="current"]') });
    await expect(saved).toHaveCount(1);
    await saved.click();
    await expect(historyModal).not.toBeVisible();
    await expect(page.locator('[data-daily-report-mode="history"]')).toBeVisible();
    await expect(page.locator('[data-daily-report-readonly="true"]')).toHaveCount(1);
    await expect(page.locator('[data-daily-report-status]')).toHaveText('History');
    await expect(page.locator('[data-daily-report-start]')).toHaveCount(0);
    await expect(page.locator('[data-daily-report-review-changes]')).toHaveCount(0);

    // Back returns to the empty workspace, not a phantom live draft, and writes nothing.
    await page.locator('[data-daily-report-history-back]').click();
    await expect(page.getByText('No production days yet', { exact: true })).toBeVisible();
    await expect(page.locator('[data-daily-report]')).toHaveCount(0);
    await expect(page.locator('[data-daily-report-start]')).toHaveCount(0);
    const afterHistory = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      return {
        project: JSON.stringify(p),
        reports: (p.dailyReports || []).map((r: any) => ({
          id: r.id,
          revision: r.revision,
          actuals: r.actuals,
        })),
      };
    });
    expect(afterHistory.project).toBe(beforeHistory);
    expect(afterHistory.reports).toEqual([{ id: report.id, revision: report.revision, actuals: { day: { wrap: '20:00' } } }]);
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
