import { test, expect } from '@playwright/test';
import {
  openCallTimesSection as openCallTimes, day1CastIds as day1Cast, callsFor, stageCellPoint,
  openGlideCellEditor, waitForGlideCellSelected, glideCellId,
} from './helpers';

/**
 * Day Times Glide (roadmap 101) — the inline spreadsheet editor for a day's
 * call-time overrides. Drives the real Glide canvas by geometry (the component
 * auto-fits columns to the card and sizes rows to content), asserts the SAME
 * `daybreakMeta.elementCalls` path the rest of the app uses, and that every
 * grid operation is ONE undo entry.
 */

test.describe('Day Times Glide (roadmap 101)', () => {
  test('renders an inline grid per category, sized to content with no scrolling', async ({ page }) => {
    await openCallTimes(page);
    const first = page.locator('[data-day-times-glide]').first();
    await expect(first).toBeVisible();
    await expect(page.locator('[data-section="callTimes"]')).toContainText('Cast');

    // Auto-fit: no horizontal or vertical overflow anywhere in the grid.
    const box = await first.locator('.dvn-scroller').evaluate((el) => ({
      sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight,
    }));
    expect(box.sw).toBeLessThanOrEqual(box.cw);
    expect(box.sh).toBeLessThanOrEqual(box.ch);
  });

  test('editor seeds the default expression / resolved time, fully selected; Enter stores no override; the anchor takes a relative override (roadmaps 141/207)', async ({ page }) => {
    await openCallTimes(page);
    const cast = await day1Cast(page);
    expect(cast.length).toBeGreaterThan(0);
    expect(await callsFor(page, cast[0])).toBeNull();

    const cell = await stageCellPoint(page, 0, 0);
    // Stage column 0 → a11y col 4 (ID, Character, Artiste, SWF precede it).
    const ta = await openGlideCellEditor(page, cell, glideCellId(4, 0));

    // The overlay opens with the whole seed selected — not blank, so typing
    // replaces it instead of requiring a retype. A non-anchor stage seeds with
    // its default lead expression (`-1h`), an anchor/override with a time.
    await expect.poll(() => ta.evaluate((el: HTMLTextAreaElement) =>
      el.value.length > 0 && el.selectionStart === 0 && el.selectionEnd === el.value.length,
    ), { timeout: 4000 }).toBe(true);
    expect(await ta.inputValue()).toMatch(/^(\d{1,2}:\d{2}|[+-]\d+(?:h|m))$/);

    // Enter without typing must NOT pin a spurious override (or an undo entry).
    await ta.press('Enter');
    await expect.poll(() => callsFor(page, cast[0]), { timeout: 4000 }).toBeNull();
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(0);

    // --- the anchor (LAST stage, On Set) takes a relative override (roadmap 207) ---
    // Resolve the cast chain's stage columns from the project settings — the
    // LAST configured stage is the anchor (seed-agnostic).
    const stageKeys: string[] = await page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      const s = p.productionInfo?.callTimes;
      const stages = s?.stages?.length ? s.stages : [
        { key: 'pickup' }, { key: 'arrive' }, { key: 'hmua' }, { key: 'costume' }, { key: 'onSet' },
      ];
      const keys = s?.categoryStages?.cast ?? ['pickup', 'arrive', 'hmua', 'costume', 'onSet'];
      return stages.filter((st: any) => keys.includes(st.key)).map((st: any) => st.key as string);
    });
    const anchorKey = stageKeys[stageKeys.length - 1];
    expect(anchorKey).toBeTruthy();

    // An untouched anchor seeds with the resolved first-scene call — Enter must
    // store nothing (roadmap 141).
    const anchorCell = await stageCellPoint(page, 0, stageKeys.length - 1);
    // The anchor stage column's a11y index (cols 0-3 are ID/Character/Artiste/SWF).
    const anchorCellA11y = glideCellId(4 + stageKeys.length - 1, 0);
    const anchorTa = await openGlideCellEditor(page, anchorCell, anchorCellA11y);
    expect(await anchorTa.inputValue()).toMatch(/^\d{1,2}:\d{2}$/);
    await anchorTa.press('Enter');
    await expect.poll(() => callsFor(page, cast[0]), { timeout: 4000 }).toBeNull();
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(0);

    // A relative override sticks on the anchor (one undo entry), and the
    // stored expression round-trips into the editor.
    const anchorTa2 = await openGlideCellEditor(page, anchorCell, anchorCellA11y);
    await anchorTa2.click();
    await anchorTa2.fill('+30m');
    await anchorTa2.press('Enter');
    await expect.poll(() => callsFor(page, cast[0]), { timeout: 5000 }).toEqual({ [anchorKey]: '+30m' });
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(1);

    const anchorTa3 = await openGlideCellEditor(page, anchorCell, anchorCellA11y);
    await expect(anchorTa3).toHaveValue('+30m', { timeout: 4000 });
    await anchorTa3.press('Escape');

    // Undo clears it back to the computed first-scene call.
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(() => callsFor(page, cast[0]), { timeout: 4000 }).toBeNull();
  });

  test('edits a cell, pastes a block, and each op is one undo entry', async ({ page }) => {
    await openCallTimes(page);
    const cast = await day1Cast(page);
    expect(cast.length).toBeGreaterThan(0);

    // --- edit the first stage cell of row 0 (overlay editor) ---
    const first = await stageCellPoint(page, 0, 0);
    const ta = await openGlideCellEditor(page, first, glideCellId(4, 0));
    await ta.click();
    await ta.fill('07:00');
    await expect(ta).toHaveValue('07:00', { timeout: 4000 });
    await ta.press('Enter');

    await expect.poll(() => callsFor(page, cast[0]), { timeout: 5000 }).toEqual({ pickup: '07:00' });
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(1);

    // --- paste a 2x2 block from the same anchor (native paste event path) ---
    if (cast.length >= 2) {
      await page.mouse.click(first.x, first.y);
      await page.evaluate(() => {
        const dt = new DataTransfer();
        dt.setData('text/plain', '08:00\t-45m\n07:30\t-1h');
        document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      });
      await expect.poll(() => callsFor(page, cast[0]), { timeout: 5000 }).toEqual({ pickup: '08:00', arrive: '-45m' });
      await expect.poll(() => callsFor(page, cast[1]), { timeout: 5000 }).toEqual({ pickup: '07:30', arrive: '-1h' });
      // One undo entry for the whole paste.
      expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(2);

      // Undo restores the pre-paste state (first edit survives).
      await page.evaluate(() => (window as any).__lemonSchedule.undo());
      await expect.poll(() => callsFor(page, cast[0]), { timeout: 5000 }).toEqual({ pickup: '07:00' });
      expect(await callsFor(page, cast[1])).toBeNull();
    }

    // The Call Times card summary reflects the surviving override.
    await expect(page.locator('[data-section="callTimes"]')).toContainText('1 override');
  });

  test('editing one cell writes the value across the selected range in one undo (roadmap 139)', async ({ page }) => {
    await openCallTimes(page);
    const cast = await day1Cast(page);
    test.skip(cast.length < 3, 'seed day needs at least 3 cast for a range fill');

    // Drag a 3-row range down the first stage column.
    const a = await stageCellPoint(page, 0, 0);
    const b = await stageCellPoint(page, 2, 0);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 8 });
    await page.mouse.up();

    // Type over the anchored cell; committing spreads to the whole selection.
    // Wait for the drag's selection to commit first — `editOnType` reads the
    // committed selection and would drop the first keystroke otherwise (§E).
    await waitForGlideCellSelected(page, glideCellId(4, 0));
    await page.keyboard.type('06:00');
    const ta = page.locator('#portal input, #portal textarea').first();
    await expect(ta).toBeAttached({ timeout: 4000 });
    await ta.fill('06:00');
    await ta.press('Enter');

    await expect.poll(() => callsFor(page, cast[0]), { timeout: 5000 }).toEqual({ pickup: '06:00' });
    await expect.poll(() => callsFor(page, cast[1]), { timeout: 5000 }).toEqual({ pickup: '06:00' });
    await expect.poll(() => callsFor(page, cast[2]), { timeout: 5000 }).toEqual({ pickup: '06:00' });
    // The whole spread is ONE undo entry.
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(1);
  });

  test('fill-down copies an expression across rows in one undo entry', async ({ page }) => {
    await openCallTimes(page);
    const cast = await day1Cast(page);
    test.skip(cast.length < 3, 'seed day needs at least 3 cast for a fill-down');

    const src = await stageCellPoint(page, 0, 0);
    const ta = await openGlideCellEditor(page, src, glideCellId(4, 0));
    await ta.click();
    await ta.fill('06:00');
    await expect(ta).toHaveValue('06:00', { timeout: 4000 });
    await ta.press('Enter');
    await expect.poll(() => callsFor(page, cast[0]), { timeout: 5000 }).toEqual({ pickup: '06:00' });

    // Select the source cell, then drag the fill handle down two rows.
    await page.mouse.click(src.x, src.y);
    await page.mouse.move(src.x + src.stageW / 2, src.y + src.rowH / 2);
    await page.mouse.down();
    await page.mouse.move(src.x + src.stageW / 2, src.y + src.rowH * 2, { steps: 8 });
    await page.mouse.up();

    await expect.poll(() => callsFor(page, cast[1]), { timeout: 5000 }).toEqual({ pickup: '06:00' });
    await expect.poll(() => callsFor(page, cast[2]), { timeout: 5000 }).toEqual({ pickup: '06:00' });
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(2);

    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(() => callsFor(page, cast[0]), { timeout: 5000 }).toEqual({ pickup: '06:00' });
    expect(await callsFor(page, cast[1])).toBeNull();
  });

  test('single-key type-to-open + Enter commits the stock text editor value (R4 #2)', async ({ page }) => {
    await openCallTimes(page);
    const cast = await day1Cast(page);
    expect(cast.length).toBeGreaterThan(0);

    const cell = await stageCellPoint(page, 0, 0);
    await page.mouse.click(cell.x, cell.y);
    await waitForGlideCellSelected(page, glideCellId(4, 0));

    // One keystroke opens the stock TextCellEntry (editOnType seeds the temp
    // cell WITHOUT firing onChange); pressing Enter immediately must commit
    // that seeded value instead of closing with undefined and losing it.
    await page.keyboard.type('7');
    const ta = page.locator('#portal input, #portal textarea').first();
    await expect(ta).toBeAttached({ timeout: 4000 });
    await expect(ta).toHaveValue('7');
    await page.keyboard.press('Enter');

    await expect.poll(() => callsFor(page, cast[0]), { timeout: 5000 }).toEqual({ pickup: '7' });
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(1);
  });

  test('adds an element with no scene to the day (item 164)', async ({ page }) => {
    await openCallTimes(page);
    const cast = await day1Cast(page);
    // A cast member who is NOT in day 1's scenes — the picker only lists them.
    const spare = await page.evaluate((onDay) => {
      const p = (window as any).__lemonSchedule.getProject();
      const member = (p.castMembers || []).find((m: any) => !onDay.includes(m.id));
      return member ? { id: String(member.id), name: String(member.name) } : null;
    }, cast);
    expect(spare).toBeTruthy();
    if (!spare) return;

    await page.locator('[data-day-element-add]').getByRole('button', { name: 'Add element…' }).click();
    await page.getByRole('combobox', { name: 'Search cast, props, wardrobe…' }).fill(spare.name);
    await page.getByRole('option').filter({ hasText: spare.name }).first().click();

    // The element lands on the GOVERNING daybreak (pinned for day 1) as an
    // added element, and the card counts it — one undo entry.
    await expect.poll(() => page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      return gov?.daybreakMeta?.extraElements?.cast || [];
    }), { timeout: 5000 }).toContain(spare.id);
    await expect(page.locator('[data-section="callTimes"]')).toContainText('1 added');
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(1);
  });
});
