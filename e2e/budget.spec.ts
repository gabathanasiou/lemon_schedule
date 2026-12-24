import { glideMetrics, glideRowCenter, GLIDE_HEADER_HEIGHT, GLIDE_ROW_HEIGHT } from './glideGeometry';
import { test, expect, devices, type Page } from '@playwright/test';
import { APP_URL, ensureProject, waitForPersistedProject, glideCellId, waitForGlideCellSelected, openGlideCellEditor } from './helpers';

/**
 * Budgeting phase 1 (roadmap 334) — the authoring loop end to end: the empty
 * state creates a real budget from the Feature template, the sheet/library
 * render, and the result persists. The linked-line test proves the schedule
 * loop: a linked quantity follows the stripboard with no sync step, and a
 * version lock freezes it. Pure maths lives in `src/lib/__tests__/budget.test.ts`.
 */

const budgetTab = '[data-presence-anchor="nav:tab:budget"]';
const librarySubTab = '[data-presence-anchor="toolbar:budget:settings"]';

/** Glide treats two pointerups <500ms apart as one gesture. */
async function paceClick(page: Page) {
  const t0 = await page.evaluate(() => Date.now());
  await page.waitForFunction((t) => Date.now() - t >= 650, t0, { polling: 50 });
}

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
    await expect(page.getByRole('heading', { name: 'General', exact: true })).toBeVisible({ timeout: 5000 });
    await page.locator('[data-library-section="globals"]').click();
    await expect(page.getByText('SHOOT_DAYS')).toBeVisible();

    // Item 354/358 — the budget owns the currency default and the OT policy.
    // RM-361: the shared overtime-profile manager commits each field on blur
    // into productionInfo.paySettings (no Save policy button).
    await page.locator('[data-library-section="overtime"]').click();
    const crewPolicy = page.locator('[data-overtime-policy="crew"]');
    await expect(crewPolicy).toBeVisible();
    await crewPolicy.click();
    await expect(page.getByRole('heading', { name: 'Overtime profiles' })).toBeVisible({ timeout: 5000 });
    const paidDay = page.getByRole('textbox', { name: 'Paid day hours' });
    await expect(paidDay).toHaveValue('10');
    await paidDay.fill('9');
    await paidDay.blur();
    await expect.poll(() => page.evaluate(() => {
      const profiles = (window as any).__lemonSchedule.getProject().productionInfo?.paySettings?.profiles || [];
      return profiles.find((profile: any) => profile.id === 'crew')?.dayMinutes;
    })).toBe(540);
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Overtime profiles' })).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(page.locator('[data-budget-library]')).toBeHidden();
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
      const rowY = (row: number) => box!.y + glideRowCenter(row);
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
        const line = b.makeBudgetLine({ accountId: account.id, description: 'Info row proof', qty: 1, rateCents: 100, unit: 'unit-each' });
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
      const rowY = (row: number) => box!.y + glideRowCenter(row);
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
      await page.getByText('Add multiple lines…', { exact: true }).click();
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
      const rowY = (row: number) => box!.y + glideRowCenter(row);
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

      // Delete/Backspace clears the single Description cell (RM-442); undo restores it.
      await page.mouse.click(linePoint.x, linePoint.y);
      await waitForGlideCellSelected(page, glideCellId(1, 2));
      await page.keyboard.press('Delete');
      await expect.poll(descOf).toBe('');
      await page.evaluate(() => (window as any).__lemonSchedule.undo());
      await expect.poll(descOf).toBe('fresh label');
      // The cell is still selected after undo; a click would activate its editor.
      await page.keyboard.press('Backspace');
      await expect.poll(descOf).toBe('');
      await page.evaluate(() => (window as any).__lemonSchedule.undo());
      await expect.poll(descOf).toBe('fresh label');
    });

    await test.step('formula cells open the shared inline formula editor (roadmap 419)', async () => {
      const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
      expect(box).toBeTruthy();
      const widths = await renderedWidths(page, '[data-budget-grid]');
      const rowY = (row: number) => box!.y + glideRowCenter(row);
      const formulaLineId = await page.evaluate(() => {
        const b = (window as any).__lemonSchedule;
        const account = b.getProject().budget.accounts[0];
        const line = b.makeBudgetLine({ accountId: account.id, description: 'Formula read-only proof', qty: 1, rateCents: 100, unit: 'unit-each' });
        line.qtyFormula = '1';
        line.rateFormula = '500';
        line.multiplierFormula = '2';
        b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
        return line.id as string;
      });
      await expect(page.locator(`#${glideCellId(1, 3)}`)).toContainText('Formula read-only proof', { timeout: 5000 });
      const colCenterX = (col: number) => box!.x + widths.slice(0, col).reduce((s, w) => s + w, 0) + widths[col] / 2;
      const formulaInput = page.locator('[data-formula-field] input[data-formula-inline]');
      // Existing expressions open on double-click with the whole expression
      // selected; Escape cancels with no write.
      for (const [col, expression] of [[2, '1'], [4, '500'], [5, '2']] as const) {
        const editor = await openGlideCellEditor(page, { x: colCenterX(col), y: rowY(3) }, glideCellId(col, 3));
        await expect(editor).toHaveValue(expression);
        await expect.poll(async () => editor.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]))
          .toEqual([0, expression.length]);
        await editor.press('Escape');
        await expect(formulaInput).toHaveCount(0);
      }
      await page.mouse.click(colCenterX(4), rowY(3));
      await waitForGlideCellSelected(page, glideCellId(4, 3));
      await page.keyboard.press('Enter');
      await expect(formulaInput).toHaveValue('500');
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
        await page.mouse.click(box!.x + etcX, box!.y + glideRowCenter(2));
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
        await page.mouse.click(budgetBox!.x + 100, budgetBox!.y + glideRowCenter(3));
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
        }).toBe(100 + GLIDE_ROW_HEIGHT);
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

    await test.step('legacy overtime actuals and posted expenses stay saved without the Day Manager section', async () => {
      const seeded = await page.evaluate(() => {
        const b = (window as any).__lemonSchedule;
        const p = b.getProject();
        const day = b.getDays().days[0];
        b.dispatch({ type: 'ADD_CREW_PERSON', payload: { role: 'cameraOperator', person: { id: 'ot-p1', name: 'OT ALEX', rateCents: 10000, rateUnit: 'day' } } });
        const version = p.versions.find((v: any) => v.id === p.activeVersionId);
        const pinned = version.rows.find((r: any) => r.type === 'DAYBREAK' && (r.pinned || (r.containerId === 1 && r.order === 0)));
        b.dispatch({
          type: 'UPDATE_ROW',
          payload: {
            versionId: p.activeVersionId,
            rowId: pinned.id,
            updates: {
              daybreakMeta: {
                ...(pinned.daybreakMeta || {}),
                crewSlots: [{ id: 'slot-ot', role: 'cameraOperator', personId: 'ot-p1' }],
                overtime: {
                  actualCall: '08:00',
                  actualWrap: '21:00',
                  postedAt: '2026-08-31T21:00:00.000Z',
                  postedExpenseIds: ['legacy-ot-expense'],
                },
              },
            },
          },
        });
        b.dispatch({
          type: 'ADD_EXPENSE',
          payload: b.makeExpense({
            id: 'legacy-ot-expense',
            date: day.date,
            dayDate: day.date,
            dayNumber: day.chronoDay,
            description: 'Overtime — OT ALEX',
            amountCents: 5000,
            method: 'payroll',
            status: 'actual',
          }),
        });
        return { summary: b.overtimeSummary(), chronoDay: day.chronoDay };
      });
      // Historical engine still reads the saved actuals: 08:00 → 21:00 = 13h,
      // 10h paid → 3h OT (2h×1.5 + 1h×2 on the day rate).
      expect(seeded.summary[0].otHours).toBe(3);
      expect(seeded.summary[0].costCents).toBe(5000);
      expect(seeded.summary[0].noRate).toEqual([]);

      // The retired Overtime section and its posting button are gone.
      await page.locator('[data-day-tab="all"]').click();
      await expect(page.locator('[data-section="overtime"]')).toHaveCount(0);
      await expect(page.locator('[data-overtime-section]')).toHaveCount(0);
      await expect(page.locator('[data-overtime-post]')).toHaveCount(0);

      await waitForPersistedProject(page, 'p.expenses && p.expenses.some(e => e.id === "legacy-ot-expense" && e.amountCents === 5000 && e.method === "payroll") && p.versions.some(v => v.rows.some(r => r.daybreakMeta && r.daybreakMeta.overtime && r.daybreakMeta.overtime.actualWrap === "21:00" && r.daybreakMeta.overtime.postedAt === "2026-08-31T21:00:00.000Z" && Array.isArray(r.daybreakMeta.overtime.postedExpenseIds) && r.daybreakMeta.overtime.postedExpenseIds.includes("legacy-ot-expense")))');
      await page.reload();
      await ensureProject(page);
      await page.getByRole('button', { name: 'Production', exact: true }).click();
      await page.locator('[data-day-tab="all"]').click();
      await expect(page.locator('[data-section="overtime"]')).toHaveCount(0);
      await page.locator('[data-day-tab="expenses"]').click();
      await expect(page.locator('[data-expenses-section]')).toBeVisible();

      const afterReload = await page.evaluate(() => {
        const b = (window as any).__lemonSchedule;
        const p = b.getProject();
        const posted = p.expenses.filter((e: any) => String(e.description).startsWith('Overtime —'));
        const row = p.versions.find((v: any) => v.id === p.activeVersionId).rows.find((r: any) => r.daybreakMeta?.overtime);
        return {
          postedCount: posted.length,
          posted,
          overtime: row?.daybreakMeta?.overtime,
          summary: b.overtimeSummary(),
        };
      });
      expect(afterReload.postedCount).toBe(1);
      expect(afterReload.posted[0]).toMatchObject({ id: 'legacy-ot-expense', amountCents: 5000, method: 'payroll', status: 'actual', dayNumber: seeded.chronoDay });
      expect(afterReload.overtime).toMatchObject({
        actualCall: '08:00',
        actualWrap: '21:00',
        postedAt: '2026-08-31T21:00:00.000Z',
        postedExpenseIds: ['legacy-ot-expense'],
      });
      expect(afterReload.summary[0].otHours).toBe(3);
      expect(afterReload.summary[0].costCents).toBe(5000);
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
      const l1 = b.makeBudgetLine({ accountId: a1.id, description: 'Camera rental', qty: 1, rateCents: 100000, unit: 'unit-each' });
      const l2 = b.makeBudgetLine({ accountId: a2.id, description: 'Producer fee', qty: 1, rateCents: 50000, unit: 'unit-each' });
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
        y: box!.y + glideRowCenter(row),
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
      await page.mouse.click(box!.x + widths[0] + widths[1] - 12, box!.y + glideRowCenter(row));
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
        accountId: account.id, description: 'Manual unpriced', qty: 1, rateCents: 0, unit: 'unit-each',
      });
      const priced = b.makeBudgetLine({
        accountId: account.id, description: 'Priced line', qty: 1, rateCents: 5000, unit: 'unit-each',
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
      await page.mouse.click(lineInfoX, box!.y + glideRowCenter(2));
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
    await expect(modal).toContainText('Following schedule');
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
    await modal.locator('[data-line-tab="adjustments"]').click();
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
    const qtyPoint = { x: gridBox!.x + qtyX, y: gridBox!.y + glideRowCenter(2) };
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
    const lockedQtyPoint = { x: lockedGridBox!.x + lockedQtyX, y: lockedGridBox!.y + glideRowCenter(2) };
    await page.mouse.click(lockedQtyPoint.x, lockedQtyPoint.y);
    await page.keyboard.press('Enter');
    await page.keyboard.type('99');
    await page.keyboard.press('Enter');
    // Read-only info lane still opens the line modal (read-only fields).
    const lockedLineInfoX = lockedGridBox!.x + lockedWidths[0] + lockedWidths[1] - 12;
    await page.mouse.click(lockedLineInfoX, lockedGridBox!.y + glideRowCenter(2));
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
      const line = b.makeBudgetLine({ accountId: b.getProject().budget.accounts[0].id, description: 'Strict multiplier line', qty: 2, rateCents: 10000, unit: 'unit-each' });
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
      return { x, y: box!.y + glideRowCenter(2) };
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
    await pasteQtyRow('10\t\t200\t1.2.3');
    await expect(page.getByRole('alert')).toBeVisible();
    expect(await readLine()).toEqual(initial);
    // Valid mixed paste applies Qty/Rate/X in one undo entry and clears the
    // floating feedback card.
    await pasteQtyRow('12\t\t500\t2');
    await expect.poll(async () => (await readLine()).multiplier).toBe(2);
    await expect(page.getByRole('alert')).toHaveCount(0);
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
 * General panel and the Library → Globals editor — use the shared `FormulaField`.
 */
test.describe('Budget formula suggestions', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  /** Create a Feature budget, add one line under the first account, open its
   *  General panel, and reveal the blank Qty formula field. Returns the line id. */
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
      const line = b.makeBudgetLine({ accountId: account.id, description: 'Formula proof', qty: 1, rateCents: 100, unit: 'unit-each' });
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
    await page.mouse.click(lineInfoX, box!.y + glideRowCenter(2));
    await expect(page.getByRole('heading', { name: 'Line — Formula proof' })).toBeVisible({ timeout: 5000 });
    const modal = page.getByRole('dialog').last();
    await expect(modal.locator('[data-line-tab="formulas"]')).toHaveCount(0);
    await modal.getByRole('button', { name: 'Add Qty formula' }).click();
    return { lineId, modal };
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

  test('line formulas commit numbers and canonical expressions unchanged', async ({ page }) => {
    const { lineId } = await openLineFormulas(page);
    const read = () => readLineFormula(page, lineId);
    const qtyInput = page.getByRole('combobox', { name: 'Qty formula' });

    // The P0 regression: typing a bare number must NOT consume Enter into an
    // invisible suggestion append ("2 SHOOT_DAYS") — it commits "2" as written.
    await qtyInput.fill('2');
    await qtyInput.press('Enter');
    await expect.poll(async () => (await read()).qtyFormula).toBe('2');
    expect((await read()).qty).toBe(2);

    // A complete expression commits with canonical uppercase symbols (no
    // trailing-fragment match, no lower-case stored expression).
    await qtyInput.fill('shoot_days * 100');
    await qtyInput.press('Enter');
    await expect.poll(async () => (await read()).qtyFormula).toBe('SHOOT_DAYS * 100');
    // SHOOT_DAYS resolves to the one production day added above.
    expect((await read()).qty).toBe(100);

    // The searchable book still opens from the field.
    await page.getByRole('button', { name: /Formula book for Qty formula/ }).click();
    await expect(page.getByRole('heading', { name: 'Formula book' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Formula book' })).toHaveCount(0);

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
    const qtyInput = page.getByRole('combobox', { name: 'Qty formula' });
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

  test('global rows edit inline in the library: no info column, formula suggestions, canonical commit and undo', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });

    // One production day (SHOOT_DAYS = 1) and one project global.
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      b.dispatch({ type: 'UPDATE_VERSION', payload: { id: v.id, rows: [...v.rows, { id: b.newId(), type: 'DAYBREAK', containerId: 1, order: 99999, daybreakCallTime: '08:00' }] } });
      b.dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'globals', value: [{ id: 'g-formula', symbol: 'MYRATE', description: 'My rate', value: 100 }] } });
    });

    await page.locator(librarySubTab).click();
    await page.locator('[data-library-section="globals"]').click();
    await expect(page.locator('[data-budget-globals]')).toBeVisible();

    // The Project globals table has Symbol / Description / Value + the trailing
    // delete-action lane only — no (i)/info column and no per-row View button.
    const root = page.locator('[data-presence-grid="budget:library:globals"]');
    await expect(root).toBeVisible();
    const widths: number[] = JSON.parse(await root.getAttribute('data-column-widths') ?? '[]');
    expect(widths).toHaveLength(4); // Symbol, Description, Value + delete-action lane (no info column)
    await expect(page.getByRole('heading', { name: 'Global — MYRATE' })).toHaveCount(0);

    const scroller = root.locator('.dvn-scroller').first();
    await scroller.scrollIntoViewIfNeeded();
    const box = await scroller.boundingBox();
    expect(box).toBeTruthy();
    const valuePoint = {
      x: box!.x + widths[0] + widths[1] + widths[2] / 2,
      y: box!.y + glideRowCenter(0),
    };

    // Double-click the Value cell, consume the `=` trigger into the shared
    // FormulaField, verify SHOOT_DAYS is offered, then commit lowercase input
    // as the canonical uppercase formula.
    const valueEditor = await openGlideCellEditor(page, valuePoint, glideCellId(2, 0));
    await expect(valueEditor).toHaveValue('100');
    await expect.poll(async () => valueEditor.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]))
      .toEqual([0, 3]);
    await page.keyboard.press('=');
    const formulaInput = page.locator('[data-formula-field] input[data-formula-inline]');
    await expect(formulaInput).toBeFocused();
    await expect(formulaInput).toHaveValue('');
    const panel = page.getByRole('listbox', { name: 'Formula suggestions' });
    await formulaInput.pressSequentially('sh');
    await expect(panel).toBeVisible();
    await expect(panel.getByText('SHOOT_DAYS', { exact: true })).toBeVisible();
    await formulaInput.pressSequentially('oot_days * 2');
    await expect(panel).toHaveCount(0);
    await expect(page.locator('[data-formula-popover] [data-formula-result]')).toHaveText('2');
    await formulaInput.press('Enter');
    await expect.poll(async () => page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      return p.budget.globals.find((g: any) => g.id === 'g-formula')?.formula ?? null;
    })).toBe('SHOOT_DAYS * 2');
    await expect(root.locator('#glide-cell-2-0')).toContainText('2');

    // Undo restores the backing value and clears the expression.
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      return p.budget.globals.find((g: any) => g.id === 'g-formula')?.formula ?? null;
    })).toBeNull();
    await expect(root.locator('#glide-cell-2-0')).toContainText('100');
  });

  test('a complete symbol commits with one Enter — no suggestion panel', async ({ page }) => {
    const { lineId } = await openLineFormulas(page);
    const read = () => readLineFormula(page, lineId);
    const qtyInput = page.getByRole('combobox', { name: 'Qty formula' });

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
 * Budget Library → Globals (globals audit): read-only Schedule values above the
 * editable Project globals table (Symbol / Description / Value inline editing),
 * safe exact-token rename cascade, protected deletes, hover info, and the
 * shared formula book contexts (LINK_QTY only on linked lines).
 */
test.describe('Budget Library globals and schedule values', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  async function openFeature(page: Page) {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
  }

  async function openGlobalsLibrary(page: Page) {
    await page.locator(librarySubTab).click();
    await page.locator('[data-library-section="globals"]').click();
    await expect(page.locator('[data-budget-globals]')).toBeVisible({ timeout: 5000 });
  }

  async function seedDays(page: Page, count: number) {
    await page.evaluate((n) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const maxOrder = Math.max(0, ...v.rows.map((r: any) => Number(r.order) || 0));
      const days = Array.from({ length: n }, (_, i) => ({
        id: b.newId(), type: 'DAYBREAK', containerId: 1, order: maxOrder + i + 1, daybreakCallTime: '08:00',
      }));
      b.dispatch({ type: 'UPDATE_VERSION', payload: { id: v.id, rows: [...v.rows, ...days] } });
    }, count);
  }

  async function globalsCellPoint(page: Page, col: number, row: number) {
    const root = page.locator('[data-presence-grid="budget:library:globals"]');
    await expect(root).toBeVisible({ timeout: 5000 });
    const widths: number[] = JSON.parse(await root.getAttribute('data-column-widths') ?? '[]');
    const scroller = root.locator('.dvn-scroller').first();
    await scroller.scrollIntoViewIfNeeded();
    const box = await scroller.boundingBox();
    expect(box).toBeTruthy();
    return {
      x: box!.x + widths.slice(0, col).reduce((sum, width) => sum + width, 0) + widths[col] / 2,
      y: box!.y + glideRowCenter(row),
    };
  }

  async function openGlobalsCell(page: Page, col: number, row: number) {
    const point = await globalsCellPoint(page, col, row);
    return openGlideCellEditor(page, point, glideCellId(col, row));
  }

  async function readBudgetState(page: Page) {
    return page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const budget = p.budget;
      const active = budget.versions.find((v: any) => v.id === budget.activeVersionId);
      return {
        globals: (budget.globals || []).map((g: any) => ({
          id: g.id,
          symbol: g.symbol,
          description: g.description ?? '',
          formula: g.formula ?? null,
          value: g.value ?? null,
        })),
        lines: (active?.lines || []).map((l: any) => ({
          id: l.id,
          description: l.description,
          qtyFormula: l.qtyFormula ?? null,
        })),
        pastCount: b.pastCount(),
      };
    });
  }

  test('+ Global focuses the generated Symbol inline, commits canonical name, Value formula and Description', async ({ page }) => {
    await openFeature(page);
    await seedDays(page, 1);
    await openGlobalsLibrary(page);
    const root = page.locator('[data-presence-grid="budget:library:globals"]');
    const projectGlobals = page.locator('section[aria-label="Project globals"]');
    await expect(projectGlobals).toBeVisible();
    await page.locator('[data-budget-add-global]').click();
    await expect(root).toBeVisible();

    // The generated symbol editor is focused with the whole draft selected so
    // typing immediately replaces it.
    const symbolInput = page.locator('[data-glide-overlay-layer] input.gdg-input');
    await expect(symbolInput).toBeFocused({ timeout: 5000 });
    const generated = await symbolInput.inputValue();
    expect(generated).toMatch(/^G\d+$/);
    await expect.poll(async () => symbolInput.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]))
      .toEqual([0, generated.length]);
    await page.keyboard.type('rental_days');
    await expect(symbolInput).toHaveValue('rental_days');
    await symbolInput.press('Enter');
    await expect.poll(async () => (await readBudgetState(page)).globals[0]?.symbol).toBe('RENTAL_DAYS');
    await expect(root.locator('#glide-cell-0-0')).toContainText('RENTAL_DAYS');

    // Inline Value accepts =SHOOT_DAYS + 2 (one production day → 3).
    const valueEditor = await openGlobalsCell(page, 2, 0);
    await expect(valueEditor).toHaveValue('0');
    await expect(valueEditor).toBeFocused();
    await expect.poll(async () => valueEditor.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]))
      .toEqual([0, 1]);
    await page.keyboard.press('=');
    const formulaInput = page.locator('[data-formula-field] input[data-formula-inline]');
    await expect(formulaInput).toBeFocused();
    await expect(formulaInput).toHaveValue('');
    await formulaInput.pressSequentially('SHOOT_DAYS + 2');
    await expect(page.locator('[data-formula-popover] [data-formula-result]')).toHaveText('3');
    await formulaInput.press('Enter');
    await expect.poll(async () => (await readBudgetState(page)).globals[0]?.formula).toBe('SHOOT_DAYS + 2');
    await expect(root.locator('#glide-cell-2-0')).toContainText('3');

    // Description is editable inline too.
    const descEditor = await openGlobalsCell(page, 1, 0);
    await expect(descEditor).toHaveValue('');
    await descEditor.fill('Rental days');
    await descEditor.press('Enter');
    await expect.poll(async () => (await readBudgetState(page)).globals[0]?.description).toBe('Rental days');
    await expect(root.locator('#glide-cell-1-0')).toContainText('Rental days');
  });

  test('copies a formula global Value cell as =expression and pastes it into another global cell', async ({ page }) => {
    await openFeature(page);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({
        type: 'SET_BUDGET_LIBRARY',
        payload: {
          key: 'globals',
          value: [
            { id: 'g-copy-src', symbol: 'SOURCE_RATE', value: 2, formula: 'SHOOT_DAYS + 3' },
            { id: 'g-copy-dst', symbol: 'TARGET_RATE', value: 0 },
          ],
        },
      });
    });
    await openGlobalsLibrary(page);
    const srcPoint = await globalsCellPoint(page, 2, 0);
    await page.mouse.click(srcPoint.x, srcPoint.y);
    await waitForGlideCellSelected(page, glideCellId(2, 0));
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+c' : 'Control+c');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('=SHOOT_DAYS + 3');
    const dstPoint = await globalsCellPoint(page, 2, 1);
    await page.mouse.click(dstPoint.x, dstPoint.y);
    await waitForGlideCellSelected(page, glideCellId(2, 1));
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
    await expect.poll(async () => {
      const state = await readBudgetState(page);
      return state.globals.find((g: any) => g.symbol === 'TARGET_RATE')?.formula ?? null;
    }).toBe('SHOOT_DAYS + 3');
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => {
      const state = await readBudgetState(page);
      return state.globals.find((g: any) => g.symbol === 'TARGET_RATE')?.formula ?? null;
    }).toBeNull();
  });

  test('Add starter globals edits values, previews existing collisions and adds them in one undo', async ({ page }) => {
    await openFeature(page);
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({
        type: 'SET_BUDGET_LIBRARY',
        payload: {
          key: 'globals',
          value: [{ id: 'g-existing-crew', symbol: 'crew', description: 'Existing crew assumption', value: 35 }],
        },
      });
    });
    await openGlobalsLibrary(page);

    const before = await readBudgetState(page);
    await page.locator('[data-budget-add-starter-globals]').click();
    const modal = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Add starter globals' }) });
    await expect(modal).toBeVisible();

    const crewRow = modal.locator('[data-starter-global-row="CREW"]');
    await expect(crewRow).toHaveAttribute('data-starter-global-exists', 'true');
    await expect(crewRow.locator('[data-starter-global-collision]')).toContainText('Already exists');
    await expect(crewRow.locator('[data-starter-global-existing]')).toContainText('35');
    await expect(crewRow.getByRole('textbox')).toHaveCount(0);

    const submit = modal.locator('[data-starter-globals-submit]');
    await expect(submit).toHaveText('Add selected (7)');
    await modal.locator('[data-starter-global-row="CAST"] label[for]').click();
    await expect(submit).toHaveText('Add selected (6)');
    const dailiesInput = modal.getByRole('textbox', { name: 'Value for DAILIES' });
    await dailiesInput.fill('3');
    await dailiesInput.press('Enter');
    const otInput = modal.getByRole('textbox', { name: 'Value for OT_MULT' });
    await otInput.fill('1.5');
    await otInput.press('Escape');
    await expect(modal).toBeVisible();
    await expect(otInput).toHaveValue('0');
    await expect(dailiesInput).toHaveValue('3');
    await expect(submit).toHaveText('Add selected (6)');

    // Skipping the whole set writes nothing.
    await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(modal).toHaveCount(0);
    expect(await readBudgetState(page)).toEqual(before);

    // Re-open: edits start fresh, then add chosen entries with decimal values.
    await page.locator('[data-budget-add-starter-globals]').click();
    const addModal = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Add starter globals' }) });
    await expect(addModal).toBeVisible();
    await addModal.locator('[data-starter-global-row="CAST"] label[for]').click();
    for (const [symbol, value] of [['DAILIES', '3'], ['MEALS_PER_DAY', '2'], ['OT_MULT', '1.5']] as const) {
      const input = addModal.getByRole('textbox', { name: `Value for ${symbol}` });
      await input.fill(value);
      if (symbol !== 'OT_MULT') await input.press('Enter');
      await expect(input).toHaveValue(value);
    }

    // The last edited value is still focused; clicking Add blurs/commits it first.
    await addModal.locator('[data-starter-globals-submit]').click();
    await expect(addModal).toHaveCount(0);
    const persistedSymbols = ['crew', 'DAILIES', 'EXTRAS', 'GUESTS', 'MEALS_PER_DAY', 'PER_DIEM', 'OT_MULT'];
    await expect.poll(async () => (await readBudgetState(page)).globals.map((g: any) => g.symbol))
      .toEqual(persistedSymbols);
    const after = await readBudgetState(page);
    expect(after.globals.find((g: any) => g.symbol === 'crew')).toMatchObject({
      id: 'g-existing-crew', value: 35, description: 'Existing crew assumption',
    });
    expect(after.globals.find((g: any) => g.symbol === 'DAILIES')).toMatchObject({
      value: 3, description: 'Estimated additional dailies per day.',
    });
    expect(after.globals.find((g: any) => g.symbol === 'MEALS_PER_DAY')).toMatchObject({ value: 2 });
    expect(after.globals.find((g: any) => g.symbol === 'OT_MULT')).toMatchObject({ value: 1.5 });
    expect(after.globals.some((g: any) => g.symbol === 'CAST')).toBe(false);

    // Values and collisions survive save/reload; reopening only offers the
    // missing starter, and one undo removes just that later addition.
    await waitForPersistedProject(page, "p.budget && p.budget.globals.some(g => g.symbol === 'OT_MULT' && g.value === 1.5)");
    await page.reload();
    await expect(page.locator('[data-budget-library] [data-budget-globals]')).toBeVisible();
    await expect.poll(async () => (await readBudgetState(page)).globals.map((g: any) => g.symbol))
      .toEqual(persistedSymbols);
    expect((await readBudgetState(page)).globals.find((g: any) => g.symbol === 'OT_MULT')).toMatchObject({ value: 1.5 });
    await page.locator('[data-budget-add-starter-globals]').click();
    const reopened = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Add starter globals' }) });
    await expect(reopened).toBeVisible();
    await expect(reopened.locator('[data-starter-global-exists="true"]')).toHaveCount(7);
    const reopenedSubmit = reopened.locator('[data-starter-globals-submit]');
    await expect(reopenedSubmit).toHaveText('Add selected (1)');
    const castInput = reopened.getByRole('textbox', { name: 'Value for CAST' });
    await castInput.fill('4');
    await castInput.press('Enter');
    await reopenedSubmit.click();
    await expect(reopened).toHaveCount(0);
    await expect.poll(async () => (await readBudgetState(page)).globals.map((g: any) => g.symbol))
      .toEqual([...persistedSymbols, 'CAST']);
    await page.locator('[data-budget-add-starter-globals]').click();
    const full = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Add starter globals' }) });
    await expect(full).toBeVisible();
    await expect(full.locator('[data-starter-global-exists="true"]')).toHaveCount(8);
    await expect(full.locator('[data-starter-globals-submit]')).toBeDisabled();
    await expect(full.locator('[data-starter-globals-all-exist]')).toBeVisible();
    await full.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(full).toHaveCount(0);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readBudgetState(page)).globals.map((g: any) => g.symbol))
      .toEqual(persistedSymbols);
    expect((await readBudgetState(page)).globals[0]).toMatchObject({
      id: 'g-existing-crew', value: 35, description: 'Existing crew assumption',
    });
  });

  test('renaming a referenced global cascades atomically, rejected renames show floating feedback, and deletes are protected', async ({ page }) => {
    await openFeature(page);
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({
        type: 'SET_BUDGET_LIBRARY',
        payload: {
          key: 'globals',
          value: [
            { id: 'g-days', symbol: 'DAYS', description: 'Shooting days', value: 2 },
            { id: 'g-rental', symbol: 'RENTAL', description: 'Camera rental', formula: 'DAYS * 3' },
            { id: 'g-unused', symbol: 'UNUSED', description: 'Unused helper', value: 5 },
          ],
        },
      });
      const account = b.getProject().budget.accounts[0];
      const line = b.makeBudgetLine({
        accountId: account.id, description: 'Camera package', qty: 1, rateCents: 10000, unit: 'unit-each', qtyFormula: 'RENTAL + DAYS',
      });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
    });
    await openGlobalsLibrary(page);
    const root = page.locator('[data-presence-grid="budget:library:globals"]');
    await expect(root).toBeVisible();

    const beforeRename = await readBudgetState(page);
    const symbolEditor = await openGlobalsCell(page, 0, 0);
    await expect(symbolEditor).toHaveValue('DAYS');
    await symbolEditor.fill('cal_days');
    await symbolEditor.press('Enter');
    await expect.poll(async () => (await readBudgetState(page)).globals[0]?.symbol).toBe('CAL_DAYS');
    const renamed = await readBudgetState(page);
    expect(renamed.globals).toEqual([
      { id: 'g-days', symbol: 'CAL_DAYS', description: 'Shooting days', formula: null, value: 2 },
      { id: 'g-rental', symbol: 'RENTAL', description: 'Camera rental', formula: 'CAL_DAYS * 3', value: null },
      { id: 'g-unused', symbol: 'UNUSED', description: 'Unused helper', formula: null, value: 5 },
    ]);
    expect(renamed.lines[0].qtyFormula).toBe('RENTAL + CAL_DAYS');
    expect(renamed.pastCount).toBe(beforeRename.pastCount + 1);
    await expect(root.locator('#glide-cell-0-0')).toContainText('CAL_DAYS');

    // Duplicate rename is rejected with floating feedback and no write.
    const feedback = page.locator('[data-budget-feedback]');
    const duplicateEditor = await openGlobalsCell(page, 0, 0);
    await expect(duplicateEditor).toHaveValue('CAL_DAYS');
    await duplicateEditor.fill('rental');
    await duplicateEditor.press('Enter');
    await expect(feedback).toBeVisible();
    await expect(feedback).toContainText(/already used/i);
    expect(await readBudgetState(page)).toEqual(renamed);
    await page.keyboard.press('Escape');
    await expect(feedback).toHaveCount(0);

    // Invalid symbol is rejected the same way and leaves every snapshot intact.
    const invalidEditor = await openGlobalsCell(page, 0, 0);
    await expect(invalidEditor).toHaveValue('CAL_DAYS');
    await invalidEditor.fill('1BAD');
    await invalidEditor.press('Enter');
    await expect(feedback).toBeVisible();
    await expect(feedback).toContainText(/letters, numbers and underscores/i);
    expect(await readBudgetState(page)).toEqual(renamed);
    await page.keyboard.press('Escape');
    await expect(feedback).toHaveCount(0);

    // Deleting a referenced global is blocked with the usage scope and keeps the row.
    const referencedPoint = await globalsCellPoint(page, 0, 0);
    await page.mouse.click(referencedPoint.x, referencedPoint.y, { button: 'right' });
    await page.getByLabel('Context menu').getByText('Delete CAL_DAYS', { exact: true }).click();
    const blockedDialog = page.getByRole('dialog').last();
    await expect(blockedDialog).toContainText('Cannot delete CAL_DAYS');
    await expect(blockedDialog).toContainText(/Referenced by/);
    await expect(blockedDialog).toContainText(/Line formulas:/);
    await expect(blockedDialog).toContainText(/Project global formulas:/);
    await expect(blockedDialog).toContainText(/Examples:/);
    await blockedDialog.getByRole('button', { name: 'OK', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    expect(await readBudgetState(page)).toEqual(renamed);
    await expect(root.locator('#glide-cell-0-0')).toContainText('CAL_DAYS');

    // Unreferenced delete confirms, removes the row, and both the delete and the
    // rename cascade undo as their own single history steps.
    const unusedPoint = await globalsCellPoint(page, 0, 2);
    await page.mouse.click(unusedPoint.x, unusedPoint.y, { button: 'right' });
    await page.getByLabel('Context menu').getByText('Delete UNUSED', { exact: true }).click();
    const confirmDialog = page.getByRole('dialog').last();
    await expect(confirmDialog).toContainText('Delete UNUSED?');
    await expect(confirmDialog).toContainText('Undo is available.');
    await confirmDialog.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect.poll(async () => (await readBudgetState(page)).globals.map(g => g.symbol))
      .toEqual(['CAL_DAYS', 'RENTAL']);
    expect((await readBudgetState(page)).pastCount).toBe(beforeRename.pastCount + 2);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readBudgetState(page)).globals.map(g => g.symbol))
      .toEqual(['CAL_DAYS', 'RENTAL', 'UNUSED']);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readBudgetState(page)).globals.map(g => g.symbol))
      .toEqual(['DAYS', 'RENTAL', 'UNUSED']);
    expect(await readBudgetState(page)).toEqual(beforeRename);
  });

  test('Schedule values hide WRAP placeholders, flag missing dates, and update project formulas when calendar dates are set', async ({ page }) => {
    await openFeature(page);
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({
        type: 'SET_BUDGET_LIBRARY',
        payload: { key: 'globals', value: [{ id: 'g-prep', symbol: 'PREP_PLUS', description: 'Prep plus one', value: 0 }] },
      });
    });
    await openGlobalsLibrary(page);
    const root = page.locator('[data-presence-grid="budget:library:globals"]');
    await expect(root).toBeVisible();

    const cards = page.locator('[data-system-global]');
    await expect(cards).toHaveCount(5);
    expect(await cards.evaluateAll(els => els.map(el => el.getAttribute('data-system-global'))))
      .toEqual(['SHOOT_DAYS', 'PREP_DAYS', 'PREP_WEEKS', 'POST_WEEKS', 'TOTAL_WEEKS']);
    await expect(page.locator('[data-system-global="WRAP_DAYS"], [data-system-global="WRAP_WEEKS"]')).toHaveCount(0);
    await expect(page.locator('[data-budget-globals]')).not.toContainText('WRAP_DAYS');
    await expect(page.locator('[data-budget-globals]')).not.toContainText('WRAP_WEEKS');

    // Missing prep/post dates are hinted in the read-only cards (never a fabricated date).
    for (const key of ['PREP_DAYS', 'PREP_WEEKS', 'POST_WEEKS']) {
      const card = page.locator(`[data-system-global="${key}"]`);
      await expect(card).toHaveAttribute('data-system-global-missing', 'true');
      await expect(card.locator('[data-system-global-value]')).toHaveText('Dates not set');
    }
    await expect(page.locator('[data-system-global="SHOOT_DAYS"] [data-system-global-value]')).toHaveText('0');

    // The formula book still lists advertised system globals as numeric 0 with
    // missing-date metadata (never #REF!/blank).
    await page.getByRole('button', { name: 'Formula book' }).click();
    const book = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Formula book' }) });
    await expect(book).toBeVisible();
    await expect(book.locator('[data-formula-browser-row="system:PREP_DAYS"]')).toBeVisible();
    await expect(book).toContainText('Dates not set');
    await book.locator('[data-formula-browser-row="system:PREP_DAYS"]').click();
    await expect(book.locator('[data-formula-browser-details]')).toContainText('value is 0');
    await page.keyboard.press('Escape');
    await expect(book).toHaveCount(0);

    // Inline Value formula PREP_DAYS + 1 previews/commits as 1 while dates are unset.
    const valueEditor = await openGlobalsCell(page, 2, 0);
    await expect(valueEditor).toHaveValue('0');
    await expect(valueEditor).toBeFocused();
    await page.keyboard.press('=');
    const formulaInput = page.locator('[data-formula-field] input[data-formula-inline]');
    await expect(formulaInput).toBeFocused();
    await formulaInput.pressSequentially('PREP_DAYS + 1');
    await expect(page.locator('[data-formula-popover] [data-formula-result]')).toHaveText('1');
    await expect(page.locator('[data-formula-popover] [data-formula-detail]')).toContainText('Calendar dates are not set');
    await formulaInput.press('Enter');
    await expect.poll(async () => (await readBudgetState(page)).globals[0]?.formula).toBe('PREP_DAYS + 1');
    await expect(root.locator('#glide-cell-2-0')).toContainText('1');

    // Set prep/production/post dates and 30 production days (2026-01-19 …
    // 2026-02-17): measured schedule values update live everywhere.
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const cal = p.calendarVersions.find((c: any) => c.id === p.activeCalendarVersionId) ?? p.calendarVersions[0];
      b.dispatch({
        type: 'UPDATE_CALENDAR_VERSION',
        payload: { id: cal.id, prepStart: '2026-01-05', productionStart: '2026-01-19', postEnd: '2026-03-01' },
      });
      const next = b.getProject();
      const v = next.versions.find((x: any) => x.id === next.activeVersionId);
      const maxOrder = Math.max(0, ...v.rows.map((r: any) => Number(r.order) || 0));
      const days = Array.from({ length: 30 }, (_, i) => ({
        id: b.newId(), type: 'DAYBREAK', containerId: 1, order: maxOrder + i + 1, daybreakCallTime: '08:00',
      }));
      b.dispatch({ type: 'UPDATE_VERSION', payload: { id: v.id, rows: [...v.rows, ...days] } });
    });
    const expectSystemValue = async (key: string, value: string) => {
      await expect(page.locator(`[data-system-global="${key}"] [data-system-global-value]`)).toHaveText(value);
    };
    await expectSystemValue('SHOOT_DAYS', '30');
    await expectSystemValue('PREP_DAYS', '14');
    await expectSystemValue('PREP_WEEKS', '2.8');
    await expectSystemValue('POST_WEEKS', '2.4');
    await expectSystemValue('TOTAL_WEEKS', '7.9');
    await expect(page.locator('[data-system-global]').getByText('Dates not set')).toHaveCount(0);
    await expect(root.locator('#glide-cell-2-0')).toContainText('15');

    // With dates set, the existing formula's inline preview shows the measured result.
    const formulaEditor = await openGlobalsCell(page, 2, 0);
    await expect(formulaEditor).toHaveValue('PREP_DAYS + 1');
    await expect(page.locator('[data-formula-popover] [data-formula-result]')).toHaveText('15');
    await expect(page.locator('[data-formula-popover] [data-formula-detail]')).toContainText('PREP_DAYS = 14');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-formula-field] input[data-formula-inline]')).toHaveCount(0);
  });

  test('globals hover info shows description/formula/result/usage, and the line Formula book offers LINK_QTY only on linked lines', async ({ page }) => {
    await openFeature(page);
    await seedDays(page, 1);
    const setup = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({
        type: 'SET_BUDGET_LIBRARY',
        payload: {
          key: 'globals',
          value: [{ id: 'g-rental-days', symbol: 'RENTAL_DAYS', description: 'Rental days', formula: 'SHOOT_DAYS * 2' }],
        },
      });
      const account = b.getProject().budget.accounts[0];
      const line = b.makeBudgetLine({
        accountId: account.id, description: 'Camera package', qty: 1, rateCents: 10000, unit: 'unit-day',
        source: { kind: 'shootDays' }, qtyFormula: 'RENTAL_DAYS',
      });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      return { lineId: line.id };
    });

    await openGlobalsLibrary(page);
    const root = page.locator('[data-presence-grid="budget:library:globals"]');
    await expect(root).toBeVisible();

    const symbolPoint = await globalsCellPoint(page, 0, 0);
    await page.mouse.move(symbolPoint.x - 12, symbolPoint.y - 8);
    await page.mouse.move(symbolPoint.x, symbolPoint.y);
    const hoverInfo = page.locator('[data-global-hover-info]');
    await expect(hoverInfo).toBeVisible({ timeout: 3000 });
    await expect(hoverInfo).toContainText('RENTAL_DAYS');
    await expect(hoverInfo).toContainText('Rental days');
    await expect(hoverInfo).toContainText('=SHOOT_DAYS * 2 → 2');
    await expect(hoverInfo).toContainText('Line formulas: 1 formula in v01 (active)');
    await expect(hoverInfo).toContainText('Examples: Camera package (Qty formula)');

    const descPoint = await globalsCellPoint(page, 1, 0);
    await page.mouse.move(descPoint.x, descPoint.y);
    await expect(hoverInfo).toBeVisible();
    await expect(hoverInfo).toContainText('Rental days');

    // Linked line: Formula book includes the LINK_QTY reference entry.
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-budget-library]')).toBeHidden();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
    const openLineFormulas = async () => {
      const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
      expect(box).toBeTruthy();
      const widths = await renderedWidths(page, '[data-budget-grid]');
      await page.mouse.click(box!.x + widths[0] + widths[1] - 12, box!.y + glideRowCenter(2));
      await expect(page.getByRole('heading', { name: 'Line — Camera package' })).toBeVisible({ timeout: 5000 });
      const dialog = page.getByRole('dialog').last();
      // Existing formula fields show directly on General (no Formulas tab).
      await expect(dialog.locator('[data-line-tab="formulas"]')).toHaveCount(0);
      await expect(dialog.getByRole('button', { name: 'Add Qty formula' })).toHaveCount(0);
      return dialog;
    };
    let modal = await openLineFormulas();
    await modal.getByRole('button', { name: /Formula book for Qty formula/ }).click();
    let lineBook = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Formula book' }) });
    await expect(lineBook).toBeVisible();
    await expect(lineBook.locator('[data-formula-browser-row="context:LINK_QTY"]')).toBeVisible();
    await expect(lineBook).toContainText('SHOOT_DAYS');
    await expect(lineBook).toContainText('RENTAL_DAYS');
    await page.keyboard.press('Escape');
    await expect(lineBook).toHaveCount(0);
    await modal.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Unlinked line: no "This line" section, no LINK_QTY.
    await page.evaluate((id) => {
      (window as any).__lemonSchedule.dispatch({ type: 'UPDATE_BUDGET_LINE', payload: { id, updates: { source: undefined } } });
    }, setup.lineId);
    await expect.poll(async () => page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
      return v.lines.find((l: any) => l.id === id)?.source ?? null;
    }, setup.lineId)).toBeNull();
    modal = await openLineFormulas();
    await modal.getByRole('button', { name: /Formula book for Qty formula/ }).click();
    lineBook = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Formula book' }) });
    await expect(lineBook).toBeVisible();
    await expect(lineBook.locator('[data-formula-browser-row="context:LINK_QTY"]')).toHaveCount(0);
    await expect(lineBook.getByText(/LINK_QTY/)).toHaveCount(0);
    await expect(lineBook).toContainText('SHOOT_DAYS');
    await expect(lineBook).toContainText('RENTAL_DAYS');
    await page.keyboard.press('Escape');
    await expect(lineBook).toHaveCount(0);
    await modal.getByRole('button', { name: 'Done', exact: true }).click();
  });

  test('invalid global edit shows one floating alert; switching Library sections clears it and returning does not resurrect it', async ({ page }) => {
    await openFeature(page);
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({
        type: 'SET_BUDGET_LIBRARY',
        payload: { key: 'globals', value: [{ id: 'g-fb', symbol: 'FB_GLOBAL', description: 'Feedback target', value: 1 }] },
      });
    });
    await openGlobalsLibrary(page);
    const editor = await openGlobalsCell(page, 0, 0);
    await expect(editor).toHaveValue('FB_GLOBAL');
    await editor.fill('SHOOT_DAYS');
    await editor.press('Enter');
    const alert = page.locator('[data-budget-feedback="error"]');
    await expect(page.getByRole('alert')).toHaveCount(1);
    await expect(alert).toContainText(/reserved/i);
    expect((await readBudgetState(page)).globals[0].symbol).toBe('FB_GLOBAL');

    await page.locator('[data-library-section="units"]').click();
    await expect(page.locator('[data-budget-globals]')).toHaveCount(0);
    await expect(page.locator('[data-budget-feedback]')).toHaveCount(0);
    await page.locator('[data-library-section="globals"]').click();
    await expect(page.locator('[data-budget-globals]')).toBeVisible();
    await expect(page.locator('[data-budget-feedback]')).toHaveCount(0);
    expect((await readBudgetState(page)).globals[0].symbol).toBe('FB_GLOBAL');
  });
});

test.describe('Budget Library inline creation (RM-334 UI)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('fringes add immediately and currencies require a valid code', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
    await page.locator(librarySubTab).click();


    await page.locator('[data-library-section="fringes"]').click();
    await expect(page.locator('[data-budget-library-table="fringes"]')).toBeVisible();
    const fringeCount = () => page.evaluate(() => (window as any).__lemonSchedule.getProject().budget.fringes?.length ?? 0);
    const beforeFringes = await fringeCount();
    await page.locator('[data-budget-library-add]').click();
    await expect.poll(fringeCount).toBe(beforeFringes + 1);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-budget-library]')).toBeHidden();
    expect(await fringeCount()).toBe(beforeFringes + 1);
    await page.locator(librarySubTab).click();
    const fringeGrid = page.locator('[data-budget-library-table="fringes"] [data-column-widths]');
    const widthGap = () => fringeGrid.evaluate(el =>
      el.clientWidth - el.querySelector<HTMLCanvasElement>('canvas')!.clientWidth);
    await expect.poll(widthGap).toBe(0);
    const bounds = (await fringeGrid.locator('.dvn-scroller').boundingBox())!;
    const [nameWidth] = await renderedWidths(page, '[data-budget-library-table="fringes"]');
    await page.mouse.click(bounds.x + nameWidth - 12, bounds.y + glideRowCenter(0));
    const fringeDialog = page.locator('[role="dialog"]').nth(1);
    await expect(fringeDialog).toBeVisible();
    await fringeDialog.locator('[data-modal-close]').click();
    await expect(fringeDialog).toBeHidden();
    await expect.poll(widthGap).toBe(0);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(fringeCount).toBe(beforeFringes);

    await page.locator('[data-library-section="currencies"]').click();
    await expect(page.locator('[data-budget-library-table="currencies"]')).toBeVisible();
    const currencyCount = () => page.evaluate(() => (window as any).__lemonSchedule.getProject().budget.currencies.length);
    const beforeCurrencies = await currencyCount();
    await page.locator('[data-budget-library-add]').click();
    await page.getByLabel('Currency code').press('Escape');
    expect(await currencyCount()).toBe(beforeCurrencies);
    await page.locator('[data-budget-library-add]').click();
    await page.getByLabel('Currency code').fill('xpf');
    await page.getByLabel('Currency code').press('Enter');
    await expect.poll(currencyCount).toBe(beforeCurrencies + 1);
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
      const line = b.makeBudgetLine({ accountId: account.id, description: 'Formula cell', qty: 1, rateCents: 50000, unit: 'unit-each', ...extra });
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
      y: box!.y + glideRowCenter(rowIndex),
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

  const inlineInput = (page: Page) => page.locator('[data-formula-field] input[data-formula-inline]');
  // The field's popover portals to <body> (same shared panel as the modal hosts).
  const preview = (page: Page) => page.locator('[data-formula-popover] [data-formula-preview]');
  const suggestions = (page: Page) => page.getByRole('listbox', { name: 'Formula suggestions' });
  /** Cancel must hide the preview immediately — an unmount morph clone keeps
   *  the `data-formula-popover` attribute, so this catches a lingering clone. */
  async function expectFormulaPreviewGoneNow(page: Page) {
    const count = await page.evaluate(() => new Promise<number>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        resolve(document.querySelectorAll('[data-formula-popover]').length);
      }));
    }));
    expect(count).toBe(0);
  }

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

  /** One production day (SHOOT_DAYS = 1) + N lines in the first account. */
  async function seedLines(page: Page, specs: Record<string, unknown>[]) {
    return page.evaluate((defs) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      b.dispatch({ type: 'UPDATE_VERSION', payload: { id: v.id, rows: [...v.rows, { id: b.newId(), type: 'DAYBREAK', containerId: 1, order: 99999, daybreakCallTime: '08:00' }] } });
      const account = p.budget.accounts[0];
      return (defs as Record<string, unknown>[]).map((def, i) => {
        const line = b.makeBudgetLine({
          accountId: account.id, description: `Line ${i + 1}`, qty: 1, rateCents: 10000, unit: 'unit-each', sort: i, ...def,
        });
        b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
        return line.id as string;
      });
    }, specs);
  }

  async function readSheetLines(page: Page, ids: string[]) {
    return page.evaluate((lineIds) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
      const summary = b.budgetSummary();
      return lineIds.map((id) => {
        const stored = v.lines.find((l: any) => l.id === id);
        const item = summary.lineItems.find((l: any) => l.id === id);
        return {
          id,
          description: stored?.description ?? null,
          qty: item?.qty ?? null,
          storedQty: stored?.qty ?? null,
          qtyOverride: stored?.qtyOverride ?? null,
          qtyFormula: stored?.qtyFormula ?? null,
          rateCents: item?.rateCents ?? null,
          storedRateCents: stored?.rateCents ?? null,
          rateFormula: stored?.rateFormula ?? null,
          rateOverride: stored?.rateOverride ?? null,
          multiplier: item?.multiplier ?? null,
          multiplierFormula: stored?.multiplierFormula ?? null,
          unit: stored?.unit ?? null,
          currency: stored?.currency ?? null,
          source: stored?.source ? { ...stored.source } : null,
          pastCount: b.pastCount(),
        };
      });
    }, ids);
  }

  async function dragCellRange(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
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
    await expect(preview(page).locator('[data-formula-result]')).toHaveText('2');
    await expect(preview(page).locator('[data-formula-detail]')).toContainText('SHOOT_DAYS = 1');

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

    // Existing formula: Enter opens the stored expression and selects it all;
    // Escape cancels with no write and hides the preview immediately (no
    // lingering exit-morph clone).
    await paceClick(page);
    await selectCell(page, 2);
    await page.keyboard.press('Enter');
    const existing = inlineInput(page);
    await expect(existing).toBeFocused();
    await expect(existing).toHaveValue('SHOOT_DAYS * 2');
    await expect.poll(async () => existing.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]))
      .toEqual([0, 'SHOOT_DAYS * 2'.length]);
    await expect(preview(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);
    await expectFormulaPreviewGoneNow(page);
    expect(await readLine(page, lineId)).toMatchObject({ qtyFormula: 'SHOOT_DAYS * 2', storedQty: 1, pastCount: initial.pastCount + 1 });

    // Enter then `=` replaces the selected expression with a fresh empty
    // draft; blank Enter cancels and keeps the stored formula unchanged.
    await paceClick(page);
    await selectCell(page, 2);
    await page.keyboard.press('Enter');
    await expect(inlineInput(page)).toHaveValue('SHOOT_DAYS * 2');
    await inlineInput(page).press('=');
    await expect(inlineInput(page)).toHaveValue('');
    await inlineInput(page).press('Enter');
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({ qtyFormula: 'SHOOT_DAYS * 2', qty: 2, storedQty: 1 });

    // Direct `=` on an existing formula cell also opens a fresh empty draft
    // (not the old expression, and never stores a literal `=`).
    await paceClick(page);
    await selectCell(page, 2);
    await page.keyboard.press('=');
    await expect(inlineInput(page)).toHaveValue('');
    await expect(suggestions(page)).toBeVisible();
    await inlineInput(page).press('Escape');
    await expect(suggestions(page)).toHaveCount(0);
    await expect(inlineInput(page)).toBeFocused();
    await inlineInput(page).press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({ qtyFormula: 'SHOOT_DAYS * 2', qty: 2, storedQty: 1 });

    // Revise the expression in place; the backing numeric value is untouched.
    await paceClick(page);
    await selectCell(page, 2);
    await page.keyboard.press('Enter');
    const editor = inlineInput(page);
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

  test('rate previews in major units, errors mark cells, formula-owned/pinned/following and locks are preserved', async ({ page }) => {
    await openFeatureSheet(page);
    const lineId = await seedLine(page);
    const base = await readLine(page, lineId);
    const symbol = await page.evaluate(() => (window as any).__lemonSchedule.getProject().budget.settings.currencySymbol || '$');

    // Rate previews in normal major currency units through formatMoney — no
    // cents scaling or cents wording. Escape cancels cleanly.
    let input = await startFormula(page, 4);
    await input.fill('500');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText(`${symbol}500.00`);
    await input.fill('SHOOT_DAYS * 100');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText(`${symbol}100.00`);
    await expect(preview(page).locator('[data-formula-detail]')).toContainText('SHOOT_DAYS = 1');
    await expect(preview(page).locator('[data-formula-detail]')).not.toContainText(/cent/i);
    await input.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);
    await expectFormulaPreviewGoneNow(page);
    expect(await readLine(page, lineId)).toEqual(base);

    // Valid zero is not an error; a pure literal formula collapses to a plain
    // number (no stored formula), writing the numeric result to the line.
    input = await startFormula(page, 4);
    await input.fill('0');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText(`${symbol}0.00`);
    await expect(preview(page)).toHaveAttribute('data-formula-error', 'false');
    await input.press('Enter');
    await expect.poll(async () => (await readLine(page, lineId)).rateCents).toBe(0);
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({ rateFormula: null, rateCents: 0, storedRateCents: 0 });
    await expect(page.locator('#glide-cell-4-2')).toContainText('0.00');
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readLine(page, lineId)).rateCents).toBe(50000);
    expect(await readLine(page, lineId)).toMatchObject({ rateFormula: null, rateCents: 50000, storedRateCents: 50000 });

    // Invalid formula: the live preview reports the error; Enter/Tab keep the
    // editor open and focused with no write; Escape cancels cleanly.
    const beforeInvalid = await readLine(page, lineId);
    input = await startFormula(page, 2);
    await input.fill('NOPE');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText('#REF!');
    await input.press('Enter');
    await expect(inlineInput(page)).toBeFocused();
    await expect(inlineInput(page)).toHaveValue('NOPE');
    await expect(preview(page)).toBeVisible();
    await input.press('Tab');
    await expect(inlineInput(page)).toBeFocused();
    await expect(inlineInput(page)).toHaveValue('NOPE');
    expect(await readLine(page, lineId)).toEqual(beforeInvalid);
    await expect(page.locator('#glide-cell-2-2')).not.toContainText('#REF!');
    await input.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);
    await expectFormulaPreviewGoneNow(page);
    expect(await readLine(page, lineId)).toEqual(beforeInvalid);

    // Click-away with an invalid draft is rejected by the host too: the old
    // value/formula stays, the floating feedback card appears, and the grid
    // does not shift vertically.
    await paceClick(page);
    await selectCell(page, 2);
    const gridBoxBefore = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(gridBoxBefore).toBeTruthy();
    await page.keyboard.press('=');
    await expect(inlineInput(page)).toHaveValue('');
    await inlineInput(page).fill('NOPE * 2');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText('#REF!');
    const away = await cellPoint(page, 1);
    await page.mouse.click(away.x, away.y);
    await expect(inlineInput(page)).toHaveCount(0);
    const invalidFeedback = page.getByRole('alert');
    await expect(invalidFeedback).toBeVisible();
    await expect(invalidFeedback).toContainText(/Qty formula/);
    expect(await readLine(page, lineId)).toEqual(beforeInvalid);
    const gridBoxAfter = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(gridBoxAfter).toBeTruthy();
    expect(Math.abs(gridBoxAfter!.y - gridBoxBefore!.y)).toBeLessThan(0.5);
    await page.keyboard.press('Escape');
    await expect(invalidFeedback).toHaveCount(0);

    // X formula: preview, commit, clear; the stored multiplier stays 1.
    input = await startFormula(page, 5);
    await input.fill('SHOOT_DAYS + 0.1');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText('1.1');
    await input.press('Enter');
    await expect.poll(async () => (await readLine(page, lineId)).multiplierFormula).toBe('SHOOT_DAYS + 0.1');
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({ multiplier: 1.1, storedMultiplier: 1 });
    await paceClick(page);
    await selectCell(page, 5);
    await page.keyboard.press('Enter');
    await expect(inlineInput(page)).toHaveValue('SHOOT_DAYS + 0.1');
    await inlineInput(page).fill('');
    await inlineInput(page).press('Enter');
    await expect.poll(async () => (await readLine(page, lineId)).multiplierFormula).toBeNull();
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({ multiplier: 1, storedMultiplier: 1 });

    // Click-away commits the live draft once (blur semantics); a pure literal
    // collapses to a plain multiplier without storing a formula.
    await paceClick(page);
    const beforeClickAway = await readLine(page, lineId);
    input = await startFormula(page, 5);
    await input.fill('3');
    const clickAwayPoint = await cellPoint(page, 2);
    await page.mouse.click(clickAwayPoint.x, clickAwayPoint.y);
    await expect.poll(async () => (await readLine(page, lineId)).multiplier).toBe(3);
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({
      multiplier: 3, multiplierFormula: null, storedMultiplier: 3, pastCount: beforeClickAway.pastCount + 1,
    });
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readLine(page, lineId)).multiplier).toBe(1);
    expect(await readLine(page, lineId)).toMatchObject({ multiplier: 1, multiplierFormula: null });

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
    await input.fill('shoot_days * 4');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText('4');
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
    // Direct typing a digit on a formula-owned cell opens a numeric
    // replacement draft (NOT the expression editor); Escape cancels cleanly.
    const beforeDigit = await readLine(page, lineId);
    await paceClick(page);
    await selectCell(page, 2);
    await page.keyboard.press('9');
    const numericEditor = page.locator('#portal textarea:visible');
    await expect(numericEditor).toHaveValue('9');
    await expect(numericEditor).toBeFocused();
    await expect(inlineInput(page)).toHaveCount(0);
    await page.keyboard.type('2');
    await expect(numericEditor).toHaveValue('92');
    await numericEditor.press('Escape');
    await expect(page.locator('#portal textarea:visible')).toHaveCount(0);
    expect(await readLine(page, lineId)).toEqual(beforeDigit);
    // A valid numeric replacement commits atomically: the formula clears, the
    // linked quantity pins to the number, and one undo restores both.
    await paceClick(page);
    await selectCell(page, 2);
    await page.keyboard.press('9');
    await expect(numericEditor).toHaveValue('9');
    await expect(numericEditor).toBeFocused();
    await numericEditor.press('Enter');
    await expect.poll(async () => (await readLine(page, lineId)).qtyFormula).toBeNull();
    expect(await readLine(page, lineId)).toMatchObject({
      qtyFormula: null, qty: 9, qtyOverride: 9, storedQty: 1, source: { kind: 'shootDays' },
      pastCount: beforeDigit.pastCount + 1,
    });
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readLine(page, lineId)).qtyFormula).toBe('SHOOT_DAYS + 1');
    expect(await readLine(page, lineId)).toMatchObject({ qty: 2, qtyOverride: 5, storedQty: 1 });
    await paceClick(page);
    await selectCell(page, 2);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await readLine(page, lineId)).qtyFormula).toBeNull();
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({ qty: 5, qtyOverride: 5, storedQty: 1, source: { kind: 'shootDays' } });
    await page.keyboard.press('Backspace');
    await expect.poll(() => readLine(page, lineId)).toMatchObject({ qty: 1, qtyOverride: null, source: { kind: 'shootDays' } });
    // Live-linked Delete unlinks, keeping the current qty as a manual value
    // and removing the link glyph/action.
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await readLine(page, lineId)).source).toBeNull();
    expect(await readLine(page, lineId)).toMatchObject({ qty: 1, qtyOverride: null, source: null, qtyFormula: null });
    const qtyCell = page.locator(`#${glideCellId(2, 2)}`);
    await expect(qtyCell).toHaveText('1');
    await expect(qtyCell).not.toHaveAttribute('aria-description', /Following schedule/);
    // Undo restores the live link at the same quantity.
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readLine(page, lineId)).source).toEqual({ kind: 'shootDays' });
    expect(await readLine(page, lineId)).toMatchObject({ qty: 1, qtyOverride: null, source: { kind: 'shootDays' } });
    await expect(qtyCell).toHaveAttribute('aria-description', /Following schedule/);
    // Unlink again, then Delete clears the manual quantity to 0.
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await readLine(page, lineId)).source).toBeNull();
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await readLine(page, lineId)).qty).toBe(0);
    expect(await readLine(page, lineId)).toMatchObject({ qty: 0, qtyOverride: null, source: null });
    await expect(qtyCell).toHaveText('0');
    await expect(qtyCell).not.toHaveAttribute('aria-description', /Following schedule/);
    // Undo the clear → manual 1; undo the unlink → live link 1; undo the unpin → pinned 5.
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readLine(page, lineId)).qty).toBe(1);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readLine(page, lineId)).source).toEqual({ kind: 'shootDays' });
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

  test('sheet @ line picker: bare = groups suggestions, picks a friendly @Label.Qty, previews/commits canonical storage, and blocks edited tokens', async ({ page }) => {
    await openFeatureSheet(page);
    const symbol = await page.evaluate(() => (window as any).__lemonSchedule.getProject().budget.settings.currencySymbol || '$');
    const [dpId, cameraId] = await seedLines(page, [
      { description: 'Director of Photography', qty: 20, rateCents: 20000, unit: 'unit-day' },
      { description: 'Camera', qty: 1, unit: 'unit-day', source: { kind: 'shootDays' } },
    ]);
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'globals', value: [{ id: 'g-rental', symbol: 'RENTAL_DAYS', description: 'Rental days', value: 7 }] } });
    });
    const panel = suggestions(page);

    // Bare `=` opens the grouped picker immediately (browse-all, no query).
    await selectCell(page, 2, 3);
    await page.keyboard.press('=');
    const input = inlineInput(page);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('');
    await expect(panel).toBeVisible();
    for (const group of ['system', 'project', 'context', 'line', 'function']) {
      await expect(panel.locator(`[data-search-group="${group}"]`)).toBeVisible();
    }
    const referenceLine = panel.getByRole('option', { name: /Reference a line/ });
    await expect(referenceLine).toBeVisible();

    // "Another line's Qty…" seeds `@` and keeps the picker on the line list.
    await referenceLine.click();
    await expect(input).toHaveValue('@');
    await expect(panel).toBeVisible();
    await input.fill('@Director');
    const dpOption = panel.getByRole('option').filter({ hasText: 'Director of Photography' }).first();
    await expect(dpOption).toBeVisible();
    await dpOption.click();
    await expect(input).toHaveValue('@Director of Photography.');
    const qtyProperty = panel.getByRole('option', { name: /^Qty/ });
    await expect(qtyProperty).toBeVisible();
    await qtyProperty.click();
    await expect(input).toHaveValue('@Director of Photography.Qty');
    // Picking a token inserts without committing.
    expect((await readLine(page, cameraId)).qtyFormula).toBeNull();

    // Append arithmetic; preview shows the evaluated result + referenced line qty.
    await input.pressSequentially(' + 2');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText('22');
    await expect(preview(page).locator('[data-formula-detail]')).toContainText('Director of Photography: 20');
    await input.press('Enter');
    await expect.poll(async () => (await readLine(page, cameraId)).qtyFormula).toBe(`@${dpId}.Qty + 2`);
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, cameraId)).toMatchObject({ qty: 22, storedQty: 1 });

    // Re-opening the stored expression shows the friendly label; an edited /
    // unknown token is an error that blocks Enter and leaves the prior value.
    await paceClick(page);
    await selectCell(page, 2, 3);
    await page.keyboard.press('Enter');
    const existing = inlineInput(page);
    await expect(existing).toHaveValue('@Director of Photography.Qty + 2');
    await existing.fill('@Nope.Qty');
    await expect(preview(page)).toHaveAttribute('data-formula-error', 'true');
    await existing.press('Enter');
    await expect(existing).toBeFocused();
    await expect(existing).toHaveValue('@Nope.Qty');
    expect(await readLine(page, cameraId)).toMatchObject({ qtyFormula: `@${dpId}.Qty + 2`, qty: 22 });
    await existing.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, cameraId)).toMatchObject({ qtyFormula: `@${dpId}.Qty + 2`, qty: 22 });

    // Trailing inline Formula Book button opens the shared modal without
    // committing/blurring the cell; Escape closes book first, then suggestions,
    // then cancels the draft. F1 opens the same book.
    await paceClick(page);
    await selectCell(page, 2, 3);
    await page.keyboard.press('=');
    const bookDraft = inlineInput(page);
    await expect(bookDraft).toHaveValue('');
    await expect(panel).toBeVisible();
    const inlineBook = page.locator('[data-formula-field] button[data-formula-book]');
    await expect(inlineBook).toBeVisible();
    await inlineBook.click();
    const book = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Formula book' }) });
    await expect(book).toBeVisible();
    await expect(inlineInput(page)).toHaveCount(1);
    expect(await readLine(page, cameraId)).toMatchObject({ qtyFormula: `@${dpId}.Qty + 2`, qty: 22 });
    await page.keyboard.press('Escape');
    await expect(book).toHaveCount(0);
    await expect(inlineInput(page)).toBeFocused();
    await expect(panel).toBeVisible();
    await page.keyboard.press('F1');
    await expect(book).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(book).toHaveCount(0);
    await expect(inlineInput(page)).toBeFocused();
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(inlineInput(page)).toBeFocused();
    await expect(inlineInput(page)).toHaveValue('');
    expect(await readLine(page, cameraId)).toMatchObject({ qtyFormula: `@${dpId}.Qty + 2`, qty: 22 });
    await page.keyboard.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);

    // Rate formula input also offers line references and their `.Rate` property.
    await paceClick(page);
    await selectCell(page, 4, 3);
    await page.keyboard.press('=');
    const rateInput = inlineInput(page);
    await expect(rateInput).toBeFocused();
    await expect(panel).toBeVisible();
    const rateReferenceLine = panel.getByRole('option', { name: /Reference a line/ });
    await expect(rateReferenceLine).toBeVisible();
    await rateReferenceLine.click();
    await expect(rateInput).toHaveValue('@');
    await rateInput.fill('@Director');
    const rateLineOption = panel.getByRole('option').filter({ hasText: 'Director of Photography' }).first();
    await expect(rateLineOption).toBeVisible();
    // Enter on the highlighted line accepts it and keeps the cell editor
    // open on the trailing dot + property picker (never commits the cell).
    await rateInput.press('Enter');
    await expect(rateInput).toHaveValue('@Director of Photography.');
    await expect(inlineInput(page)).toHaveCount(1);
    const rateProperty = panel.getByRole('option', { name: /^Rate/ });
    await expect(rateProperty).toBeVisible();
    await rateInput.press('Enter');
    await expect(rateInput).toHaveValue('@Director of Photography.Rate');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText(`${symbol}200.00`);
    await rateInput.press('Enter');
    await expect.poll(async () => (await readLine(page, cameraId)).rateFormula).toBe(`@${dpId}.Rate`);
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, cameraId)).toMatchObject({ rateCents: 20000, storedRateCents: 10000, qty: 22 });
  });

  test('compound formula references: arrows cross/select, Enter edits one part, Backspace peels only its property (RM-433)', async ({ page }) => {
    await openFeatureSheet(page);
    const [dpId] = await seedLines(page, [
      { description: 'Director of Photography', qty: 20, rateCents: 20000, unit: 'unit-day' },
    ]);
    const [camId] = await seedLines(page, [
      { description: 'Camera', qty: 1, rateCents: 5000, unit: 'unit-each', qtyFormula: `@${dpId}.Qty` },
    ]);
    await selectCell(page, 2, 3);
    await page.keyboard.press('Enter');
    const input = inlineInput(page);
    const display = '@Director of Photography.Qty';
    await expect(input).toHaveValue(display);
    const selection = () => input.evaluate(el => { const field = el as HTMLInputElement; return [field.selectionStart, field.selectionEnd]; });
    const len = display.length;

    // One arrow step crosses the whole reference from either outer edge.
    await input.evaluate((el) => { const field = el as HTMLInputElement; field.focus(); field.setSelectionRange(field.value.length, field.value.length); });
    expect(await selection()).toEqual([len, len]);
    await input.press('ArrowLeft');
    expect(await selection()).toEqual([0, 0]);
    await input.press('ArrowRight');
    expect(await selection()).toEqual([len, len]);

    // Shift+Left selects exactly one reference; Enter opens the same property
    // picker at the dot and Escape restores the original path/caret.
    await input.press('Shift+ArrowLeft');
    expect(await selection()).toEqual([0, len]);
    await input.press('Enter');
    const panel = page.getByRole('listbox').last();
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('option', { name: /^Qty/ })).toBeVisible();
    await input.press('Escape');
    await expect(panel).toHaveCount(0);
    expect(await selection()).toEqual([0, len]);

    // Change Qty to Rate with no mouse; canonical storage keeps the line id.
    await input.press('Enter');
    await expect(panel).toBeVisible();
    await panel.getByRole('option', { name: /^Rate/ }).click();
    await expect(input).toHaveValue('@Director of Photography.Rate');
    await expect(input).toBeFocused();
    await input.press('Enter');
    await expect.poll(async () => (await readLine(page, camId)).qtyFormula).toBe(`@${dpId}.Rate`);
    await expect(inlineInput(page)).toHaveCount(0);

    // Backspace at the reference end peels only `.Rate`, leaving an incomplete
    // `@Label.` draft that opens the property list; Escape discards it and the
    // stored canonical reference never becomes a bare line id.
    await paceClick(page);
    await selectCell(page, 2, 3);
    await page.keyboard.press('Enter');
    const reopened = inlineInput(page);
    await expect(reopened).toHaveValue('@Director of Photography.Rate');
    await reopened.evaluate((el) => { const field = el as HTMLInputElement; field.focus(); field.setSelectionRange(field.value.length, field.value.length); });
    await reopened.press('Backspace');
    await expect(reopened).toHaveValue('@Director of Photography.');
    await expect(page.getByRole('listbox').last()).toBeVisible();
    expect((await readLine(page, camId)).qtyFormula).toBe(`@${dpId}.Rate`);
    await reopened.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await reopened.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);
    expect((await readLine(page, camId)).qtyFormula).toBe(`@${dpId}.Rate`);
  });

  test('auto-tokenises unambiguous typed references on delimiter and valid commit (RM-433)', async ({ page }) => {
    await openFeatureSheet(page);
    const [dpId, camId] = await seedLines(page, [
      { description: 'Director of Photography', qty: 20, rateCents: 20000, unit: 'unit-day' },
      { description: 'Camera', qty: 1, rateCents: 5000, unit: 'unit-each' },
    ]);
    await selectCell(page, 2, 3);
    await page.keyboard.press('=');
    const input = inlineInput(page);
    await expect(input).toBeFocused();
    // Valid commit of a trailing complete typed token (no delimiter yet):
    // preview resolves it, and Enter stores the canonical line id.
    await input.fill('@director of photography.qty + 2');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText('22');
    await input.press('Enter');
    await expect.poll(async () => (await readLine(page, camId)).qtyFormula).toBe(`@${dpId}.Qty + 2`);
    await expect(inlineInput(page)).toHaveCount(0);

    // A typed delimiter canonicalises the display token immediately while
    // preserving surrounding spaces/operators; preview shows the live value.
    await paceClick(page);
    await selectCell(page, 2, 3);
    await page.keyboard.press('Enter');
    const reopened = inlineInput(page);
    await expect(reopened).toHaveValue('@Director of Photography.Qty + 2');
    await reopened.fill('   @camera.qty  ');
    await expect(reopened).toHaveValue('   @Camera.Qty  ');
    // Mid-composition conversion is skipped; after compositionend a delimiter
    // canonicalises normally.
    await reopened.fill('');
    await reopened.dispatchEvent('compositionstart');
    await reopened.fill('@camera.qty ');
    await expect(reopened).toHaveValue('@camera.qty ');
    await reopened.dispatchEvent('compositionend');
    await reopened.fill('@camera.qty + ');
    await expect(reopened).toHaveValue('@Camera.Qty + ');
    // Unknown typed labels stay errors; they never silently bind or commit.
    await reopened.fill('@Nope.qty');
    await expect(preview(page)).toHaveAttribute('data-formula-error', 'true');
    await reopened.press('Enter');
    await expect(reopened).toBeFocused();
    expect((await readLine(page, camId)).qtyFormula).toBe(`@${dpId}.Qty + 2`);
    await reopened.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);

    // Screen-reader / dialog parity: the native input keeps its accessible
    // name and mirror text stays aria-hidden; the Line dialog auto-tokenises the
    // same typed reference on valid commit and stores the canonical line id.
    await paceClick(page);
    const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(box).toBeTruthy();
    const widths = await renderedWidths(page, '[data-budget-grid]');
    await page.mouse.click(box!.x + widths[0] + widths[1] - 12, box!.y + glideRowCenter(3));
    await expect(page.getByRole('heading', { name: 'Line — Camera' })).toBeVisible({ timeout: 5000 });
    const modal = page.getByRole('dialog').last();
    await modal.getByRole('button', { name: 'Add Rate formula' }).click();
    const rateField = modal.getByRole('combobox', { name: 'Rate formula' });
    await expect(rateField).toBeVisible();
    await rateField.click();
    await rateField.fill('@director of photography.rate + 1');
    const rateFieldWrap = rateField.locator('xpath=ancestor::*[@data-formula-field]');
    await expect(rateFieldWrap.locator('[data-formula-decorations]')).toHaveAttribute('aria-hidden', 'true');
    await expect(rateFieldWrap.locator('[data-formula-reference]')).toHaveCount(1);
    await expect(rateFieldWrap.locator('[data-formula-decorations]')).toContainText('@Director of Photography.Rate');
    await rateField.press('Enter');
    await expect.poll(async () => (await readLine(page, camId)).rateFormula).toBe(`@${dpId}.Rate + 1`);
    await modal.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('auto-tokenisation keeps the native caret before an existing suffix in inline and dialog hosts (RM-433)', async ({ page }) => {
    await openFeatureSheet(page);
    const [dpId, camId] = await seedLines(page, [
      { description: 'Director of Photography', qty: 20, rateCents: 20000, unit: 'unit-day' },
      { description: 'Camera', qty: 1, rateCents: 5000, unit: 'unit-each' },
    ]);
    const selectionOf = (field: ReturnType<typeof inlineInput>) => field.evaluate((el) => {
      const input = el as HTMLInputElement | HTMLTextAreaElement;
      return [input.selectionStart, input.selectionEnd];
    });

    // Inline Glide host: start with a suffix, paste a mixed-case reference
    // before it, and immediately multiply the pasted operand.
    await selectCell(page, 2, 3);
    await page.keyboard.press('=');
    const input = inlineInput(page);
    await expect(input).toBeFocused();
    await input.fill('+2');
    await input.evaluate((el) => { const field = el as HTMLInputElement; field.focus(); field.setSelectionRange(0, 0); });
    await page.keyboard.insertText('@director of photography.qty ');
    await expect(input).toHaveValue('@Director of Photography.Qty +2');
    const inlineCaret = '@Director of Photography.Qty '.length;
    expect(await selectionOf(input)).toEqual([inlineCaret, inlineCaret]);
    await page.keyboard.type('*3');
    await expect(input).toHaveValue('@Director of Photography.Qty *3+2');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText('62');
    await input.press('Enter');
    await expect.poll(async () => (await readLine(page, camId)).qtyFormula).toBe(`@${dpId}.Qty *3+2`);

    // Dialog host: the same controlled display rewrite must restore the
    // mapped native selection inside the Line modal's Rate formula field.
    await paceClick(page);
    const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(box).toBeTruthy();
    const widths = await renderedWidths(page, '[data-budget-grid]');
    await page.mouse.click(box!.x + widths[0] + widths[1] - 12, box!.y + glideRowCenter(3));
    await expect(page.getByRole('heading', { name: 'Line — Camera' })).toBeVisible({ timeout: 5000 });
    const modal = page.getByRole('dialog').last();
    await modal.getByRole('button', { name: 'Add Rate formula' }).click();
    const rateField = modal.getByRole('combobox', { name: 'Rate formula' });
    await expect(rateField).toBeVisible();
    await rateField.fill('+1');
    await rateField.evaluate((el) => { const field = el as HTMLInputElement; field.focus(); field.setSelectionRange(0, 0); });
    await page.keyboard.insertText('@director of photography.rate ');
    await expect(rateField).toHaveValue('@Director of Photography.Rate +1');
    const dialogCaret = '@Director of Photography.Rate '.length;
    expect(await rateField.evaluate((el) => {
      const field = el as HTMLInputElement;
      return [field.selectionStart, field.selectionEnd];
    })).toEqual([dialogCaret, dialogCaret]);
    await page.keyboard.type('*3');
    await expect(rateField).toHaveValue('@Director of Photography.Rate *3+1');
    await rateField.press('Enter');
    await expect.poll(async () => (await readLine(page, camId)).rateFormula).toBe(`@${dpId}.Rate *3+1`);
    await modal.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test.describe('touch entry parity (RM-433)', () => {
    test.use({
      hasTouch: true,
      isMobile: true,
      userAgent: devices['Pixel 7'].userAgent,
      deviceScaleFactor: devices['Pixel 7'].deviceScaleFactor,
      viewport: { width: 1280, height: 800 },
    });

    test('tap opens the inline formula field, auto-tokenises and keeps one native accessible input', async ({ page }) => {
      await openFeatureSheet(page);
      const [dpId, camId] = await seedLines(page, [
        { description: 'Director of Photography', qty: 20, rateCents: 20000, unit: 'unit-day' },
        { description: 'Camera', qty: 1, rateCents: 5000, unit: 'unit-each' },
      ]);
      const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
      expect(box).toBeTruthy();
      const widths = await renderedWidths(page, '[data-budget-grid]');
      const coarse = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
      const scale = coarse ? 12.5 / 11 : 1;
      const { rowH, headerH } = glideMetrics(scale);
      const point = {
        x: box!.x + widths.slice(0, 2).reduce((s, w) => s + w, 0) + widths[2] / 2,
        y: box!.y + headerH + 3 * rowH + rowH / 2,
      };
      await page.touchscreen.tap(point.x, point.y);
      await waitForGlideCellSelected(page, glideCellId(2, 3));
      await page.keyboard.press('=');
      const input = inlineInput(page);
      await expect(input).toBeVisible();
      await expect(input).toHaveAttribute('aria-label', 'Qty formula');
      await expect(page.getByRole('combobox', { name: 'Qty formula' })).toHaveCount(1);

      // Typing the delimiter after a complete reference canonicalises the
      // display token in the native input; the paint mirror stays aria-hidden.
      await input.fill('@director of photography.qty ');
      await expect(input).toHaveValue('@Director of Photography.Qty ');
      const field = page.locator('[data-formula-field]');
      await expect(field.locator('[data-formula-decorations]')).toHaveAttribute('aria-hidden', 'true');
      await expect(field.locator('[data-formula-reference]')).toHaveCount(1);
      await input.fill('@director of photography.qty + 2');
      await expect(preview(page).locator('[data-formula-result]')).toHaveText('22');
      await input.press('Enter');
      await expect(inlineInput(page)).toHaveCount(0);
      await expect.poll(async () => (await readLine(page, camId)).qtyFormula).toBe(`@${dpId}.Qty + 2`);
      await page.evaluate(() => (window as any).__lemonSchedule.undo());
      await expect.poll(async () => (await readLine(page, camId)).qtyFormula).toBe(null);
    });
  });

  test('direct @ opens the Schedule Source overlay: groups expand, link/current/unlink commit with undo, Escape cancels', async ({ page }) => {
    await openFeatureSheet(page);
    const seeded = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({ type: 'ADD_CAST_MEMBER', payload: { id: '1', name: 'GEORGE' } });
      b.dispatch({ type: 'ADD_ELEMENT', payload: { category: 'props', element: { id: 'Lamp', name: 'Lamp' } } });
      b.dispatch({ type: 'ADD_ELEMENT', payload: { category: 'wardrobe', element: { id: 'Coat', name: 'Coat' } } });
      b.dispatch({ type: 'ADD_CUSTOM_CATEGORY', payload: { key: 'rigging', label: 'Rigging', icon: 'Tag', multiValue: true } });
      b.dispatch({ type: 'ADD_ELEMENT', payload: { category: 'rigging', element: { id: 'Winch', name: 'Winch' } } });
      const scene = b.makeBlankScene({
        sceneNumber: '1', intExt: 'INT', dayNight: 'DAY', set: 'Kitchen', description: 'Kitchen', cast: '1',
      });
      b.dispatch({ type: 'ADD_SCENE', payload: scene });
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const sceneRow = v.rows.find((r: any) => r.sceneId === scene.id);
      const daybreak = { id: b.newId(), type: 'DAYBREAK', containerId: 1, order: 2, daybreakCallTime: '08:00' };
      b.dispatch({
        type: 'UPDATE_VERSION',
        payload: {
          id: v.id,
          rows: [
            ...v.rows.map((r: any) => r.id === sceneRow.id ? { ...r, containerId: 1, order: 1 } : r),
            daybreak,
          ],
        },
      });
      const account = b.getProject().budget.accounts[0];
      const manual = b.makeBudgetLine({
        accountId: account.id, description: 'Camera package', qty: 4, rateCents: 10000, unit: 'unit-each',
      });
      const formula = b.makeBudgetLine({
        accountId: account.id, description: 'Formula line', qty: 1, rateCents: 10000, unit: 'unit-each',
        qtyFormula: 'SHOOT_DAYS * 2', sort: 1,
      });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: manual });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: formula });
      return { lineId: manual.id, formulaId: formula.id };
    });
    const { lineId, formulaId } = seeded;
    const before = await readLine(page, lineId);
    expect(before).toMatchObject({ qty: 4, source: null, qtyFormula: null });

    const linkInput = page.locator('[data-schedule-link-input]');
    const panel = page.getByRole('listbox', { name: 'Link to schedule' });
    const openOverlay = async () => {
      await paceClick(page);
      await selectCell(page, 2);
      await page.keyboard.press('@');
      await expect(linkInput).toBeFocused();
      await expect(linkInput).toHaveValue('');
      await expect(panel).toBeVisible();
    };

    // Escape cancels without changing the manual line or opening a formula.
    await openOverlay();
    const groupExpectations: [string, string][] = [
      ['production-days', 'Production days'],
      ['cast', 'Cast'],
      ['crew', 'Crew'],
      ['locations', 'Locations'],
      ['element:props', 'Props'],
      ['element:wardrobe', 'Wardrobe'],
      ['element:rigging', 'Rigging'],
    ];
    await expect(panel.locator('[data-search-group="elements"]')).toHaveCount(0);
    for (const [key, label] of groupExpectations) {
      const row = panel.locator(`[data-search-group="${key}"]`);
      await expect(row).toBeVisible();
      await expect(row).toHaveAttribute('aria-expanded', 'false');
      await expect(row).toContainText(label);
      await expect(row).not.toContainText(/\d/);
    }
    await expect(inlineInput(page)).toHaveCount(0);
    // Keyboard ArrowDown + Enter expands the highlighted category too.
    await linkInput.press('ArrowDown');
    await linkInput.press('Enter');
    await expect(panel.locator('[data-search-group="production-days"]')).toHaveAttribute('aria-expanded', 'true');
    await expect(panel.getByRole('option', { name: /Production days — set operations/ })).toBeVisible();
    await linkInput.press('Escape');
    await expect(linkInput).toHaveCount(0);
    expect(await readLine(page, lineId)).toMatchObject({ qty: 4, source: null });

    // Single-open accordion: expanding Cast collapses Production days.
    await openOverlay();
    const productionGroup = panel.locator('[data-search-group="production-days"]');
    const castGroup = panel.locator('[data-search-group="cast"]');
    await panel.getByRole('button', { name: 'Expand Production days' }).click();
    await expect(productionGroup).toHaveAttribute('aria-expanded', 'true');
    await expect(panel.getByRole('option', { name: /Production days — set operations/ })).toBeVisible();
    await panel.getByRole('button', { name: 'Expand Cast' }).click();
    await expect(castGroup).toHaveAttribute('aria-expanded', 'true');
    await expect(productionGroup).toHaveAttribute('aria-expanded', 'false');

    // Typing searches across categories and reveals the matching cast source.
    await linkInput.fill('GEORGE');
    const georgeOption = panel.getByRole('option', { name: /GEORGE/ });
    await expect(georgeOption).toBeVisible();
    await expect(panel.getByRole('option', { name: /Production days — set operations/ })).toHaveCount(0);
    await georgeOption.click();
    await expect(linkInput).toHaveCount(0);
    await expect.poll(async () => (await readLine(page, lineId)).source).toEqual({ kind: 'cast', castId: '1' });
    expect(await readLine(page, lineId)).toMatchObject({
      source: { kind: 'cast', castId: '1' }, qty: 1, qtyFormula: null, storedQty: 4, qtyOverride: null,
      pastCount: before.pastCount + 1,
    });

    // One undo reverts the LINK action; redo restores it through the same seam.
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readLine(page, lineId)).source).toBeNull();
    expect(await readLine(page, lineId)).toMatchObject({ qty: 4, qtyFormula: null });
    await page.evaluate(() => (window as any).__lemonSchedule.redo());
    await expect.poll(async () => (await readLine(page, lineId)).source).toEqual({ kind: 'cast', castId: '1' });

    // Reopening a linked line pins Unlink + the current source at the top.
    await openOverlay();
    await expect(page.locator('[data-schedule-link-field]')).toHaveAttribute('data-schedule-link-current', 'cast:1');
    const pinnedOptions = panel.getByRole('option');
    await expect(pinnedOptions.nth(0)).toContainText('Unlink from schedule');
    await expect(pinnedOptions.nth(0)).toContainText('Keep 1 day as manual');
    await expect(pinnedOptions.nth(1)).toContainText('1. GEORGE');
    await expect(pinnedOptions.nth(1)).toContainText(/Current source/);

    // Choosing another source replaces the link on the same line.
    await linkInput.fill('Production days');
    const productionOption = panel.getByRole('option', { name: /Production days — set operations/ });
    await expect(productionOption).toBeVisible();
    await productionOption.click();
    await expect(linkInput).toHaveCount(0);
    await expect.poll(async () => (await readLine(page, lineId)).source).toEqual({ kind: 'shootDays' });
    expect(await readLine(page, lineId)).toMatchObject({ qty: 1, qtyFormula: null, qtyOverride: null });

    // Unlink keeps the currently charged qty as a manual value; one undo
    // restores the live source.
    await openOverlay();
    await expect(page.locator('[data-schedule-link-field]')).toHaveAttribute('data-schedule-link-current', 'shootDays');
    const unlink = panel.getByRole('option', { name: /Unlink from schedule/ });
    await expect(unlink).toBeVisible();
    await unlink.click();
    await expect(linkInput).toHaveCount(0);
    await expect.poll(async () => (await readLine(page, lineId)).source).toBeNull();
    expect(await readLine(page, lineId)).toMatchObject({ source: null, qty: 1, qtyOverride: null });
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readLine(page, lineId)).source).toEqual({ kind: 'shootDays' });
    expect(await readLine(page, lineId)).toMatchObject({ qty: 1, qtyOverride: null });

    // Direct @ on a formula Qty cell opens the schedule-link picker and
    // replaces the stored formula with the chosen live link (one undo).
    const formulaInput = inlineInput(page);
    const formulaPanel = suggestions(page);
    await paceClick(page);
    await selectCell(page, 2, 3);
    await page.keyboard.press('@');
    await expect(linkInput).toBeFocused();
    await expect(page.locator('[data-schedule-link-field]')).toBeVisible();
    await expect(formulaInput).toHaveCount(0);
    await linkInput.fill('GEORGE');
    await expect(panel.getByRole('option', { name: /GEORGE/ })).toBeVisible();
    await panel.getByRole('option', { name: /GEORGE/ }).click();
    await expect(linkInput).toHaveCount(0);
    await expect.poll(async () => (await readLine(page, formulaId)).source).toEqual({ kind: 'cast', castId: '1' });
    expect(await readLine(page, formulaId)).toMatchObject({ qtyFormula: null });
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readLine(page, formulaId)).qtyFormula).toBe('SHOOT_DAYS * 2');
    await expect.poll(async () => (await readLine(page, formulaId)).source).toBeNull();

    // Once the formula editor is open with `=`, @ still inserts a line ref.

    await paceClick(page);
    await selectCell(page, 2, 3);
    await page.keyboard.press('=');
    await expect(formulaInput).toBeFocused();
    await expect(formulaInput).toHaveValue('');
    await page.keyboard.press('@');
    await expect(formulaInput).toHaveValue('@');
    await expect(page.locator('[data-schedule-link-field]')).toHaveCount(0);
    await expect(formulaPanel.getByRole('option', { name: /1100 · Story & Rights/ })).toBeVisible();
    await formulaPanel.getByRole('button', { name: /Expand 1100 · Story & Rights/ }).click();
    await expect(formulaPanel.getByRole('option').filter({ hasText: 'Camera package' }).first()).toBeVisible();
    for (const group of groupExpectations.map(([key]) => key)) {
      await expect(formulaPanel.locator(`[data-search-group="${group}"]`)).toHaveCount(0);
    }
    await formulaInput.press('Escape');
    await expect(formulaPanel).toHaveCount(0);
    await formulaInput.press('Escape');
    await expect(formulaInput).toHaveCount(0);
    expect(await readLine(page, formulaId)).toMatchObject({ qtyFormula: 'SHOOT_DAYS * 2', qty: 2 });

    // Locked version: direct @ is a no-op and opens no overlay.
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      b.dispatch({ type: 'LOCK_BUDGET_VERSION', payload: { id: p.budget.activeVersionId } });
    });
    await expect.poll(async () => page.evaluate(() => (window as any).__lemonSchedule.budgetSummary().locked)).toBe(true);
    const lockedBefore = await readLine(page, lineId);
    await paceClick(page);
    await selectCell(page, 2, 2);
    await page.keyboard.press('@');
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(page.locator('[data-schedule-link-field]')).toHaveCount(0);
    await expect(linkInput).toHaveCount(0);
    expect(await readLine(page, lineId)).toEqual(lockedBefore);
  });

  test('read-only offline sheet suppresses direct @ schedule source and formula overlays', async ({ page }) => {
    await openFeatureSheet(page);
    const lineId = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const account = b.getProject().budget.accounts[0];
      const line = b.makeBudgetLine({
        accountId: account.id, description: 'Offline manual line', qty: 3, rateCents: 10000, unit: 'unit-each',
      });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      return line.id as string;
    });
    await waitForPersistedProject(page, 'p.budget && p.budget.versions.some(v => v.lines.length >= 1)');
    await page.addInitScript(() => {
      try { Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }); } catch { /* ignore */ }
    });
    await page.reload();
    await page.waitForFunction(() => !!(window as any).__lemonSchedule, undefined, { timeout: 10000 });
    const offlineOk = page.getByRole('button', { name: 'OK', exact: true });
    await expect.poll(async () =>
      (await offlineOk.isVisible().catch(() => false)) || (await page.locator(budgetTab).isVisible().catch(() => false)),
    { timeout: 10000 }).toBe(true);
    if (await offlineOk.isVisible().catch(() => false)) await offlineOk.click();
    await ensureProject(page);
    await expect.poll(async () => page.evaluate(() => (window as any).__lemonSchedule.diagnostics().readOnly)).toBe(true);
    await page.locator(budgetTab).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
    const before = await readLine(page, lineId);

    await paceClick(page);
    await selectCell(page, 2);
    await page.keyboard.press('@');
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(page.locator('[data-schedule-link-field]')).toHaveCount(0);
    await expect(page.locator('[data-schedule-link-input]')).toHaveCount(0);
    await page.keyboard.press('=');
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readLine(page, lineId)).toEqual(before);
  });

  test('Rate and Mult @ line refs: two-stage property list, canonical commits, preview parity, typed dot and unknown property errors', async ({ page }) => {
    await openFeatureSheet(page);
    const symbol = await page.evaluate(() => (window as any).__lemonSchedule.getProject().budget.settings.currencySymbol || '$');
    const [dpId, camId, pctId, parityId] = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const budget = p.budget;
      const version = p.versions.find((x: any) => x.id === p.activeVersionId);
      b.dispatch({
        type: 'UPDATE_VERSION',
        payload: {
          id: version.id,
          rows: [...version.rows, { id: b.newId(), type: 'DAYBREAK', containerId: 1, order: 99999, daybreakCallTime: '08:00' }],
        },
      });
      b.dispatch({
        type: 'SET_BUDGET_LIBRARY',
        payload: { key: 'globals', value: [{ id: 'g-rental', symbol: 'RENTAL_DAYS', description: 'Rental days', value: 7 }] },
      });
      b.dispatch({
        type: 'SET_BUDGET_LIBRARY',
        payload: {
          key: 'units',
          value: [
            ...(budget.units || []),
            { id: 'unit-custom-pct', name: 'Custom %', plural: 'Custom %', type: 'percent' },
          ],
        },
      });
      const account = budget.accounts[0];
      const defs = [
        { description: 'Director of Photography', qty: 2, rateCents: 50000, multiplier: 1.5, unit: 'unit-day', sort: 0 },
        { description: 'Camera operator', qty: 1, rateCents: 25000, multiplier: 1, unit: 'unit-day', sort: 1, source: { kind: 'shootDays' } },
        { description: 'Custom percent fee', qty: 10, rateCents: 5000, multiplier: 1, unit: 'unit-custom-pct', sort: 2 },
        { description: 'Total parity line', qty: 1, rateCents: 10000, multiplier: 1, unit: 'unit-each', sort: 3 },
      ];
      return defs.map((def) => {
        const line = b.makeBudgetLine({ accountId: account.id, ...def });
        b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
        return line.id as string;
      });
    });
    const panel = suggestions(page);

    // Rate cell: bare `=` browses groups, then line -> property list -> Rate.
    await selectCell(page, 4, 3);
    await page.keyboard.press('=');
    const rateInput = inlineInput(page);
    await expect(rateInput).toBeFocused();
    await expect(rateInput).toHaveValue('');
    await expect(panel).toBeVisible();
    for (const group of ['system', 'project', 'context', 'line', 'function']) {
      await expect(panel.locator(`[data-search-group="${group}"]`)).toBeVisible();
    }
    await panel.getByRole('option', { name: /Reference a line/ }).click();
    await expect(rateInput).toHaveValue('@');
    await rateInput.fill('@Director');
    await panel.getByRole('option').filter({ hasText: 'Director of Photography' }).first().click();
    await expect(rateInput).toHaveValue('@Director of Photography.');
    const propertyOptions = panel.getByRole('option');
    await expect(propertyOptions).toHaveCount(4);
    await expect(propertyOptions.nth(0)).toContainText('Qty');
    await expect(propertyOptions.nth(0)).toContainText('2');
    await expect(propertyOptions.nth(1)).toContainText('Rate');
    await expect(propertyOptions.nth(1)).toContainText('500');
    await expect(propertyOptions.nth(2)).toContainText('Mult');
    await expect(propertyOptions.nth(2)).toContainText('1.5');
    await expect(propertyOptions.nth(3)).toContainText('Total');
    await expect(propertyOptions.nth(3)).toContainText('1500');
    await propertyOptions.nth(1).click();
    await expect(rateInput).toHaveValue('@Director of Photography.Rate');
    await rateInput.pressSequentially(' * 1.5');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText(`${symbol}750.00`);
    await expect(preview(page).locator('[data-formula-detail]')).toContainText('Director of Photography.Rate: 500');
    await rateInput.press('Enter');
    await expect.poll(async () => (await readSheetLines(page, [dpId, camId, pctId, parityId])).map(l => l.rateFormula))
      .toEqual([null, `@${dpId}.Rate * 1.5`, null, null]);
    await expect(inlineInput(page)).toHaveCount(0);
    expect((await readSheetLines(page, [dpId, camId, pctId, parityId]))[1]).toMatchObject({
      rateCents: 75000, storedRateCents: 25000, qty: 1,
    });

    // Typing `.` after a bound token reopens the same property list without
    // committing; choosing a property replaces the prior `.Property`.
    await paceClick(page);
    await selectCell(page, 4, 3);
    await page.keyboard.press('Enter');
    await expect(rateInput).toHaveValue('@Director of Photography.Rate * 1.5');
    await rateInput.evaluate((el: HTMLInputElement) => {
      const at = el.value.indexOf(' *');
      el.focus();
      el.setSelectionRange(at, at);
    });
    await rateInput.press('.');
    await expect(panel).toBeVisible();
    for (const name of [/^Qty/, /^Rate/, /^Mult/, /^Total/]) {
      await expect(panel.getByRole('option', { name })).toBeVisible();
    }
    await rateInput.press('Escape');
    await expect(panel).toHaveCount(0);
    await rateInput.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);

    // Unknown `.Bogus` shows #REF!, blocks Enter and leaves the stored formula.
    await paceClick(page);
    await selectCell(page, 4, 3);
    await page.keyboard.press('Enter');
    await rateInput.fill('@Director of Photography.Bogus');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText('#REF!');
    await expect(preview(page)).toHaveAttribute('data-formula-error', 'true');
    await expect(preview(page)).toContainText(/Unknown line property/);
    await rateInput.press('Enter');
    await expect(rateInput).toBeFocused();
    await expect(rateInput).toHaveValue('@Director of Photography.Bogus');
    expect((await readSheetLines(page, [dpId, camId, pctId, parityId]))[1].rateFormula).toBe(`@${dpId}.Rate * 1.5`);
    await rateInput.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);

    // Mult cell: two-stage pick commits `.Mult` and computes the multiplier.
    await paceClick(page);
    await selectCell(page, 5, 3);
    await page.keyboard.press('=');
    const multInput = inlineInput(page);
    await expect(multInput).toBeFocused();
    await expect(multInput).toHaveValue('');
    await panel.getByRole('option', { name: /Reference a line/ }).click();
    await multInput.fill('@Director');
    await panel.getByRole('option').filter({ hasText: 'Director of Photography' }).first().click();
    await expect(multInput).toHaveValue('@Director of Photography.');
    await expect(panel.getByRole('option')).toHaveCount(4);
    await panel.getByRole('option', { name: /^Mult/ }).click();
    await expect(multInput).toHaveValue('@Director of Photography.Mult');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText('1.5');
    await multInput.press('Enter');
    await expect.poll(async () => (await readSheetLines(page, [dpId, camId, pctId, parityId]))[1].multiplierFormula)
      .toBe(`@${dpId}.Mult`);
    await expect(inlineInput(page)).toHaveCount(0);
    expect((await readSheetLines(page, [dpId, camId, pctId, parityId]))[1]).toMatchObject({
      multiplier: 1.5, multiplierFormula: `@${dpId}.Mult`,
    });

    // Custom percent-unit Total parity: the referenced line Total is $5 (10%
    // of $50 × 10), so the Qty formula resolves to 5 and the line keeps $5.
    await paceClick(page);
    await selectCell(page, 2, 5);
    await page.keyboard.press('=');
    const parityInput = inlineInput(page);
    await expect(parityInput).toBeFocused();
    await panel.getByRole('option', { name: /Reference a line/ }).click();
    await parityInput.fill('@Custom percent');
    await panel.getByRole('option').filter({ hasText: 'Custom percent fee' }).first().click();
    await expect(parityInput).toHaveValue('@Custom percent fee.');
    await panel.getByRole('option', { name: /^Total/ }).click();
    await expect(parityInput).toHaveValue('@Custom percent fee.Total');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText('5');
    await parityInput.press('Enter');
    await expect.poll(async () => (await readSheetLines(page, [dpId, camId, pctId, parityId]))[3].qtyFormula)
      .toBe(`@${pctId}.Total`);
    await expect(inlineInput(page)).toHaveCount(0);
    const parityLines = await readSheetLines(page, [dpId, camId, pctId, parityId]);
    expect(parityLines[3]).toMatchObject({ qty: 5, storedQty: 1, rateCents: 10000 });
    expect(await page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      return b.budgetSummary().lineItems.find((l: any) => l.id === id)?.totalCents ?? null;
    }, pctId)).toBe(500);
  });

  test('line dialog General Rate/Mult @ pickers commit canonical line refs', async ({ page }) => {
    await openFeatureSheet(page);
    const [dpId, camId] = await seedLines(page, [
      { description: 'Director of Photography', qty: 2, rateCents: 50000, multiplier: 1.5, unit: 'unit-day', sort: 0 },
      { description: 'Camera operator', qty: 1, rateCents: 25000, multiplier: 1, unit: 'unit-day', sort: 1 },
    ]);
    const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(box).toBeTruthy();
    const widths = await renderedWidths(page, '[data-budget-grid]');
    await page.mouse.click(
      box!.x + widths[0] + widths[1] - 12,
      box!.y + glideRowCenter(3),
    );
    await expect(page.getByRole('heading', { name: 'Line — Camera operator' })).toBeVisible({ timeout: 5000 });
    const modal = page.getByRole('dialog').last();
    await expect(modal.locator('[data-line-tab="formulas"]')).toHaveCount(0);
    const panel = suggestions(page);

    await modal.getByRole('button', { name: 'Add Rate formula' }).click();
    const rateField = modal.getByRole('combobox', { name: 'Rate formula' });
    await rateField.click();
    await rateField.fill('@Director');
    await expect(panel).toBeVisible();
    await panel.getByRole('option').filter({ hasText: 'Director of Photography' }).first().click();
    await expect(rateField).toHaveValue('@Director of Photography.');
    await expect(panel.getByRole('option')).toHaveCount(4);
    await panel.getByRole('option', { name: /^Rate/ }).click();
    await expect(rateField).toHaveValue('@Director of Photography.Rate');
    await rateField.press('Enter');
    await expect.poll(async () => (await readLine(page, camId)).rateFormula).toBe(`@${dpId}.Rate`);

    await modal.getByRole('button', { name: 'Add X formula' }).click();
    const multField = modal.getByRole('combobox', { name: 'X formula' });
    await multField.click();
    await multField.fill('@Director');
    await expect(panel).toBeVisible();
    await panel.getByRole('option').filter({ hasText: 'Director of Photography' }).first().click();
    await expect(multField).toHaveValue('@Director of Photography.');
    await expect(panel.getByRole('option')).toHaveCount(4);
    await panel.getByRole('option', { name: /^Mult/ }).click();
    await expect(multField).toHaveValue('@Director of Photography.Mult');
    await multField.press('Enter');
    await expect.poll(async () => (await readLine(page, camId)).multiplierFormula).toBe(`@${dpId}.Mult`);
    expect(await readLine(page, camId)).toMatchObject({
      rateFormula: `@${dpId}.Rate`, rateCents: 50000, storedRateCents: 25000,
      multiplierFormula: `@${dpId}.Mult`, multiplier: 1.5,
    });
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('multi-cell formula input fills every eligible Qty cell with the normalized expression in one undo', async ({ page }) => {
    await openFeatureSheet(page);
    const ids = await seedLines(page, [
      { description: 'Line A', qty: 5, rateCents: 10000, unit: 'unit-day' },
      { description: 'Line B', qty: 7, rateCents: 20000, unit: 'unit-day' },
      { description: 'Line C', qty: 9, rateCents: 30000, unit: 'unit-day' },
    ]);
    const before = await readSheetLines(page, ids);
    await dragCellRange(page, await cellPoint(page, 2, 2), await cellPoint(page, 2, 4));
    await waitForGlideCellSelected(page, glideCellId(2, 2));
    await expect(page.locator(`#${glideCellId(2, 4)}`)).toHaveAttribute('aria-selected', 'true');

    await page.keyboard.press('=');
    const input = inlineInput(page);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('');
    await input.pressSequentially('shoot_days * 2');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText('2');
    await input.press('Enter');
    await expect.poll(async () => (await readSheetLines(page, ids)).map(l => l.qtyFormula))
      .toEqual(['SHOOT_DAYS * 2', 'SHOOT_DAYS * 2', 'SHOOT_DAYS * 2']);
    const after = await readSheetLines(page, ids);
    expect(after.map(l => l.qty)).toEqual([2, 2, 2]);
    expect(after.map(l => l.storedQty)).toEqual([5, 7, 9]);
    expect(after.map(l => l.qtyOverride)).toEqual([null, null, null]);
    expect(after.map(l => l.rateCents)).toEqual([10000, 20000, 30000]);
    expect(after.map(l => l.unit)).toEqual(['unit-day', 'unit-day', 'unit-day']);
    expect(after[0].pastCount).toBe(before[0].pastCount + 1);

    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readSheetLines(page, ids)).map(l => l.qtyFormula)).toEqual([null, null, null]);
    const undone = await readSheetLines(page, ids);
    expect(undone.map(l => l.qty)).toEqual([5, 7, 9]);
    expect(undone[0].pastCount).toBe(before[0].pastCount);
  });

  test('multi-cell Rate formula skips a protected rate override and fills the adjacent manual line', async ({ page }) => {
    await openFeatureSheet(page);
    const symbol = await page.evaluate(() => (window as any).__lemonSchedule.getProject().budget.settings.currencySymbol || '$');
    const ids = await seedLines(page, [
      { description: 'Manual rate', qty: 1, rateCents: 20000, unit: 'unit-each' },
      { description: 'Override rate', qty: 1, rateCents: 50000, rateOverride: 12000, unit: 'unit-each' },
    ]);
    const before = await readSheetLines(page, ids);
    // Anchor the range on the manual rate so the formula editor opens there.
    await dragCellRange(page, await cellPoint(page, 4, 2), await cellPoint(page, 4, 3));
    await waitForGlideCellSelected(page, glideCellId(4, 2));
    await expect(page.locator(`#${glideCellId(4, 3)}`)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('=');
    const input = inlineInput(page);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('');
    await input.pressSequentially('SHOOT_DAYS * 100');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText(`${symbol}100.00`);
    await input.press('Enter');
    await expect.poll(async () => (await readSheetLines(page, ids)).map(l => l.rateFormula)).toEqual(['SHOOT_DAYS * 100', null]);
    const after = await readSheetLines(page, ids);
    expect(after[0]).toMatchObject({ rateFormula: 'SHOOT_DAYS * 100', rateOverride: null, rateCents: 10000, storedRateCents: 20000 });
    expect(after[1]).toMatchObject({ rateFormula: null, rateOverride: 12000, rateCents: 12000, storedRateCents: 50000 });
    expect(after[0].pastCount).toBe(before[0].pastCount + 1);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readSheetLines(page, ids)).map(l => l.rateFormula)).toEqual([null, null]);
    const undone = await readSheetLines(page, ids);
    expect(undone[0]).toMatchObject({ rateCents: 20000, storedRateCents: 20000 });
    expect(undone[1]).toMatchObject({ rateCents: 12000, rateOverride: 12000, storedRateCents: 50000 });
  });

  test('multi-cell formula fill rejects the whole selection when one target is invalid (LINK_QTY on a manual row)', async ({ page }) => {
    await openFeatureSheet(page);
    const ids = await seedLines(page, [
      { description: 'Linked row', qty: 1, rateCents: 10000, unit: 'unit-day', source: { kind: 'shootDays' } },
      { description: 'Manual row', qty: 7, rateCents: 20000, unit: 'unit-each' },
    ]);
    const before = await readSheetLines(page, ids);
    await dragCellRange(page, await cellPoint(page, 2, 2), await cellPoint(page, 2, 3));
    await waitForGlideCellSelected(page, glideCellId(2, 2));
    await expect(page.locator(`#${glideCellId(2, 3)}`)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('=');
    const input = inlineInput(page);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('');
    await input.pressSequentially('LINK_QTY + 1');
    await expect(preview(page).locator('[data-formula-result]')).toHaveText('2');
    await input.press('Enter');
    const alert = page.getByRole('alert');
    await expect(alert).toHaveCount(1);
    await expect(alert).toContainText(/LINK_QTY needs a valid schedule source/);
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await readSheetLines(page, ids)).toEqual(before);
    await page.keyboard.press('Escape');
    await expect(alert).toHaveCount(0);
  });

  test('multi-cell numeric range replacement clears selected formulas and fills manual neighbors', async ({ page }) => {
    await openFeatureSheet(page);
    const ids = await seedLines(page, [
      { description: 'Manual top', qty: 5, rateCents: 10000, unit: 'unit-each' },
      { description: 'Formula middle', qty: 1, rateCents: 10000, unit: 'unit-each', qtyFormula: 'SHOOT_DAYS * 2' },
      { description: 'Manual bottom', qty: 9, rateCents: 10000, unit: 'unit-each' },
    ]);
    const before = await readSheetLines(page, ids);
    await dragCellRange(page, await cellPoint(page, 2, 2), await cellPoint(page, 2, 4));
    await waitForGlideCellSelected(page, glideCellId(2, 2));
    await expect(page.locator(`#${glideCellId(2, 4)}`)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.type('7');
    const ta = page.locator('#portal textarea:visible');
    await expect(ta).toHaveValue('7');
    await ta.press('Enter');
    // CELL-MATH: typed numeric range replacement clears formula cells to the
    // numeric result (paste/fill still protect formulas), in one undo batch.
    await expect.poll(async () => (await readSheetLines(page, ids)).map(l => l.qty)).toEqual([7, 7, 7]);
    const after = await readSheetLines(page, ids);
    expect(after[0]).toMatchObject({ qtyFormula: null, qty: 7, storedQty: 7, qtyOverride: null });
    expect(after[1]).toMatchObject({ qtyFormula: null, qty: 7, storedQty: 7, qtyOverride: null });
    expect(after[2]).toMatchObject({ qtyFormula: null, qty: 7, storedQty: 7, qtyOverride: null });
    expect(after[0].pastCount).toBe(before[0].pastCount + 1);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readSheetLines(page, ids)).map(l => l.qty)).toEqual([5, 2, 9]);
    expect(await readSheetLines(page, ids)).toMatchObject([
      { qtyFormula: null, storedQty: 5 },
      { qtyFormula: 'SHOOT_DAYS * 2', storedQty: 1 },
      { qtyFormula: null, storedQty: 9 },
    ]);
  });

  test('fill-handle drag copies a formula expression down in one undo', async ({ page }) => {
    await openFeatureSheet(page);
    const ids = await seedLines(page, [
      { description: 'Formula source', qty: 1, rateCents: 10000, unit: 'unit-each', qtyFormula: 'SHOOT_DAYS * 2' },
      { description: 'Manual target', qty: 5, rateCents: 10000, unit: 'unit-each' },
    ]);
    const before = await readSheetLines(page, ids);
    const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(box).toBeTruthy();
    const widths = await renderedWidths(page, '[data-budget-grid]');
    const qtyLeft = box!.x + widths.slice(0, 2).reduce((sum, width) => sum + width, 0);
    const qtyWidth = widths[2];
    const sourceCenter = { x: qtyLeft + qtyWidth / 2, y: box!.y + glideRowCenter(2) };
    await page.mouse.click(sourceCenter.x, sourceCenter.y);
    await waitForGlideCellSelected(page, glideCellId(2, 2));
    const handle = { x: qtyLeft + qtyWidth - 3.5, y: box!.y + GLIDE_HEADER_HEIGHT + 3 * GLIDE_ROW_HEIGHT - 3.5 };
    const target = { x: handle.x, y: box!.y + glideRowCenter(3) };
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await readSheetLines(page, ids)).map(l => l.qtyFormula))
      .toEqual(['SHOOT_DAYS * 2', 'SHOOT_DAYS * 2']);
    const after = await readSheetLines(page, ids);
    expect(after.map(l => l.qty)).toEqual([2, 2]);
    expect(after.map(l => l.storedQty)).toEqual([1, 5]);
    expect(after[0].pastCount).toBe(before[0].pastCount + 1);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readSheetLines(page, ids)).map(l => l.qtyFormula)).toEqual(['SHOOT_DAYS * 2', null]);
    expect((await readSheetLines(page, ids)).map(l => l.qty)).toEqual([2, 5]);
  });
  test('merged heading arrows exit the span; a normal line still advances one column (RM-463)', async ({ page }) => {
    await openFeatureSheet(page);
    const findRow = (needle: string) => page.evaluate((text) => {
      const cells = [...document.querySelectorAll('[data-budget-grid] td[id^="glide-cell-1-"]')];
      const hit = cells.find(c => (c.textContent || '').replace(/\s+/g, ' ').includes(text));
      return hit ? Number(hit.id.slice('glide-cell-1-'.length)) : -1;
    }, needle);

    await expect.poll(() => findRow('1200 Producers')).toBeGreaterThanOrEqual(0);
    const producerRow = await findRow('1200 Producers');
    // The account heading spans Account/Description through Currency (cols 1–6):
    // one Right reaches Fringes (col 7); one Left returns to the heading anchor.
    await selectCell(page, 1, producerRow);
    await expect(page.locator(`#${glideCellId(1, producerRow)}`)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowRight');
    await waitForGlideCellSelected(page, glideCellId(7, producerRow));
    await expect(page.locator(`#${glideCellId(1, producerRow)}`)).toHaveAttribute('aria-selected', 'false');
    await page.keyboard.press('ArrowLeft');
    await waitForGlideCellSelected(page, glideCellId(1, producerRow));

    // A normal line row (GEORGE → Qty) still advances exactly one column.
    await seedLine(page, { description: 'GEORGE' });
    await expect.poll(() => findRow('GEORGE')).toBeGreaterThanOrEqual(0);
    const georgeRow = await findRow('GEORGE');
    await selectCell(page, 1, georgeRow);
    await waitForGlideCellSelected(page, glideCellId(1, georgeRow));
    await page.keyboard.press('ArrowRight');
    await waitForGlideCellSelected(page, glideCellId(2, georgeRow));
  });
});

/**
 * RM-421 — the Qty cell is a multi-action editable field: a state mark
 * (link / pin / formula) + accessible state text, a body that still edits, and
 * an action lane that selects the cell then opens the line modal on General
 * (schedule controls and existing formula fields show there directly).
 */
test.describe('Budget quantity glyph cell (RM-421)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('Qty state marks open General directly, preview follow, and keep zero/unlink/formula precedence', async ({ page }) => {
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
    // RM-429: all Qty action glyphs (Σ formula, link, pin) sit in the
    // trailing/right lane; the modal always opens on General.
    const qtyIconPoint = async () => {
      const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
      expect(box).toBeTruthy();
      const widths = await renderedWidths(page, '[data-budget-grid]');
      const left = box!.x + widths.slice(0, 2).reduce((sum, width) => sum + width, 0);
      return { x: left + widths[2] - 12, y: box!.y + glideRowCenter(2) };
    };
    const openLineFromQtyIcon = async () => {
      const point = await qtyIconPoint();
      await page.mouse.click(point.x, point.y);
      await waitForGlideCellSelected(page, glideCellId(2, 2));
      await expect(page.getByRole('heading', { name: 'Line — Set operations day rate' })).toBeVisible({ timeout: 5000 });
      const modal = page.getByRole('dialog').last();
      await expect(modal.locator('[data-line-tab="general"]')).toHaveAttribute('aria-selected', 'true');
      await expect(modal.locator('[data-line-tab="schedule"], [data-line-tab="formulas"]')).toHaveCount(0);
      return modal;
    };
    const closeModal = async () => {
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    };

    // Following state: icon + accessible copy, editable role, opens General.
    await expect(qtyCell).toHaveText('5');
    await expect(qtyCell).toHaveAttribute('data-glide-role', 'editable');
    await expect(qtyCell).toHaveAttribute('aria-description', /Action: Following schedule \/ Open schedule for Set operations day rate/);
    let modal = await openLineFromQtyIcon();
    await expect(modal.locator('[data-budget-line-comparison]')).toHaveAttribute('data-budget-qty-state', 'linked');
    await expect(modal.locator('[data-budget-line-qty]')).toContainText('Following schedule · Qty 5');
    await expect(modal.locator('[data-budget-source-trigger]')).toContainText('Production days — set operations');
    // The inline unlink note and duplicate header status pills are gone; the
    // unlink-keeps-charged-days wording lives in the source info tooltip.
    await expect(modal.locator('[data-budget-unlink-note]')).toHaveCount(0);
    await expect(modal.locator('[data-budget-line-summary], [data-budget-summary-chip]')).toHaveCount(0);
    const sourceInfo = modal.getByRole('button', { name: 'About schedule sources' });
    await sourceInfo.focus();
    const sourceTip = page.locator('[role="tooltip"]:not([hidden])');
    await expect(sourceTip).toBeVisible();
    await expect(sourceTip).toContainText('Qty follows the schedule unless pinned or overridden by a formula.');
    await expect(sourceTip).toContainText('Unlink keeps the charged 5 days');
    await expect(sourceTip).toContainText(`${symbol}2,500`);
    await sourceInfo.press('Tab');
    await expect(sourceTip).toHaveCount(0);
    await closeModal();

    // Pinned state: state text updates; General previews following via computeBudget.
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

    // Formula wins over a re-link: the formula mark opens General with the
    // stored expression shown directly in the Qty formula input.
    await page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({ type: 'UPDATE_BUDGET_LINE', payload: { id, updates: { source: { kind: 'shootDays' }, qty: 1, qtyOverride: undefined, qtyFormula: 'SHOOT_DAYS * 2' } } });
    }, seeded.lineId);
    await expect(qtyCell).toHaveText('10');
    await expect(qtyCell).toHaveAttribute('aria-description', /Action: Qty formula \/ Open formulas for Set operations day rate/);
    await expect(qtyCell).toHaveAttribute('data-glide-role', 'calculated');
    modal = await openLineFromQtyIcon();
    await expect(modal.locator('[data-line-tab="schedule"], [data-line-tab="formulas"]')).toHaveCount(0);
    await expect(modal.getByRole('combobox', { name: 'Qty formula' })).toHaveValue('SHOOT_DAYS * 2');
    await closeModal();
    expect(await readLine()).toMatchObject({ qty: 10, qtyFormula: 'SHOOT_DAYS * 2', qtyOverride: null });
  });

  test('line General schedule source picker morphs trigger→search, commits selection, cancels on Escape, and info tooltip opens on focus', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });

    const lineId = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const maxOrder = Math.max(0, ...v.rows.map((r: any) => Number(r.order) || 0));
      const days = Array.from({ length: 5 }, (_, i) => ({
        id: b.newId(), type: 'DAYBREAK', containerId: 1, order: maxOrder + i + 1, daybreakCallTime: '08:00',
      }));
      b.dispatch({ type: 'UPDATE_VERSION', payload: { id: v.id, rows: [...v.rows, ...days] } });
      b.dispatch({ type: 'ADD_CAST_MEMBER', payload: { id: '1', name: 'GEORGE' } });
      const account = p.budget.accounts[0];
      const line = b.makeBudgetLine({
        accountId: account.id, description: 'Picker line', qty: 1, rateCents: 10000, unit: 'unit-day',
      });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      return line.id as string;
    });
    const readSource = () => page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const line = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId).lines.find((l: any) => l.id === id);
      return line?.source ?? null;
    }, lineId);

    // Open the line modal — General shows the schedule source picker directly.
    const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(box).toBeTruthy();
    const widths = await renderedWidths(page, '[data-budget-grid]');
    await page.mouse.click(box!.x + widths[0] + widths[1] - 12, box!.y + glideRowCenter(2));
    await expect(page.getByRole('heading', { name: 'Line — Picker line' })).toBeVisible({ timeout: 5000 });
    const modal = page.getByRole('dialog').last();
    await expect(modal.locator('[data-line-tab="general"]')).toHaveAttribute('aria-selected', 'true');
    await expect(modal.locator('[data-line-tab="schedule"], [data-line-tab="formulas"]')).toHaveCount(0);
    const schedule = modal.locator('[data-budget-line-schedule]');
    await expect(schedule).toBeVisible();

    // At rest it is a trigger with the current label; the search input is
    // mounted inert/aria-hidden (no visible combobox, not tabbable).
    const field = schedule.locator('[data-schedule-link-field]');
    const trigger = schedule.locator('[data-budget-source-trigger]');
    const input = schedule.locator('[data-budget-source-picker] [data-search-input]');
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveText('Not linked — manual');
    await expect(trigger).toHaveAttribute('data-budget-source-current', '');
    await expect(trigger).toHaveAttribute('aria-label', 'Link to schedule: Not linked — manual');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(field).toHaveAttribute('data-schedule-link-current', '');
    await expect(schedule.getByRole('combobox')).toHaveCount(0);
    await expect(input).toHaveAttribute('tabindex', '-1');
    await expect(schedule).not.toContainText('Current source:');

    // Keyboard focus on the info button reveals its tooltip; moving focus hides it.
    const info = schedule.getByRole('button', { name: 'About schedule sources' });
    await info.focus();
    const tip = page.locator('[role="tooltip"]:not([hidden])');
    await expect(tip).toBeVisible();
    await expect(tip).toContainText('Not linked — edit Qty manually on General.');
    await expect(tip).toContainText('Choose a source to follow the live schedule');
    await info.press('Tab');
    await expect(tip).toHaveCount(0);

    // Click morphs in place to the focused search combobox (panel portals to body).
    await trigger.click();
    const panel = page.locator('[data-search-panel]');
    await expect(input).toBeFocused();
    await expect(schedule.getByRole('combobox')).toHaveCount(1);
    await expect(input).toHaveAttribute('placeholder', 'Search schedule sources…');
    await expect(panel).toBeVisible();
    // RM-361 picker: collapsed groups carry no header totals/counts.
    for (const [key, label] of [
      ['production-days', 'Production days'],
      ['cast', 'Cast'],
      ['crew', 'Crew'],
      ['locations', 'Locations'],
    ] as const) {
      const group = panel.locator(`[data-search-group="${key}"]`);
      await expect(group).toBeVisible();
      await expect(group).toHaveAttribute('aria-expanded', 'false');
      await expect(group).toContainText(label);
      await expect(group).not.toContainText(/\d/);
    }

    // Escape cancels without changing the source and returns focus to the trigger.
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(schedule.getByRole('combobox')).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveText('Not linked — manual');
    expect(await readSource()).toBeNull();

    // Enter opens it too; single-open accordion + search across categories,
    // then choosing a source commits and updates the resting trigger.
    await trigger.press('Enter');
    await expect(input).toBeFocused();
    await expect(panel.locator('[data-search-group="production-days"]')).toHaveAttribute('aria-expanded', 'false');
    await panel.getByRole('button', { name: 'Expand Cast' }).click();
    await expect(panel.locator('[data-search-group="cast"]')).toHaveAttribute('aria-expanded', 'true');
    await input.fill('GEORGE');
    await expect(panel.locator('[role="option"][data-search-item="shootDays"]')).toHaveCount(0);
    const george = panel.locator('[role="option"][data-search-item="cast:1"]');
    await expect(george).toBeVisible();
    await george.click();
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect.poll(readSource).toEqual({ kind: 'cast', castId: '1' });
    await expect(page.getByRole('heading', { name: 'Line — Picker line' })).toBeVisible();
    await expect(trigger).toHaveText('1. GEORGE');
    await expect(trigger).toHaveAttribute('data-budget-source-current', 'cast:1');
    await expect(trigger).toHaveAttribute('aria-label', 'Link to schedule: 1. GEORGE');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(field).toHaveAttribute('data-schedule-link-current', 'cast:1');
    await expect(schedule.getByRole('combobox')).toHaveCount(0);

    // Reopening a linked line highlights and auto-expands the current category.
    await trigger.click();
    await expect(input).toBeFocused();
    await expect(panel.locator('[data-search-group="cast"]')).toHaveAttribute('aria-expanded', 'true');
    await expect(george).toBeVisible();
    await expect(george).toHaveAttribute('aria-selected', 'true');
    await expect(george).toHaveClass(/ui-item-selected/);
    await input.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveText('1. GEORGE');

    // Unlink still works from the modal: manual trigger, null source, modal open.
    await schedule.getByRole('button', { name: 'Unlink', exact: true }).click();
    await expect.poll(readSource).toBeNull();
    await expect(trigger).toHaveText('Not linked — manual');
    await expect(trigger).toHaveAttribute('data-budget-source-current', '');
    await expect(page.getByRole('heading', { name: 'Line — Picker line' })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Unlink', exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('narrow windows keep all Budget and Cost Report columns, scroll horizontally, and show no hidden-column notice', async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 900 });
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });

    const expectAllColumnsScrollable = async (rootSelector: string) => {
      const widths = await renderedWidths(page, rootSelector);
      expect(widths.length).toBe(10);
      await expect(page.locator(`${rootSelector} [data-budget-responsive-columns]`)).toHaveCount(0);
      await expect(page.getByText(/Hidden at this width|scroll sideways to see the rest/)).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Show all columns', exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Fit to width', exact: true })).toHaveCount(0);
      const scroller = page.locator(`${rootSelector} .dvn-scroller`).first();
      const metrics = await scroller.evaluate(el => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
      expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
      // The horizontal scroller actually reaches the clipped columns.
      await scroller.evaluate((el) => { el.scrollLeft = 160; });
      await expect.poll(async () => scroller.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
    };

    await expectAllColumnsScrollable('[data-budget-grid]');
    await page.locator('[data-presence-anchor="nav:subtab:cost"]').click();
    await expect(page.locator('[data-cost-report]')).toBeVisible({ timeout: 5000 });
    await expectAllColumnsScrollable('[data-cost-report]');
  });
});

/**
 * Budget grid interaction wave: row keyboard chords, shared feedback across
 * Budget/Cost, and the icon-only glyph hover copy.
 */
test.describe('Budget grid shortcuts, feedback and glyph tooltips', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  async function openFeature(page: Page) {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
  }

  async function gridPoint(page: Page, col: number, row: number) {
    const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(box).toBeTruthy();
    const widths = await renderedWidths(page, '[data-budget-grid]');
    const left = box!.x + widths.slice(0, col).reduce((sum, width) => sum + width, 0);
    return { x: left + widths[col] / 2, y: box!.y + glideRowCenter(row), left, width: widths[col], box: box! };
  }

  test('row keyboard chords: Alt+Shift+Enter duplicates, Alt+Delete confirms, Shift+F10 opens menu, repeat/locked guards, plain Delete clears', async ({ page }) => {
    await openFeature(page);
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const account = b.getProject().budget.accounts[0];
      const line = b.makeBudgetLine({ accountId: account.id, description: 'Shortcut line', qty: 7, rateCents: 10000, unit: 'unit-each' });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
    });
    const readLines = () => page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
      return {
        lines: (v.lines || []).map((l: any) => ({ id: l.id, description: l.description, qty: l.qty })),
        pastCount: b.pastCount(),
      };
    });
    const before = await readLines();
    const qty = await gridPoint(page, 2, 2);
    const focusQtyCell = async () => {
      const t0 = await page.evaluate(() => Date.now());
      await page.waitForFunction((t) => Date.now() - t >= 650, t0, { polling: 50 });
      await page.mouse.click(qty.x, qty.y);
      await waitForGlideCellSelected(page, glideCellId(2, 2));
    };
    await focusQtyCell();

    // Plain Delete still clears the focused cell only (Qty → 0).
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await readLines()).lines.find(l => l.description === 'Shortcut line')?.qty).toBe(0);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readLines()).lines.find(l => l.description === 'Shortcut line')?.qty).toBe(7);
    await focusQtyCell();

    // Alt/Option+Shift+Enter duplicates the focused line.
    await page.keyboard.press('Alt+Shift+Enter');
    await expect.poll(async () => (await readLines()).lines.length).toBe(before.lines.length + 1);
    const duplicated = await readLines();
    expect(duplicated.lines.map(l => l.description)).toContain('Shortcut line (copy)');
    expect(duplicated.pastCount).toBe(before.pastCount + 1);

    // Repeat keydown never duplicates a second time.
    await page.evaluate(() => {
      const target = (document.querySelector('[data-budget-grid] canvas[data-testid="data-grid-canvas"]') as HTMLElement | null)
        ?? (document.activeElement as HTMLElement | null) ?? document.body;
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', altKey: true, shiftKey: true, repeat: true, bubbles: true, cancelable: true }));
    });
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
    expect((await readLines()).lines.length).toBe(duplicated.lines.length);
    await focusQtyCell();

    // Alt/Option+Delete (and Alt+Backspace) open the existing delete confirmation; Esc cancels.
    await page.keyboard.press('Alt+Delete');
    let dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Delete line?');
    await expect(dialog).toContainText(/will be removed\. Undo is available\./);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect((await readLines()).lines.length).toBe(duplicated.lines.length);
    await focusQtyCell();
    await page.keyboard.press('Alt+Backspace');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Shift+F10 / ContextMenu key open the row context menu at the selected cell; Esc closes.
    await focusQtyCell();
    await page.keyboard.press('Shift+F10');
    const menu = page.getByLabel('Context menu');
    await expect(menu).toBeVisible();
    await expect(menu).toContainText('Duplicate line');
    await expect(menu).toContainText('Delete line');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await focusQtyCell();
    await page.evaluate(() => {
      const target = (document.querySelector('[data-budget-grid] canvas[data-testid="data-grid-canvas"]') as HTMLElement | null)
        ?? (document.activeElement as HTMLElement) ?? document.body;
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', code: 'ContextMenu', bubbles: true, cancelable: true }));
    });
    await expect(menu).toBeVisible();
    await expect(menu).toContainText('Duplicate line');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);

    // Locked version: duplicate/delete chords are no-ops and open no dialog.
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      b.dispatch({ type: 'LOCK_BUDGET_VERSION', payload: { id: p.budget.activeVersionId } });
    });
    await expect.poll(async () => page.evaluate(() => (window as any).__lemonSchedule.budgetSummary().locked)).toBe(true);
    await focusQtyCell();
    await page.keyboard.press('Alt+Shift+Enter');
    await page.keyboard.press('Alt+Delete');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(async () => (await readLines()).lines.length).toBe(duplicated.lines.length);
  });

  test('single-cell Delete/Backspace/Clear resets Groups, Fringes, Unit, Rate, X and Description with undo (RM-442)', async ({ page }) => {
    await openFeature(page);
    const lineId = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const fringe = { id: 'fr-tax', name: 'Tax', calc: 'percent', percent: 10 };
      b.dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'fringes', value: [fringe] } });
      const account = p.budget.accounts[0];
      const line = b.makeBudgetLine({
        accountId: account.id, description: 'Clear target', qty: 3, rateCents: 12500,
        multiplier: 2, unit: 'unit-each', fringes: [fringe.id], groups: ['grp-atl'],
      });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      return line.id as string;
    });
    const readLine = () => page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
      const stored = v.lines.find((l: any) => l.id === id);
      return {
        description: stored?.description ?? null,
        unit: stored?.unit ?? null,
        rateCents: stored?.rateCents ?? null,
        multiplier: stored?.multiplier ?? null,
        fringes: stored?.fringes ?? null,
        groups: stored?.groups ?? null,
        pastCount: b.pastCount(),
      };
    }, lineId);
    const select = async (col: number) => {
      const point = await gridPoint(page, col, 2);
      await page.mouse.click(point.x, point.y);
      await waitForGlideCellSelected(page, glideCellId(col, 2));
      return point;
    };
    const undo = async () => {
      await page.evaluate(() => (window as any).__lemonSchedule.undo());
    };

    // Unit: Delete resets to the canonical Day unit (one undo).
    await select(3);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await readLine()).unit).toBe('unit-day');
    await undo();
    await expect.poll(async () => (await readLine()).unit).toBe('unit-each');

    // Fringes: Backspace clears the assignment to empty without touching the library.
    await select(7);
    await page.keyboard.press('Backspace');
    await expect.poll(async () => (await readLine()).fringes).toEqual([]);
    await undo();
    await expect.poll(async () => (await readLine()).fringes).toEqual(['fr-tax']);

    // Groups: context-menu Clear sets the same empty assignment.
    const groupPoint = await select(8);
    await page.mouse.click(groupPoint.x, groupPoint.y, { button: 'right' });
    await page.getByLabel('Context menu').getByText('Clear', { exact: true }).click();
    await expect.poll(async () => (await readLine()).groups).toEqual([]);
    await undo();
    await expect.poll(async () => (await readLine()).groups).toEqual(['grp-atl']);

    // Rate: Delete resets to 0.
    await select(4);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await readLine()).rateCents).toBe(0);
    await undo();
    await expect.poll(async () => (await readLine()).rateCents).toBe(12500);

    // X/Mult: Backspace resets to 1.
    await select(5);
    await page.keyboard.press('Backspace');
    await expect.poll(async () => (await readLine()).multiplier).toBe(1);
    await undo();
    await expect.poll(async () => (await readLine()).multiplier).toBe(2);

    // Description: context-menu Clear empties the text only, keeping the line.
    const descPoint = await select(1);
    await page.mouse.click(descPoint.x, descPoint.y, { button: 'right' });
    await page.getByLabel('Context menu').getByText('Clear', { exact: true }).click();
    await expect.poll(async () => (await readLine()).description).toBe('');
    const after = await readLine();
    expect(after.pastCount).toBeGreaterThan(0);
    await undo();
    await expect.poll(async () => (await readLine()).description).toBe('Clear target');
  });

  test('add-below and Alt+Delete keep the keyboard target on the intended line (RM-436)', async ({ page }) => {
    await openFeature(page);
    const ids = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const [account, otherAccount] = p.budget.accounts;
      const add = (accountId: string, description: string, qty: number, sort: number) => {
        const line = b.makeBudgetLine({ accountId, description, qty, rateCents: 100, unit: 'unit-each', sort });
        b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
        return line.id as string;
      };
      return {
        accountId: account.id as string,
        otherAccountId: otherAccount.id as string,
        alpha: add(account.id, 'Alpha', 11, 0),
        bravo: add(account.id, 'Bravo', 22, 1),
        charlie: add(account.id, 'Charlie', 33, 2),
        other: add(otherAccount.id, 'Other account', 44, 0),
      };
    });
    const readLines = () => page.evaluate(({ accountId, otherAccountId }) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
      const all = [...(v?.lines || [])];
      const inAccount = (id: string) => all
        .filter((l: any) => l.accountId === id)
        .sort((a: any, b: any) => a.sort - b.sort)
        .map((l: any) => ({ id: l.id as string, description: l.description as string, qty: l.qty as number }));
      return { account: inAccount(accountId), other: inAccount(otherAccountId), total: all.length };
    }, ids);
    const expectRenderedOrder = async (descriptions: string[]) => {
      for (let i = 0; i < descriptions.length; i += 1) {
        await expect(page.locator(`#${glideCellId(1, 2 + i)}`)).toContainText(descriptions[i]);
      }
    };
    const expectAccount = async (expected: string[]) => {
      await expect.poll(async () => (await readLines()).account.map(l => l.description)).toEqual(expected);
      const state = await readLines();
      expect(state.account.every(l => l.id !== ids.other)).toBe(true);
      expect(state.other.map(l => l.id)).toEqual([ids.other]);
      expect(state.total).toBe(expected.length + 1);
    };
    const base = ['Alpha', 'Bravo', 'Charlie'];
    const clickGrid = async (point: { x: number; y: number }, opts?: { button: 'right' }) => {
      const t0 = await page.evaluate(() => Date.now());
      await page.waitForFunction((t) => Date.now() - t >= 550, t0, { polling: 50 });
      await page.mouse.click(point.x, point.y, opts);
    };

    // Shift+Enter on the middle line inserts immediately below it in the same account.
    const bravoDesc = await gridPoint(page, 1, 3);
    await clickGrid(bravoDesc);
    await waitForGlideCellSelected(page, glideCellId(1, 3));
    await page.keyboard.press('Shift+Enter');
    await expectAccount(['Alpha', 'Bravo', 'New Line', 'Charlie']);
    await expectRenderedOrder(['Alpha', 'Bravo', 'New Line', 'Charlie']);
    expect((await readLines()).account[2].id).not.toBe(ids.bravo);
    await waitForGlideCellSelected(page, glideCellId(1, 4));
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expectAccount(base);
    await expectRenderedOrder(base);

    // Right-clicking a line other than the selected one attaches Add line below
    // to the RIGHT-CLICKED line, not the stale selection.
    const alphaDesc = await gridPoint(page, 1, 2);
    await clickGrid(alphaDesc);
    await waitForGlideCellSelected(page, glideCellId(1, 2));
    const bravoQty = await gridPoint(page, 2, 3);
    await clickGrid(bravoQty, { button: 'right' });
    await page.getByLabel('Context menu').getByText('Add line below', { exact: true }).click();
    await expectAccount(['Alpha', 'Bravo', 'New Line', 'Charlie']);
    await expectRenderedOrder(['Alpha', 'Bravo', 'New Line', 'Charlie']);
    await waitForGlideCellSelected(page, glideCellId(1, 4));
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expectAccount(base);
    await expectRenderedOrder(base);

    // Alt+Delete confirms, keeps the Qty column on the NEXT line, and the next
    // keyboard action (duplicate) acts on that line — not the deleted one.
    const confirmDelete = async (description: string) => {
      const dialog = page.getByRole('dialog').last();
      await expect(dialog).toContainText('Delete line?');
      await expect(dialog).toContainText(`“${description}” will be removed.`);
      await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    };
    const bravoQtyCell = await gridPoint(page, 2, 3);
    await clickGrid(bravoQtyCell);
    await waitForGlideCellSelected(page, glideCellId(2, 3));
    await page.keyboard.press('Alt+Delete');
    await confirmDelete('Bravo');
    await expectAccount(['Alpha', 'Charlie']);
    await expect(page.locator(`#${glideCellId(2, 3)}`)).toContainText('33');
    await waitForGlideCellSelected(page, glideCellId(2, 3));
    await page.keyboard.press('Alt+Shift+Enter');
    await expectAccount(['Alpha', 'Charlie', 'Charlie (copy)']);
    await expectRenderedOrder(['Alpha', 'Charlie', 'Charlie (copy)']);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expectAccount(['Alpha', 'Charlie']);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expectAccount(base);
    await expectRenderedOrder(base);

    // Deleting the LAST line falls back to the PREVIOUS line in the same column;
    // the next keyboard action duplicates that previous line.
    const charlieQtyCell = await gridPoint(page, 2, 4);
    await clickGrid(charlieQtyCell);
    await waitForGlideCellSelected(page, glideCellId(2, 4));
    await page.keyboard.press('Alt+Delete');
    await confirmDelete('Charlie');
    await expectAccount(['Alpha', 'Bravo']);
    await expect(page.locator(`#${glideCellId(2, 3)}`)).toContainText('22');
    await waitForGlideCellSelected(page, glideCellId(2, 3));
    await page.keyboard.press('Alt+Shift+Enter');
    await expectAccount(['Alpha', 'Bravo', 'Bravo (copy)']);
    await expectRenderedOrder(['Alpha', 'Bravo', 'Bravo (copy)']);

    // Scrolled sheet: deleting the top-visible last line of an account falls
    // back to the previous line just above the viewport and scrolls up only
    // that one row so the selected cell is visible; a context-menu delete in
    // place never repositions the viewport.
    const scroller = page.locator('[data-budget-grid] .dvn-scroller').first();
    const scrollTo = async (top: number) => {
      await scroller.evaluate((el, y) => {
        el.scrollTop = y;
        el.dispatchEvent(new Event('scroll', { bubbles: true }));
      }, top);
      await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBe(top);
    };
    const scrolledPoint = async (col: number, row: number) => {
      const pt = await gridPoint(page, col, row);
      const st = await scroller.evaluate(el => el.scrollTop);
      return { x: pt.x, y: pt.y - st };
    };
    // RM-472: the sticky category+account band occupies two rows, so row 4
    // becomes the first visible body row below it at scrollTop two rows.
    await scrollTo(2 * GLIDE_ROW_HEIGHT);
    const copyQty = await scrolledPoint(2, 4);
    await clickGrid(copyQty);
    await waitForGlideCellSelected(page, glideCellId(2, 4));
    expect(await scroller.evaluate(el => el.scrollTop)).toBe(2 * GLIDE_ROW_HEIGHT);
    await page.keyboard.press('Alt+Delete');
    await confirmDelete('Bravo (copy)');
    await expectAccount(['Alpha', 'Bravo']);
    // Row 3 becomes visible just below the pinned band, scrolling up one row.
    await expect.poll(async () => scroller.evaluate(el => el.scrollTop)).toBe(1 * GLIDE_ROW_HEIGHT);
    await waitForGlideCellSelected(page, glideCellId(2, 3));

    // At the top only the category heading pins (one row), so row 2 is clear.
    await scrollTo(0);
    const alphaQty = await scrolledPoint(2, 2);
    await clickGrid(alphaQty);
    await waitForGlideCellSelected(page, glideCellId(2, 2));
    const scrollBeforeContextDelete = await scroller.evaluate(el => el.scrollTop);
    await clickGrid(alphaQty, { button: 'right' });
    await page.getByLabel('Context menu').getByText('Delete line', { exact: true }).click();
    await confirmDelete('Alpha');
    await expectAccount(['Bravo']);
    expect(await scroller.evaluate(el => el.scrollTop)).toBe(scrollBeforeContextDelete);
    await waitForGlideCellSelected(page, glideCellId(2, 2));
  });

  test('one floating alert: Budget invalid clears on Cost switch, Cost ETC rejection anchors at the cell, switch back clears', async ({ page }) => {
    await openFeature(page);
    const lineId = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const account = b.getProject().budget.accounts[0];
      const line = b.makeBudgetLine({ accountId: account.id, description: 'Feedback line', qty: 2, rateCents: 10000, unit: 'unit-each' });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      return line.id as string;
    });

    // Budget invalid edit shows one floating alert.
    const qtyPoint = await gridPoint(page, 2, 2);
    const editor = await openGlideCellEditor(page, { x: qtyPoint.x, y: qtyPoint.y }, glideCellId(2, 2));
    await editor.fill('abc');
    await editor.press('Enter');
    const alert = page.getByRole('alert');
    await expect(alert).toHaveCount(1);
    await expect(alert).toContainText(/Qty .* rejected/i);
    await expect(page.locator('[data-budget-feedback="error"]')).toHaveCount(1);

    // Switching to Cost Report clears the shared feedback card.
    await page.locator('[data-presence-anchor="nav:subtab:cost"]').click();
    await expect(page.locator('[data-cost-report]')).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('alert')).toHaveCount(0);

    // Cost ETC rejection: exactly one alert, anchored below (or above) the cell.
    const costScroller = page.locator('[data-cost-report] .dvn-scroller').first();
    const costBox = await costScroller.boundingBox();
    expect(costBox).toBeTruthy();
    const costWidths = await renderedWidths(page, '[data-cost-report]');
    expect(costWidths.length).toBe(10);
    const etcX = costBox!.x + costWidths.slice(0, 5).reduce((sum, width) => sum + width, 0) + costWidths[5] / 2;
    const cellTop = costBox!.y + GLIDE_HEADER_HEIGHT + 2 * GLIDE_ROW_HEIGHT;
    const cellBottom = cellTop + GLIDE_ROW_HEIGHT;
    await page.mouse.click(etcX, cellTop + 13);
    await waitForGlideCellSelected(page, glideCellId(5, 2));
    await page.keyboard.type('bad');
    const costEditor = page.locator('#portal textarea, #portal input').first();
    await expect(costEditor).toHaveValue('bad');
    await costEditor.press('Enter');
    const costAlert = page.getByRole('alert');
    await expect(costAlert).toHaveCount(1);
    await expect(costAlert).toContainText(/ETC .* rejected/i);
    const cardBox = await costAlert.boundingBox();
    expect(cardBox).toBeTruthy();
    const anchoredBelow = Math.abs(cardBox!.y - (cellBottom + 6)) < 30;
    const anchoredAbove = Math.abs((cardBox!.y + cardBox!.height) - (cellTop - 6)) < 30;
    expect(anchoredBelow || anchoredAbove).toBe(true);

    // Switching back to Budget clears the Cost message too.
    await page.locator('[data-presence-anchor="nav:subtab:budget"]').click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(await page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const line = p.budget.versions.find((v: any) => v.id === p.budget.activeVersionId).lines.find((l: any) => l.id === id);
      return { qty: line?.qty ?? null, etcCents: line?.etcCents ?? null };
    }, lineId)).toEqual({ qty: 2, etcCents: null });
  });

  test('incomplete totals flag appears for formula errors in Budget, filtered and Cost views plus the breakdown note', async ({ page }) => {
    await openFeature(page);
    const seeded = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const account = b.getProject().budget.accounts[0];
      const healthy = b.makeBudgetLine({
        accountId: account.id, description: 'Healthy line', qty: 2, rateCents: 10000, unit: 'unit-each', sort: 0,
      });
      const broken = b.makeBudgetLine({
        accountId: account.id, description: 'Broken line', qty: 1, rateCents: 10000, unit: 'unit-each', sort: 1,
      });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: healthy });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: broken });
      return { healthyId: healthy.id, brokenId: broken.id };
    });
    const summary = page.locator('[data-budget-summary]');
    const incomplete = page.locator('[data-budget-summary-incomplete="true"]');
    const note = page.locator('[data-budget-summary-incomplete-note]');
    const titleText = 'Totals exclude 1 line with formula errors — fix the flagged cells';

    await expect(summary).toBeVisible();
    await expect(summary).toHaveAttribute('data-budget-summary-mode', 'budget');
    await expect(page.locator('[data-budget-summary-incomplete]')).toHaveCount(0);
    await expect(note).toHaveCount(0);

    // A persisted formula error (stale LINK_QTY with no schedule source) marks totals incomplete.
    await page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({ type: 'UPDATE_BUDGET_LINE', payload: { id, updates: { qtyFormula: 'LINK_QTY' } } });
    }, seeded.brokenId);
    await expect(incomplete).toBeVisible();
    await expect(incomplete).toHaveAttribute('data-budget-summary-incomplete-count', '1');
    await expect(incomplete).toHaveAttribute('aria-label', titleText);
    await expect(incomplete).toHaveAttribute('title', titleText);
    await expect(incomplete).toContainText('Incomplete');
    // Visible directly in the summary bar — no breakdown needed.
    await expect(page.locator('[data-budget-summary-breakdown]')).toHaveCount(0);

    // The expanded breakdown repeats the exact note.
    await summary.getByRole('button', { name: 'Show breakdown' }).click();
    await expect(note).toBeVisible();
    await expect(note).toHaveText(titleText);

    // Filtering to only the healthy line still keeps the whole-budget flag.
    await page.locator('[data-glide-filter-root] [data-morph-search-trigger]').click();
    const filterInput = page.locator('[data-glide-filter-root] input[placeholder="Filter the budget…"]');
    await filterInput.fill('Healthy');
    await expect(page.locator('[data-budget-filtered]')).toBeVisible();
    await expect(page.locator('[data-budget-summary-scope]')).toContainText(/Filtered view.*totals remain the whole budget/);
    await expect(incomplete).toBeVisible();
    await expect(incomplete).toHaveAttribute('data-budget-summary-incomplete-count', '1');
    await filterInput.fill('');
    await expect(page.locator('[data-budget-filtered]')).toHaveCount(0);

    // Cost Report shares the canonical incomplete flag and breakdown note.
    await page.locator('[data-presence-anchor="nav:subtab:cost"]').click();
    await expect(page.locator('[data-cost-report]')).toBeVisible({ timeout: 5000 });
    await expect(summary).toHaveAttribute('data-budget-summary-mode', 'cost');
    await expect(incomplete).toBeVisible();
    await expect(incomplete).toHaveAttribute('data-budget-summary-incomplete-count', '1');
    await expect(incomplete).toHaveAttribute('aria-label', titleText);
    await summary.getByRole('button', { name: 'Show breakdown' }).click();
    await expect(note).toBeVisible();
    await expect(note).toHaveText(titleText);

    // Undo removes the stale formula and clears the indicator + note live.
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect(page.locator('[data-budget-summary-incomplete]')).toHaveCount(0);
    await expect(note).toHaveCount(0);
  });

  test('glyph-only tooltips show source + count / formula expression, hide over the cell body, and all three glyphs sit trailing/right', async ({ page }) => {
    await openFeature(page);
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const maxOrder = Math.max(0, ...v.rows.map((r: any) => Number(r.order) || 0));
      const days = Array.from({ length: 5 }, (_, i) => ({
        id: b.newId(), type: 'DAYBREAK', containerId: 1, order: maxOrder + i + 1, daybreakCallTime: '08:00',
      }));
      b.dispatch({ type: 'UPDATE_VERSION', payload: { id: v.id, rows: [...v.rows, ...days] } });
      const account = p.budget.accounts[0];
      const lines = [
        b.makeBudgetLine({ accountId: account.id, description: 'Following line', qty: 1, rateCents: 10000, unit: 'unit-day', source: { kind: 'shootDays' }, sort: 0 }),
        b.makeBudgetLine({ accountId: account.id, description: 'Pinned line', qty: 1, qtyOverride: 2, rateCents: 10000, unit: 'unit-day', source: { kind: 'shootDays' }, sort: 1 }),
        b.makeBudgetLine({ accountId: account.id, description: 'Formula line', qty: 1, rateCents: 10000, unit: 'unit-day', qtyFormula: 'SHOOT_DAYS * 2', sort: 2 }),
      ];
      for (const line of lines) b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
    });

    const tooltipPoint = async (row: number) => {
      const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
      expect(box).toBeTruthy();
      const widths = await renderedWidths(page, '[data-budget-grid]');
      const left = box!.x + widths.slice(0, 2).reduce((sum, width) => sum + width, 0);
      return {
        x: left + widths[2] - 12,
        y: box!.y + glideRowCenter(row),
        bodyX: left + widths[2] / 2,
      };
    };
    const hover = async (row: number, body = false) => {
      const p = await tooltipPoint(row);
      await page.mouse.move(body ? p.bodyX : p.x, p.y);
    };

    // Linked row: two-line title + capitalized readable source (no duplicate count),
    // hidden over the cell body (hover-only semantics).
    await hover(2);
    const followingTip = page.locator('[data-budget-glyph-tooltip="link"]');
    await expect(followingTip).toBeVisible({ timeout: 3000 });
    await expect(followingTip.locator('[data-glyph-tooltip-title]')).toHaveText('Following schedule');
    await expect(followingTip.locator('[data-glyph-tooltip-title]')).toHaveCSS('text-transform', 'none');
    await expect(followingTip.locator('[data-glyph-tooltip-detail]')).toContainText('Production days — set operations');
    await expect(followingTip.locator('[data-glyph-tooltip-detail]')).toHaveText('Production days — set operations');
    const followingCopy = await followingTip.innerText();
    expect(followingCopy).not.toMatch(/\d+ days?|From the schedule|Delete to unpin/);
    await hover(2, true);
    await expect(followingTip).toHaveCount(0);

    // Pinned row: pinned quantity with the source and both actual/schedule counts.
    await hover(3);
    const pinnedTip = page.locator('[data-budget-glyph-tooltip="pin"]');
    await expect(pinnedTip).toBeVisible({ timeout: 3000 });
    await expect(pinnedTip.locator('[data-glyph-tooltip-title]')).toHaveText('Pinned quantity');
    await expect(pinnedTip.locator('[data-glyph-tooltip-detail]')).toContainText('Production days — set operations');
    await expect(pinnedTip.locator('[data-glyph-tooltip-detail]')).toContainText('schedule 5 days');
    const pinnedCopy = await pinnedTip.innerText();
    expect(pinnedCopy).not.toMatch(/Delete to unpin|Pinned at/);
    await hover(3, true);
    await expect(pinnedTip).toHaveCount(0);

    // Formula row: literal 'Formula' title + matched expression, hovered only
    // at the trailing Σ lane.
    await hover(4);
    const formulaTip = page.locator('[data-budget-glyph-tooltip="formula"]');
    await expect(formulaTip).toBeVisible({ timeout: 3000 });
    await expect(formulaTip.locator('[data-glyph-tooltip-title]')).toHaveText('Formula');
    await expect(formulaTip.locator('[data-glyph-tooltip-title]')).toHaveCSS('text-transform', 'none');
    await expect(formulaTip.locator('[data-glyph-tooltip-expression]')).toHaveText('=SHOOT_DAYS * 2');
    const formulaCopy = await formulaTip.innerText();
    expect(formulaCopy).not.toMatch(/From the schedule|Delete to unpin/);
    await hover(4, true);
    await expect(formulaTip).toHaveCount(0);
  });
});

async function inspectorGlobal(page: Page, symbol: string) {
  return page.evaluate(key => (window as any).__lemonSchedule.getProject().budget.globals.find((g: any) => g.symbol === key), symbol);
}

async function inspectorCell(page: Page, kind: string, name: string | number, col: number, action: 'tick' | 'edit' | 'info' | 'menu' = 'tick') {
  const selector = `[data-budget-inspector] [data-budget-library-table="${kind}"]`;
  const root = page.locator(selector);
  const scroller = root.locator('.dvn-scroller').first();
  await scroller.scrollIntoViewIfNeeded();
  const row = typeof name === 'number' ? name : await page.evaluate(({ kind, name }) => {
    const budget = (window as any).__lemonSchedule.getProject().budget;
    const entries = budget[kind].filter((item: any) => kind !== 'globals' || !item.system);
    return entries.findIndex((item: any) => (item.symbol || item.name) === name);
  }, { kind, name });
  expect(row).toBeGreaterThanOrEqual(0);
  const widths = await renderedWidths(page, selector);
  const box = (await scroller.boundingBox())!;
  const x = box.x + widths.slice(0, col).reduce((a, b) => a + b, 0) + (action === 'info' ? widths[col] - 12 : widths[col] / 2);
  const y = box.y + glideRowCenter(row);
  await page.mouse.move(x, y);
  if (action === 'menu') await page.mouse.click(x, y, { button: 'right' });
  else if (action === 'edit') await page.mouse.dblclick(x, y);
  else await page.mouse.click(x, y);
  return page.locator('#portal input, #portal textarea').first();
}

test.describe('Budget inspector, explicit creation and estimated credits (RM-446, RM-334 E)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('inspector toggles version inclusion, adds and deletes assigned fringes, and gross/credits/net reconcile', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });

    const seeded = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const budget = p.budget;
      const account = budget.accounts[0];
      const groups = [
        ...(budget.groups || []),
        { id: 'g-optional', name: 'Optional', color: '#f59e0b' },
        { id: 'g-rebate', name: 'Rebate Eligible', color: '#10b981' },
      ];
      b.dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'groups', value: groups } });
      const eligible = b.makeBudgetLine({
        accountId: account.id, description: 'Eligible build', unit: 'unit-each', qty: 1, rateCents: 600000,
        groups: ['g-rebate'], sort: 0,
      });
      const other = b.makeBudgetLine({
        accountId: account.id, description: 'Other cost', unit: 'unit-each', qty: 1, rateCents: 400000, sort: 1,
      });
      for (const line of [eligible, other]) b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      b.dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'markups', value: [
        ...(budget.markups || []).filter((m: any) => m.name !== 'Contingency'),
        {
          id: 'm-credit', name: 'Estimated rebate', kind: 'credit', calc: 'percent', percent: 30,
          appliesTo: { groups: ['g-rebate'] }, estimatedIncentive: true, sort: 1,
        },
      ] } });
      return { eligibleId: eligible.id, otherId: other.id };
    });
    await expect.poll(async () => page.evaluate(() => (window as any).__lemonSchedule.budgetSummary().totals.estimatedIncentiveCents))
      .toBe(-180000);

    // E: summary shows gross, estimated incentives and net; actuals compare to gross.
    const summary = page.locator('[data-budget-summary]');
    await expect(summary.locator('[data-budget-summary-headline]')).toContainText('Net estimate');
    await expect(summary.locator('[data-budget-summary-metric="gross"]')).toContainText('10,000');
    await expect(summary.locator('[data-budget-summary-metric="incentives"]')).toContainText('1,800');
    await page.locator('[data-budget-summary-toggle]').click();
    await expect(page.locator('[data-budget-summary-line="gross"]')).toContainText('10,000');
    await expect(page.locator('[data-budget-summary-line="incentives"]')).toContainText('1,800');
    await expect(page.locator('[data-budget-summary-line="net"]')).toContainText('8,200');
    await page.locator('[data-presence-anchor="nav:subtab:cost"]').click();
    await expect(page.locator('[data-budget-summary]')).toContainText('Budget (gross)');
    await page.locator('[data-budget-summary-toggle]').click();
    await expect(page.locator('[data-budget-summary-line="budget"]')).toContainText('Budget (gross)');
    await expect(page.locator('[data-budget-summary-scope]')).toContainText('Spend basis: gross budget');
    await page.locator('[data-presence-anchor="nav:subtab:budget"]').click();

    // RM-446: inspector opens beside the sheet; Line owns assignment, Version owns inclusion.
    await page.locator('[data-budget-inspector-toggle]').click();
    const inspector = page.locator('[data-budget-inspector="side"]');
    await expect(inspector).toBeVisible();


    // Select the eligible line in the sheet (row 2, category/account rows above).
    const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(box).toBeTruthy();
    const widths = await renderedWidths(page, '[data-budget-grid]');
    await page.mouse.click(box!.x + widths[0] + widths[1] / 2, box!.y + glideRowCenter(2));
    await expect(inspector.locator('[data-budget-inspector-selected-line]')).toContainText('Eligible build');
    await expect(inspector.locator('[data-budget-inspector-selected-line]')).toContainText('6,000');

    // Assign Optional only to the selected line (Line tab), then exclude Optional in Version.
    await inspectorCell(page, 'groups', 0, 0);
    await expect.poll(async () => page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
      return v.lines.find((l: any) => l.id === id)?.groups || [];
    }, seeded.eligibleId)).toEqual(['g-rebate', 'g-optional']);
    await inspector.getByText('Version', { exact: true }).click();
    await inspectorCell(page, 'groups', 'Optional', 0);
    await expect.poll(async () => page.evaluate(() => (window as any).__lemonSchedule.budgetSummary().totals.netTotalCents)).toBe(400000);
    await expect.poll(async () => page.evaluate(() => (window as any).__lemonSchedule.budgetSummary().totals.estimatedIncentiveCents)).toBe(0);
    const excludedLines = await page.evaluate(() => (window as any).__lemonSchedule.budgetSummary().lines);
    expect(excludedLines).toBe(2);
    // Undo restores membership and inclusion in one step each (two edits, two undos).
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => page.evaluate(() => (window as any).__lemonSchedule.budgetSummary().totals.estimatedIncentiveCents)).toBe(-180000);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
      return v.lines.find((l: any) => l.id === id)?.groups || [];
    }, seeded.eligibleId)).toEqual(['g-rebate']);

    // Creation and direct assignment form one undo entry. Escape leaves the real row.
    await inspector.getByText('Line', { exact: true }).click();
    const editor = page.locator('#portal input, #portal textarea').first();
    await inspector.getByRole('button', { name: 'New fringe' }).click();
    await expect(editor).toHaveValue(/New Fringe/);
    await editor.press('Escape');
    const assigned = () => page.evaluate(id => {
      const budget = (window as any).__lemonSchedule.getProject().budget;
      const line = budget.versions.find((v: any) => v.id === budget.activeVersionId).lines.find((l: any) => l.id === id);
      const fringe = budget.fringes.find((f: any) => f.name === 'New Fringe');
      return fringe && { assigned: line.fringes.includes(fringe.id), percent: fringe.percent };
    }, seeded.eligibleId);
    await expect.poll(assigned).toEqual({ assigned: true, percent: 0 });
    await inspectorCell(page, 'fringes', 'New Fringe', 1, 'menu');
    await page.getByText('Delete New Fringe', { exact: true }).click();
    await page.getByRole('dialog').last().getByRole('button', { name: /Confirm|Delete|OK/i }).last().click();
    await expect.poll(assigned).toBeUndefined();
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(assigned).toEqual({ assigned: true, percent: 0 });
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(assigned).toBeUndefined();

    await inspector.getByText('Version', { exact: true }).click();
    await inspector.getByRole('button', { name: 'New group' }).click();
    await expect(editor).toHaveValue(/New Group/);
    await editor.fill('Camera tests');
    await editor.press('Enter');
    await expect.poll(() => page.evaluate(() => (window as any).__lemonSchedule.getProject().budget.groups.at(-1).name)).toBe('Camera tests');

    await inspector.getByText('Globals', { exact: true }).click();
    await inspector.getByRole('button', { name: 'Add global' }).click();
    await expect(editor).toBeVisible();
    await editor.fill('EXTRA_DAYS');
    await editor.press('Enter');
    await expect.poll(() => inspectorGlobal(page, 'EXTRA_DAYS')).toMatchObject({ value: 0 });
    const valueField = await inspectorCell(page, 'globals', 'EXTRA_DAYS', 1, 'edit');
    await valueField.fill('7');
    await valueField.press('Enter');
    await expect.poll(async () => page.evaluate(() => {
      const g = ((window as any).__lemonSchedule.getProject().budget.globals || []).find((x: any) => x.symbol === 'EXTRA_DAYS');
      return g?.value ?? null;
    })).toBe(7);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(() => inspectorGlobal(page, 'EXTRA_DAYS')).toMatchObject({ value: 0 });
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => page.evaluate(() => ((window as any).__lemonSchedule.getProject().budget.globals || []).some((x: any) => x.symbol === 'EXTRA_DAYS'))).toBe(false);
  });

  test('Fringes picker keeps the first typed letter, highlights the first match and commits on the next Enter (RM-464)', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
    const lineId = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const account = p.budget.accounts.find((a: any) => a.name.includes('Cast')) ?? p.budget.accounts[0];
      b.dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'fringes', value: [
        { id: 'fr-per', name: 'Per diem', calc: 'flat', amountCents: 5000 },
        { id: 'fr-emp', name: 'Employer tax', calc: 'percent', percent: 10 },
      ] } });
      const line = b.makeBudgetLine({ accountId: account.id, description: 'Picker line', qty: 1, rateCents: 1000, unit: 'unit-each' });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      return line.id as string;
    });
    await expect.poll(async () => page.evaluate(() => {
      const cell = [...document.querySelectorAll('[data-budget-grid] [role="gridcell"]')]
        .find(el => (el.textContent || '').includes('Picker line'));
      return cell ? Number(cell.id.split('-').pop()) : -1;
    })).toBeGreaterThanOrEqual(0);
    const row = await page.evaluate(() => {
      const cell = [...document.querySelectorAll('[data-budget-grid] [role="gridcell"]')]
        .find(el => (el.textContent || '').includes('Picker line'));
      return cell ? Number(cell.id.split('-').pop()) : -1;
    });
    const grid = page.locator('[data-budget-grid] .dvn-scroller').first();
    const box = (await grid.boundingBox())!;
    const widths = await renderedWidths(page, '[data-budget-grid]');
    const x = box.x + widths.slice(0, 7).reduce((sum, width) => sum + width, 0) + widths[7] / 2;
    const y = box.y + glideRowCenter(row);
    await page.mouse.click(x, y);
    await waitForGlideCellSelected(page, glideCellId(7, row));
    await page.keyboard.press('P');
    const input = page.locator('#portal input').first();
    await expect(input).toHaveValue('P');
    await page.keyboard.type('er', { delay: 30 });
    await expect(input).toHaveValue('Per');
    await expect(page.locator('[data-search-panel] .ui-item-highlighted')).toContainText('Per diem');
    // First Enter toggles the item and clears the keyboard highlight; the next
    // Enter commits the draft instead of deselecting the same row again.
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-search-panel]')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-search-panel]')).toHaveCount(0);
    await expect.poll(async () => page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
      return v.lines.find((l: any) => l.id === id)?.fringes || [];
    }, lineId)).toEqual(['fr-per']);
  });

  test('outside click clears the selection while inspector clicks keep the selected line (RM-464)', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const account = p.budget.accounts.find((a: any) => a.name.includes('Cast')) ?? p.budget.accounts[0];
      b.dispatch({
        type: 'ADD_BUDGET_LINE',
        payload: b.makeBudgetLine({ accountId: account.id, description: 'Outside test line', qty: 1, rateCents: 1000, unit: 'unit-each' }),
      });
    });
    const grid = page.locator('[data-budget-grid]');
    await expect.poll(async () => page.evaluate(() => {
      const cells = [...document.querySelectorAll('[data-budget-grid] [role="gridcell"]')];
      return cells.some(cell => (cell.textContent || '').includes('Outside test line'));
    })).toBe(true);
    const row = await page.evaluate(() => {
      const cell = [...document.querySelectorAll('[data-budget-grid] [role="gridcell"]')]
        .find(el => (el.textContent || '').includes('Outside test line'));
      return cell ? Number(cell.id.split('-').pop()) : -1;
    });
    expect(row).toBeGreaterThanOrEqual(0);
    const box = (await grid.locator('.dvn-scroller').first().boundingBox())!;
    const widths = await renderedWidths(page, '[data-budget-grid]');
    const lineX = box.x + widths[0] + widths[1] / 2;
    const lineY = box.y + glideRowCenter(row);
    await page.mouse.click(lineX, lineY);
    await waitForGlideCellSelected(page, glideCellId(1, row));
    await paceClick(page);
    await page.locator('[data-budget-inspector-toggle]').click();
    const inspector = page.locator('[data-budget-inspector="side"]');
    await expect(inspector.locator('[data-budget-inspector-selected-line]')).toContainText('Outside test line');
    const inspectorBox = (await inspector.boundingBox())!;
    await page.mouse.click(inspectorBox.x + inspectorBox.width / 2, inspectorBox.y + inspectorBox.height - 60);
    await expect(inspector.locator('[data-budget-inspector-selected-line]')).toContainText('Outside test line');
    await waitForGlideCellSelected(page, glideCellId(1, row));

    // Clicking the already-selected cell after the inspector took focus must
    // return focus to the grid so typing/editing works without selecting a
    // different cell first (RM-464).
    const gridBoxAfter = (await grid.locator('.dvn-scroller').first().boundingBox())!;
    const widthsAfter = await renderedWidths(page, '[data-budget-grid]');
    await page.mouse.click(
      gridBoxAfter.x + widthsAfter[0] + widthsAfter[1] / 2,
      gridBoxAfter.y + glideRowCenter(row),
    );
    await expect.poll(() => page.evaluate(() =>
      !!document.activeElement?.closest('[data-budget-grid]'))).toBe(true);
    await waitForGlideCellSelected(page, glideCellId(1, row));

    await page.mouse.click(700, 80);
    await expect.poll(() => page.locator('[data-budget-grid] [role="gridcell"][aria-selected="true"]').count()).toBe(0);
    await expect(inspector.locator('[data-budget-inspector-selected-line]')).toHaveCount(0);
  });

  test('inspector formats converted/excluded currency, resolves references, clears globals safely and rejects invalid edits (RM-450)', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      b.dispatch({ type: 'UPDATE_BUDGET_SETTINGS', payload: { currency: 'EUR', currencySymbol: '€', decimals: 0 } });
      const currencies = [
        ...(p.budget.currencies || []).filter((c: any) => !['EUR', 'USD'].includes(String(c.code).toUpperCase())),
        { code: 'EUR', symbol: '€', rateToBase: 1 },
        { code: 'USD', symbol: '$', rateToBase: 0.8 },
      ];
      b.dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'currencies', value: currencies } });
      b.dispatch({
        type: 'SET_BUDGET_LIBRARY',
        payload: {
          key: 'globals',
          value: [
            ...(p.budget.globals || []).filter((g: any) => !['CAMERAS', 'CAM_FEE'].includes(g.symbol)),
            { id: 'g-cam', symbol: 'CAMERAS', value: 2 },
            { id: 'g-fee', symbol: 'CAM_FEE', value: 12, formula: 'CAMERAS * 6' },
          ],
        },
      });
      const account = p.budget.accounts[0];
      const line = b.makeBudgetLine({
        accountId: account.id, description: 'Converted camera', unit: 'unit-each', qty: 1,
        qtyFormula: 'CAMERAS + POST_WEEKS', rateCents: 5000, currency: 'USD', sort: 0,
      });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
    });
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

    await page.locator('[data-budget-inspector-toggle]').click();
    const inspector = page.locator('[data-budget-inspector="side"]');
    await expect(inspector).toBeVisible();
    const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(box).toBeTruthy();
    const widths = await renderedWidths(page, '[data-budget-grid]');
    await page.mouse.click(box!.x + widths[0] + widths[1] / 2, box!.y + glideRowCenter(2));

    const linePanel = inspector.locator('[data-budget-inspector-selected-line]');
    await expect(linePanel).toContainText('Converted camera');
    await expect(linePanel.locator('[data-budget-inspector-line-total]')).toContainText('€80');
    await expect(linePanel.locator('[data-budget-inspector-line-original]')).toContainText('$ (USD) 100');

    // References resolve against definitions/schedule, not the raw values map.
    await expect(linePanel.locator('[data-budget-inspector-global-ref="CAMERAS"]')).toContainText('CAMERAS = 2');
    const scheduleRef = linePanel.locator('[data-budget-inspector-global-ref="POST_WEEKS"]');
    await expect(scheduleRef).toContainText('POST_WEEKS = Dates not set · Schedule');
    await scheduleRef.click();

    await expect(inspector.locator('[data-budget-inspector-globals-scope]')).toContainText('Shared across all budget versions');
    const scheduleRow = inspector.locator('[data-system-global="POST_WEEKS"]');
    await expect(scheduleRow).toBeVisible();
    await expect(scheduleRow).toHaveAttribute('data-system-global-missing', 'true');
    await expect(scheduleRow).toBeFocused();
    await expect(scheduleRow.locator('[data-system-global-value]')).toHaveText('Dates not set');

    // Clearing an existing formula restores its backing number (12), one undo.
    const fee = await inspectorCell(page, 'globals', 'CAM_FEE', 1, 'edit');
    await expect(fee).toHaveValue(/CAMERAS.*6/);
    await fee.fill('');
    await fee.press('Enter');
    await expect.poll(async () => page.evaluate(() => {
      const g = ((window as any).__lemonSchedule.getProject().budget.globals || []).find((x: any) => x.symbol === 'CAM_FEE');
      return g ? { formula: g.formula ?? null, value: g.value ?? null } : null;
    })).toEqual({ formula: null, value: 12 });
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(() => inspectorGlobal(page, 'CAM_FEE')).toMatchObject({ formula: 'CAMERAS * 6' });
    const pastBefore = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
    const cam = await inspectorCell(page, 'globals', 'CAMERAS', 1, 'edit');
    await cam.fill('=NOT_A_GLOBAL + 1');
    await cam.press('Enter');
    await expect(page.locator('[data-formula-popover] [data-formula-result]')).toHaveText('#REF!');
    await expect(cam).toHaveValue(/NOT_A_GLOBAL/);
    await cam.press('Escape');
    expect(await inspectorGlobal(page, 'CAMERAS')).toMatchObject({ value: 2 });
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(pastBefore);

    // Excluded-line zip uses budget settings, never a hardcoded currency glyph.
    await inspector.getByText('Version', { exact: true }).click();
    await inspectorCell(page, 'groups', 0, 0);
    await inspector.getByText('Line', { exact: true }).click();
    await expect(inspector.locator('[data-budget-inspector-selected-line]')).toContainText('Estimate €80');
    await expect(inspector.locator('[data-budget-inspector-selected-line]')).toContainText('€0 included');
    await expect(inspector.locator('[data-budget-inspector-selected-line]')).not.toContainText('£');
  });

  test('inspector Globals validates inline creation, detail overlay and locked read-only state (RM-450)', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
    await page.locator('[data-budget-inspector-toggle]').click();
    const inspector = page.locator('[data-budget-inspector="side"]');
    await expect(inspector).toBeVisible();
    await inspector.getByText('Globals', { exact: true }).click();

    await inspector.getByRole('button', { name: 'Add global' }).click();
    const symbolInput = page.locator('#portal input, #portal textarea').first();
    await expect(symbolInput).toBeVisible();
    const generated = await symbolInput.inputValue();
    await symbolInput.fill('DAY');
    await symbolInput.press('Enter');
    await expect(page.locator('[data-budget-feedback="error"]')).toContainText('A unit already uses');
    await inspectorCell(page, 'globals', generated, 0, 'edit');
    await symbolInput.fill('SHOOT_DAYS');
    await symbolInput.press('Enter');
    await expect(page.locator('[data-budget-feedback="error"]')).toContainText(/reserved/i);
    await expect.poll(() => inspectorGlobal(page, generated)).toMatchObject({ value: 0 });
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(() => inspectorGlobal(page, generated)).toBeUndefined();
    // Detail (i) opens the shared editor without Delete; Done returns focus.
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      b.dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'globals', value: [...(p.budget.globals || []), { id: 'g-cam', symbol: 'CAMERAS', value: 2, createdAt: Date.now() }] } });
    });
    await inspectorCell(page, 'globals', 'CAMERAS', 0, 'info');
    let dialog = page.getByRole('dialog').last();
    await expect(dialog.getByRole('heading', { name: 'Global — CAMERAS' })).toBeVisible();
    await expect(dialog.getByText('Delete', { exact: true })).toHaveCount(0);
    await expect(dialog).toContainText('Not used by any budget formula yet.');
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(dialog).toHaveCount(0);


    // Locked version: explicit reason, creation absent, edit lanes inert, but
    // values/info/usage stay readable and the detail closes without writes.
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const version = p.budget.versions.find((v: any) => v.id === p.budget.activeVersionId);
      b.dispatch({ type: 'LOCK_BUDGET_VERSION', payload: { id: version.id } });
    });
    await expect(inspector.locator('[data-budget-inspector-edit-denied]')).toContainText('Version locked');
    await expect(inspector.getByRole('button', { name: 'Add global' })).toHaveCount(0);
    await inspectorCell(page, 'globals', 'CAMERAS', 1, 'edit');
    await expect(page.locator('#portal input, #portal textarea')).toHaveCount(0);
    await inspectorCell(page, 'globals', 'CAMERAS', 0, 'info');
    dialog = page.getByRole('dialog').last();
    await expect(dialog.getByRole('heading', { name: 'Global — CAMERAS' })).toBeVisible();
    await expect(dialog.getByText('Delete', { exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(await inspectorGlobal(page, 'CAMERAS')).toMatchObject({ value: 2 });
  });

  test('sheet picker unknown fringe confirms explicitly, creates + attaches in one undo, and Cancel writes nothing', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
    const lineId = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const line = b.makeBudgetLine({
        accountId: b.getProject().budget.accounts[0].id, description: 'Unknown fringe target',
        unit: 'unit-each', qty: 1, rateCents: 100000,
      });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      return line.id as string;
    });
    const readState = () => page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
      const fringe = (p.budget.fringes || []).find((f: any) => f.name === 'Paint & Prep');
      return {
        lineFringes: v.lines.find((l: any) => l.id === id)?.fringes ?? [],
        fringe: fringe ? { id: fringe.id, calc: fringe.calc, percent: fringe.percent } : null,
        pastCount: b.pastCount(),
      };
    }, lineId);
    const pasteFringe = async () => {
      const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
      expect(box).toBeTruthy();
      const widths = await renderedWidths(page, '[data-budget-grid]');
      const x = box!.x + widths.slice(0, 7).reduce((sum, width) => sum + width, 0) + widths[7] / 2;
      await page.mouse.click(x, box!.y + glideRowCenter(2));
      await waitForGlideCellSelected(page, glideCellId(7, 2));
      await page.evaluate(async () => { await navigator.clipboard.writeText('Paint & Prep'); });
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
    };
    const before = await readState();

    // Cancel writes nothing: no library item, no assignment, no undo entry.
    await pasteFringe();
    let modal = page.getByRole('dialog').last();
    await expect(modal.getByRole('heading', { name: 'New fringe' })).toBeVisible();
    await modal.getByRole('button', { name: 'Cancel' }).click();
    await expect(modal).toHaveCount(0);
    expect(await readState()).toEqual(before);

    // Confirm creates the fringe and attaches it to the line in ONE undo entry.
    await pasteFringe();
    modal = page.getByRole('dialog').last();
    await expect(modal.getByRole('heading', { name: 'New fringe' })).toBeVisible();
    await modal.getByRole('button', { name: 'Create fringe' }).click();
    await expect(modal.locator('[data-budget-form-errors]')).toContainText(/Choose how this fringe is calculated/);
    await modal.getByRole('button', { name: 'New fringe calculation' }).click();
    await page.getByText('Percent', { exact: true }).last().click();
    await modal.getByLabel('New fringe value').fill('10');
    await modal.getByRole('button', { name: 'Create fringe' }).click();
    await expect.poll(async () => {
      const state = await readState();
      return { calc: state.fringe?.calc, percent: state.fringe?.percent, attached: state.fringe ? state.lineFringes.includes(state.fringe.id) : false };
    }).toEqual({ calc: 'percent', percent: 10, attached: true });
    expect((await readState()).pastCount).toBe(before.pastCount + 1);
    // One undo removes both the assignment and the library item.
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    expect(await readState()).toEqual(before);
  });
});

/**
 * Budget multi-cell paste safety: a paste is one atomic operation — invalid
 * enum values and mixed fixed-fee conversions reject everything, clipboard
 * formulas commit like typed formulas, renamed creations resolve on replay and
 * repeated memberships dedupe.
 */
test.describe('Budget multi-cell paste safety', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  async function openFeatureWithLines(page: Page, descriptions: string[]): Promise<string[]> {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(page.url()).origin });
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
    const ids = await page.evaluate((names) => {
      const b = (window as any).__lemonSchedule;
      const account = b.getProject().budget.accounts[0];
      const out: string[] = [];
      for (const description of names) {
        const line = b.makeBudgetLine({ accountId: account.id, description, unit: 'unit-each', qty: 1, rateCents: 1000000 });
        b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
        out.push(line.id as string);
      }
      return out;
    }, descriptions);
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    return ids;
  }

  async function gridPoint(page: Page, col: number, row: number) {
    const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(box).toBeTruthy();
    const widths = await renderedWidths(page, '[data-budget-grid]');
    const left = box!.x + widths.slice(0, col).reduce((sum, width) => sum + width, 0);
    return { x: left + widths[col] / 2, y: box!.y + glideRowCenter(row) };
  }

  async function pasteAt(page: Page, col: number, row: number, text: string) {
    // Avoid accidental double-click on a repeated same-cell paste (650ms
    // threshold shared with the other grid pacing helpers).
    const t0 = await page.evaluate(() => Date.now());
    await page.waitForFunction((t) => Date.now() - t >= 650, t0, { polling: 50 });
    const point = await gridPoint(page, col, row);
    await page.mouse.click(point.x, point.y);
    await waitForGlideCellSelected(page, glideCellId(col, row));
    await page.evaluate(async (value) => { await navigator.clipboard.writeText(value); }, text);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
  }

  function readLines(page: Page, ids: string[]) {
    return page.evaluate((lineIds) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const version = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
      const summary = b.budgetSummary();
      return {
        lines: lineIds.map(id => {
          const line = version.lines.find((l: any) => l.id === id);
          const item = summary.lineItems.find((l: any) => l.id === id);
          return {
            id,
            unit: line.unit,
            qty: item?.qty ?? line.qty,
            storedQty: line.qty,
            qtyFormula: line.qtyFormula ?? null,
            rateCents: item?.rateCents ?? line.rateCents,
            storedRateCents: line.rateCents,
            rateFormula: line.rateFormula ?? null,
            multiplier: item?.multiplier ?? line.multiplier,
            multiplierFormula: line.multiplierFormula ?? null,
            groups: line.groups ?? [],
            fringes: line.fringes ?? [],
          };
        }),
        groups: (p.budget.groups || []).map((g: any) => ({ id: g.id as string, name: g.name as string })),
        pastCount: b.pastCount() as number,
      };
    }, ids);
  }

  test('rejects mixed fixed-fee batches and unknown units/currencies atomically; pastes formulas', async ({ page }) => {
    const ids = await openFeatureWithLines(page, ['Paste alpha', 'Paste beta']);
    const before = await readLines(page, ids);

    // Flat + rate pasted across two rows would convert one line and rewrite
    // rates; the mixed confirmation batch is refused before anything writes.
    await pasteAt(page, 3, 2, 'Flat\t500\nHour\t200');
    await expect(page.getByRole('alert')).toContainText(/own confirmation/i);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await readLines(page, ids)).toEqual(before);

    // A misspelled unit rejects its row's rate too (no partial write).
    await pasteAt(page, 3, 2, 'Horu\t500\nDay\t200');
    await expect(page.getByRole('alert')).toContainText(/Unit “Horu” rejected/);
    expect(await readLines(page, ids)).toEqual(before);

    // Unknown currency codes reject the cell instead of being ignored.
    await pasteAt(page, 6, 2, 'ZZZ');
    await expect(page.getByRole('alert')).toContainText(/Currency “ZZZ” rejected/);
    expect(await readLines(page, ids)).toEqual(before);

    // Clipboard formulas on formula-capable cells become formula commits:
    // =100+25 resolves to 125.00 and 200 to 200.00 in one undo entry.
    await pasteAt(page, 4, 2, '=100+25\n200');
    await expect.poll(async () => {
      const state = await readLines(page, ids);
      return state.lines.map(line => ({ rateCents: line.rateCents, rateFormula: line.rateFormula }));
    }).toEqual([
      { rateCents: 12500, rateFormula: null },
      { rateCents: 20000, rateFormula: null },
    ]);
    expect((await readLines(page, ids)).pastCount).toBe(before.pastCount + 1);
  });

  test('resolves renamed creations on replay and dedupes repeated memberships', async ({ page }) => {
    const ids = await openFeatureWithLines(page, ['Group alpha', 'Group beta']);
    const before = await readLines(page, ids);

    // Paste two new groups into two rows, rename Travel → Transport in the modal.
    await pasteAt(page, 8, 2, 'Travel\nMeals');
    let modal = page.getByRole('dialog').last();
    await expect(modal.getByRole('heading', { name: 'Create 2 new library items' })).toBeVisible();
    await modal.getByLabel('Group 1 group name').fill('Transport');
    await modal.getByRole('button', { name: 'Create 2 items' }).click();
    await expect(modal).toHaveCount(0);
    await expect.poll(async () => {
      const state = await readLines(page, ids);
      const transport = state.groups.find(g => g.name === 'Transport');
      const meals = state.groups.find(g => g.name === 'Meals');
      return {
        groups: state.groups.filter(g => g.name === 'Transport' || g.name === 'Meals').map(g => g.name).sort(),
        attached: [
          !!transport && state.lines[0].groups.includes(transport.id),
          !!meals && state.lines[1].groups.includes(meals.id),
        ],
        pastCount: state.pastCount,
      };
    }).toEqual({ groups: ['Meals', 'Transport'], attached: [true, true], pastCount: before.pastCount + 1 });
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => readLines(page, ids)).toEqual(before);

    // Repeated spellings across rows resolve to ONE membership per line.
    await pasteAt(page, 8, 2, 'Travel, travel\nTRAVEL');
    modal = page.getByRole('dialog').last();
    await expect(modal.getByRole('heading', { name: 'New group' })).toBeVisible();
    await modal.getByRole('button', { name: 'Create group' }).click();
    await expect(modal).toHaveCount(0);
    await expect.poll(async () => {
      const state = await readLines(page, ids);
      const travel = state.groups.find(g => g.name === 'Travel');
      return {
        created: state.groups.filter(g => g.name === 'Travel').length,
        memberships: [
          !!travel && state.lines[0].groups.length === 1 && state.lines[0].groups[0] === travel.id,
          !!travel && state.lines[1].groups.length === 1 && state.lines[1].groups[0] === travel.id,
        ],
        pastCount: state.pastCount,
      };
    }).toEqual({ created: 1, memberships: [true, true], pastCount: before.pastCount + 1 });
  });

  test('rejects same-batch reference cycles, allows paired formula+number edits, and replaces formula cells atomically', async ({ page }) => {
    const ids = await openFeatureWithLines(page, ['Cycle alpha', 'Cycle beta']);
    const [alphaId, betaId] = ids;
    await page.evaluate(({ alpha, beta }) => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({ type: 'BULK_UPDATE_BUDGET_LINES', payload: { updates: [
        { id: alpha, updates: { qty: 2, rateCents: 10000 } },
        { id: beta, updates: { qty: 3, rateCents: 5000, qtyFormula: `@${alpha}.Qty * 2` } },
      ] } });
    }, { alpha: alphaId, beta: betaId });
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const seeded = await readLines(page, ids);
    expect(seeded.lines[1].qtyFormula).toBe(`@${alphaId}.Qty * 2`);

    // Both pasted formulas point at each other: the batch is rejected with the
    // fading warning instead of storing #CYCLE! cells.
    await pasteAt(page, 2, 2, `=@${betaId}.Qty + 1\n=@${alphaId}.Qty + 1`);
    const alert = page.getByRole('alert');
    await expect(alert).toContainText(/Circular reference/i);
    await expect(alert).toContainText(/No cells were changed/i);
    expect(await alert.evaluate(el => getComputedStyle(el).animationName)).toBe('budget-feedback-in');
    expect(await readLines(page, ids)).toEqual(seeded);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-budget-feedback]')).toHaveCount(0);

    // Paired multi-edit: alpha references beta while beta's same paste replaces
    // its old formula with a new non-cyclic formula — both apply together.
    const pairBefore = await readLines(page, ids);
    await pasteAt(page, 2, 2, `=@${betaId}.Qty + 1\n=SHOOT_DAYS + 5`);
    await expect.poll(async () => (await readLines(page, ids)).lines.map(line => ({ qty: line.qty, qtyFormula: line.qtyFormula }))).toEqual([
      { qty: 6, qtyFormula: `@${betaId}.Qty + 1` },
      { qty: 5, qtyFormula: 'SHOOT_DAYS + 5' },
    ]);
    expect((await readLines(page, ids)).pastCount).toBe(pairBefore.pastCount + 1);
    // Replacing existing formula cells with new formulas works in one batch too.
    await pasteAt(page, 2, 2, '=SHOOT_DAYS + 10\n=SHOOT_DAYS + 20');
    await expect.poll(async () => (await readLines(page, ids)).lines.map(line => ({ qty: line.qty, qtyFormula: line.qtyFormula }))).toEqual([
      { qty: 10, qtyFormula: 'SHOOT_DAYS + 10' },
      { qty: 20, qtyFormula: 'SHOOT_DAYS + 20' },
    ]);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => readLines(page, ids)).toEqual(seeded);

    // Multi-paste over non-blank manual cells overwrites them in one undo.
    const plainBefore = await readLines(page, ids);
    await pasteAt(page, 4, 2, '200\n300');
    await expect.poll(async () => (await readLines(page, ids)).lines.map(line => line.rateCents)).toEqual([20000, 30000]);
    expect((await readLines(page, ids)).pastCount).toBe(plainBefore.pastCount + 1);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => readLines(page, ids)).toEqual(seeded);

    // One invalid formula in a multi-cell paste rejects every cell; the warning
    // then fades out on its own (data-leaving → removed).
    const beforeInvalid = await readLines(page, ids);
    await pasteAt(page, 4, 2, '=NOPE + 1\n999');
    const invalidAlert = page.getByRole('alert');
    await expect(invalidAlert).toContainText(/Rate formula rejected/i);
    await expect(invalidAlert).toContainText(/No cells were changed/i);
    expect(await readLines(page, ids)).toEqual(beforeInvalid);
    await expect(page.locator('[data-budget-feedback]')).toHaveCount(0, { timeout: 5500 });
  });

  test('copies a formula cell as =expression and pastes the formula into another formula cell (RM-433)', async ({ page }) => {
    const [sourceId, targetId] = await openFeatureWithLines(page, ['Formula source', 'Formula target']);
    await page.evaluate((id) => {
      const b = (window as any).__lemonSchedule;
      b.dispatch({ type: 'BULK_UPDATE_BUDGET_LINES', payload: { updates: [
        { id, updates: { qty: 1, rateCents: 10000, qtyFormula: 'SHOOT_DAYS + 2' } },
      ] } });
    }, sourceId);
    await expect.poll(async () => (await readLines(page, [sourceId, targetId])).lines[0].qtyFormula).toBe('SHOOT_DAYS + 2');
    const seededQty = (await readLines(page, [sourceId, targetId])).lines[0].qty;

    const sourcePoint = await gridPoint(page, 2, 2);
    await page.mouse.click(sourcePoint.x, sourcePoint.y);
    await waitForGlideCellSelected(page, glideCellId(2, 2));
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+c' : 'Control+c');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('=SHOOT_DAYS + 2');

    const before = await readLines(page, [sourceId, targetId]);
    const targetPoint = await gridPoint(page, 2, 3);
    await page.mouse.click(targetPoint.x, targetPoint.y);
    await waitForGlideCellSelected(page, glideCellId(2, 3));
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
    await expect.poll(async () => (await readLines(page, [sourceId, targetId])).lines.map(line => ({
      qty: line.qty, qtyFormula: line.qtyFormula,
    }))).toEqual([
      { qty: seededQty, qtyFormula: 'SHOOT_DAYS + 2' },
      { qty: seededQty, qtyFormula: 'SHOOT_DAYS + 2' },
    ]);
    // One undo removes the pasted formula from the target; the source stays.
    expect((await readLines(page, [sourceId, targetId])).pastCount).toBe(before.pastCount + 1);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readLines(page, [sourceId, targetId])).lines.map(line => ({
      qty: line.qty, qtyFormula: line.qtyFormula,
    }))).toEqual([
      { qty: seededQty, qtyFormula: 'SHOOT_DAYS + 2' },
      { qty: 1, qtyFormula: null },
    ]);
  });
});

test.describe('Budget sticky category and account headers (RM-472)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('pins the category and current account under the column headers while scrolling lines', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    const grid = page.locator('[data-budget-grid]');
    await expect(grid).toBeVisible({ timeout: 5000 });
    // Seed enough lines under the first account to scroll deep into its rows.
    await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const account = p.budget.accounts[0];
      for (let i = 0; i < 18; i++) {
        b.dispatch({
          type: 'ADD_BUDGET_LINE',
          payload: b.makeBudgetLine({ accountId: account.id, description: `Sticky line ${i + 1}`, qty: 1, rateCents: 1000, unit: 'unit-each', sort: i }),
        });
      }
    });
    const scroller = grid.locator('.dvn-scroller').first();
    await expect.poll(() => scroller.evaluate(el => el.scrollHeight > el.clientHeight + 200)).toBe(true);
    // Capture the account row label while row 1 is in the virtualized a11y DOM
    // (once pinned, its body row index is above the visible window).
    await expect(page.locator(`#${glideCellId(1, 1)}`)).toBeAttached({ timeout: 5000 });
    const accountLabel = ((await page.locator(`#${glideCellId(1, 1)}`).textContent()) ?? '').trim();
    const pinned = grid.locator('[data-glide-sticky-rows]');
    await expect(pinned).toHaveAttribute('data-glide-sticky-rows', '0');
    await scroller.evaluate(el => { el.scrollTop = 170; el.dispatchEvent(new Event('scroll')); });
    await expect(pinned).toHaveAttribute('data-glide-sticky-rows', '0,1');
    // RM-526/RM-464: the scroll shadow sits below the pinned sticky band, not
    // directly under the table header (header + two sticky rows).
    await expect.poll(async () => grid.locator('#shadow-y').evaluate(el => parseFloat((el as HTMLElement).style.top)))
      .toBe(GLIDE_HEADER_HEIGHT + 2 * GLIDE_ROW_HEIGHT);
    const beforeTop = await scroller.evaluate(el => (el as HTMLElement).scrollTop);
    // A pinned row is the real category/account row, not a duplicated copy:
    // its info lane still opens the account editor and the click does not move
    // the scroll position.
    const box = (await scroller.boundingBox())!;
    const widths = await renderedWidths(page, '[data-budget-grid]');
    const bandInfoX = box.x + widths[0] + 8 + (await canvasTextWidth(page, accountLabel)) + 4 + 12;
    await page.mouse.click(bandInfoX, box.y + glideRowCenter(1));
    await expect(page.getByRole('heading', { name: /^Account —/ })).toBeVisible({ timeout: 5000 });
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('heading', { name: /^Account —/ })).toHaveCount(0);
    await expect.poll(() => scroller.evaluate(el => (el as HTMLElement).scrollTop)).toBe(beforeTop);

    // Smooth push-out (RM-472): near the next account header, the pinned
    // account row clips under the category and the arriving body header shows
    // through. Position row 20 halfway through the second pinned row.
    const arrivingTop = glideRowCenter(1);
    const scrollTop = GLIDE_HEADER_HEIGHT + 20 * GLIDE_ROW_HEIGHT - arrivingTop;
    await scroller.evaluate((el, top) => { el.scrollTop = top; el.dispatchEvent(new Event('scroll')); }, scrollTop);
    await expect(pinned).toHaveAttribute('data-glide-sticky-rows', '0,1');
    const hitPoint = { x: box.x + widths[0] + widths[1] / 2, y: box.y + arrivingTop + 5 };
    await page.mouse.click(hitPoint.x, hitPoint.y);
    await waitForGlideCellSelected(page, glideCellId(1, 20));
  });
});

/**
 * Group-derived fringes: the budget already applies a fringe whose group is on
 * the line; every picker/list must show it applied (checked and locked)
 * without persisting it as an explicit `line.fringes` choice.
 */
test.describe('Budget group-derived fringes', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('appears checked and locked in the sheet, line dialog and inspector', async ({ page }) => {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });

    const lineId = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const budget = p.budget;
      const group = { id: 'grp-payroll-roles', name: 'Payroll roles', color: '#10b981' };
      b.dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'groups', value: [...(budget.groups || []), group] } });
      b.dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'fringes', value: [
        { id: 'fr-employer-tax', name: 'Employer tax', calc: 'percent', percent: 10, groups: [group.id] },
        { id: 'fr-per-diem', name: 'Per diem', calc: 'flat', amountCents: 5000 },
      ] } });
      const line = b.makeBudgetLine({
        accountId: budget.accounts[0].id, description: 'Group fringe line',
        unit: 'unit-each', qty: 1, rateCents: 10000, groups: [group.id],
      });
      b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      return line.id as string;
    });
    const readStoredFringes = () => page.evaluate((id) => {
      const p = (window as any).__lemonSchedule.getProject();
      const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
      return v.lines.find((l: any) => l.id === id)?.fringes || [];
    }, lineId);
    await expect(readStoredFringes()).resolves.toEqual([]);

    // The sheet's Fringes picker shows the applied name as selected+locked even
    // with no direct choice; Escape cancels without writing anything.
    const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(box).toBeTruthy();
    const widths = await renderedWidths(page, '[data-budget-grid]');
    const fringePoint = {
      x: box!.x + widths.slice(0, 7).reduce((sum, width) => sum + width, 0) + widths[7] / 2,
      y: box!.y + glideRowCenter(2),
    };
    await openGlideCellEditor(page, fringePoint, glideCellId(7, 2));
    const panel = page.locator('[data-search-panel]');
    const autoOption = panel.locator('[role="option"][data-search-item="fr-employer-tax"]');
    const directOption = panel.locator('[role="option"][data-search-item="fr-per-diem"]');
    await expect(autoOption).toHaveAttribute('aria-selected', 'true');
    await expect(autoOption).toHaveAttribute('aria-disabled', 'true');
    await expect(directOption).toHaveAttribute('aria-selected', 'false');
    await expect(directOption).not.toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    expect(await readStoredFringes()).toEqual([]);

    // Line dialog → Adjustments: group-derived row is checked, named and locked.
    await page.mouse.click(box!.x + widths[0] + widths[1] - 12, box!.y + glideRowCenter(2));
    await expect(page.getByRole('heading', { name: 'Line — Group fringe line' })).toBeVisible({ timeout: 5000 });
    const modal = page.getByRole('dialog').last();
    await modal.locator('[data-line-tab="adjustments"]').click();
    const autoChecklist = modal.locator('[data-budget-fringe-id="fr-employer-tax"]');
    const directChecklist = modal.locator('[data-budget-fringe-id="fr-per-diem"]');
    await expect(autoChecklist).toHaveAttribute('aria-pressed', 'true');
    await expect(autoChecklist).toContainText('via Payroll roles');
    await expect(directChecklist).toHaveAttribute('aria-pressed', 'false');
    await directChecklist.click();
    await expect.poll(readStoredFringes).toEqual(['fr-per-diem']);
    await autoChecklist.click();
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(await readStoredFringes()).toEqual(['fr-per-diem']);
    await expect(autoChecklist).toHaveAttribute('aria-pressed', 'true');
    await directChecklist.click();
    await expect.poll(readStoredFringes).toEqual([]);
    await expect(directChecklist).toHaveAttribute('aria-pressed', 'false');
    await modal.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Line — Group fringe line' })).toHaveCount(0);

    // Inspector: same checked + disabled group row and named source.
    await page.locator('[data-budget-inspector-toggle]').click();
    const inspector = page.locator('[data-budget-inspector="side"]');
    await expect(inspector).toBeVisible();
    const newBox = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    await page.mouse.click(newBox!.x + widths[0] + widths[1] / 2, newBox!.y + glideRowCenter(2));
    await expect(inspector.locator('[data-budget-inspector-selected-line]')).toContainText('Group fringe line');
    await inspectorCell(page, 'fringes', 'Employer tax', 0);
    expect(await readStoredFringes()).toEqual([]);
    await inspectorCell(page, 'fringes', 'Per diem', 0);
    await expect.poll(readStoredFringes).toEqual(['fr-per-diem']);
  });
});

/**
 * RM-449 app wiring: the Budget sheet Fringes and Groups pickers expose the
 * kit `editRecord` lane. Opening the shared definition editor suspends the
 * picker (draft preserved), carries stable IDs end to end (rename never
 * re-creates/duplicates a record or adds an assignment), edits land as their
 * own undo step, and Escape/cancel never corrupts the underlying cell edit.
 */
test.describe('Budget definition editing from sheet pickers (RM-449)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  async function openSeededFeature(page: Page) {
    await page.goto('/lemon_schedule/');
    await ensureProject(page);
    await page.locator(budgetTab).click();
    await page.getByRole('button', { name: /Feature/ }).click();
    await expect(page.locator('[data-budget-grid]')).toBeVisible({ timeout: 5000 });
    return page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const budget = p.budget;
      const group = { id: 'grp-crew-tags', name: 'Crew tags', color: '#0ea5e9' };
      b.dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'groups', value: [...(budget.groups || []), group] } });
      b.dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'fringes', value: [
        { id: 'fr-health', name: 'Health', calc: 'percent', percent: 10 },
        { id: 'fr-pension', name: 'Pension', calc: 'percent', percent: 5 },
      ] } });
      const account = budget.accounts[0];
      const covered = b.makeBudgetLine({
        accountId: account.id, description: 'Covered crew', unit: 'unit-each',
        qty: 1, rateCents: 10000, groups: ['grp-crew-tags'], sort: 0,
      });
      const other = b.makeBudgetLine({
        accountId: account.id, description: 'Unrelated line', unit: 'unit-each',
        qty: 1, rateCents: 20000, sort: 1,
      });
      for (const line of [covered, other]) b.dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      return { coveredId: covered.id as string, otherId: other.id as string };
    });
  }

  async function readBudget(page: Page, ids: { coveredId: string; otherId: string }) {
    return page.evaluate(({ coveredId, otherId }) => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.budget.versions.find((x: any) => x.id === p.budget.activeVersionId);
      const snap = b.getBudget({ detail: 'lines', lineLimit: 500 });
      const coveredStored = v.lines.find((l: any) => l.id === coveredId);
      const coveredComputed = snap.lines.items.find((l: any) => l.id === coveredId);
      const otherComputed = snap.lines.items.find((l: any) => l.id === otherId);
      return {
        past: b.pastCount() as number,
        covered: {
          fringes: coveredStored?.fringes || [],
          groups: coveredStored?.groups || [],
        },
        other: {
          fringes: otherComputed?.fringes || [],
          totalCents: otherComputed?.totalCents,
        },
        computed: {
          coveredFringes: coveredComputed?.fringes || [],
          coveredLocalFringeCents: coveredComputed?.localFringeCents,
          coveredTotalCents: coveredComputed?.totalCents,
        },
        fringes: (p.budget.fringes || []).map((f: any) => ({ id: f.id, name: f.name, percent: f.percent })),
        groups: (p.budget.groups || []).map((g: any) => ({ id: g.id, name: g.name })),
      };
    }, ids);
  }

  async function colRowPoint(page: Page, col: number, row: number) {
    const box = await page.locator('[data-budget-grid] .dvn-scroller').first().boundingBox();
    expect(box).toBeTruthy();
    const widths = await renderedWidths(page, '[data-budget-grid]');
    return {
      x: box!.x + widths.slice(0, col).reduce((sum, width) => sum + width, 0) + widths[col] / 2,
      y: box!.y + glideRowCenter(row),
    };
  }

  test('edits shared fringes by stable ID while preserving the picker draft and undo steps', async ({ page }) => {
    const ids = await openSeededFeature(page);
    const before = await readBudget(page, ids);
    const panel = page.locator('[data-search-panel]');
    const editor = await openGlideCellEditor(page, await colRowPoint(page, 7, 2), glideCellId(7, 2));
    expect(editor).toBeTruthy();
    const health = panel.locator('[role="option"][data-search-item="fr-health"]');
    const pension = panel.locator('[role="option"][data-search-item="fr-pension"]');
    await expect(health).toHaveAttribute('aria-selected', 'false');
    await expect(pension).toHaveAttribute('aria-selected', 'false');

    // Toggle A in the draft, then edit the unchecked B from its hover lane.
    await health.click();
    await expect(health).toHaveAttribute('aria-selected', 'true');
    await pension.hover();
    await expect(panel.locator('[data-search-edit="fr-pension"]')).toBeVisible();
    await panel.locator('[data-search-edit="fr-pension"]').click();
    let modal = page.locator('[role="dialog"]').last();
    await expect(modal.getByRole('heading', { name: 'Fringe — Pension' })).toBeVisible();
    expect(await readBudget(page, ids)).toEqual(before);
    // Rename + recalculate the shared definition; neither selects B nor writes a line.
    await modal.getByLabel('Edit fringe name').fill('Retirement');
    await modal.getByLabel('Edit fringe value').fill('15');
    await modal.getByRole('button', { name: 'Save fringe' }).last().click();
    await expect(modal).toHaveCount(0);
    await expect.poll(async () => {
      const state = await readBudget(page, ids);
      return {
        fringe: state.fringes.find(f => f.id === 'fr-pension'),
        coveredFringes: state.covered.fringes,
        past: state.past - before.past,
      };
    }).toEqual({
      fringe: { id: 'fr-pension', name: 'Retirement', percent: 15 },
      coveredFringes: [],
      past: 1,
    });
    // The picker stays open with the draft intact and the renamed row by ID.
    await expect(health).toHaveAttribute('aria-selected', 'true');
    await expect(pension).toHaveAttribute('aria-selected', 'false');
    await expect(pension).toContainText('Retirement');
    await pension.hover();
    await expect(panel.locator('[data-search-edit="fr-pension"]')).toBeVisible();

    // Cancel a second editor: the draft survives and the saved definition stays.
    await panel.locator('[data-search-edit="fr-pension"]').click();
    modal = page.locator('[role="dialog"]').last();
    await expect(modal.getByRole('heading', { name: 'Fringe — Retirement' })).toBeVisible();
    await modal.getByLabel('Edit fringe name').fill('Discarded name');
    await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(modal).toHaveCount(0);
    await expect(health).toHaveAttribute('aria-selected', 'true');
    await expect(pension).toHaveAttribute('aria-selected', 'false');
    const afterCancel = await readBudget(page, ids);
    expect(afterCancel.fringes.find(f => f.id === 'fr-pension')).toEqual({ id: 'fr-pension', name: 'Retirement', percent: 15 });
    expect(afterCancel.covered.fringes).toEqual([]);
    expect(afterCancel.past).toBe(before.past + 1);

    // Tab commits the preserved draft (A only) as its own line edit.
    await page.keyboard.press('Tab');
    await expect.poll(async () => (await readBudget(page, ids)).covered.fringes).toEqual(['fr-health']);
    const committed = await readBudget(page, ids);
    expect(committed.computed.coveredFringes.map((f: any) => ({ id: f.id, name: f.name, cents: f.cents })))
      .toEqual([{ id: 'fr-health', name: 'Health', cents: 1000 }]);
    expect(committed.computed.coveredLocalFringeCents).toBe(1000);
    expect(committed.past).toBe(before.past + 2);
    expect(committed.other.fringes).toEqual([]);
    expect(committed.other.totalCents).toBe(before.other.totalCents);

    // Undo steps are independent: the line assignment undoes without the library edit.
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => {
      const state = await readBudget(page, ids);
      return { fringes: state.covered.fringes, pension: state.fringes.find(f => f.id === 'fr-pension') };
    }).toEqual({
      fringes: [],
      pension: { id: 'fr-pension', name: 'Retirement', percent: 15 },
    });

    // Escape closes the picker without committing a saved-definition edit or draft.
    await openGlideCellEditor(page, await colRowPoint(page, 7, 2), glideCellId(7, 2));
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    const escaped = await readBudget(page, ids);
    expect(escaped.covered.fringes).toEqual([]);
    expect(escaped.fringes.find(f => f.id === 'fr-pension')).toEqual({ id: 'fr-pension', name: 'Retirement', percent: 15 });
  });

  test('edits custom groups from the Groups picker, excludes rollups, and keeps stable membership', async ({ page }) => {
    const ids = await openSeededFeature(page);
    const before = await readBudget(page, ids);
    const panel = page.locator('[data-search-panel]');
    await openGlideCellEditor(page, await colRowPoint(page, 8, 2), glideCellId(8, 2));
    const custom = panel.locator('[role="option"][data-search-item="grp-crew-tags"]');
    await expect(custom).toHaveAttribute('aria-selected', 'true');
    // Built-in rollup groups are not editable from a picker.
    await custom.hover();
    await expect(panel.locator('[data-search-edit="grp-crew-tags"]')).toBeVisible();
    await expect(panel.locator('[data-search-edit="grp-atl"]')).toHaveCount(0);
    // Toggle off in the draft, edit the definition and cancel: draft stays off.
    await custom.click();
    await expect(custom).toHaveAttribute('aria-selected', 'false');
    await custom.hover();
    await expect(panel.locator('[data-search-edit="grp-crew-tags"]')).toBeVisible();
    await panel.locator('[data-search-edit="grp-crew-tags"]').click();
    let modal = page.locator('[role="dialog"]').last();
    await expect(modal.getByRole('heading', { name: 'Group — Crew tags' })).toBeVisible();
    await modal.getByLabel('Edit group name').fill('Crew labels');
    await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(modal).toHaveCount(0);
    await expect(custom).toHaveAttribute('aria-selected', 'false');
    expect((await readBudget(page, ids)).groups.find(g => g.id === 'grp-crew-tags')).toEqual({ id: 'grp-crew-tags', name: 'Crew tags' });

    // Save a rename by ID: membership/cell IDs stay, the line is not rewritten.
    await custom.hover();
    await panel.locator('[data-search-edit="grp-crew-tags"]').click();
    modal = page.locator('[role="dialog"]').last();
    await modal.getByLabel('Edit group name').fill('Crew labels');
    await modal.getByRole('button', { name: 'Save group' }).last().click();
    await expect(modal).toHaveCount(0);
    await expect.poll(async () => {
      const state = await readBudget(page, ids);
      return {
        group: state.groups.find(g => g.id === 'grp-crew-tags'),
        lineGroups: state.covered.groups,
        past: state.past - before.past,
      };
    }).toEqual({
      group: { id: 'grp-crew-tags', name: 'Crew labels' },
      lineGroups: ['grp-crew-tags'],
      past: 1,
    });
    await expect(custom).toContainText('Crew labels');
    await expect(custom).toHaveAttribute('aria-selected', 'false');
    // Dismissing the picker cancels the toggled-off draft; stored membership stays.
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    const after = await readBudget(page, ids);
    expect(after.covered.groups).toEqual(['grp-crew-tags']);
    expect(after.groups.find(g => g.id === 'grp-crew-tags')).toEqual({ id: 'grp-crew-tags', name: 'Crew labels' });

    // Reopen, deselect by stable ID and Tab: the line loses only that group.
    await openGlideCellEditor(page, await colRowPoint(page, 8, 2), glideCellId(8, 2));
    await expect(custom).toHaveAttribute('aria-selected', 'true');
    await custom.click();
    await expect(custom).toHaveAttribute('aria-selected', 'false');
    await page.keyboard.press('Tab');
    await expect.poll(async () => (await readBudget(page, ids)).covered.groups).toEqual([]);
    expect((await readBudget(page, ids)).groups.find(g => g.id === 'grp-crew-tags')).toEqual({ id: 'grp-crew-tags', name: 'Crew labels' });
  });
});
