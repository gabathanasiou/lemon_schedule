import { test, expect, type Page } from '@playwright/test';
import { APP_URL, ensureProject, waitForPersistedProject, glideCellId, waitForGlideCellSelected, openGlideCellEditor } from './helpers';

/**
 * Budgeting phase 1 (roadmap 334) — the authoring loop end to end: the empty
 * state creates a real budget from the Feature template, the sheet/library
 * render, and the result persists. The linked-line test proves the schedule
 * loop: a linked quantity follows the stripboard with no sync step, and a
 * version lock freezes it. Pure maths lives in `src/lib/__tests__/budget.test.ts`.
 */

const budgetTab = '[data-presence-anchor="nav:tab:budget"]';
const librarySubTab = '[data-presence-anchor="nav:subtab:library"]';

/** Item 362 — the grid publishes its RENDERED column widths (px) so geometry
 *  steps follow the fill/resize instead of hardcoding the designed sum. */
async function renderedWidths(page: Page, selector: string): Promise<number[]> {
  const raw = await page.locator(`${selector} [data-column-widths]`).first().getAttribute('data-column-widths');
  return raw ? JSON.parse(raw) as number[] : [];
}

/** Pixel width of a painted grid label in the kit Glide theme font (12px). */
async function canvasTextWidth(page: Page, text: string): Promise<number> {
  return page.evaluate((value) => {
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return 0;
    ctx.font = '12px Inter, Roboto, -apple-system, BlinkMacSystemFont, avenir next, avenir, segoe ui, helvetica neue, helvetica, Ubuntu, noto, arial, sans-serif';
    return ctx.measureText(value).width;
  }, text);
}

test.describe('Budget', () => {
  // The fill-width sheet (item 362) grows to the page; a wide viewport keeps
  // every designed column visible for geometry clicks.
  test.use({ viewport: { width: 1440, height: 900 } });

  test.describe.configure({ mode: 'serial' });

  test('creates a Feature budget from the empty state and persists it', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await expect(page.getByText('Build a budget')).toBeVisible({ timeout: 8000 });

    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });

    const summary = await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary());
    expect(summary.categories).toBe(4);
    expect(summary.accounts).toBe(25);
    expect(summary.lines).toBe(0);
    expect(summary.totals.grandTotalCents).toBe(0);

    // The shared library/settings surface is reachable and shows live values.
    await page.locator(librarySubTab).click();
    await expect(page.getByText('Budget settings')).toBeVisible({ timeout: 5000 });
    await page.locator('[data-library-section="globals"]').click();
    await expect(page.getByText('SHOOT_DAYS')).toBeVisible();

    // Item 354/358 — the budget owns the currency default and the OT policy.
    await page.locator('[data-library-section="overtime"]').click();
    const crewPolicy = page.locator('[data-overtime-policy="crew"]');
    await expect(crewPolicy).toBeVisible();
    await crewPolicy.click();
    await expect(page.getByRole('heading', { name: 'Overtime policy — Crew' })).toBeVisible({ timeout: 5000 });
    const paidDay = page.getByRole('spinbutton', { name: 'Paid day hours' });
    await paidDay.fill('9');
    await paidDay.blur();
    await page.getByRole('button', { name: 'Save policy' }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__lemonSchedule.getProject().productionInfo?.overtime?.dailyHours)).toBe(9);

    await page.locator('[data-presence-anchor="nav:subtab:budget"]').click();
    await test.step('the category rail collapses and drag-resizes (item 355)', async () => {
      const rail = page.locator('[data-budget-category-rail]');
      await expect(rail).toBeVisible();
      const before = await rail.evaluate(el => el.getBoundingClientRect().width);
      await page.getByRole('button', { name: 'Hide categories' }).click();
      await expect(page.locator('[data-budget-category-rail][data-collapsed="true"]')).toBeVisible();
      await page.getByRole('button', { name: 'Show categories' }).click();
      const handle = page.locator('[data-budget-rail-resize]');
      const box = await handle.boundingBox();
      expect(box).toBeTruthy();
      await page.mouse.move(box!.x + box!.width / 2, box!.y + 40);
      await page.mouse.down();
      await page.mouse.move(box!.x + 60, box!.y + 40, { steps: 5 });
      await page.mouse.up();
      expect(await rail.evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(before);
      // Restore the width so the trailing lanes stay in the same place for
      // the geometry-driven steps below.
      const box2 = await handle.boundingBox();
      expect(box2).toBeTruthy();
      await page.mouse.move(box2!.x + box2!.width / 2, box2!.y + 40);
      await page.mouse.down();
      await page.mouse.move(box2!.x - 60, box2!.y + 40, { steps: 5 });
      await page.mouse.up();
    });

    await test.step('(i) inspects/edits each row kind — it never quick-adds', async () => {
      await page.locator('[data-presence-anchor="nav:subtab:budget"]').click();
      const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
      expect(box).toBeTruthy();
      // Item 416: the dedicated info column is gone; the info action is the
      // trailing lane INSIDE the Account / Description cell (col 1). Roadmap
      // 407 retires the repeated trailing trash column too (Delete stays in
      // the row modal and right-click menu), so no synthetic column remains.
      const widths = await renderedWidths(page, '[data-budget-grid]');
      expect(widths.length).toBe(10);
      // Item 362: fill — the rendered columns consume the measured width minus
      // the reserved 12px right scroll gutter (a narrow window keeps the
      // natural-width fallback, which still reaches the fill target).
      expect(widths.reduce((s, w) => s + w, 0)).toBeGreaterThanOrEqual(Math.floor(box!.width) - 12 - 2);
      // Band headings (category/account) span cols 1..6 and anchor their info
      // lane just after the label (padding 8 + measured label + gap 4 + lane
      // center 12); a line's Description cell keeps the trailing lane.
      const bandInfoX = async (rowIndex: number): Promise<number> => {
        await expect(page.locator(`#${glideCellId(1, rowIndex)}`)).toBeAttached({ timeout: 5000 });
        const label = (await page.locator(`#${glideCellId(1, rowIndex)}`).textContent()) ?? '';
        const textW = await canvasTextWidth(page, label);
        return box!.x + widths[0] + 8 + textW + 4 + 12;
      };
      const lineInfoX = box!.x + widths[0] + widths[1] - 12;
      const rowY = (row: number) => box!.y + 30 + row * 26 + 13;
      const linesBefore = (await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary())).lines;

      await page.mouse.click(await bandInfoX(0), rowY(0));
      await waitForGlideCellSelected(page, glideCellId(1, 0));
      await expect(page.getByRole('heading', { name: /^Category —/ })).toBeVisible({ timeout: 5000 });
      await page.getByRole('button', { name: 'Done', exact: true }).click();

      await page.mouse.click(await bandInfoX(1), rowY(1));
      await waitForGlideCellSelected(page, glideCellId(1, 1));
      await expect(page.getByRole('heading', { name: /^Account —/ })).toBeVisible({ timeout: 5000 });
      await page.getByRole('button', { name: 'Done', exact: true }).click();

      // A line in the first account sits directly under it (row 2).
      const lineId = await page.evaluate(() => {
        const b = (window as any).__lemonSchedule;
        const account = b.getProject().budget.accounts[0];
        const line = b.makeBudgetLine({ accountId: account.id, description: 'Info row proof', qty: 1, rateCents: 100 });
        b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
        return line.id;
      });
      await page.mouse.click(lineInfoX, rowY(2));
      await waitForGlideCellSelected(page, glideCellId(1, 2));
      await expect(page.getByRole('heading', { name: 'Line — Info row proof' })).toBeVisible({ timeout: 5000 });
      await page.getByRole('button', { name: 'Done', exact: true }).click();

      const after = await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary());
      expect(after.lines).toBe(linesBefore + 1);
      expect(after.lineItems.some((l: any) => l.id === lineId)).toBe(true);

      await page.evaluate((id) => {
        (window as any).__lemonSchedule.dispatch({ type: 'DELETE_BUDGET_LINE', payload: id });
      }, lineId);
    });

    await test.step('Shift+Enter and the context menu add lines without the modal', async () => {
      const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
      expect(box).toBeTruthy();
      const rowY = (row: number) => box!.y + 30 + row * 26 + 13;
      const before = (await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary())).lines;

      // Focus the category row, then Shift+Enter — one line, no modal, the
      // selection lands on the new row.
      await page.mouse.click(box!.x + 100, rowY(0));
      await waitForGlideCellSelected(page, glideCellId(1, 0));
      await page.keyboard.press('Shift+Enter');
      await expect.poll(async () => (await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary())).lines).toBe(before + 1);
      await expect(page.getByRole('heading', { name: /^Line —/ })).toHaveCount(0);

      // Context menu → "Add line…" asks a count and commits N lines as ONE
      // undo entry.
      await page.mouse.click(box!.x + 100, rowY(0), { button: 'right' });
      await page.getByText('Add line…', { exact: true }).click();
      const prompt = page.getByRole('dialog').locator('input').first();
      await expect(prompt).toBeVisible({ timeout: 5000 });
      await prompt.fill('3');
      await prompt.press('Enter');
      await expect.poll(async () => (await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary())).lines).toBe(before + 4);

      await page.evaluate(() => (window as any).__lemonSchedule.undo());
      await expect.poll(async () => (await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary())).lines).toBe(before + 1);
    });

    await test.step('description editing — double-click, type-to-edit, Enter, Escape, outside click, undo, delete', async () => {
      const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
      expect(box).toBeTruthy();
      const widths = await renderedWidths(page, '[data-budget-grid]');
      const rowY = (row: number) => box!.y + 30 + row * 26 + 13;
      const linePoint = { x: box!.x + widths[0] + widths[1] / 2, y: rowY(2) };
      const descOf = () => page.evaluate(() => {
        const b = (window as any).__lemonSchedule;
        const p = b.getProject();
        const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
        return v.lines[0]?.description as string | undefined;
      });
      const before = await descOf();
      const portalEditor = () => page.locator('#portal textarea, #portal input').first();

      // Double-click opens the editor seeded with the current description;
      // typing multiple characters must not snap back to the seed/first key.
      await openGlideCellEditor(page, linePoint, glideCellId(1, 2));
      await expect(portalEditor()).toHaveValue(before ?? '');
      await portalEditor().fill('Edited description');
      await expect(portalEditor()).toHaveValue('Edited description');
      const t1 = await page.evaluate(() => Date.now());
      await page.waitForFunction((t) => Date.now() - t >= 250, t1);
      await page.keyboard.press('Enter');
      await expect.poll(descOf).toBe('Edited description');

      // Escape cancels the edit without committing.
      await openGlideCellEditor(page, linePoint, glideCellId(1, 2));
      await portalEditor().fill('Should cancel');
      await expect(portalEditor()).toHaveValue('Should cancel');
      await page.keyboard.press('Escape');
      await expect(page.locator('#portal textarea, #portal input')).toHaveCount(0);
      await expect.poll(descOf).toBe('Edited description');

      // Outside click commits the typed text.
      await openGlideCellEditor(page, linePoint, glideCellId(1, 2));
      await portalEditor().fill('Outside commit');
      await expect(portalEditor()).toHaveValue('Outside commit');
      await page.mouse.click(box!.x + widths[0] + 20, rowY(1));
      await expect.poll(descOf).toBe('Outside commit');

      // Undo restores the prior description.
      await page.evaluate(() => (window as any).__lemonSchedule.undo());
      await expect.poll(descOf).toBe('Edited description');

      // Type-to-edit: the first key opens the overlay and further keys append
      // (live custom-field value, not the original seed).
      await page.mouse.click(linePoint.x, linePoint.y);
      await waitForGlideCellSelected(page, glideCellId(1, 2));
      await page.keyboard.press('f');
      await expect(portalEditor()).toBeAttached({ timeout: 4000 });
      await expect(portalEditor()).toBeFocused({ timeout: 4000 });
      await page.keyboard.type('resh label', { delay: 20 });
      await expect(portalEditor()).toHaveValue('fresh label');
      const t2 = await page.evaluate(() => Date.now());
      await page.waitForFunction((t) => Date.now() - t >= 250, t2);
      await page.keyboard.press('Enter');
      await expect.poll(descOf).toBe('fresh label');

      // Delete/Backspace reaches the same empty-commit rule as plain text
      // cells (BudgetView keeps the prior description when empty).
      await page.mouse.click(linePoint.x, linePoint.y);
      await waitForGlideCellSelected(page, glideCellId(1, 2));
      await page.keyboard.press('Delete');
      await expect.poll(descOf).toBe('fresh label');
    });

    await test.step('formula cells open the shared inline formula editor (roadmap 419)', async () => {
      const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
      expect(box).toBeTruthy();
      const widths = await renderedWidths(page, '[data-budget-grid]');
      const rowY = (row: number) => box!.y + 30 + row * 26 + 13;
      const formulaLineId = await page.evaluate(() => {
        const b = (window as any).__lemonSchedule;
        const account = b.getProject().budget.accounts[0];
        const line = b.makeBudgetLine({ accountId: account.id, description: 'Formula read-only proof', qty: 1, rateCents: 100 });
        line.qtyFormula = '1';
        line.rateFormula = '100';
        line.multiplierFormula = '2';
        b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
        return line.id as string;
      });
      await expect(page.locator(`#${glideCellId(1, 3)}`)).toContainText('Formula read-only proof', { timeout: 5000 });
      const colCenterX = (col: number) => box!.x + widths.slice(0, col).reduce((s, w) => s + w, 0) + widths[col] / 2;
      const formulaInput = page.locator('#portal [data-formula-field] input[data-formula-inline]');
      // Existing expressions open on double-click; Escape cancels with no write.
      for (const [col, expression] of [[2, '1'], [4, '100'], [5, '2']] as const) {
        const editor = await openGlideCellEditor(page, { x: colCenterX(col), y: rowY(3) }, glideCellId(col, 3));
        await expect(editor).toHaveValue(expression);
        await editor.press('Escape');
        await expect(formulaInput).toHaveCount(0);
      }
      await page.mouse.click(colCenterX(4), rowY(3));
      await waitForGlideCellSelected(page, glideCellId(4, 3));
      await page.keyboard.press('Enter');
      await expect(formulaInput).toHaveValue('100');
      await formulaInput.press('Escape');
      await expect(formulaInput).toHaveCount(0);
      await page.evaluate((id) => {
        (window as any).__lemonSchedule.dispatch({ type: 'DELETE_BUDGET_LINE', payload: id });
      }, formulaLineId);
      await expect.poll(async () => (await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary())).lines).toBe(1);
    });

    await waitForPersistedProject(page, 'p.budget && p.budget.categories.length === 4 && p.budget.versions.length === 1 && p.budget.versions[0].lines.length === 1');
    await page.reload();
    await page.waitForFunction(() => !!(window as any).__lemonSchedule, undefined, { timeout: 10000 });
    const afterReload = await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary());
    expect(afterReload.categories).toBe(4);
    expect(afterReload.accounts).toBe(25);

    await test.step('an expense becomes Actual spend in the cost report', async () => {
      await page.locator('[data-presence-anchor="nav:subtab:expenses"]').click();
      await page.getByRole('button', { name: 'Add expense' }).click();
      await expect(page.getByRole('heading', { name: /Expense —/ })).toBeVisible({ timeout: 5000 });

      await page.getByRole('textbox', { name: 'What was bought' }).fill('Lens rental');
      await page.getByRole('textbox', { name: 'What was bought' }).blur();
      const amount = page.getByRole('spinbutton', { name: 'Expense amount' });
      await amount.fill('1200');
      await amount.blur();

      // Charge the chart's first account (seed-agnostic: resolve via the bridge).
      const accountLabel = await page.evaluate(() => {
        const b = (window as any).__lemonSchedule;
        const account = b.getProject().budget.accounts.find((a: any) => a.number === '1100');
        return `${account.number} ${account.name}`.trim();
      });
      await page.getByRole('tab', { name: 'Allocation' }).click();
      await page.locator('[data-presence-anchor="ui:text:Unallocated"]').click();
      await page.getByText(accountLabel, { exact: true }).click();
      await page.getByRole('button', { name: 'Done', exact: true }).click();

      await expect.poll(async () => (await page.evaluate(() => (window as any).__lemonSchedule.costReportSummary())).totals.actualCents).toBe(120000);
      const cost = await page.evaluate(() => (window as any).__lemonSchedule.costReportSummary());
      const unallocated = cost.rows.find((r: any) => r.kind === 'unallocated' && r.number === '1100');
      expect(unallocated.actualCents).toBe(120000);
      expect(cost.totals.efcCents).toBeGreaterThanOrEqual(120000);

      await page.locator('[data-presence-anchor="nav:subtab:budget"]').click();
      await page.locator('[data-presence-anchor="nav:subtab:cost"]').click();
      await expect(page.locator('[data-cost-report]')).toBeVisible({ timeout: 5000 });
      const symbol = await page.evaluate(() => (window as any).__lemonSchedule.getProject().budget?.settings?.currencySymbol || '$');
      await expect(page.getByText(`${symbol}1,200`, { exact: true }).first()).toBeVisible();

      await test.step('the cost grid edits ETC inline and clears back to auto', async () => {
        const scroller = page.locator('[data-cost-report] .dvn-scroller').first();
        // Item 362: read the RENDERED widths (the sheet fills the page); ETC is
        // the 6th data column (disclosure · item · budget · actual · committed
        // · ETC).
        const widths = await renderedWidths(page, '[data-cost-report]');
        expect(widths.length).toBe(10);
        const box = await scroller.boundingBox();
        expect(box).toBeTruthy();
        // Item 362: fill or a natural-width narrow fallback — either way the
        // columns consume at least the measured width minus the reserved 12px
        // right scrollbar gutter.
        expect(widths.reduce((s, w) => s + w, 0)).toBeGreaterThanOrEqual(Math.floor(box!.width) - 12 - 2);
        const etcX = widths.slice(0, 5).reduce((s, w) => s + w, 0) + widths[5] / 2;
        await page.mouse.click(box!.x + etcX, box!.y + 30 + 2 * 26 + 13);
        await waitForGlideCellSelected(page, glideCellId(5, 2));
        // Type-to-open (`editOnType`): the first keystroke opens the overlay
        // editor, which is more reliable than Enter before the canvas focus
        // settles; fill then guarantees the exact value.
        await page.keyboard.type('6');
        const editor = page.locator('#portal textarea:not([disabled]), #portal input:not([disabled])').first();
        await expect(editor).toBeVisible({ timeout: 5000 });
        // Fill through the overlay input directly — the editor can open before
        // its input takes focus under parallel load, and `fill` owns focus.
        await editor.fill('6000');
        await expect(editor).toHaveValue('6000');
        // Glide's overlay needs a beat to register the last keystroke before
        // Enter commits (the editor is a React island over the canvas).
        const typedAt = await page.evaluate(() => Date.now());
        await page.waitForFunction((t) => Date.now() - t >= 250, typedAt);
        await page.keyboard.press('Enter');
        await expect.poll(async () => page.evaluate(() => {
          const b = (window as any).__lemonSchedule;
          const p = b.getProject();
          const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
          return v.lines[0]?.etcCents;
        })).toBe(600000);

        await page.evaluate(() => {
          const b = (window as any).__lemonSchedule;
          const p = b.getProject();
          const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
          b.dispatch({ type: 'UPDATE_BUDGET_LINE', payload: { id: v.lines[0].id, updates: { etcCents: undefined } } });
        });
        await expect.poll(async () => page.evaluate(() => {
          const b = (window as any).__lemonSchedule;
          const p = b.getProject();
          const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
          return v.lines[0]?.etcCents;
        })).toBeUndefined();
      });

      await test.step('switching views keeps the record and the scroll', async () => {
        // Roadmap 406: Budget and Cost Report are sibling tabs in the tab's
        // PageToolbar (one active indicator; direct hashes #/budget/cost).
        const budgetView = page.locator('[data-presence-anchor="nav:subtab:budget"]');
        const costView = page.locator('[data-presence-anchor="nav:subtab:cost"]');
        const scroller = (selector: string) => page.locator(`${selector} .dvn-scroller`).first();
        const frame = () => page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

        await budgetView.click();
        await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
        const budgetGrid = scroller('[data-budget-grid]');
        await page.evaluate(() => {
          const el = document.querySelector('[data-budget-grid] .dvn-scroller') as HTMLElement | null;
          if (el) el.scrollTop = 0;
        });
        const budgetBox = await budgetGrid.boundingBox();
        expect(budgetBox).toBeTruthy();
        // Account 1200 is row 3 in Budget; in Cost it moves to row 4 because
        // the account's Unallocated row is inserted above it.
        await page.mouse.click(budgetBox!.x + 100, budgetBox!.y + 30 + 3 * 26 + 13);
        await waitForGlideCellSelected(page, glideCellId(1, 3));
        await page.evaluate(() => {
          const el = document.querySelector('[data-budget-grid] .dvn-scroller') as HTMLElement | null;
          if (el) el.scrollTop = 100;
        });
        await frame();
        await expect.poll(async () => scroller('[data-budget-grid]').evaluate((node) => (node as HTMLElement).scrollTop)).toBe(100);

        await costView.click();
        await expect(page.locator('[data-cost-report]')).toBeVisible({ timeout: 5000 });
        await expect.poll(async () => {
          const el = await scroller('[data-cost-report]').evaluate((node) => (node as HTMLElement).scrollTop);
          return el;
        }).toBe(126);
        await waitForGlideCellSelected(page, glideCellId(1, 4));
        await expect(page.locator('#glide-cell-1-4')).toContainText('1200');

        await budgetView.click();
        await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
        await expect.poll(async () => {
          const el = await scroller('[data-budget-grid]').evaluate((node) => (node as HTMLElement).scrollTop);
          return el;
        }).toBe(100);
        await waitForGlideCellSelected(page, glideCellId(1, 3));
        await expect(page.locator('#glide-cell-1-3')).toContainText('1200');
      });
    });
  });

  test('linked lines follow the schedule, pin freezes them, and a locked version cannot drift', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });

    const first = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const budget = p.budget;
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      // One extra production day (a daybreak opens a section below it).
      b.dispatch({ type: 'UPDATE_VERSION', payload: { id: v.id, rows: [...v.rows, { id: b.newId(), type: 'DAYBREAK', containerId: 1, order: 99999, daybreakCallTime: '08:00' }] } });
      const account = budget.accounts.find((a: any) => a.number === '2400');
      const line = b.makeBudgetLine({
        accountId: account.id,
        description: 'Set operations day rate',
        qty: 0,
        rateCents: 50000,
        unit: 'unit-day',
        source: { kind: 'shootDays' },
      });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      return { lineId: line.id, summary: b.budgetSummary() };
    });
    expect(first.summary.linkedLines).toBe(1);
    expect(first.summary.lines).toBe(1);
    const q1 = first.summary.totals.baseCents;
    const linkedQty = first.summary.lineItems[0].qty;
    expect(q1).toBeGreaterThan(0);
    expect(linkedQty).toBeGreaterThan(0);

    // A schedule change moves the linked quantity with no sync button.
    const second = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      b.dispatch({ type: 'UPDATE_VERSION', payload: { id: v.id, rows: [...v.rows, { id: b.newId(), type: 'DAYBREAK', containerId: 1, order: 99999, daybreakCallTime: '08:00' }] } });
      return b.budgetSummary();
    });
    expect(second.totals.baseCents).toBe(q1 + 50000);

    await test.step('the schedule review applies drifted quantities as one undo entry', async () => {
      const pastBefore = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
      const storedQty = async () => page.evaluate(() => {
        const p = (window as any).__lemonSchedule.getProject();
        return p.budget.versions.find((v: any) => v.id === p.budget.activeVersionId).lines[0].qty;
      });
      expect(await storedQty()).toBe(0);

      // The toolbar advertises the drift; the modal reviews it before writing.
      await page.getByRole('button', { name: /1 schedule change/ }).click();
      await expect(page.getByRole('heading', { name: 'Updates from the schedule' })).toBeVisible();
      await expect(page.getByText('No cost change')).toBeVisible();
      await page.getByRole('button', { name: 'Apply 1 change' }).click();

      await expect.poll(storedQty).toBe(2);
      expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(pastBefore + 1);
      // The review cleared; the live quantity is unchanged.
      await expect(page.getByRole('button', { name: 'Quantities up to date' })).toBeVisible();
      expect((await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary())).totals.baseCents).toBe(q1 + 50000);

      // One batch = one undo entry; the stored snapshot returns to 0.
      await page.evaluate(() => (window as any).__lemonSchedule.undo());
      await expect.poll(storedQty).toBe(0);
    });

    // Pin the current quantity, then move the schedule again: the line holds.
    await page.evaluate(({ lineId, qty }) => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({ type: 'PIN_BUDGET_LINE', payload: { lineId, qty } });
    }, { lineId: first.lineId, qty: linkedQty });
    const pin = await page.evaluate(() => (window as any).__lemonSchedule.getProject().budget.versions[0].lines.find((l: any) => l.source));
    expect(pin.qtyOverride).toBe(linkedQty);
    const pinnedTotal = await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary().totals.baseCents);

    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      b.dispatch({ type: 'UPDATE_VERSION', payload: { id: v.id, rows: [...v.rows, { id: b.newId(), type: 'DAYBREAK', containerId: 1, order: 99999, daybreakCallTime: '08:00' }] } });
    });
    expect((await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary().totals.baseCents))).toBe(pinnedTotal);

    // Locking through the UI pins every live-linked quantity and freezes edits.
    await page.getByRole('button', { name: 'Lock budget version' }).click();
    await page.getByText('Lock version…').click();
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect.poll(async () => (await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary())).locked).toBe(true);
    const lockedTotal = await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary().totals.baseCents);
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      b.dispatch({ type: 'UPDATE_VERSION', payload: { id: v.id, rows: [...v.rows, { id: b.newId(), type: 'DAYBREAK', containerId: 1, order: 99999, daybreakCallTime: '08:00' }] } });
    });
    expect((await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary().totals.baseCents))).toBe(lockedTotal);

    await test.step('the Day Manager Expenses card quick-adds, edits via (i), and persists', async () => {
      const symbol = await page.evaluate(() => (window as any).__lemonSchedule.getProject().budget?.settings?.currencySymbol || '$');
      await page.getByRole('button', { name: 'Production', exact: true }).click();
      await page.locator('[data-day-tab="expenses"]').click();
      const day = await page.evaluate(() => (window as any).__lemonSchedule.getDays().days[0]);
      expect(day).toBeTruthy();

      const before = await page.evaluate(() => (window as any).__lemonSchedule.getProject().expenses?.length || 0);
      await page.locator('[data-expenses-section]').getByRole('button', { name: 'Add expense' }).click();
      // Quick add: an editable row appears — the modal stays closed.
      await expect.poll(async () => (await page.evaluate(() => (window as any).__lemonSchedule.getProject().expenses?.length || 0))).toBe(before + 1);
      await expect(page.getByRole('heading', { name: /^Expense —/ })).toHaveCount(0);
      const attributed = await page.evaluate(() => {
        const expenses = (window as any).__lemonSchedule.getProject().expenses;
        return expenses[expenses.length - 1];
      });
      expect(attributed.dayNumber).toBe(day.chronoDay);
      expect(attributed.dayDate).toBe(day.date);

      // (i) opens the SAME shared modal (commit-on-blur fields inside).
      const section = page.locator('[data-expenses-section]');
      await section.locator('[data-expenses-grid] .dvn-scroller').first().scrollIntoViewIfNeeded();
      const box = await section.locator('[data-expenses-grid] .dvn-scroller').first().boundingBox();
      expect(box).toBeTruthy();
      // Item 416: the info action is the trailing lane inside the Description
      // cell (first column); the trailing actions lane (56px) is the trash.
      const expenseWidths = await renderedWidths(page, '[data-expenses-section]');
      const descInfoX = box!.x + expenseWidths[0] - 12;
      await page.mouse.click(descInfoX, box!.y + 30 + 13);
      await expect(page.getByRole('heading', { name: /^Expense —/ })).toBeVisible({ timeout: 5000 });

      await page.getByRole('textbox', { name: 'What was bought' }).fill('Craft service');
      await page.getByRole('textbox', { name: 'What was bought' }).blur();
      const amount = page.getByRole('spinbutton', { name: 'Expense amount' });
      await amount.fill('750');
      await amount.blur();
      await page.getByRole('button', { name: 'Done', exact: true }).click();

      await expect(section).toContainText(`${symbol}750`);
      expect((await page.evaluate(() => (window as any).__lemonSchedule.getProject().expenses)).find((e: any) => e.id === attributed.id).description).toBe('Craft service');

      // Re-open the same row through its info lane and edit it.
      await page.mouse.click(descInfoX, box!.y + 30 + 13);
      const editAmount = page.getByRole('spinbutton', { name: 'Expense amount' });
      await editAmount.fill('800');
      await editAmount.blur();
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(section).toContainText(`${symbol}800`);

      await waitForPersistedProject(page, 'p.expenses && p.expenses.some(e => e.description === "Craft service" && e.amountCents === 80000)');
      await page.reload();
      await ensureProject(page);
      await page.getByRole('button', { name: 'Production', exact: true }).click();
      await page.locator('[data-day-tab="expenses"]').click();
      await expect(page.locator('[data-expenses-section]')).toContainText(`${symbol}800`);
    });

    await test.step('crew overtime computes, posts to expenses and persists', async () => {
      const symbol = await page.evaluate(() => (window as any).__lemonSchedule.getProject().budget?.settings?.currencySymbol || '$');
      await page.locator('[data-day-tab="crew"]').click();
      const seeded = await page.evaluate(() => {
        const b = (window as any).__lemonSchedule;
        const p = b.getProject();
        b.dispatch({ type: 'ADD_CREW_PERSON', payload: { role: 'cameraOperator', person: { id: 'ot-p1', name: 'OT ALEX', rateCents: 10000, rateUnit: 'day' } } });
        const version = p.versions.find((v: any) => v.id === p.activeVersionId);
        const pinned = version.rows.find((r: any) => r.type === 'DAYBREAK' && (r.pinned || (r.containerId === 1 && r.order === 0)));
        b.dispatch({
          type: 'UPDATE_ROW',
          payload: {
            versionId: p.activeVersionId,
            rowId: pinned.id,
            updates: { daybreakMeta: { ...(pinned.daybreakMeta || {}), crewSlots: [{ id: 'slot-ot', role: 'cameraOperator', personId: 'ot-p1' }], overtime: { actualWrap: '21:00' } } },
          },
        });
        return b.overtimeSummary();
      });
      // Day 1 call 08:00 → actual wrap 21:00 = 13h; 3h OT (10h paid, 2h×1.5 + 1h×2).
      expect(seeded[0].otHours).toBe(3);
      expect(seeded[0].costCents).toBe(5000);
      expect(seeded[0].noRate).toEqual([]);

      // The Overtime section (not a modal) reads the SAME engine.
      const overtimeSection = page.locator('[data-section="overtime"]');
      await expect(overtimeSection).toContainText(`3h · ${symbol}50`, { timeout: 5000 });
      await expect(overtimeSection.locator('[data-overtime-glide]').first()).toBeVisible();

      await overtimeSection.locator('[data-overtime-post]').click();
      await page.getByRole('button', { name: 'Confirm', exact: true }).click();
      await expect.poll(async () => {
        const expenses = await page.evaluate(() => (window as any).__lemonSchedule.getProject().expenses || []);
        const ot = expenses.find((e: any) => String(e.description).startsWith('Overtime — OT ALEX'));
        return ot ? ot.amountCents : 0;
      }).toBe(5000);
      const posted = await page.evaluate(() => (window as any).__lemonSchedule.getProject().expenses.find((e: any) => String(e.description).startsWith('Overtime —')));
      expect(posted.method).toBe('payroll');
      expect(posted.status).toBe('actual');
      expect(posted.dayNumber).toBe(1);
      await waitForPersistedProject(page, 'p.expenses && p.expenses.some(e => String(e.description).startsWith("Overtime —")) && p.versions[0].rows.some(r => r.daybreakMeta && r.daybreakMeta.overtime)');
      await page.reload();
      await ensureProject(page);
      await page.getByRole('button', { name: 'Production', exact: true }).click();
      await page.locator('[data-day-tab="crew"]').click();
      await expect(page.locator('[data-section="overtime"]')).toContainText(`3h · ${symbol}50`);
      const afterReload = await page.evaluate(() => (window as any).__lemonSchedule.overtimeSummary());
      expect(afterReload[0].costCents).toBe(5000);
    });
  });

  test('expense references reject unknown PO paste atomically and the modal shows effective allocation', async ({ page }) => {
    for (const permission of ['clipboard-read', 'clipboard-write']) {
      await page.context().grantPermissions([permission], { origin: APP_URL });
    }
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });

    const ids = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const a1 = p.budget.accounts.find((a: any) => a.number === '1100') || p.budget.accounts[0];
      const a2 = p.budget.accounts.find((a: any) => a.number === '1200') || p.budget.accounts[1];
      const l1 = b.makeBudgetLine({ accountId: a1.id, description: 'Camera rental', qty: 1, rateCents: 100000 });
      const l2 = b.makeBudgetLine({ accountId: a2.id, description: 'Producer fee', qty: 1, rateCents: 50000 });
      for (const line of [l1, l2]) b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      const po = b.makePurchaseOrder({ number: 'PO-1001', vendor: 'Acme Camera', amountCents: 500000, accountId: a1.id, status: 'open' });
      b.dispatch({ type: 'ADD_PURCHASE_ORDER', payload: po });
      const rows = [
        b.makeExpense({ description: 'PO paste target', accountId: a1.id, lineId: l1.id, poId: po.id, amountCents: 100000, date: '2026-08-01', status: 'actual', method: 'card', createdAt: 1 }),
        b.makeExpense({ description: 'Mismatch expense', accountId: a2.id, lineId: l1.id, amountCents: 700, date: '2026-08-03', status: 'actual', method: 'card', createdAt: 2 }),
        b.makeExpense({ description: 'Line-only expense', lineId: l2.id, amountCents: 3000, date: '2026-08-02', status: 'actual', method: 'card', createdAt: 3 }),
      ];
      for (const expense of rows) b.dispatch({ type: 'ADD_EXPENSE', payload: expense });
      return {
        a1: { id: a1.id, label: `${a1.number} ${a1.name}`.trim() },
        a2: { id: a2.id, label: `${a2.number} ${a2.name}`.trim() },
        l1: l1.id, l2: l2.id, poId: po.id,
        e1: rows[0].id, e2: rows[1].id, e3: rows[2].id,
      };
    });

    await page.locator('[data-presence-anchor="nav:subtab:expenses"]').click();
    await expect(page.locator('[data-expenses-view]')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('#glide-cell-7-0')).toBeAttached({ timeout: 5000 });

    const cellPoint = async (row: number, col: number) => {
      const box = await page.locator('[data-expenses-grid] .dvn-scroller').first().boundingBox();
      expect(box).toBeTruthy();
      const widths = await renderedWidths(page, '[data-expenses-grid]');
      return {
        x: box!.x + widths.slice(0, col).reduce((sum, width) => sum + width, 0) + widths[col] / 2,
        y: box!.y + 30 + row * 26 + 13,
      };
    };
    const clickLedgerCell = async (row: number, col: number) => {
      const point = await cellPoint(row, col);
      await page.mouse.click(point.x, point.y);
      await waitForGlideCellSelected(page, glideCellId(col, row));
    };
    const pasteKey = process.platform === 'darwin' ? 'Meta+v' : 'Control+v';
    const readExpense = (id: string) => page.evaluate((expenseId) => {
      const p = (window as any).__lemonSchedule.getProject();
      const expense = (p.expenses || []).find((e: any) => e.id === expenseId);
      return expense ? { expense, past: (window as any).__lemonSchedule.pastCount() } : null;
    }, id);
    const openLedgerModal = async (row: number) => {
      const box = await page.locator('[data-expenses-grid] .dvn-scroller').first().boundingBox();
      expect(box).toBeTruthy();
      const widths = await renderedWidths(page, '[data-expenses-grid]');
      await page.mouse.click(box!.x + widths[0] + widths[1] - 12, box!.y + 30 + row * 26 + 13);
      await expect(page.getByRole('heading', { name: /^Expense —/ })).toBeVisible({ timeout: 5000 });
      return page.getByRole('dialog').last();
    };

    // Genuine clipboard mixed paste: valid PO-1001 + unknown BOGUS PO rejects
    // the WHOLE batch; neither row changes and no undo entry lands.
    const pastBefore = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
    await clickLedgerCell(1, 7);
    await page.evaluate(async () => { await navigator.clipboard.writeText('PO-1001\nBOGUS PO'); });
    await page.keyboard.press(pasteKey);
    const badAlert = page.getByRole('alert').filter({ hasText: 'BOGUS PO' });
    await expect(badAlert).toBeVisible({ timeout: 5000 });
    await expect(badAlert).toContainText('Nothing was changed.');
    await expect.poll(async () => (await readExpense(ids.e1))?.expense.poId).toBe(ids.poId);
    expect((await readExpense(ids.e3))?.expense.poId).toBeUndefined();
    expect((await readExpense(ids.e1))?.past).toBe(pastBefore);

    // Picker regression: selecting a valid PO writes it; selecting No PO clears.
    const poPicker = await openGlideCellEditor(page, await cellPoint(1, 7), glideCellId(7, 1));
    await poPicker.fill('PO-1001');
    await expect(page.locator('[data-search-panel] .ui-item-highlighted')).toHaveText('PO-1001');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await readExpense(ids.e3))?.expense.poId).toBe(ids.poId);
    const clearPicker = await openGlideCellEditor(page, await cellPoint(2, 7), glideCellId(7, 2));
    await clearPicker.fill('No PO');
    await expect(page.locator('[data-search-panel] .ui-item-highlighted')).toHaveText('No PO');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await readExpense(ids.e1))?.expense.poId).toBeUndefined();
    const undo = page.getByRole('button', { name: /Undo/i }).first();
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect.poll(async () => (await readExpense(ids.e1))?.expense.poId).toBe(ids.poId);

    // Mismatch modal (accountId 1200, line under 1100): opening writes nothing;
    // pickers/checks follow the effective line-first account and Account only
    // keeps 1100 at account level, undoable.
    const beforeMismatch = await readExpense(ids.e2);
    let dialog = await openLedgerModal(0);
    await dialog.getByRole('tab', { name: 'Allocation' }).click();
    expect((await readExpense(ids.e2))?.expense).toEqual(beforeMismatch?.expense);
    expect((await readExpense(ids.e2))?.past).toBe(beforeMismatch?.past);
    await expect(dialog.locator('[data-expense-allocation-status]')).toContainText('1100 Story & Rights › Camera rental');
    const accountTrigger = dialog.getByRole('button', { name: ids.a1.label, exact: true });
    await expect(accountTrigger).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Camera rental', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: ids.a2.label, exact: true })).toHaveCount(0);
    await accountTrigger.click();
    await expect(page.getByRole('menuitem').filter({ hasText: ids.a1.label }).first()).toContainText('✓');
    await expect(page.getByRole('menuitem').filter({ hasText: ids.a2.label }).first()).not.toContainText('✓');
    await page.keyboard.press('Escape');
    await dialog.getByRole('button', { name: 'Camera rental', exact: true }).click();
    await expect(page.getByRole('menuitem').filter({ hasText: 'Camera rental' }).first()).toContainText('✓');
    const accountOnly = page.getByRole('menuitem').filter({ hasText: 'Account only (no line)' }).first();
    await expect(accountOnly).not.toContainText('✓');
    await accountOnly.click();
    await expect.poll(async () => {
      const e = (await readExpense(ids.e2))?.expense;
      return e ? { accountId: e.accountId, lineId: e.lineId ?? null } : null;
    }).toEqual({ accountId: ids.a1.id, lineId: null });
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();
    const cost = await page.evaluate(() => (window as any).__lemonSchedule.costReportSummary());
    expect(cost.rows.find((r: any) => r.kind === 'unallocated' && r.number === '1100').actualCents).toBe(700);
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect.poll(async () => {
      const e = (await readExpense(ids.e2))?.expense;
      return e ? { accountId: e.accountId, lineId: e.lineId ?? null } : null;
    }).toEqual({ accountId: ids.a2.id, lineId: ids.l1 });

    // Line-only modal (no stored accountId): no write on open, effective
    // account/line shown and the line picker is enabled.
    const beforeLineOnly = await readExpense(ids.e3);
    dialog = await openLedgerModal(1);
    await dialog.getByRole('tab', { name: 'Allocation' }).click();
    expect((await readExpense(ids.e3))?.expense).toEqual(beforeLineOnly?.expense);
    await expect(dialog.getByRole('button', { name: ids.a2.label, exact: true })).toBeVisible();
    const lineTrigger = dialog.getByRole('button', { name: 'Producer fee', exact: true });
    await expect(lineTrigger).toBeEnabled();
    await lineTrigger.click();
    await expect(page.getByRole('menuitem').filter({ hasText: 'Producer fee' }).first()).toContainText('✓');
    await page.keyboard.press('Escape');
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();

    // Valid picker PO persists across reload.
    await waitForPersistedProject(page, `p.expenses && p.expenses.some(e => e.id === ${JSON.stringify(ids.e3)} && e.poId === ${JSON.stringify(ids.poId)})`);
    await page.reload();
    await ensureProject(page);
    await expect.poll(async () => {
      const p = await page.evaluate(() => (window as any).__lemonSchedule.getProject());
      return p.expenses?.find((e: any) => e.id === ids.e3)?.poId;
    }).toBe(ids.poId);
  });

  test('toolbar separates quantity freshness from zero-rate review and filters the sheet without writing', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });

    const setup = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      b.dispatch({
        type: 'UPDATE_VERSION',
        payload: {
          id: v.id,
          rows: [...v.rows, { id: b.newId(), type: 'DAYBREAK', containerId: 1, order: 99999, daybreakCallTime: '08:00' }],
        },
      });
      const budget = b.getProject().budget;
      const account = budget.accounts[0];
      const linkedZero = b.makeBudgetLine({
        accountId: account.id, description: 'Linked zero day', qty: 1, rateCents: 0,
        unit: 'unit-day', source: { kind: 'shootDays' },
      });
      const manualZero = b.makeBudgetLine({
        accountId: account.id, description: 'Manual unpriced', qty: 1, rateCents: 0, unit: 'unit-flat',
      });
      const priced = b.makeBudgetLine({
        accountId: account.id, description: 'Priced line', qty: 1, rateCents: 5000, unit: 'unit-flat',
      });
      for (const line of [linkedZero, manualZero, priced]) {
        b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      }
      return {
        linkedId: linkedZero.id,
        summary: b.budgetSummary(),
        past: b.pastCount(),
      };
    });
    expect(setup.summary.lines).toBe(3);
    expect(setup.summary.totals.grandTotalCents).toBeGreaterThan(0);

    // Freshness is explicit; pricing is a separate count.
    await expect(page.locator('[data-budget-schedule-status]')).toHaveText(/Quantities up to date/);
    const toggle = page.locator('[data-budget-rate-review-toggle]');
    await expect(toggle).toHaveText(/2 zero rates to review/);
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');

    // Toggling filters the sheet to review lines only, then resets cleanly.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const filterShowsTag = await page.locator('[data-glide-filter-root]').evaluate((root) => (
      `${root.textContent || ''} ${Array.from(root.querySelectorAll('input')).map(input => input.value).join(' ')}`
    ).includes('#rate-review'));
    expect(filterShowsTag).toBe(true);
    await expect(page.locator('[data-budget-filtered]')).toBeVisible();
    const countText = await page.locator('[data-glide-filter-count]').textContent();
    const countMatch = /(\d+)\s*\/\s*(\d+)/.exec(countText || '');
    expect(countMatch).toBeTruthy();
    expect(Number(countMatch![1])).toBeGreaterThan(0);
    expect(Number(countMatch![1])).toBeLessThan(Number(countMatch![2]));
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('[data-budget-filtered]')).toHaveCount(0);
    expect(await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      return { past: b.pastCount(), totals: b.budgetSummary().totals, storedQty: b.getProject().budget.versions[0].lines[0].qty };
    })).toEqual({ past: setup.past, totals: setup.summary.totals, storedQty: 1 });

    // A schedule change flips only freshness; pricing stays separate and viewing
    // the modal or applying its "Show these lines" filter never writes.
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      b.dispatch({
        type: 'UPDATE_VERSION',
        payload: {
          id: v.id,
          rows: [...v.rows, { id: b.newId(), type: 'DAYBREAK', containerId: 1, order: 99999, daybreakCallTime: '08:00' }],
        },
      });
    });
    await expect(page.getByRole('button', { name: /1 schedule change/ })).toBeVisible();
    await expect(toggle).toHaveText(/2 zero rates to review/);
    // Capture the state AFTER the schedule change above (that dispatch is one
    // real undo entry) so the assertion below proves only viewing writes nothing.
    const beforeViewing = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      return { past: b.pastCount(), totals: b.budgetSummary().totals };
    });
    await page.getByRole('button', { name: /1 schedule change/ }).click();
    await expect(page.getByRole('heading', { name: 'Updates from the schedule' })).toBeVisible();
    await expect(page.locator('[data-budget-review-pricing-label]')).toHaveText('2 zero rates to review');
    await page.getByRole('button', { name: 'Show these lines' }).click();
    await expect(page.getByRole('heading', { name: 'Updates from the schedule' })).toHaveCount(0);
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-budget-filtered]')).toBeVisible();
    const afterViewing = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const stored = b.getProject().budget.versions[0].lines.find((l: any) => l.source);
      return { past: b.pastCount(), totals: b.budgetSummary().totals, storedQty: stored?.qty };
    });
    expect(afterViewing.past).toBe(beforeViewing.past);
    expect(afterViewing.totals).toEqual(beforeViewing.totals);
    expect(afterViewing.storedQty).toBe(1);
  });

  test('linked quantity shows the effective count, pins at 12 then 14, follows again and respects reload/undo/lock', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });

    // 30 production days × $500, linked line with a stale stored qty snapshot.
    const seeded = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const maxOrder = Math.max(0, ...v.rows.map((r: any) => Number(r.order) || 0));
      const days = Array.from({ length: 30 }, (_, i) => ({
        id: b.newId(), type: 'DAYBREAK', containerId: 1, order: maxOrder + i + 1, daybreakCallTime: '08:00',
      }));
      b.dispatch({ type: 'UPDATE_VERSION', payload: { id: v.id, rows: [...v.rows, ...days] } });
      const account = p.budget.accounts[0];
      const line = b.makeBudgetLine({
        accountId: account.id,
        description: 'Set operations day rate',
        qty: 1,
        rateCents: 50000,
        unit: 'unit-day',
        source: { kind: 'shootDays' },
      });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      return { lineId: line.id, summary: b.budgetSummary() };
    });
    expect(seeded.summary.lines).toBe(1);
    expect(seeded.summary.linkedLines).toBe(1);
    expect(seeded.summary.lineItems[0].qty).toBe(30);
    expect(seeded.summary.lineItems[0].totalCents).toBe(1500000);
    expect(seeded.summary.totals.baseCents).toBe(1500000);

    const symbol = await page.evaluate(() => (window as any).__lemonSchedule.getProject().budget?.settings?.currencySymbol || '$');
    const readState = () => page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
      const stored = v.lines.find((l: any) => l.id === id);
      const summary = b.budgetSummary();
      const item = summary.lineItems.find((l: any) => l.id === id);
      return {
        storedQty: stored?.qty,
        qtyOverride: stored?.qtyOverride ?? null,
        qty: item?.qty,
        linked: item?.linked,
        pinned: item?.pinned,
        totalCents: item?.totalCents,
        baseCents: summary.totals.baseCents,
        locked: summary.locked,
        linkedLines: summary.linkedLines,
        pinnedLines: summary.pinnedLines,
      };
    }, seeded.lineId);
    const addDaybreak = () => page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const maxOrder = Math.max(0, ...v.rows.map((r: any) => Number(r.order) || 0));
      b.dispatch({
        type: 'UPDATE_VERSION',
        payload: { id: v.id, rows: [...v.rows, { id: b.newId(), type: 'DAYBREAK', containerId: 1, order: maxOrder + 1, daybreakCallTime: '08:00' }] },
      });
    });
    const openLineModal = async () => {
      const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
      expect(box).toBeTruthy();
      const widths = await renderedWidths(page, '[data-budget-grid]');
      const lineInfoX = box!.x + widths[0] + widths[1] - 12;
      await page.mouse.click(lineInfoX, box!.y + 30 + 2 * 26 + 13);
      await expect(page.getByRole('heading', { name: 'Line — Set operations day rate' })).toBeVisible({ timeout: 5000 });
      return page.getByRole('dialog').last();
    };

    // The sheet and the modal both display the effective 30, not stored qty 1.
    await expect(page.locator('#glide-cell-2-2')).toContainText('30');
    let modal = await openLineModal();
    const qtyField = modal.getByRole('spinbutton', { name: 'Quantity' });
    await expect(qtyField).toHaveValue('30');
    const qtyStatus = () => modal.locator('[data-budget-qty-state]');
    await expect(qtyStatus()).toHaveAttribute('data-budget-qty-state', 'linked');
    await expect(qtyStatus()).toHaveAttribute('data-budget-effective-qty', '30');
    await expect(qtyStatus()).toHaveAttribute('data-budget-schedule-qty', '30');
    await expect(modal).toContainText('Following the schedule');
    await expect(modal).toContainText(`${symbol}15,000`);

    // Edit to 12 → pins the override at 12 and charges $6,000.
    await qtyField.fill('12');
    await qtyField.blur();
    await expect.poll(async () => (await readState()).qtyOverride).toBe(12);
    let state = await readState();
    expect(state.storedQty).toBe(1);
    expect(state.qty).toBe(12);
    expect(state.pinned).toBe(true);
    expect(state.baseCents).toBe(600000);
    await expect(qtyField).toHaveValue('12');
    await expect(qtyStatus()).toHaveAttribute('data-budget-qty-state', 'pinned');
    await expect(modal).toContainText(`${symbol}6,000`);

    // Edit to 14 → the EXISTING pin updates to 14 (the original bug left it at 12).
    await qtyField.fill('14');
    await qtyField.blur();
    await expect.poll(async () => (await readState()).qtyOverride).toBe(14);
    state = await readState();
    expect(state.qty).toBe(14);
    expect(state.pinned).toBe(true);
    expect(state.baseCents).toBe(700000);
    await expect(qtyField).toHaveValue('14');
    await expect(modal).toContainText(`${symbol}7,000`);

    // Undo/redo step the quantity history one edit at a time.
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readState()).qtyOverride).toBe(12);
    await expect(qtyField).toHaveValue('12');
    await expect.poll(async () => (await readState()).baseCents).toBe(600000);
    await page.evaluate(() => (window as any).__lemonSchedule.redo());
    await expect.poll(async () => (await readState()).qtyOverride).toBe(14);
    await expect(qtyField).toHaveValue('14');
    await expect.poll(async () => (await readState()).baseCents).toBe(700000);

    // Follow again → live schedule count 30 and $15,000.
    await modal.getByRole('button', { name: 'Unpin' }).click();
    await expect.poll(async () => (await readState()).qtyOverride).toBeNull();
    state = await readState();
    expect(state.linked).toBe(true);
    expect(state.pinned).toBe(false);
    expect(state.qty).toBe(30);
    expect(state.baseCents).toBe(1500000);
    await expect(qtyField).toHaveValue('30');
    await expect(qtyStatus()).toHaveAttribute('data-budget-qty-state', 'linked');
    await expect(modal).toContainText(`${symbol}15,000`);

    // While following, a schedule change moves the quantity and total live.
    await addDaybreak();
    await expect.poll(async () => (await readState()).qty).toBe(31);
    await expect.poll(async () => (await readState()).baseCents).toBe(1550000);
    expect((await readState()).qtyOverride).toBeNull();
    await expect(qtyField).toHaveValue('31');
    await expect(modal).toContainText(`${symbol}15,500`);

    // Explicit Pin freezes 31; a further schedule change cannot move it.
    await modal.getByRole('button', { name: 'Pin', exact: true }).click();
    await expect.poll(async () => (await readState()).qtyOverride).toBe(31);
    await addDaybreak();
    await expect(qtyStatus()).toHaveAttribute('data-budget-schedule-qty', '32');
    state = await readState();
    expect(state.qty).toBe(31);
    expect(state.baseCents).toBe(1550000);
    await expect(qtyField).toHaveValue('31');
    await expect(qtyStatus()).toHaveAttribute('data-budget-qty-state', 'pinned');
    await expect(qtyStatus()).toHaveAttribute('data-budget-effective-qty', '31');
    // Unpin → follows the new schedule count 32.
    await modal.getByRole('button', { name: 'Unpin' }).click();
    await expect.poll(async () => (await readState()).qty).toBe(32);
    await expect.poll(async () => (await readState()).baseCents).toBe(1600000);
    await expect(qtyField).toHaveValue('32');

    // Invalid multiplier: the rejection stays visible on the inactive tab
    // (General badge + persistent context error) and returns inline on General.
    const multiplierField = modal.getByRole('spinbutton', { name: 'Multiplier' });
    const priorMultiplier = await multiplierField.inputValue();
    await multiplierField.fill('1,5');
    await multiplierField.blur();
    await expect(multiplierField).toHaveValue(priorMultiplier);
    await expect(modal.locator('p[role="alert"]')).toContainText('Enter a plain multiplier');
    await expect(modal.locator('[data-budget-line-errors]')).toContainText('Multiplier: Enter a plain multiplier');
    await modal.getByRole('tab', { name: /Schedule/ }).click();
    await expect(modal.locator('[data-line-tab="general"] [data-modal-tab-badge="error"]')).toHaveCount(1);
    await expect(modal.locator('[data-budget-line-errors]')).toContainText('Multiplier: Enter a plain multiplier');
    expect((await readState()).baseCents).toBe(1600000);
    await modal.locator('[data-line-tab="general"]').click();
    await expect(modal.getByRole('spinbutton', { name: 'Multiplier' })).toHaveAttribute('aria-invalid', 'true');
    await expect(modal.locator('p[role="alert"]')).toContainText('Enter a plain multiplier');
    await modal.getByRole('spinbutton', { name: 'Multiplier' }).fill(priorMultiplier);
    await modal.getByRole('spinbutton', { name: 'Multiplier' }).blur();
    await expect(modal.locator('[data-budget-line-errors]')).toHaveCount(0);
    await expect(modal.locator('p[role="alert"]')).toHaveCount(0);

    await modal.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // The grid shares the same commit path: edit a linked cell 32 → 12 → 14.
    const gridBox = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(gridBox).toBeTruthy();
    const widths = await renderedWidths(page, '[data-budget-grid]');
    const qtyX = widths.slice(0, 2).reduce((s, w) => s + w, 0) + widths[2] / 2;
    const qtyPoint = { x: gridBox!.x + qtyX, y: gridBox!.y + 30 + 2 * 26 + 13 };
    await expect(page.locator('#glide-cell-2-2')).toContainText('32');
    const commitGridQty = async (value: string) => {
      const editor = await openGlideCellEditor(page, qtyPoint, glideCellId(2, 2));
      await editor.fill(value);
      // Glide's overlay needs a beat to register the last keystroke before
      // Enter commits (the editor is a React island over the canvas).
      const typedAt = await page.evaluate(() => Date.now());
      await page.waitForFunction((t) => Date.now() - t >= 250, typedAt);
      await page.keyboard.press('Enter');
    };
    await commitGridQty('12');
    await expect.poll(async () => (await readState()).qtyOverride).toBe(12);
    state = await readState();
    expect(state.qty).toBe(12);
    expect(state.pinned).toBe(true);
    expect(state.baseCents).toBe(600000);
    await expect(page.locator('#glide-cell-2-2')).toContainText('12');

    await commitGridQty('14');
    await expect.poll(async () => (await readState()).qtyOverride).toBe(14);
    state = await readState();
    expect(state.qty).toBe(14);
    expect(state.pinned).toBe(true);
    expect(state.baseCents).toBe(700000);
    await expect(page.locator('#glide-cell-2-2')).toContainText('14');

    // Reload keeps the pinned override and effective total.
    await waitForPersistedProject(page, 'p.budget && p.budget.versions.some(v => v.lines.some(l => l.source && l.qtyOverride === 14))');
    await page.reload();
    await page.waitForFunction(() => !!(window as any).__lemonSchedule, undefined, { timeout: 10000 });
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
    state = await readState();
    expect(state.qtyOverride).toBe(14);
    expect(state.qty).toBe(14);
    expect(state.pinned).toBe(true);
    expect(state.baseCents).toBe(700000);
    await expect(page.locator('#glide-cell-2-2')).toContainText('14');

    // Lock the version while following: the lock pins the effective count and
    // makes the quantity non-editable while still displaying it.
    modal = await openLineModal();
    const qtyField2 = modal.getByRole('spinbutton', { name: 'Quantity' });
    await expect(qtyField2).toHaveValue('14');
    await modal.getByRole('button', { name: 'Unpin' }).click();
    await expect.poll(async () => (await readState()).qty).toBe(32);
    await expect.poll(async () => (await readState()).baseCents).toBe(1600000);
    await modal.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByRole('button', { name: 'Lock budget version' }).click();
    await page.getByText('Lock version…').click();
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect.poll(async () => (await readState()).locked).toBe(true);
    state = await readState();
    expect(state.qtyOverride).toBe(32);
    expect(state.qty).toBe(32);
    expect(state.baseCents).toBe(1600000);

    // Locked grids keep the in-cell info lane available for read-only viewing
    // (the modal opens read-only); destructive actions are in the modal and
    // row context menu, never a repeated trash column (roadmap 407).
    // Verify the locked sheet directly: the effective 32 is displayed, editing
    // is refused, and a schedule change cannot drift the frozen quantity.
    await expect(page.locator('#glide-cell-2-2')).toContainText('32');
    const lockedGridBox = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(lockedGridBox).toBeTruthy();
    const lockedWidths = await renderedWidths(page, '[data-budget-grid]');
    const lockedQtyX = lockedWidths.slice(0, 2).reduce((s, w) => s + w, 0) + lockedWidths[2] / 2;
    const lockedQtyPoint = { x: lockedGridBox!.x + lockedQtyX, y: lockedGridBox!.y + 30 + 2 * 26 + 13 };
    await page.mouse.click(lockedQtyPoint.x, lockedQtyPoint.y);
    await page.keyboard.press('Enter');
    await page.keyboard.type('99');
    await page.keyboard.press('Enter');
    // Read-only info lane still opens the line modal (read-only fields).
    const lockedLineInfoX = lockedGridBox!.x + lockedWidths[0] + lockedWidths[1] - 12;
    await page.mouse.click(lockedLineInfoX, lockedGridBox!.y + 30 + 2 * 26 + 13);
    await expect(page.getByRole('heading', { name: 'Line — Set operations day rate' })).toBeVisible({ timeout: 5000 });
    await expect.poll(() => page.getByRole('spinbutton', { name: 'Quantity' }).evaluate((el) => (el as HTMLInputElement).readOnly)).toBe(true);
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // A locked version does not drift when the schedule changes.
    const daybreaksBefore = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      return p.versions.find((x: any) => x.id === p.activeVersionId).rows.filter((r: any) => r.type === 'DAYBREAK').length;
    });
    await addDaybreak();
    await expect.poll(async () => page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      return p.versions.find((x: any) => x.id === p.activeVersionId).rows.filter((r: any) => r.type === 'DAYBREAK').length;
    })).toBe(daybreaksBefore + 1);
    state = await readState();
    expect(state.locked).toBe(true);
    expect(state.qty).toBe(32);
    expect(state.baseCents).toBe(1600000);
    await expect(page.locator('#glide-cell-2-2')).toContainText('32');
  });

  test('multiplier X rejects an invalid mixed paste atomically and accepts a valid paste in one undo (roadmap 418)', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
    const lineId = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const line = b.makeBudgetLine({ accountId: b.getProject().budget.accounts[0].id, description: 'Strict multiplier line', qty: 2, rateCents: 10000 });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      return line.id;
    });
    const readLine = () => page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const line = p.budget.versions.find((v: any) => v.id === p.budget.activeVersionId).lines.find((l: any) => l.id === id);
      const item = b.budgetSummary().lineItems.find((l: any) => l.id === id);
      return { qty: item.qty, rateCents: line.rateCents, storedMultiplier: line.multiplier, multiplier: item.multiplier, totalCents: item.totalCents, pastCount: b.pastCount() };
    }, lineId);
    const qtyPoint = async () => {
      const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
      expect(box).toBeTruthy();
      const widths = await renderedWidths(page, '[data-budget-grid]');
      const x = box!.x + widths.slice(0, 2).reduce((s, w) => s + w, 0) + widths[2] / 2;
      return { x, y: box!.y + 30 + 2 * 26 + 13 };
    };
    const pasteQtyRow = async (text: string) => {
      const point = await qtyPoint();
      await page.mouse.click(point.x, point.y);
      await waitForGlideCellSelected(page, glideCellId(2, 2));
      await page.evaluate(async (value) => { await navigator.clipboard.writeText(value); }, text);
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
    };
    const initial = await readLine();
    expect(initial).toMatchObject({ qty: 2, rateCents: 10000, storedMultiplier: 1, multiplier: 1, totalCents: 20000 });
    // Mixed clipboard paste: valid Qty/Rate + malformed X must reject the whole operation.
    await pasteQtyRow('10\t\t200\t=1+0.1');
    await expect(page.getByRole('alert')).toBeVisible();
    expect(await readLine()).toEqual(initial);
    // Valid mixed paste applies Qty/Rate/X in one undo entry.
    await pasteQtyRow('12\t\t500\t2');
    await expect.poll(async () => (await readLine()).multiplier).toBe(2);
    expect(await readLine()).toMatchObject({ qty: 12, rateCents: 50000, storedMultiplier: 2, multiplier: 2, totalCents: 1200000, pastCount: initial.pastCount + 1 });
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readLine()).multiplier).toBe(1);
    expect(await readLine()).toEqual(initial);
  });
});

/**
 * Formula autocomplete (RM-417, P0): the suggestions panel mounts for
 * measurement, only offers/accepts matches on a real identifier, and never
 * silently appends SHOOT_DAYS to a number. Both hosts — the line dialog's
 * Formulas tab and the Library → Globals editor — use the shared `FormulaField`.
 */
test.describe('Budget formula suggestions', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  /** Create a Feature budget, add one line under the first account, and open
   *  its modal on the Formulas tab. Returns the line id. */
  async function openLineFormulas(page: Page): Promise<{ lineId: string; modal: ReturnType<Page['getByRole']> }> {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });

    // One production day so SHOOT_DAYS resolves to 1 (the blank project has 0).
    const lineId = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      b.dispatch({ type: 'UPDATE_VERSION', payload: { id: v.id, rows: [...v.rows, { id: b.newId(), type: 'DAYBREAK', containerId: 1, order: 99999, daybreakCallTime: '08:00' }] } });
      const account = p.budget.accounts[0];
      const line = b.makeBudgetLine({ accountId: account.id, description: 'Formula proof', qty: 1, rateCents: 100, unit: 'unit-flat' });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      return line.id;
    });
    await expect.poll(async () => (await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary())).lines).toBe(1);

    // The line is row 2 (category 0, account 1, first line 2); its info lane
    // sits inside the Account/Description column (item 416).
    const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(box).toBeTruthy();
    const widths = await renderedWidths(page, '[data-budget-grid]');
    const lineInfoX = box!.x + widths[0] + widths[1] - 12;
    await page.mouse.click(lineInfoX, box!.y + 30 + 2 * 26 + 13);
    await expect(page.getByRole('heading', { name: 'Line — Formula proof' })).toBeVisible({ timeout: 5000 });
    await page.locator('[data-line-tab="formulas"]').click();
    return { lineId, modal: page.getByRole('dialog').last() };
  }

  async function readLineFormula(page: Page, lineId: string) {
    return page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
      const item = b.budgetSummary().lineItems.find((l: any) => l.id === id);
      return {
        qtyFormula: v.lines.find((l: any) => l.id === id)?.qtyFormula ?? null,
        qty: item?.qty ?? null,
      };
    }, lineId);
  }

  test('line formulas commit numbers and complete expressions unchanged', async ({ page }) => {
    const { lineId } = await openLineFormulas(page);
    const read = () => readLineFormula(page, lineId);
    const qtyInput = page.getByRole('textbox', { name: 'Qty formula' });

    // The P0 regression: typing a bare number must NOT consume Enter into an
    // invisible suggestion append ("2 SHOOT_DAYS") — it commits "2" as written.
    await qtyInput.fill('2');
    await qtyInput.press('Enter');
    await expect.poll(async () => (await read()).qtyFormula).toBe('2');
    expect((await read()).qty).toBe(2);

    // A complete expression commits unchanged too (no trailing-fragment match).
    await qtyInput.fill('SHOOT_DAYS * 100');
    await qtyInput.press('Enter');
    await expect.poll(async () => (await read()).qtyFormula).toBe('SHOOT_DAYS * 100');
    // SHOOT_DAYS resolves to the one production day added above.
    expect((await read()).qty).toBe(100);

    // The searchable book still opens from the field.
    await page.getByRole('button', { name: /Formula book for Qty formula/ }).click();
    await expect(page.getByRole('heading', { name: 'Formula book' })).toBeVisible();
    await page.getByRole('button', { name: 'Done', exact: true }).last().click();

    // Undo/redo step one commit at a time; the value survives a reload.
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await read()).qtyFormula).toBe('2');
    await page.evaluate(() => (window as any).__lemonSchedule.redo());
    await expect.poll(async () => (await read()).qtyFormula).toBe('SHOOT_DAYS * 100');

    await waitForPersistedProject(page, 'p.budget && p.budget.versions.some(v => v.lines.some(l => l.qtyFormula === "SHOOT_DAYS * 100"))');
    await page.reload();
    await page.waitForFunction(() => !!(window as any).__lemonSchedule, undefined, { timeout: 10000 });
    await expect.poll(async () => (await read()).qtyFormula).toBe('SHOOT_DAYS * 100');
  });

  test('suggestions are visible and selectable; Escape preserves the committed value', async ({ page }) => {
    const { lineId } = await openLineFormulas(page);
    const read = () => readLineFormula(page, lineId);
    const qtyInput = page.getByRole('textbox', { name: 'Qty formula' });
    const panel = page.getByRole('listbox', { name: 'Formula suggestions' });

    // Keyboard: "SH" → SHOOT_DAYS is the prefix suggestion, chosen by arrow + Enter.
    await qtyInput.fill('SH');
    await expect(panel).toBeVisible();
    await expect(panel.getByText('SHOOT_DAYS', { exact: true })).toBeVisible();
    await qtyInput.press('ArrowDown');
    await qtyInput.press('Enter');
    await expect(qtyInput).toHaveValue('SHOOT_DAYS');

    // Pointer: a real mouse hit selects SHOOT_DAYS WITHOUT closing the modal
    // (the panel is portaled outside the dialog — its presses must not leak).
    await qtyInput.fill('SH');
    await expect(panel.getByText('SHOOT_DAYS', { exact: true })).toBeVisible();
    await panel.getByText('SHOOT_DAYS', { exact: true }).click();
    await expect(qtyInput).toHaveValue('SHOOT_DAYS');
    await expect(page.getByRole('heading', { name: 'Line — Formula proof' })).toBeVisible();
    await qtyInput.press('Enter');
    await expect.poll(async () => (await read()).qtyFormula).toBe('SHOOT_DAYS');

    // Escape while the panel is open dismisses ONLY the panel — the draft and
    // the modal both survive; the committed value is untouched.
    await qtyInput.fill('SHOOT');
    await expect(panel).toBeVisible();
    await qtyInput.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Line — Formula proof' })).toBeVisible();
    await expect(qtyInput).toHaveValue('SHOOT');
    expect((await read()).qtyFormula).toBe('SHOOT_DAYS');

    // A second Escape cancels the draft and closes the modal — but never writes
    // the reverted text (no stale blur commit).
    await qtyInput.press('Escape');
    await expect(page.getByRole('heading', { name: 'Line — Formula proof' })).toHaveCount(0);
    expect((await read()).qtyFormula).toBe('SHOOT_DAYS');
  });

  test('global formula suggestions are visible and selectable in the library editor', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });

    // One project global so its row is the first globals row.
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'globals', value: [{ id: 'g-formula', symbol: 'MYRATE', description: 'My rate', value: 100 }] } });
    });

    await page.locator(librarySubTab).click();
    await expect(page.getByText('Budget settings')).toBeVisible({ timeout: 5000 });
    await page.locator('[data-library-section="globals"]').click();

    // The globals table publishes its rendered column widths; the (i) glyph is
    // the trailing info column (just before the actions/trash lane).
    const root = page.locator('[data-presence-grid="budget:library:globals"]');
    await expect(root).toBeVisible();
    const gWidths: number[] = JSON.parse(await root.getAttribute('data-column-widths') ?? '[]');
    expect(gWidths.length).toBeGreaterThan(3);
    const infoIndex = gWidths.length - 2;
    const scroller = root.locator('.dvn-scroller').first();
    const box = await scroller.boundingBox();
    expect(box).toBeTruthy();
    const infoX = box!.x + gWidths.slice(0, infoIndex).reduce((s, w) => s + w, 0) + gWidths[infoIndex] / 2;
    const row0Y = box!.y + 28 + 13;
    await page.mouse.click(infoX, row0Y);
    await expect(page.getByRole('heading', { name: 'Global — MYRATE' })).toBeVisible({ timeout: 5000 });

    const formulaInput = page.getByRole('textbox', { name: 'Formula for MYRATE' });
    const panel = page.getByRole('listbox', { name: 'Formula suggestions' });
    await formulaInput.fill('SH');
    await expect(panel).toBeVisible();
    await expect(panel.getByText('SHOOT_DAYS', { exact: true })).toBeVisible();
    await panel.getByText('SHOOT_DAYS', { exact: true }).click();
    await expect(formulaInput).toHaveValue('SHOOT_DAYS');
    await formulaInput.press('Enter');
    await expect.poll(async () => page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      return p.budget.globals.find((g: any) => g.id === 'g-formula')?.formula ?? null;
    })).toBe('SHOOT_DAYS');
  });

  test('a complete symbol commits with one Enter — no suggestion panel', async ({ page }) => {
    const { lineId } = await openLineFormulas(page);
    const read = () => readLineFormula(page, lineId);
    const qtyInput = page.getByRole('textbox', { name: 'Qty formula' });

    // The full identifier is already present, so no panel should intercept the
    // first Enter; it commits the complete symbol.
    await qtyInput.fill('SHOOT_DAYS');
    await expect(page.getByRole('listbox', { name: 'Formula suggestions' })).toHaveCount(0);
    await qtyInput.press('Enter');
    await expect.poll(async () => (await read()).qtyFormula).toBe('SHOOT_DAYS');
    expect((await read()).qty).toBe(1);
  });
});

/**
 * Sheet formula entry (RM-419): typing `=` on a Qty/Rate/X cell opens the
 * shared FormulaField INLINE in the Glide cell overlay (no formula bar, no
 * second modal). Expressions are stored without the `=` prefix; previews use
 * the canonical evaluator/globals; errors are marked at their cells; existing
 * formulas inspect/edit without touching the backing number; locked/viewer
 * and formula-owned privileges follow the sheet's existing rules.
 */
test.describe('Budget sheet formulas — inline overlay (RM-419)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  async function openFeatureSheet(page: Page) {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
  }

  /** One production day (SHOOT_DAYS = 1) + one line under the first account. */
  async function seedLine(page: Page, partial: Record<string, unknown> = {}) {
    return page.evaluate((extra) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      b.dispatch({ type: 'UPDATE_VERSION', payload: { id: v.id, rows: [...v.rows, { id: b.newId(), type: 'DAYBREAK', containerId: 1, order: 99999, daybreakCallTime: '08:00' }] } });
      const account = p.budget.accounts[0];
      const line = b.makeBudgetLine({ accountId: account.id, description: 'Formula cell', qty: 1, rateCents: 50000, unit: 'unit-flat', ...extra });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      return line.id;
    }, partial);
  }

  async function cellPoint(page: Page, colIndex: number, rowIndex = 2) {
    const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(box).toBeTruthy();
    const widths = await renderedWidths(page, '[data-budget-grid]');
    return {
      x: box!.x + widths.slice(0, colIndex).reduce((s, w) => s + w, 0) + widths[colIndex] / 2,
      y: box!.y + 30 + rowIndex * 26 + 13,
    };
  }

  async function readLine(page: Page, lineId: string) {
    return page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
      const stored = v.lines.find((l: any) => l.id === id);
      const item = b.budgetSummary().lineItems.find((l: any) => l.id === id);
      return {
        qtyFormula: stored?.qtyFormula ?? null,
        rateFormula: stored?.rateFormula ?? null,
        multiplierFormula: stored?.multiplierFormula ?? null,
        storedQty: stored?.qty ?? null,
        storedRateCents: stored?.rateCents ?? null,
        storedMultiplier: stored?.multiplier ?? null,
        qtyOverride: stored?.qtyOverride ?? null,
        rateOverride: stored?.rateOverride ?? null,
        source: stored?.source ? { ...stored.source } : null,
        qty: item?.qty ?? null,
        rateCents: item?.rateCents ?? null,
        multiplier: item?.multiplier ?? null,
        pastCount: b.pastCount(),
      };
    }, lineId);
  }

  const inlineInput = (page: Page) => page.locator('#portal [data-formula-field] input[data-formula-inline]');
  // The field's popover portals to <body> (same shared panel as the modal hosts).
  const preview = (page: Page) => page.locator('[data-formula-popover] [data-budget-formula-preview]');
  const suggestions = (page: Page) => page.getByRole('listbox', { name: 'Formula suggestions' });

  async function selectCell(page: Page, col: number, row = 2) {
    const point = await cellPoint(page, col, row);
    await page.mouse.click(point.x, point.y);
    await waitForGlideCellSelected(page, glideCellId(col, row));
    return point;
  }

  async function startFormula(page: Page, col: number, row = 2) {
    await selectCell(page, col, row);
    await page.keyboard.press('=');
    const input = inlineInput(page);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('');
    return input;
  }

  /** Glide treats two pointerups <500ms apart as one gesture; wait past its
   *  window before clicking a cell we just committed with the mouse. */
  async function paceClick(page: Page) {
    const t0 = await page.evaluate(() => Date.now());
    await page.waitForFunction((t) => Date.now() - t >= 650, t0, { polling: 50 });
  }

  test('types = inline, previews, commits once with undo/reload, and edits existing formulas safely', async ({ page }) => {
    await openFeatureSheet(page);
    const lineId = await seedLine(page);
    const initial = await readLine(page, lineId);

    // A leading = also works after opening the numeric editor first.
    await selectCell(page, 2);
    await page.keyboard.press('Enter');
    await expect(page.locator('#portal textarea:visible')).toBeFocused();
    await page.keyboard.press('=');
    const input = inlineInput(page);
    await expect(input).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('[data-budget-formula-bar]')).toHaveCount(0);

    // Suggestions insert without committing; the preview uses canonical globals.
    await input.pressSequentially('SH');
    await expect(suggestions(page)).toBeVisible();
    await expect(suggestions(page).getByText('SHOOT_DAYS', { exact: true })).toBeVisible();
    await suggestions(page).getByText('SHOOT_DAYS', { exact: true }).click();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('SHOOT_DAYS');
    expect((await readLine(page, lineId)).qtyFormula).toBeNull();
    await input.pressSequentially(' * 2');
    await expect(preview(page).locator('[data-budget-formula-result]')).toHaveText('2');
    await expect(preview(page).locator('[data-budget-formula-detail]')).toContainText('SHOOT_DAYS = 1');

    // Tab commits once, stores the expression without `=`, and keeps the backing qty.
    await input.press('Tab');
    await expect.poll(async () => (await readLine(page, lineId)).qtyFormula).toBe('SHOOT_DAYS * 2');
    await expect(inlineInput(page)).toHaveCount(0);
    let state = await readLine(page, lineId);
    expect(state).toMatchObject({ qty: 2, storedQty: 1, storedRateCents: 50000, storedMultiplier: 1, pastCount: initial.pastCount + 1 });
    await expect(page.locator('#glide-cell-2-2')).toContainText('2');

    // Undo/redo step one commit at a time.
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readLine(page, lineId)).qtyFormula).toBeNull();
    expect((await readLine(page, lineId)).qty).toBe(1);

    // Inline suggestions: first Escape dismisses only the panel (draft survives),
    // second Escape cancels the draft with no write.
    await paceClick(page);
    const draft = await startFormula(page, 2);
    await draft.pressSequentially('SH');
    await expect(suggestions(page)).toBeVisible();
    await draft.press('Escape');
    await expect(suggestions(page)).toHaveCount(0);
    await expect(draft).toBeFocused();
    await expect(draft).toHaveValue('SH');
    await draft.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);
    expect((await readLine(page, lineId)).qtyFormula).toBeNull();
    await page.evaluate(() => (window as any).__lemonSchedule.redo());
    await expect.poll(async () => (await readLine(page, lineId)).qtyFormula).toBe('SHOOT_DAYS * 2');

    // Existing formula: Enter opens the stored expression; Escape cancels no write.
    await paceClick(page);
    const qtyPoint = await selectCell(page, 2);
    await page.keyboard.press('Enter');
    const existing = inlineInput(page);
    await expect(existing).toBeFocused();
    await expect(existing).toHaveValue('SHOOT_DAYS * 2');
    await page.keyboard.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({ qtyFormula: 'SHOOT_DAYS * 2', storedQty: 1, pastCount: initial.pastCount + 1 });

    // Revise the expression in place; the backing numeric value is untouched.
    await paceClick(page);
    const editor = await openGlideCellEditor(page, qtyPoint, glideCellId(2, 2));
    await expect(editor).toHaveValue('SHOOT_DAYS * 2');
    await editor.fill('SHOOT_DAYS * 3');
    await editor.press('Enter');
    await expect.poll(async () => (await readLine(page, lineId)).qtyFormula).toBe('SHOOT_DAYS * 3');
    await expect(inlineInput(page)).toHaveCount(0);
    state = await readLine(page, lineId);
    expect(state).toMatchObject({ qty: 3, storedQty: 1, storedRateCents: 50000 });

    await waitForPersistedProject(page, 'p.budget && p.budget.versions.some(v => v.lines.some(l => l.qtyFormula === "SHOOT_DAYS * 3"))');
    await page.reload();
    await page.waitForFunction(() => !!(window as any).__lemonSchedule, undefined, { timeout: 10000 });
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
    expect(await readLine(page, lineId)).toMatchObject({ qtyFormula: 'SHOOT_DAYS * 3', qty: 3, storedQty: 1 });
  });

  test('rate previews in minor units, errors mark cells, formula-owned/pinned/following and locks are preserved', async ({ page }) => {
    await openFeatureSheet(page);
    const lineId = await seedLine(page);
    const base = await readLine(page, lineId);

    // Rate preview is labelled in minor units (cents) and Escape cancels cleanly.
    let input = await startFormula(page, 4);
    await input.fill('SHOOT_DAYS * 100');
    await expect(preview(page).locator('[data-budget-formula-result]')).toContainText('1.00');
    await expect(preview(page).locator('[data-budget-formula-detail]')).toContainText('100 cents');
    await input.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toEqual(base);

    // Valid zero is not an error; the stored rate cents stay untouched.
    input = await startFormula(page, 4);
    await input.fill('0');
    await expect(preview(page).locator('[data-budget-formula-result]')).toContainText('0.00');
    await expect(preview(page).locator('[data-budget-formula-result]')).toHaveAttribute('data-budget-formula-error', '');
    await input.press('Enter');
    await expect.poll(async () => (await readLine(page, lineId)).rateFormula).toBe('0');
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({ rateCents: 0, storedRateCents: 50000 });
    await expect(page.locator('#glide-cell-4-2')).toContainText('0.00');
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readLine(page, lineId)).rateFormula).toBeNull();

    // An invalid formula previews its error and marks the cell with the code.
    input = await startFormula(page, 2);
    await input.fill('NOPE');
    await expect(preview(page).locator('[data-budget-formula-result]')).toHaveText('#REF!');
    await input.press('Enter');
    await expect.poll(async () => (await readLine(page, lineId)).qtyFormula).toBe('NOPE');
    await expect(inlineInput(page)).toHaveCount(0);
    expect((await readLine(page, lineId)).qty).toBe(0);
    await expect(page.locator('#glide-cell-2-2')).toContainText('#REF!');
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readLine(page, lineId)).qtyFormula).toBeNull();

    // X formula: preview, commit, clear; the stored multiplier stays 1.
    input = await startFormula(page, 5);
    await input.fill('1 + 0.1');
    await expect(preview(page).locator('[data-budget-formula-result]')).toHaveText('1.1');
    await input.press('Enter');
    await expect.poll(async () => (await readLine(page, lineId)).multiplierFormula).toBe('1 + 0.1');
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({ multiplier: 1.1, storedMultiplier: 1 });
    await paceClick(page);
    await selectCell(page, 5);
    await page.keyboard.press('Enter');
    await expect(inlineInput(page)).toHaveValue('1 + 0.1');
    await inlineInput(page).fill('');
    await inlineInput(page).press('Enter');
    await expect.poll(async () => (await readLine(page, lineId)).multiplierFormula).toBeNull();
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({ multiplier: 1, storedMultiplier: 1 });

    // Click-away commits the live draft once (blur semantics).
    await paceClick(page);
    const beforeClickAway = await readLine(page, lineId);
    input = await startFormula(page, 5);
    await input.fill('3');
    const clickAwayPoint = await cellPoint(page, 2);
    await page.mouse.click(clickAwayPoint.x, clickAwayPoint.y);
    await expect.poll(async () => (await readLine(page, lineId)).multiplierFormula).toBe('3');
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({
      multiplier: 3, storedMultiplier: 1, pastCount: beforeClickAway.pastCount + 1,
    });
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readLine(page, lineId)).multiplierFormula).toBeNull();

    // Bare `=` on a numeric cell does not overwrite its value.
    await paceClick(page);
    input = await startFormula(page, 5);
    await input.press('Enter');
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({ multiplierFormula: null, multiplier: 1, storedMultiplier: 1 });

    // Following qty: formula commit preserves the source and stored qty; clearing restores following.
    await page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({ type: 'UPDATE_BUDGET_LINE', payload: { id, updates: { source: { kind: 'shootDays' }, qtyOverride: undefined, qtyFormula: undefined, qty: 1 } } });
    }, lineId);
    expect(await readLine(page, lineId)).toMatchObject({ source: { kind: 'shootDays' }, qtyOverride: null, storedQty: 1, qty: 1 });
    input = await startFormula(page, 2);
    await input.fill('SHOOT_DAYS * 4');
    await input.press('Enter');
    await expect.poll(async () => (await readLine(page, lineId)).qtyFormula).toBe('SHOOT_DAYS * 4');
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({ qty: 4, storedQty: 1, source: { kind: 'shootDays' }, qtyOverride: null });
    await paceClick(page);
    await selectCell(page, 2);
    await page.keyboard.press('Enter');
    await inlineInput(page).fill('');
    await inlineInput(page).press('Enter');
    await expect.poll(async () => (await readLine(page, lineId)).qtyFormula).toBeNull();
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({ qty: 1, storedQty: 1, source: { kind: 'shootDays' }, qtyOverride: null });

    // Pinned qty: formula commit preserves the pin; clearing restores it.
    await page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({ type: 'UPDATE_BUDGET_LINE', payload: { id, updates: { qtyOverride: 5 } } });
    }, lineId);
    expect((await readLine(page, lineId)).qty).toBe(5);
    await paceClick(page);
    input = await startFormula(page, 2);
    await input.fill('SHOOT_DAYS + 1');
    await input.press('Enter');
    await expect.poll(async () => (await readLine(page, lineId)).qtyFormula).toBe('SHOOT_DAYS + 1');
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({ qty: 2, qtyOverride: 5, storedQty: 1, source: { kind: 'shootDays' } });
    // Typing a number on a formula-owned cell never overwrites it (opens the expression, cancels).
    await paceClick(page);
    await selectCell(page, 2);
    await page.keyboard.press('9');
    await expect(inlineInput(page)).toHaveValue('SHOOT_DAYS + 1');
    await inlineInput(page).press('Escape');
    expect(await readLine(page, lineId)).toMatchObject({ qtyFormula: 'SHOOT_DAYS + 1', qty: 2, qtyOverride: 5, storedQty: 1 });
    await paceClick(page);
    await selectCell(page, 2);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await readLine(page, lineId)).qtyFormula).toBeNull();
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({ qty: 5, qtyOverride: 5, storedQty: 1, source: { kind: 'shootDays' } });
    await page.keyboard.press('Backspace');
    await expect.poll(() => readLine(page, lineId)).toMatchObject({ qty: 1, qtyOverride: null, source: { kind: 'shootDays' } });
    await page.keyboard.press('Delete');
    expect(await readLine(page, lineId)).toMatchObject({ qty: 1, qtyOverride: null, source: { kind: 'shootDays' } });
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(() => readLine(page, lineId)).toMatchObject({ qty: 5, qtyOverride: 5 });

    // Formula-owned cells still paste/fill-protected (explicit calculated role).
    await page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({ type: 'UPDATE_BUDGET_LINE', payload: { id, updates: { qtyFormula: 'SHOOT_DAYS * 2' } } });
    }, lineId);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
    await paceClick(page);
    const qtyPoint = await selectCell(page, 2);
    await page.evaluate(async () => { await navigator.clipboard.writeText('99'); });
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
    await expect.poll(async () => (await readLine(page, lineId)).qty).toBe(2);
    expect(await readLine(page, lineId)).toMatchObject({ qtyFormula: 'SHOOT_DAYS * 2', qtyOverride: 5 });
    void qtyPoint;

    // Locked version: no inline formula editor opens and the formula is frozen.
    const beforeLock = await readLine(page, lineId);
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      b.dispatch({ type: 'LOCK_BUDGET_VERSION', payload: { id: p.budget.activeVersionId } });
    });
    await expect.poll(async () => page.evaluate(() => (window as any).__lemonSchedule.budgetSummary().locked)).toBe(true);
    await paceClick(page);
    await selectCell(page, 2);
    await page.keyboard.press('=');
    await page.keyboard.press('Enter');
    await expect(inlineInput(page)).toHaveCount(0);
    const afterLock = await readLine(page, lineId);
    expect(afterLock).toMatchObject({ qtyFormula: 'SHOOT_DAYS * 2', qty: 2 });
    expect(afterLock.pastCount).toBe(beforeLock.pastCount + 1); // only the lock action itself
  });
});

/**
 * RM-421 — the Qty cell is a multi-action editable field: a state mark
 * (link / pin / formula) + accessible state text, a body that still edits, and
 * an action lane that selects the cell then opens the line modal on Schedule.
 */
test.describe('Budget quantity glyph cell (RM-421)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('Qty state marks open Schedule directly, preview follow, and keep zero/unlink/formula precedence', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });

    const seeded = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const maxOrder = Math.max(0, ...v.rows.map((r: any) => Number(r.order) || 0));
      const days = Array.from({ length: 5 }, (_, i) => ({
        id: b.newId(), type: 'DAYBREAK', containerId: 1, order: maxOrder + i + 1, daybreakCallTime: '08:00',
      }));
      b.dispatch({ type: 'UPDATE_VERSION', payload: { id: v.id, rows: [...v.rows, ...days] } });
      const account = p.budget.accounts[0];
      const line = b.makeBudgetLine({
        accountId: account.id,
        description: 'Set operations day rate',
        qty: 1,
        rateCents: 50000,
        unit: 'unit-day',
        source: { kind: 'shootDays' },
      });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      return { lineId: line.id, symbol: p.budget.settings?.currencySymbol || '$' };
    });
    const symbol = seeded.symbol;

    const readLine = () => page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const stored = p.budget.versions.find((v: any) => v.id === p.budget.activeVersionId).lines.find((l: any) => l.id === id);
      const item = b.budgetSummary().lineItems.find((l: any) => l.id === id);
      return { source: stored?.source ?? null, qtyOverride: stored?.qtyOverride ?? null, qty: item?.qty ?? null, qtyFormula: stored?.qtyFormula ?? null };
    }, seeded.lineId);

    const qtyCell = page.locator(`#${glideCellId(2, 2)}`);
    const qtyIconPoint = async (tab: 'schedule' | 'formulas') => {
      const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
      expect(box).toBeTruthy();
      const widths = await renderedWidths(page, '[data-budget-grid]');
      const left = box!.x + widths.slice(0, 2).reduce((sum, width) => sum + width, 0);
      return { x: left + (tab === 'schedule' ? widths[2] - 12 : 12), y: box!.y + 30 + 2 * 26 + 13 };
    };
    const openLineFromQtyIcon = async (tab: 'schedule' | 'formulas' = 'schedule') => {
      const point = await qtyIconPoint(tab);
      await page.mouse.click(point.x, point.y);
      await waitForGlideCellSelected(page, glideCellId(2, 2));
      await expect(page.getByRole('heading', { name: 'Line — Set operations day rate' })).toBeVisible({ timeout: 5000 });
      const modal = page.getByRole('dialog').last();
      await expect(modal.locator(`[data-line-tab="${tab}"]`)).toHaveAttribute('aria-selected', 'true');
      return modal;
    };
    const closeModal = async () => {
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    };

    // Following state: icon + accessible copy, editable role, opens Schedule.
    await expect(qtyCell).toHaveText('5');
    await expect(qtyCell).toHaveAttribute('data-glide-role', 'editable');
    await expect(qtyCell).toHaveAttribute('aria-description', /Action: Following schedule \/ Open schedule for Set operations day rate/);
    let modal = await openLineFromQtyIcon();
    await expect(modal.locator('[data-budget-line-comparison]')).toHaveAttribute('data-budget-qty-state', 'linked');
    await expect(modal.locator('[data-budget-line-qty]')).toContainText('Following the schedule live');
    await expect(modal.locator('[data-budget-unlink-note]')).toContainText('5 days');
    await closeModal();

    // Pinned state: state text updates; Schedule tab previews following via computeBudget.
    await page.evaluate((id) => {
      (window as any).__lemonSchedule.dispatch({ type: 'PIN_BUDGET_LINE', payload: { lineId: id, qty: 2 } });
    }, seeded.lineId);
    await expect(qtyCell).toHaveText('2');
    await expect(qtyCell).toHaveAttribute('aria-description', /Action: Pinned at 2, schedule 5 \/ Open schedule/);
    modal = await openLineFromQtyIcon();
    await expect(modal.locator('[data-budget-line-comparison]')).toHaveAttribute('data-budget-qty-state', 'pinned');
    const followPreview = modal.locator('[data-budget-follow-preview]');
    await expect(followPreview).toContainText(`${symbol}2,500`);
    await expect(followPreview).toContainText(`${symbol}1,000`);
    await expect(followPreview).toContainText(`${symbol}1,500`);
    await modal.getByRole('button', { name: 'Unpin', exact: true }).click();
    await expect.poll(async () => (await readLine()).qtyOverride).toBeNull();
    await expect(modal.locator('[data-budget-line-comparison]')).toHaveAttribute('data-budget-qty-state', 'linked');
    await expect(qtyCell).toHaveAttribute('aria-description', /Action: Following schedule \/ Open schedule/);
    await closeModal();

    // Zero pin → unlink keeps the charged zero and becomes manual.
    await page.evaluate((id) => {
      (window as any).__lemonSchedule.dispatch({ type: 'PIN_BUDGET_LINE', payload: { lineId: id, qty: 0 } });
    }, seeded.lineId);
    await expect(qtyCell).toHaveText('0');
    await expect(qtyCell).toHaveAttribute('aria-description', /Action: Pinned at 0, schedule 5 \/ Open schedule/);
    modal = await openLineFromQtyIcon();
    await expect(modal.locator('[data-budget-follow-preview]')).toContainText(`${symbol}2,500`);
    await modal.getByRole('button', { name: 'Unlink', exact: true }).click();
    await expect.poll(async () => (await readLine()).source).toBeNull();
    expect(await readLine()).toMatchObject({ qty: 0, qtyOverride: null });
    await expect(modal.locator('[data-budget-line-comparison]')).toHaveAttribute('data-budget-qty-state', 'manual');
    // Manual Qty is plain Text with no state icon/action.
    await expect(qtyCell).toHaveText('0');
    await expect(qtyCell).toHaveAttribute('data-glide-role', 'editable');
    await expect(qtyCell).not.toHaveAttribute('aria-description', /Action:/);
    await closeModal();

    // Formula wins over a re-link: the formula mark opens Formulas (not
    // Schedule), with the stored expression in the Qty formula input.
    await page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({ type: 'UPDATE_BUDGET_LINE', payload: { id, updates: { source: { kind: 'shootDays' }, qty: 1, qtyOverride: undefined, qtyFormula: 'SHOOT_DAYS * 2' } } });
    }, seeded.lineId);
    await expect(qtyCell).toHaveText('10');
    await expect(qtyCell).toHaveAttribute('aria-description', /Action: Qty formula \/ Open formulas for Set operations day rate/);
    await expect(qtyCell).toHaveAttribute('data-glide-role', 'calculated');
    modal = await openLineFromQtyIcon('formulas');
    await expect(modal.locator('[data-line-tab="schedule"]')).toHaveAttribute('aria-selected', 'false');
    await expect(modal.getByRole('textbox', { name: 'Qty formula' })).toHaveValue('SHOOT_DAYS * 2');
    await closeModal();
    expect(await readLine()).toMatchObject({ qty: 10, qtyFormula: 'SHOOT_DAYS * 2', qtyOverride: null });
  });
});
