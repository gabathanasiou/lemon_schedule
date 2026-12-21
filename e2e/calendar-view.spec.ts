import { test, expect } from '@playwright/test';
import { openSeededProject, reloadProject, waitForOverlaySettle, clickMenuText, seedLeadCast } from './helpers';

/** WebKit quirk: clicking a fixed kit-menu item over a deep-scrolled calendar
 *  grid can miss (Playwright's hit-test finds the grid underneath even though
 *  the menu is the painted top layer). A DOM click on the item is semantically
 *  identical — the menu IS on top and the item IS the target. */
/** Calendar View prefs: "Expand Day Cells" (default ON) sizes strips-mode day
 *  cells to their content; turning it off returns the fixed 170px rows. */
test('calendar view: day cells expand by default; Expand Day Cells toggle restores fixed height', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();

  // Pick the section with the most strips — its cell is the tallest.
  const richDate = await page.evaluate(() => {
    const rows = (window as any).__lemonSchedule.getRows();
    const secs = (rows?.sections || []).filter((s: any) => !s.isPinned);
    let best: any = null;
    for (const s of secs) {
      if (s.rows.length > (best?.rows.length ?? 0)) best = s;
    }
    return best ? best.date : '';
  });
  expect(richDate).toBeTruthy();

  // The grid virtualizes months — scroll to the bottom so the richest day's
  // cell mounts (its month may be beyond the initial viewport).
  await page.locator('[data-cal-grid]').evaluate(el => { el.scrollTop = el.scrollHeight; });
  const cell = page.locator(`[data-date-key="${richDate}"]`).first();
  await expect(cell).toBeVisible();

  const height = async () => (await cell.boundingBox())!.height;

  // Default = expanded: the cell grows past the fixed 170px.
  const expandedH = await height();
  expect(expandedH).toBeGreaterThan(170);

  // View menu → Expand Day Cells (on) → off: fixed 170px rows.
  await page.getByRole('button', { name: 'View' }).click();
  // The menu morphs open (~220ms) — a mid-morph item is at a transformed
  // position and the click can land on whatever is underneath it.
  await waitForOverlaySettle(page);
  await clickMenuText(page, 'Expand Day Cells');
  await page.keyboard.press('Escape');
  await expect.poll(height).toBe(170);

  // Toggle back on: expands again, and the pref persisted.
  await page.getByRole('button', { name: 'View' }).click();
  await waitForOverlaySettle(page);
  await clickMenuText(page, 'Expand Day Cells');
  await page.keyboard.press('Escape');
  await expect.poll(height).toBeGreaterThan(170);

  await reloadProject(page);
  // The route restores Calendar; scope to the header so the identical-named
  // Calendar sub-tab can't make the locator ambiguous.
  await page.locator('header').getByRole('button', { name: 'Calendar', exact: true }).click();
  await page.getByRole('button', { name: 'View' }).click();
  await waitForOverlaySettle(page);
  await expect(page.getByText('Expand Day Cells', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem('lemon_schedule_calendar_view') || '{}').expandDays);
  expect(persisted).toBe(true);
});

test('calendar cards stay compact (pixel-equal to content) with no added buttons/handles; scroll grid is keyboard focusable', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });

  const state = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('[data-row-id]')) as HTMLElement[];
    const cardsCompact = cards.every(el => {
      const r = el.getBoundingClientRect();
      const child = el.firstElementChild?.getBoundingClientRect();
      return !!child && Math.abs(r.height - child.height) < 0.6 && Math.abs(r.width - child.width) < 0.6;
    });
    const grid = document.querySelector('[data-cal-grid]');
    return {
      cardCount: cards.length,
      cardsCompact,
      cardButtons: cards.filter(el => el.tagName === 'BUTTON').length,
      cardRoleButtons: cards.filter(el => el.getAttribute('role') === 'button').length,
      handles: document.querySelectorAll('[data-row-drag-handle]').length,
      gridButtons: document.querySelectorAll('[data-cal-grid] button').length,
      gridTabIndex: grid?.getAttribute('tabindex'),
      gridLabel: grid?.getAttribute('aria-label'),
    };
  });
  expect(state.cardCount).toBeGreaterThan(0);
  expect(state.cardsCompact).toBe(true);
  expect(state.cardButtons).toBe(0);
  expect(state.cardRoleButtons).toBe(0);
  expect(state.handles).toBe(0);
  expect(state.gridButtons).toBe(0);
  expect(state.gridTabIndex).toBe('0');
  expect(state.gridLabel).toBe('Calendar days');
});

test('calendar keyboard: Up/Down are day-scoped with header + edge crossing, Left/Right cross days, Tab restores panes', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });

  const readInv = () => page.evaluate(() => {
    const days = Array.from(document.querySelectorAll('[data-cal-grid] [data-date-key]')).map(el => ({
      dateKey: el.getAttribute('data-date-key') || '',
      sectionIndex: el.querySelector('[data-day-header]')?.getAttribute('data-section-index') || null,
      rowIds: Array.from(el.querySelectorAll('[data-row-id]')).map(r => r.getAttribute('data-row-id') || ''),
    })).filter(d => d.rowIds.length > 0);
    const productionHeaders = Array.from(document.querySelectorAll('[data-cal-grid] [data-date-key]'))
      .map(el => ({
        dateKey: el.getAttribute('data-date-key') || '',
        sectionIndex: el.querySelector('[data-day-header]')?.getAttribute('data-section-index') || null,
      }))
      .filter(d => d.sectionIndex != null);
    const boneyardIds = Array.from(document.querySelectorAll('[data-row-id]'))
      .filter(el => !el.closest('[data-cal-grid]'))
      .map(el => el.getAttribute('data-row-id') || '');
    return { days, productionHeaders, boneyardIds };
  });
  const selectedRowsIn = (scope: 'calendar' | 'boneyard') => page.evaluate((which) => {
    const els = Array.from(document.querySelectorAll('[data-row-id]'));
    return els
      .filter(el => (which === 'calendar' ? !!el.closest('[data-cal-grid]') : !el.closest('[data-cal-grid]')) && el.classList.contains('z-10'))
      .map(el => el.getAttribute('data-row-id') || '');
  }, scope);
  const selectedHeaderDate = () => page.evaluate(() =>
    document.querySelector('[data-day-header-selected="true"]')?.closest('[data-date-key]')?.getAttribute('data-date-key') || null,
  );

  let inv = await readInv();
  if (!inv.days.some(d => d.rowIds.length >= 2)) {
    await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const snap = b.getRows();
      const daybreaks = snap.rows.filter((r: any) => r.type === 'DAYBREAK');
      const prod = snap.sections.filter((s: any) => !s.isPinned && s.rows.length > 0).sort((a: any, c: any) => a.index - c.index);
      const target = prod[0];
      if (!target) return;
      const inTarget = new Set(target.rows);
      const extra = snap.rows.find((r: any) => r.type !== 'DAYBREAK' && !r.pinned && !inTarget.has(r.id) && r.containerId === null)
        || snap.rows.find((r: any) => r.type !== 'DAYBREAK' && !r.pinned && !inTarget.has(r.id));
      const closing = daybreaks[target.index];
      if (extra && closing) b.moveRows({ rowIds: [extra.id], beforeRowId: closing.id });
    });
    await expect.poll(async () => (await readInv()).days.some(d => d.rowIds.length >= 2)).toBe(true);
    inv = await readInv();
  }
  if (inv.boneyardIds.length < 2) {
    await page.evaluate((count) => {
      const b: any = (window as any).__lemonSchedule;
      for (let i = 0; i < count; i++) {
        b.insertRow({ row: { id: crypto.randomUUID(), type: 'NOTE', noteText: `A11Y BONEYARD ${i}` }, container: 'boneyard' });
      }
    }, 2 - inv.boneyardIds.length);
    await expect.poll(async () => (await readInv()).boneyardIds.length).toBeGreaterThanOrEqual(2);
    inv = await readInv();
  }
  expect(inv.days.length).toBeGreaterThan(0);

  const multiIdx = inv.days.findIndex(d => d.rowIds.length >= 2);
  const sourceDay = inv.days[multiIdx];
  const neighborDay = inv.days[multiIdx + 1] || inv.days[multiIdx - 1];
  expect(neighborDay).toBeTruthy();
  const sourceCard = (rowId: string) => page.locator(`[data-cal-grid] [data-date-key="${sourceDay.dateKey}"] [data-row-id="${rowId}"]`).first();
  const selectedIds = () => page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-row-id]')).filter(el => el.classList.contains('z-10')).map(el => el.getAttribute('data-row-id') || ''),
  );

  // Up/Down within the day.
  await sourceCard(sourceDay.rowIds[0]).click();
  await expect.poll(selectedIds).toEqual([sourceDay.rowIds[0]]);
  await page.keyboard.press('ArrowDown');
  await expect.poll(selectedIds).toEqual([sourceDay.rowIds[1]]);
  await page.keyboard.press('ArrowUp');
  await expect.poll(selectedIds).toEqual([sourceDay.rowIds[0]]);

  // Shift range stays scoped to the day and collapses back toward the anchor.
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(selectedIds).toEqual(sourceDay.rowIds.slice(0, 2));
  expect(await selectedRowsIn('boneyard')).toEqual([]);
  await page.keyboard.press('Shift+ArrowUp');
  await expect.poll(selectedIds).toEqual([sourceDay.rowIds[0]]);

  // Plain Up from the first ribbon selects that day's header (outline, no geometry change).
  await page.keyboard.press('ArrowUp');
  await expect.poll(selectedHeaderDate).toBe(sourceDay.dateKey);
  await expect.poll(selectedIds).toEqual([]);
  const headerState = await page.evaluate(() => {
    const header = document.querySelector('[data-day-header-selected="true"]') as HTMLElement | null;
    const cell = header?.closest('[data-date-key]') as HTMLElement | null;
    const hs = header?.getBoundingClientRect();
    const cs = cell?.getBoundingClientRect();
    const palette = (window as any).__lemonSchedule.getProject().colorPalette || {};
    const probe = document.createElement('div');
    probe.style.backgroundColor = palette.selectedStripBg || '#b20000';
    document.body.appendChild(probe);
    const expectedBg = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const cs2 = header ? getComputedStyle(header) : null;
    return {
      outline: cs2?.outlineStyle || '',
      outlineWidth: cs2?.outlineWidth || '',
      background: cs2?.backgroundColor || '',
      expectedBg,
      color: cs2?.color || '',
      headerInsideCell: !!hs && !!cs && hs.width <= cs.width + 1 && hs.height <= cs.height,
    };
  });
  expect(headerState.background).toBe(headerState.expectedBg);
  expect(headerState.outline === 'none' || headerState.outlineWidth === '0px').toBe(true);
  expect(headerState.color).not.toBe('rgba(0, 0, 0, 0)');
  expect(headerState.headerInsideCell).toBe(true);

  // Down from the header returns to the first ribbon.
  await page.keyboard.press('ArrowDown');
  await expect.poll(selectedIds).toEqual([sourceDay.rowIds[0]]);

  // Plain Left/Right cross day cells visually; row index clamped.
  const dir = multiIdx < inv.days.length - 1 ? 'ArrowRight' : 'ArrowLeft';
  const back = dir === 'ArrowRight' ? 'ArrowLeft' : 'ArrowRight';
  await page.keyboard.press(dir);
  await expect.poll(selectedIds).toEqual([neighborDay.rowIds[0]]);
  await page.keyboard.press(back);
  await expect.poll(selectedIds).toEqual([sourceDay.rowIds[0]]);

  // Plain Down from the last ribbon selects the day header of the below day cell
  // (or the boneyard when no day cell exists below).
  const lastRow = sourceDay.rowIds[sourceDay.rowIds.length - 1];
  await sourceCard(lastRow).click();
  await expect.poll(selectedIds).toEqual([lastRow]);
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => page.evaluate((sourceDate) => {
    const headerDate = document.querySelector('[data-day-header-selected="true"]')?.closest('[data-date-key]')?.getAttribute('data-date-key') || null;
    const rows = Array.from(document.querySelectorAll('[data-row-id]')).filter(el => el.classList.contains('z-10')).length;
    return headerDate ? headerDate !== sourceDate : rows > 0;
  }, sourceDay.dateKey)).toBe(true);

  // Tab restores each pane's remembered ribbon (calendar <-> boneyard).
  await sourceCard(sourceDay.rowIds[0]).click();
  await expect.poll(() => selectedRowsIn('calendar')).toEqual([sourceDay.rowIds[0]]);
  await page.keyboard.press('Tab');
  await expect.poll(() => selectedRowsIn('boneyard')).toEqual([inv.boneyardIds[0]]);
  await page.locator(`[data-row-id="${inv.boneyardIds[1]}"]`).first().click();
  await expect.poll(() => selectedRowsIn('boneyard')).toEqual([inv.boneyardIds[1]]);
  await page.keyboard.press('Tab');
  await expect.poll(() => selectedRowsIn('calendar')).toEqual([sourceDay.rowIds[0]]);
  await page.keyboard.press('Tab');
  await expect.poll(() => selectedRowsIn('boneyard')).toEqual([inv.boneyardIds[1]]);
});

test('calendar day header: Up from a selected header jumps to the visually nearest ribbon above (or announces when none)', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });

  const cells = await page.evaluate(() => Array.from(document.querySelectorAll('[data-cal-grid] [data-date-key]')).map(el => {
    const header = el.querySelector('[data-day-header]');
    const r = el.getBoundingClientRect();
    return {
      dateKey: el.getAttribute('data-date-key') || '',
      isProductionHeader: !!header && header.hasAttribute('data-section-index'),
      rowIds: Array.from(el.querySelectorAll('[data-row-id]')).map(x => x.getAttribute('data-row-id') || ''),
      cx: r.x + r.width / 2,
      cy: r.y + r.height / 2,
      top: r.y,
    };
  }));
  const rowBearing = cells.filter(c => c.rowIds.length > 0);
  const productionHeaders = cells.filter(c => c.isProductionHeader && c.rowIds.length > 0);
  const pairs: { src: typeof productionHeaders[number]; above: typeof rowBearing[number]; dy: number }[] = [];
  for (const src of productionHeaders) {
    for (const above of rowBearing) {
      if (above.dateKey === src.dateKey) continue;
      if (Math.abs(above.cx - src.cx) > 3) continue;
      if (above.cy >= src.cy - 5) continue;
      pairs.push({ src, above, dy: src.top - above.top });
    }
  }
  pairs.sort((a, b) => a.dy - b.dy);
  expect(pairs.length).toBeGreaterThan(0);
  const target = pairs[0];
  const liveText = () => page.evaluate(() => document.querySelector('[data-a11y-live]')?.textContent || '');
  const selectedIds = () => page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-row-id]')).filter(el => el.classList.contains('z-10')).map(el => el.getAttribute('data-row-id') || ''),
  );

  await page.locator(`[data-cal-grid] [data-date-key="${target.src.dateKey}"] [data-row-id="${target.src.rowIds[0]}"]`).first().click();
  await expect.poll(selectedIds).toEqual([target.src.rowIds[0]]);
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => page.evaluate(() =>
    document.querySelector('[data-day-header-selected="true"]')?.closest('[data-date-key]')?.getAttribute('data-date-key') || null,
  )).toBe(target.src.dateKey);
  await page.keyboard.press('ArrowUp');
  await expect.poll(selectedIds).toEqual([target.above.rowIds[target.above.rowIds.length - 1]]);

  // No row-bearing cell above in the same column: stay on the header and announce it.
  const noAbove = productionHeaders.find(src => !pairs.some(p => p.src.dateKey === src.dateKey));
  if (noAbove) {
    await page.locator(`[data-cal-grid] [data-date-key="${noAbove.dateKey}"] [data-row-id="${noAbove.rowIds[0]}"]`).first().click();
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => page.evaluate(() =>
      document.querySelector('[data-day-header-selected="true"]')?.closest('[data-date-key]')?.getAttribute('data-date-key') || null,
    )).toBe(noAbove.dateKey);
    await page.keyboard.press('ArrowUp');
    await expect.poll(async () => page.evaluate(() =>
      document.querySelector('[data-day-header-selected="true"]')?.closest('[data-date-key]')?.getAttribute('data-date-key') || null,
    )).toBe(noAbove.dateKey);
    await expect.poll(liveText).toContain('No ribbon above');
  }
});

test('calendar keyboard: Down from the last ribbon of a day selects the below neighbour day header', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });

  const cells = await page.evaluate(() => Array.from(document.querySelectorAll('[data-cal-grid] [data-date-key]')).map(el => {
    const header = el.querySelector('[data-day-header]');
    const r = el.getBoundingClientRect();
    return {
      dateKey: el.getAttribute('data-date-key') || '',
      isProductionHeader: !!header && header.hasAttribute('data-section-index'),
      rowIds: Array.from(el.querySelectorAll('[data-row-id]')).map(x => x.getAttribute('data-row-id') || ''),
      cx: r.x + r.width / 2,
      cy: r.y + r.height / 2,
      top: r.y,
    };
  }));
  const pairs: { src: typeof cells[number]; below: typeof cells[number]; dy: number }[] = [];
  for (const src of cells) {
    if (src.rowIds.length === 0 || !src.isProductionHeader) continue;
    for (const below of cells) {
      if (!below.isProductionHeader || below.dateKey === src.dateKey) continue;
      if (Math.abs(below.cx - src.cx) > 3) continue;
      if (below.cy <= src.cy + 5) continue;
      pairs.push({ src, below, dy: below.top - src.top });
    }
  }
  pairs.sort((a, b) => a.dy - b.dy);
  expect(pairs.length).toBeGreaterThan(0);
  const pair = pairs[0];
  const lastRow = pair.src.rowIds[pair.src.rowIds.length - 1];
  await page.locator(`[data-cal-grid] [data-date-key="${pair.src.dateKey}"] [data-row-id="${lastRow}"]`).first().click();
  await page.keyboard.press('ArrowDown');
  const selectedHeaderDate = () => page.evaluate(() =>
    document.querySelector('[data-day-header-selected="true"]')?.closest('[data-date-key]')?.getAttribute('data-date-key') || null,
  );
  await expect.poll(selectedHeaderDate).toBe(pair.below.dateKey);
  expect(await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-row-id]')).filter(el => el.classList.contains('z-10')).length,
  )).toBe(0);

  // Down from that header still enters the first strip of the day when it has ribbons.
  if (pair.below.rowIds.length > 0) {
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-row-id]')).filter(el => el.classList.contains('z-10')).map(el => el.getAttribute('data-row-id') || ''),
    )).toEqual([pair.below.rowIds[0]]);
  }
});

test('calendar day header: click/tap selects with palette colors (no modal), Enter opens, double-click opens', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });
  const source = await page.evaluate(() => {
    const entry = Array.from(document.querySelectorAll('[data-cal-grid] [data-date-key]')).find(el => {
      const h = el.querySelector('[data-day-header]');
      return !!h && h.hasAttribute('data-section-index') && !!el.querySelector('[data-row-id]');
    })!;
    return { dateKey: entry.getAttribute('data-date-key') || '' };
  });
  const cell = page.locator(`[data-cal-grid] [data-date-key="${source.dateKey}"]`);
  const header = cell.locator('[data-day-header]').first();
  await expect(header).toBeVisible();

  await header.click();
  await expect.poll(() => page.evaluate(() =>
    document.querySelector('[data-day-header-selected="true"]')?.closest('[data-date-key]')?.getAttribute('data-date-key') || null,
  )).toBe(source.dateKey);
  await expect(page.getByText('Day Events —', { exact: false })).toHaveCount(0);
  const selectedStyle = await page.evaluate(() => {
    const headerEl = document.querySelector('[data-day-header-selected="true"]') as HTMLElement | null;
    const palette = (window as any).__lemonSchedule.getProject().colorPalette || {};
    const probe = document.createElement('div');
    probe.style.backgroundColor = palette.selectedStripBg || '#b20000';
    document.body.appendChild(probe);
    const expected = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return { bg: headerEl ? getComputedStyle(headerEl).backgroundColor : '', expected };
  });
  expect(selectedStyle.bg).toBe(selectedStyle.expected);
  // Cut on a day header is a no-op — never a phantom undo entry.
  const pastBeforeCut = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
  await page.keyboard.press('Control+x');
  expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(pastBeforeCut);
  await expect.poll(() => page.evaluate(() =>
    document.querySelector('[data-day-header-selected="true"]')?.closest('[data-date-key]')?.getAttribute('data-date-key') || null,
  )).toBe(source.dateKey);

  await page.keyboard.press('Enter');
  await expect(page.getByText('Day Events —', { exact: false })).toBeVisible();
  const modal = page.locator('[role="dialog"]').last();
  await expect(modal.getByRole('button', { name: 'Add Event' })).toBeVisible();
  const orderBeforeAlt = await page.evaluate(() => {
    const p = (window as any).__lemonSchedule.getProject();
    const v = p.versions.find((x: any) => x.id === p.activeVersionId);
    return v.rows.filter((r: any) => r.containerId != null).sort((a: any, c: any) => a.order - c.order).map((r: any) => r.id);
  });
  await page.keyboard.press('Alt+ArrowDown');
  await page.keyboard.press('Alt+ArrowLeft');
  expect(await page.evaluate(() => {
    const p = (window as any).__lemonSchedule.getProject();
    const v = p.versions.find((x: any) => x.id === p.activeVersionId);
    return v.rows.filter((r: any) => r.containerId != null).sort((a: any, c: any) => a.order - c.order).map((r: any) => r.id);
  })).toEqual(orderBeforeAlt);
  await modal.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Day Events —', { exact: false })).toBeHidden();

  await header.dblclick();
  await expect(page.getByText('Day Events —', { exact: false })).toBeVisible();
  await page.locator('[role="dialog"]').last().getByRole('button', { name: 'Done' }).click();
});

test('calendar day header violation flag opens the day modal on the Conflicts section', async ({ page }) => {
  await openSeededProject(page);
  const cast = await seedLeadCast(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });

  const date = await page.evaluate((fid) => {
    const v = (window as any).__lemonSchedule;
    const rows = v.getRows();
    const p = v.getProject();
    const secs = (rows?.sections || []).filter((s: any) => !s.isPinned);
    const workDay = secs.find((s: any) => s.rows.some((rid: string) => {
      const row = (rows.rows || []).find((r: any) => r.id === rid);
      const scene = row && p.scenes.find((x: any) => x.id === row.sceneId);
      return scene && String(scene.cast || '').split(',').map((x: string) => x.trim()).includes(String(fid));
    }));
    const d = workDay?.date ?? secs[secs.length - 1]?.date ?? '';
    v.dispatch({
      type: 'ADD_RULE',
      payload: { id: 'a11y-header-flag-rule', type: 'MAX_HOURS', castId: String(fid), maxHours: 1, dates: [d] },
    });
    return d;
  }, cast.id);
  expect(date).toBeTruthy();

  const cell = page.locator(`[data-cal-grid] [data-date-key="${date}"]`);
  await cell.scrollIntoViewIfNeeded();
  const trigger = cell.locator('[data-day-header] [data-day-violations-trigger]').first();
  await expect(trigger).toBeVisible();
  await trigger.click();

  await expect(page.getByText('Day Events —', { exact: false })).toBeVisible();
  const modal = page.locator('[role="dialog"]').last();
  await expect(modal.getByRole('button', { name: 'Conflicts', exact: true })).toBeVisible();
  await expect(modal.locator('ul li').first()).toBeVisible();
  await expect(modal.getByRole('button', { name: 'Add Event' })).toHaveCount(0);
  expect(await page.evaluate(() => !!document.querySelector('[data-day-header-selected="true"]'))).toBe(false);
  await modal.getByRole('button', { name: 'Done' }).click();
});

test('calendar day headers: arrow navigation and Alt whole-day moves carry call times, meta and stay one undo entry', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });

  const headers = await page.evaluate(() => Array.from(document.querySelectorAll('[data-cal-grid] [data-date-key]'))
    .map(el => ({
      dateKey: el.getAttribute('data-date-key') || '',
      sectionIndex: el.querySelector('[data-day-header]')?.getAttribute('data-section-index') || null,
      rowIds: Array.from(el.querySelectorAll('[data-row-id]')).map(r => r.getAttribute('data-row-id') || ''),
    }))
    .filter(d => d.sectionIndex != null));
  const sourceIdx = headers.findIndex((d, i) => d.rowIds.length > 0 && i < headers.length - 1);
  expect(sourceIdx).toBeGreaterThanOrEqual(0);
  const source = headers[sourceIdx];
  const next = headers[sourceIdx + 1];

  const setRes = await page.evaluate(({ firstRowId }) => {
    const b: any = (window as any).__lemonSchedule;
    const p = b.getProject();
    const version = p.versions.find((v: any) => v.id === p.activeVersionId);
    const ordered = version.rows
      .filter((r: any) => r.containerId != null && r.containerId !== -1)
      .sort((a: any, c: any) => (a.containerId || 0) - (c.containerId || 0) || a.order - c.order);
    const firstRowIdx = ordered.findIndex((r: any) => r.id === firstRowId);
    let gov: any = null;
    for (let i = firstRowIdx - 1; i >= 0; i--) {
      if (ordered[i].type === 'DAYBREAK') { gov = ordered[i]; break; }
    }
    if (!gov) return null;
    b.dispatch({
      type: 'UPDATE_ROW',
      payload: { versionId: version.id, rowId: gov.id, updates: { daybreakCallTime: '05:15', daybreakMeta: { note: 'A11Y DAY META' } } },
    });
    return { govId: gov.id };
  }, { firstRowId: source.rowIds[0] });
  expect(setRes).toBeTruthy();

  await page.locator(`[data-cal-grid] [data-date-key="${source.dateKey}"] [data-row-id="${source.rowIds[0]}"]`).first().click();
  await page.keyboard.press('ArrowUp');
  const selectedHeaderDate = () => page.evaluate(() =>
    document.querySelector('[data-day-header-selected="true"]')?.closest('[data-date-key]')?.getAttribute('data-date-key') || null,
  );
  await expect.poll(selectedHeaderDate).toBe(source.dateKey);

  if (sourceIdx < headers.length - 1) {
    await page.keyboard.press('ArrowRight');
    await expect.poll(selectedHeaderDate).toBe(next.dateKey);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(selectedHeaderDate).toBe(source.dateKey);
  } else if (sourceIdx > 0) {
    await page.keyboard.press('ArrowLeft');
    await expect.poll(selectedHeaderDate).toBe(headers[sourceIdx - 1].dateKey);
    await page.keyboard.press('ArrowRight');
    await expect.poll(selectedHeaderDate).toBe(source.dateKey);
  }

  const pastBefore = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
  await page.keyboard.press('Alt+ArrowRight');
  await expect.poll(async () => page.evaluate(({ movedRowId, nextDate, sourceDate }) => {
    const b: any = (window as any).__lemonSchedule;
    const p = b.getProject();
    const version = p.versions.find((v: any) => v.id === p.activeVersionId);
    const ordered = version.rows
      .filter((r: any) => r.containerId != null && r.containerId !== -1)
      .sort((a: any, c: any) => (a.containerId || 0) - (c.containerId || 0) || a.order - c.order);
    const idx = ordered.findIndex((r: any) => r.id === movedRowId);
    let gov: any = null;
    for (let i = idx - 1; i >= 0; i--) {
      if (ordered[i].type === 'DAYBREAK') { gov = ordered[i]; break; }
    }
    return {
      inNextCell: !!document.querySelector(`[data-cal-grid] [data-date-key="${nextDate}"] [data-row-id="${movedRowId}"]`),
      notInSourceCell: !document.querySelector(`[data-cal-grid] [data-date-key="${sourceDate}"] [data-row-id="${movedRowId}"]`),
      govCallTime: gov?.daybreakCallTime,
      govMetaNote: gov?.daybreakMeta?.note,
      selectedHeaderDate: (document.querySelector('[data-day-header-selected="true"]')?.closest('[data-date-key]') as HTMLElement | null)?.getAttribute('data-date-key') || null,
      past: b.pastCount(),
    };
  }, { movedRowId: source.rowIds[0], nextDate: next.dateKey, sourceDate: source.dateKey })).toEqual({
    inNextCell: true,
    notInSourceCell: true,
    govCallTime: '05:15',
    govMetaNote: 'A11Y DAY META',
    selectedHeaderDate: next.dateKey,
    past: pastBefore + 1,
  });
  await expect.poll(async () => page.evaluate(() => document.querySelector('[data-a11y-live]')?.textContent || ''))
    .toContain('Moved');
});

test('calendar spatial Alt moves: reorder/cross day cells, horizontal insertion, multi-select, boneyard unschedule/restore', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });

  const readInv = () => page.evaluate(() => ({
    days: Array.from(document.querySelectorAll('[data-cal-grid] [data-date-key]')).map(el => ({
      dateKey: el.getAttribute('data-date-key') || '',
      rowIds: Array.from(el.querySelectorAll('[data-row-id]')).map(r => r.getAttribute('data-row-id') || ''),
    })).filter(d => d.rowIds.length > 0),
    productionHeaders: Array.from(document.querySelectorAll('[data-cal-grid] [data-date-key]')).map(el => ({
      dateKey: el.getAttribute('data-date-key') || '',
      sectionIndex: el.querySelector('[data-day-header]')?.getAttribute('data-section-index') || null,
    })).filter(d => d.sectionIndex != null),
    boneyardIds: Array.from(document.querySelectorAll('[data-row-id]')).filter(el => !el.closest('[data-cal-grid]')).map(el => el.getAttribute('data-row-id') || ''),
  }));
  const selectedIds = () => page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-row-id]')).filter(el => el.classList.contains('z-10')).map(el => el.getAttribute('data-row-id') || ''),
  );
  const rowCell = (rowId: string) => page.evaluate((id) => {
    const el = document.querySelector(`[data-cal-grid] [data-row-id="${id}"]`);
    const cell = el?.closest('[data-date-key]');
    if (!cell) return null;
    return {
      date: cell.getAttribute('data-date-key') || '',
      rows: Array.from(cell.querySelectorAll('[data-row-id]')).map(r => r.getAttribute('data-row-id') || ''),
    };
  }, rowId);
  const card = (rowId: string) => page.locator(`[data-cal-grid] [data-row-id="${rowId}"]`).first();
  const liveText = () => page.evaluate(() => document.querySelector('[data-a11y-live]')?.textContent || '');

  let inv = await readInv();
  if (inv.boneyardIds.length < 2) {
    await page.evaluate((count) => {
      const b: any = (window as any).__lemonSchedule;
      for (let i = 0; i < count; i++) {
        b.insertRow({ row: { id: crypto.randomUUID(), type: 'NOTE', noteText: `A11Y ALT BONE ${i}` }, container: 'boneyard' });
      }
    }, 2 - inv.boneyardIds.length);
    await expect.poll(async () => (await readInv()).boneyardIds.length).toBeGreaterThanOrEqual(2);
    inv = await readInv();
  }
  if (!inv.days.some(d => d.rowIds.length >= 3)) {
    await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const version = p.versions.find((v: any) => v.id === p.activeVersionId);
      const ordered = version.rows
        .filter((r: any) => r.containerId != null && r.containerId !== -1)
        .sort((a: any, c: any) => (a.containerId || 0) - (c.containerId || 0) || a.order - c.order);
      const closing = ordered.find((r: any) => r.type === 'DAYBREAK' && !r.pinned);
      if (!closing) return;
      for (let i = 0; i < 2; i++) {
        b.insertRow({ row: { id: crypto.randomUUID(), type: 'NOTE', noteText: `A11Y CELL ${i}` }, beforeRowId: closing.id });
      }
    });
    await expect.poll(async () => (await readInv()).days.some(d => d.rowIds.length >= 3)).toBe(true);
    inv = await readInv();
  }
  const sourceDay = inv.days.find(d => d.rowIds.length >= 3)!;
  const prodPos = inv.productionHeaders.findIndex(h => h.dateKey === sourceDay.dateKey);
  const nextHeader = inv.productionHeaders[prodPos + 1];
  expect(nextHeader).toBeTruthy();

  const rowA = sourceDay.rowIds[1];
  await card(rowA).click();
  await expect.poll(selectedIds).toEqual([rowA]);
  const beforeDown = await rowCell(rowA);
  await page.keyboard.press('Alt+ArrowDown');
  await expect.poll(async () => (await rowCell(rowA))?.rows.indexOf(rowA)).toBe((beforeDown?.rows.indexOf(rowA) ?? 0) + 1);
  await expect.poll(liveText).toContain('down within');
  await page.keyboard.press('Alt+ArrowUp');
  await expect.poll(async () => (await rowCell(rowA))?.rows.indexOf(rowA)).toBe(beforeDown?.rows.indexOf(rowA));

  // Alt+Right moves to the visually next day cell at the matching vertical position.
  const sourceIndexInDay = beforeDown!.rows.indexOf(rowA);
  await page.keyboard.press('Alt+ArrowRight');
  await expect.poll(async () => (await rowCell(rowA))?.date).toBe(nextHeader.dateKey);
  expect((await rowCell(rowA))!.rows.indexOf(rowA)).toBeLessThanOrEqual(sourceIndexInDay);
  await expect.poll(liveText).toContain('Moved');

  // Multi-select moves as an ordered block.
  const fresh = await readInv();
  const multiDay = fresh.days.find(d => d.rowIds.length >= 3)!;
  const first = multiDay.rowIds[0];
  const second = multiDay.rowIds[1];
  await card(first).click();
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(selectedIds).toEqual([first, second]);
  const multiNext = fresh.productionHeaders[fresh.productionHeaders.findIndex(h => h.dateKey === multiDay.dateKey) + 1];
  if (multiNext) {
    await page.keyboard.press('Alt+ArrowRight');
    await expect.poll(async () => (await rowCell(first))?.date).toBe(multiNext.dateKey);
    const targetRows = (await rowCell(first))!.rows;
    expect(targetRows.indexOf(second)).toBe(targetRows.indexOf(first) + 1);
    expect(await selectedIds()).toEqual([first, second]);
  }

  // Alt+Left at the leftmost production day unschedules into boneyard; Alt+Right restores to remembered day/position.
  let leftHeader = fresh.productionHeaders[0];
  let leftDay = (await readInv()).days.find(d => d.dateKey === leftHeader.dateKey);
  if (!leftDay) {
    await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const version = p.versions.find((v: any) => v.id === p.activeVersionId);
      const ordered = version.rows
        .filter((r: any) => r.containerId != null && r.containerId !== -1)
        .sort((a: any, c: any) => (a.containerId || 0) - (c.containerId || 0) || a.order - c.order);
      const closing = ordered.find((r: any) => r.type === 'DAYBREAK' && !r.pinned);
      if (closing) b.insertRow({ row: { id: crypto.randomUUID(), type: 'NOTE', noteText: 'A11Y FIRST DAY' }, beforeRowId: closing.id });
    });
    await expect.poll(async () => (await readInv()).days.some(d => d.dateKey === leftHeader.dateKey)).toBe(true);
  }
  let fresh2 = await readInv();
  leftHeader = fresh2.productionHeaders[0];
  leftDay = fresh2.days.find(d => d.dateKey === leftHeader.dateKey)!;
  const unscheduleId = leftDay.rowIds[0];
  const posBefore = await rowCell(unscheduleId);
  await card(unscheduleId).click();
  await expect.poll(selectedIds).toEqual([unscheduleId]);
  await page.keyboard.press('Alt+ArrowLeft');
  await expect.poll(async () => page.evaluate((id) => {
    const b: any = (window as any).__lemonSchedule;
    const p = b.getProject();
    const v = p.versions.find((x: any) => x.id === p.activeVersionId);
    return v.rows.find((r: any) => r.id === id)?.containerId;
  }, unscheduleId)).toBeNull();
  await expect.poll(liveText).toContain('Boneyard');
  await page.keyboard.press('Alt+ArrowRight');
  await expect.poll(async () => (await rowCell(unscheduleId))?.date).toBe(posBefore?.date);
  await expect.poll(async () => (await rowCell(unscheduleId))?.rows.indexOf(unscheduleId)).toBe(posBefore?.rows.indexOf(unscheduleId));
});

test('calendar day header pointer drag works again (swap) and card drag still works', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });

  const dayHeaders = await page.evaluate(() => Array.from(document.querySelectorAll('[data-cal-grid] [data-date-key]')).map(el => {
    const header = el.querySelector('[data-day-header]') as HTMLElement | null;
    if (!header) return null;
    const hr = header.getBoundingClientRect();
    const cr = el.getBoundingClientRect();
    return {
      dateKey: el.getAttribute('data-date-key') || '',
      cursor: getComputedStyle(header).cursor,
      hx: hr.x + hr.width / 2,
      hy: hr.y + hr.height / 2,
      cx: cr.x + cr.width / 2,
      cy: cr.y + cr.height / 2,
    };
  }).filter((x): x is NonNullable<typeof x> => !!x && x.cursor === 'grab'));
  expect(dayHeaders.length).toBeGreaterThanOrEqual(2);
  const src = dayHeaders[0];
  const tgt = dayHeaders[1];
  const rowsOf = (date: string) => page.evaluate((d) =>
    Array.from(document.querySelectorAll(`[data-cal-grid] [data-date-key="${d}"] [data-row-id]`)).map(r => r.getAttribute('data-row-id') || ''),
  date);
  const beforeSrc = await rowsOf(src.dateKey);
  const beforeTgt = await rowsOf(tgt.dateKey);
  expect(beforeSrc.length + beforeTgt.length).toBeGreaterThan(0);

  await page.mouse.move(src.hx, src.hy);
  await page.mouse.down();
  await page.mouse.move(src.hx + 4, src.hy + 2);
  await page.mouse.move(tgt.cx, tgt.cy, { steps: 20 });
  await expect.poll(async () => page.evaluate(() =>
    Array.from(document.querySelectorAll('div')).some(e => /^DAY \d+/.test(e.textContent || '') && e.children.length === 0),
  )).toBe(true);
  await page.mouse.up();
  await expect.poll(async () => ({ srcRows: await rowsOf(src.dateKey), tgtRows: await rowsOf(tgt.dateKey) }), { timeout: 5000 })
    .toEqual({ srcRows: beforeTgt, tgtRows: beforeSrc });
  expect(await page.evaluate(() => !!document.querySelector('[data-day-header-selected="true"]'))).toBe(false);
  expect(await page.evaluate(() => !!document.querySelector('[role="dialog"]'))).toBe(false);

  // Calendar card drag still works (moves a card into another production day cell).
  const dragInfo = await page.evaluate(() => {
    const cells = Array.from(document.querySelectorAll('[data-cal-grid] [data-date-key]'))
      .filter(el => !!el.querySelector('[data-day-header][data-section-index]'));
    const srcCell = cells.find(el => !!el.querySelector('[data-row-id]'))!;
    const cardEl = srcCell.querySelector('[data-row-id]') as HTMLElement;
    const tgtCell = cells.find(el => el.getAttribute('data-date-key') !== srcCell.getAttribute('data-date-key'))!;
    const cr = cardEl.getBoundingClientRect();
    const tr = tgtCell.getBoundingClientRect();
    return {
      cardId: cardEl.getAttribute('data-row-id') || '',
      tgtDate: tgtCell.getAttribute('data-date-key') || '',
      x: cr.x + cr.width / 2,
      y: cr.y + cr.height / 2,
      tx: tr.x + tr.width / 2,
      ty: tr.y + tr.height / 2,
    };
  });
  await page.mouse.move(dragInfo.x, dragInfo.y);
  await page.mouse.down();
  await page.mouse.move(dragInfo.x + 4, dragInfo.y + 2);
  await page.mouse.move(dragInfo.tx, dragInfo.ty, { steps: 20 });
  await page.mouse.up();
  await expect.poll(async () => page.evaluate(({ id, dateKey }) =>
    !!document.querySelector(`[data-cal-grid] [data-date-key="${dateKey}"] [data-row-id="${id}"]`),
  { id: dragInfo.cardId, dateKey: dragInfo.tgtDate }), { timeout: 5000 }).toBe(true);
});

test('calendar View menu is a single-card kit menu: Display Field options are flat and selecting one updates cards', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });

  const target = await page.evaluate(() => {
    const b: any = (window as any).__lemonSchedule;
    const p = b.getProject();
    const v = p.versions.find((x: any) => x.id === p.activeVersionId);
    for (const card of Array.from(document.querySelectorAll('[data-cal-grid] [data-row-id]'))) {
      const rowId = card.getAttribute('data-row-id') || '';
      const row = v.rows.find((r: any) => r.id === rowId);
      const scene = row && p.scenes.find((s: any) => s.id === row.sceneId);
      if (scene && scene.set && scene.description && scene.description !== scene.set) {
        return { rowId, set: scene.set, description: scene.description, text: card.textContent || '' };
      }
    }
    return null;
  });
  expect(target).toBeTruthy();
  expect(target!.text).toContain(target!.set);

  await page.getByRole('button', { name: 'View', exact: true }).click();
  const fieldItem = page.getByRole('menuitem', { name: 'Description', exact: true });
  await expect(fieldItem).toBeVisible();
  await expect(page.getByText('Display Field', { exact: true })).toBeVisible();
  const menuState = await page.evaluate(() => {
    const menu = document.querySelector('.ui-menu');
    return {
      menuCount: document.querySelectorAll('.ui-menu').length,
      hasNestedTrigger: !!menu?.querySelector('[aria-haspopup="menu"]'),
      scrolls: menu ? ['auto', 'scroll'].includes(getComputedStyle(menu).overflowY) : false,
    };
  });
  expect(menuState.menuCount).toBe(1);
  expect(menuState.hasNestedTrigger).toBe(false);
  expect(menuState.scrolls).toBe(true);

  await fieldItem.click();
  await expect(fieldItem).toHaveCount(0);
  const after = await page.evaluate((rowId) => {
    const card = document.querySelector(`[data-cal-grid] [data-row-id="${rowId}"]`);
    return { text: card?.textContent || '' };
  }, target!.rowId);
  expect(after.text).toContain(target!.description);
  await expect.poll(async () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('lemon_schedule_calendar_view') || '{}').displayField,
  )).toBe('description');
});

test('calendar Tab restores each pane’s remembered ribbon and scroll position', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });

  const readInventory = () => page.evaluate(() => ({
    days: Array.from(document.querySelectorAll('[data-cal-grid] [data-date-key]')).map(el => ({
      dateKey: el.getAttribute('data-date-key') || '',
      rowIds: Array.from(el.querySelectorAll('[data-row-id]')).map(r => r.getAttribute('data-row-id') || ''),
    })).filter(d => d.rowIds.length > 0),
    boneyardIds: Array.from(document.querySelectorAll('[data-row-id]'))
      .filter(el => !el.closest('[data-cal-grid]'))
      .map(el => el.getAttribute('data-row-id') || ''),
  }));
  const selectedIn = (scope: 'calendar' | 'boneyard') => page.evaluate((which) => {
    const els = Array.from(document.querySelectorAll('[data-row-id]'));
    return els
      .filter(el => (which === 'calendar' ? !!el.closest('[data-cal-grid]') : !el.closest('[data-cal-grid]')) && el.classList.contains('z-10'))
      .map(el => el.getAttribute('data-row-id') || '');
  }, scope);

  let inv = await readInventory();
  if (inv.boneyardIds.length < 2) {
    await page.evaluate((count) => {
      const b: any = (window as any).__lemonSchedule;
      for (let i = 0; i < count; i++) {
        b.insertRow({ row: { id: crypto.randomUUID(), type: 'NOTE', noteText: `A11Y BONEYARD ${i}` }, container: 'boneyard' });
      }
    }, 2 - inv.boneyardIds.length);
    await expect.poll(async () => (await readInventory()).boneyardIds.length).toBeGreaterThanOrEqual(2);
    inv = await readInventory();
  }
  expect(inv.days.length).toBeGreaterThan(0);

  const sourceDay = inv.days[inv.days.length - 1];
  const rowA = sourceDay.rowIds[0];
  const rowB = inv.boneyardIds[1];
  await page.locator(`[data-cal-grid] [data-date-key="${sourceDay.dateKey}"] [data-row-id="${rowA}"]`).first().click();
  await expect.poll(() => selectedIn('calendar')).toEqual([rowA]);
  const scheduledScroll = await page.evaluate(() => document.querySelector<HTMLElement>('[data-cal-grid]')?.scrollTop ?? 0);

  // Tab -> boneyard (no memory yet: first boneyard row), then select a different boneyard ribbon B.
  await page.keyboard.press('Tab');
  await expect.poll(() => selectedIn('boneyard')).toEqual([inv.boneyardIds[0]]);
  await page.locator(`[data-row-id="${rowB}"]`).first().click();
  await expect.poll(() => selectedIn('boneyard')).toEqual([rowB]);
  const boneyardScroll = await page.evaluate(() => document.querySelector<HTMLElement>('[data-boneyard-scroll]')?.scrollTop ?? 0);

  // Tab back restores scheduled ribbon A, then Tab again restores boneyard ribbon B.
  await page.keyboard.press('Tab');
  await expect.poll(() => selectedIn('calendar')).toEqual([rowA]);
  await expect.poll(() => selectedIn('boneyard')).toEqual([]);
  const restoredScheduledScroll = await page.evaluate(() => document.querySelector<HTMLElement>('[data-cal-grid]')?.scrollTop ?? 0);
  expect(Math.abs(restoredScheduledScroll - scheduledScroll)).toBeLessThan(2);
  await page.keyboard.press('Tab');
  await expect.poll(() => selectedIn('boneyard')).toEqual([rowB]);
  await expect.poll(() => selectedIn('calendar')).toEqual([]);
  const restoredBoneyardScroll = await page.evaluate(() => document.querySelector<HTMLElement>('[data-boneyard-scroll]')?.scrollTop ?? 0);
  expect(Math.abs(restoredBoneyardScroll - boneyardScroll)).toBeLessThan(2);
});

test('calendar keyboard: collapsed boneyard is never a hidden target; expand restores Tab', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });
  const selectedIn = (scope: 'calendar' | 'boneyard') => page.evaluate((which) => {
    const els = Array.from(document.querySelectorAll('[data-row-id]'));
    return els
      .filter(el => (which === 'calendar' ? !!el.closest('[data-cal-grid]') : !el.closest('[data-cal-grid]')) && el.classList.contains('z-10'))
      .map(el => el.getAttribute('data-row-id') || '');
  }, scope);

  let inv = await page.evaluate(() => ({
    days: Array.from(document.querySelectorAll('[data-cal-grid] [data-date-key]')).map(el => ({
      dateKey: el.getAttribute('data-date-key') || '',
      rowIds: Array.from(el.querySelectorAll('[data-row-id]')).map(r => r.getAttribute('data-row-id') || ''),
    })).filter(d => d.rowIds.length > 0),
    boneyardIds: Array.from(document.querySelectorAll('[data-row-id]')).filter(el => !el.closest('[data-cal-grid]')).map(el => el.getAttribute('data-row-id') || ''),
  }));
  if (inv.boneyardIds.length === 0) {
    await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      b.insertRow({ row: { id: crypto.randomUUID(), type: 'NOTE', noteText: 'A11Y COLLAPSED BONE' }, container: 'boneyard' });
    });
    await expect.poll(async () => page.evaluate(() => Array.from(document.querySelectorAll('[data-row-id]')).filter(el => !el.closest('[data-cal-grid]')).length)).toBeGreaterThan(0);
    inv = await page.evaluate(() => ({
      days: Array.from(document.querySelectorAll('[data-cal-grid] [data-date-key]')).map(el => ({
        dateKey: el.getAttribute('data-date-key') || '',
        rowIds: Array.from(el.querySelectorAll('[data-row-id]')).map(r => r.getAttribute('data-row-id') || ''),
      })).filter(d => d.rowIds.length > 0),
      boneyardIds: Array.from(document.querySelectorAll('[data-row-id]')).filter(el => !el.closest('[data-cal-grid]')).map(el => el.getAttribute('data-row-id') || ''),
    }));
  }
  const hiddenIds = inv.boneyardIds;
  const day = inv.days.find(d => d.rowIds.length > 0)!;
  const rowId = day.rowIds[0];
  await page.locator(`[data-cal-grid] [data-date-key="${day.dateKey}"] [data-row-id="${rowId}"]`).first().click();
  await expect.poll(() => selectedIn('calendar')).toEqual([rowId]);

  await page.getByTitle('Collapse Sidebar').click();
  await expect(page.locator('[data-boneyard-scroll]')).toHaveCount(0);
  await expect.poll(() => selectedIn('calendar')).toEqual([rowId]);

  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => selectedIn('calendar')).toEqual([rowId]);
  await expect.poll(() => selectedIn('boneyard')).toEqual([]);
  await page.keyboard.press('Tab');
  await expect.poll(() => selectedIn('calendar')).toEqual([rowId]);
  await expect.poll(() => selectedIn('boneyard')).toEqual([]);

  // Delete acts on the visible calendar selection, never on hidden boneyard rows.
  await page.locator(`[data-cal-grid] [data-date-key="${day.dateKey}"] [data-row-id="${rowId}"]`).first().click();
  await expect.poll(() => selectedIn('calendar')).toEqual([rowId]);
  const hiddenSnapshot = await page.evaluate((ids) => {
    const p = (window as any).__lemonSchedule.getProject();
    const v = p.versions.find((x: any) => x.id === p.activeVersionId);
    return ids.map((id: string) => {
      const r = v.rows.find((x: any) => x.id === id);
      return { id, containerId: r?.containerId, order: r?.order };
    });
  }, hiddenIds);
  await page.keyboard.press('Delete');
  await expect.poll(async () => page.evaluate((id) => {
    const p = (window as any).__lemonSchedule.getProject();
    const v = p.versions.find((x: any) => x.id === p.activeVersionId);
    return v.rows.find((r: any) => r.id === id)?.containerId;
  }, rowId)).toBeNull();
  expect(await page.evaluate((ids) => {
    const p = (window as any).__lemonSchedule.getProject();
    const v = p.versions.find((x: any) => x.id === p.activeVersionId);
    return ids.map((id: string) => {
      const r = v.rows.find((x: any) => x.id === id);
      return { id, containerId: r?.containerId, order: r?.order };
    });
  }, hiddenIds)).toEqual(hiddenSnapshot);

  await page.getByTitle('Show Boneyard').click();
  await expect(page.locator('[data-boneyard-scroll]')).toBeVisible();
  const nextDayRow = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-cal-grid] [data-row-id]')).map(el => el.getAttribute('data-row-id') || '').find(Boolean) || null,
  );
  if (nextDayRow) {
    await page.locator(`[data-cal-grid] [data-row-id="${nextDayRow}"]`).first().click();
    await expect.poll(() => selectedIn('calendar')).toEqual([nextDayRow]);
    await page.keyboard.press('Tab');
    await expect.poll(async () => (await selectedIn('boneyard')).length).toBe(1);
  }
});

test('calendar keyboard: fresh no-selection arrows enter visible calendar items (skip hidden boneyard)', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();
  await page.locator('[data-cal-grid]').waitFor({ timeout: 15000 });
  const selection = () => page.evaluate(() => ({
    calendarRows: Array.from(document.querySelectorAll('[data-cal-grid] [data-row-id]')).filter(el => el.classList.contains('z-10')).length,
    boneyardRows: Array.from(document.querySelectorAll('[data-row-id]')).filter(el => !el.closest('[data-cal-grid]') && el.classList.contains('z-10')).length,
    header: document.querySelector('[data-day-header-selected="true"]')?.closest('[data-date-key]')?.getAttribute('data-date-key') || null,
  }));
  await page.keyboard.press('Escape');
  expect(await selection()).toEqual({ calendarRows: 0, boneyardRows: 0, header: null });
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => {
    const s = await selection();
    return s.calendarRows + s.boneyardRows + (s.header ? 1 : 0);
  }).toBe(1);
  const first = await selection();
  expect(first.boneyardRows).toBe(0);
  expect(first.calendarRows + (first.header ? 1 : 0)).toBe(1);

  await page.keyboard.press('Escape');
  await page.getByTitle('Collapse Sidebar').click();
  await expect(page.locator('[data-boneyard-scroll]')).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => {
    const s = await selection();
    return s.boneyardRows === 0 && s.calendarRows + (s.header ? 1 : 0) === 1;
  }).toBe(true);
});

test('Cmd/Ctrl-click toggles selection in the stripboard, calendar and boneyard', async ({ page }) => {
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await page.waitForSelector('[data-row-id]', { timeout: 10000 });
  const selected = () => page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-row-id]'))
      .filter(el => el.classList.contains('z-10'))
      .map(el => el.getAttribute('data-row-id') || '')
      .sort(),
  );

  // Stripboard: plain select, mod-click adds a second, mod-click removes it.
  const stripRows = page.locator('[data-marquee-container]:not([data-boneyard-scroll]) [data-row-id]');
  const stripA = stripRows.nth(1);
  const stripB = stripRows.nth(2);
  const stripAId = await stripA.getAttribute('data-row-id') || '';
  const stripBId = await stripB.getAttribute('data-row-id') || '';
  await stripA.click();
  await expect.poll(selected).toEqual([stripAId]);
  await stripB.click({ modifiers: [mod] });
  await expect.poll(selected).toEqual([stripAId, stripBId].sort());
  await stripB.click({ modifiers: [mod] });
  await expect.poll(selected).toEqual([stripAId]);
  await stripA.click({ modifiers: [mod] });
  await expect.poll(selected).toEqual([]);

  // Boneyard uses the same modifier toggle.
  const boneRows = page.locator('[data-boneyard-scroll] [data-row-id]');
  const boneAId = await boneRows.nth(0).getAttribute('data-row-id') || '';
  const boneBId = await boneRows.nth(1).getAttribute('data-row-id') || '';
  await boneRows.nth(0).click();
  await expect.poll(selected).toEqual([boneAId]);
  await boneRows.nth(1).click({ modifiers: [mod] });
  await expect.poll(selected).toEqual([boneAId, boneBId].sort());
  await boneRows.nth(1).click({ modifiers: [mod] });
  await expect.poll(selected).toEqual([boneAId]);

  // Calendar cards follow the same rule.
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  await page.waitForSelector('[data-cal-grid] [data-row-id]', { timeout: 10000 });
  const calRows = page.locator('[data-cal-grid] [data-row-id]');
  const calAId = await calRows.nth(0).getAttribute('data-row-id') || '';
  const calBId = await calRows.nth(1).getAttribute('data-row-id') || '';
  await calRows.nth(0).click();
  await expect.poll(selected).toEqual([calAId]);
  await calRows.nth(1).click({ modifiers: [mod] });
  await expect.poll(selected).toEqual([calAId, calBId].sort());
  await calRows.nth(1).click({ modifiers: [mod] });
  await expect.poll(selected).toEqual([calAId]);
});
