import { test, expect, devices } from '@playwright/test';
import { ensureProject, openSeededProject, waitForPersistedProject } from './helpers';

// The stripboard day model: every row array starts with the pinned DAYBREAK
// (containerId 1, order 0) followed by the production daybreaks. Typing a
// digit on selected boneyard rows schedules them to that section — the
// boundary math must treat the pinned daybreak as non-targetable.

const sectionForLabel = (sections: any[], label: string) => sections.find((s: any) => s.label === label);
const activeVersion = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const p: any = (window as any).__lemonSchedule.getProject();
    return p.versions.find((v: any) => v.id === p.activeVersionId);
  });
const rawRow = (page: import('@playwright/test').Page, id: string) =>
  activeVersion(page).then((v: any) => v.rows.find((r: any) => r.id === id));

test.describe('Schedule keyboard & screen-reader access (roadmap 391)', () => {
  test('compact strips stay visual-neutral while fields are named and no nested controls exist', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule', exact: true }).click();
    await page.getByTestId('stripboard-day').first().waitFor({ timeout: 15000 });

    const readState = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('[data-testid="stripboard-day"] [data-row-id]'));
      const sceneRow = rows.find(r => r.querySelector('[data-ribbon-field="duration"]'));
      if (!sceneRow) return null;
      const rowRect = sceneRow.getBoundingClientRect();
      const childRect = sceneRow.firstElementChild?.getBoundingClientRect();
      const firstField = sceneRow.querySelector('[data-ribbon-field]')?.getBoundingClientRect();
      const controls = rows.flatMap(r => Array.from(r.querySelectorAll('input, textarea, select'))) as HTMLElement[];
      return {
        rowRole: sceneRow.getAttribute('role'),
        rowTabIndex: sceneRow.getAttribute('tabindex'),
        rowChildren: sceneRow.children.length,
        childWidthDiff: childRect ? Math.abs(childRect.width - rowRect.width) : 999,
        // The row root carries only the 2px bottom border beyond its content.
        childHeightDiff: childRect ? Math.abs((rowRect.height - childRect.height) - 2) : 999,
        sceneRowHeight: rowRect.height,
        firstFieldInset: firstField ? firstField.left - rowRect.left : 999,
        handles: document.querySelectorAll('[data-row-drag-handle]').length,
        gripIcons: document.querySelectorAll('[data-testid="stripboard-day"] svg.lucide-grip-vertical').length,
        rowButtons: document.querySelectorAll('[data-testid="stripboard-day"] [data-row-id] button').length,
        nestedInteractive: document.querySelectorAll(
          '[data-testid="stripboard-day"] [role="button"] input, [data-testid="stripboard-day"] [role="button"] textarea, [data-testid="stripboard-day"] [role="button"] select, [data-testid="stripboard-day"] [role="button"] button, [data-testid="stripboard-day"] button button, [data-testid="stripboard-day"] button input, [data-testid="stripboard-day"] button textarea',
        ).length,
        controlCount: controls.length,
        unnamedControls: controls.filter(el => !el.getAttribute('aria-label') && !(el as HTMLInputElement).labels?.length).length,
        labelledSceneDuration: (() => {
          const input = sceneRow.querySelector('[data-col="duration"]') as HTMLElement | null;
          return input?.getAttribute('aria-label') || '';
        })(),
      };
    });
    expect(readState).not.toBeNull();
    expect(readState!.rowRole).not.toBe('button');
    expect(readState!.rowTabIndex).toBeNull();
    expect(readState!.rowChildren).toBe(1);
    expect(readState!.childWidthDiff).toBeLessThan(1);
    expect(readState!.childHeightDiff).toBeLessThan(0.6);
    expect(readState!.sceneRowHeight).toBeLessThan(48);
    expect(readState!.firstFieldInset).toBeLessThanOrEqual(4);
    expect(readState!.handles).toBe(0);
    expect(readState!.gripIcons).toBe(0);
    expect(readState!.rowButtons).toBe(0);
    expect(readState!.nestedInteractive).toBe(0);
    expect(readState!.controlCount).toBeGreaterThan(0);
    expect(readState!.unnamedControls).toBe(0);
    expect(readState!.labelledSceneDuration).toMatch(/^Scene .+ — Duration$/);

    // Global Edit mode + row edit state: all editable fields still named, no nested controls.
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const firstSceneCell = page.locator('[data-testid="stripboard-day"] [data-ribbon-field="duration"]').first();
    await firstSceneCell.click();
    await expect.poll(async () => page.evaluate(() =>
      !!document.querySelector('[data-testid="stripboard-day"] [data-ribbon-field="cast"] input'),
    )).toBe(true);
    const editState = await page.evaluate(() => {
      const controls = Array.from(document.querySelectorAll('[data-testid="stripboard-day"] input, [data-testid="stripboard-day"] textarea, [data-testid="stripboard-day"] select')) as HTMLElement[];
      const nested = document.querySelectorAll(
        '[data-testid="stripboard-day"] [role="button"] input, [data-testid="stripboard-day"] [role="button"] textarea, [data-testid="stripboard-day"] [role="button"] button, [data-testid="stripboard-day"] button input, [data-testid="stripboard-day"] button textarea',
      ).length;
      const row = document.querySelector('[data-testid="stripboard-day"] [data-row-id] [data-ribbon-field="cast"]');
      return {
        nested,
        unnamed: controls.filter(el => !el.getAttribute('aria-label') && !(el as HTMLInputElement).labels?.length).length,
        handles: document.querySelectorAll('[data-row-drag-handle]').length,
        sceneInputs: document.querySelectorAll('[data-testid="stripboard-day"] [data-row-id] input[aria-label*="—"]').length,
        castLabel: row?.querySelector('input, textarea')?.getAttribute('aria-label') || '',
      };
    });
    expect(editState.nested).toBe(0);
    expect(editState.unnamed).toBe(0);
    expect(editState.handles).toBe(0);
    expect(editState.sceneInputs).toBeGreaterThan(0);
    expect(editState.castLabel).toMatch(/^Scene .+ — (Cast|Text)$/);
  });

  test('keyboard-only: find a scene, edit duration, move it to another day without dragging, with announcements and focus', async ({ page }) => {
    await openSeededProject(page);
    await page.evaluate(() => {
      const w = window as any;
      w.__a11yAnnouncements = [];
      const record = () => {
        const el = document.querySelector('[data-a11y-live]');
        const msg = el?.textContent?.trim();
        if (msg && w.__a11yAnnouncements[w.__a11yAnnouncements.length - 1] !== msg) w.__a11yAnnouncements.push(msg);
      };
      new MutationObserver(record).observe(document.body, { subtree: true, childList: true, characterData: true });
    });

    const scheduleTab = page.getByRole('button', { name: 'Schedule', exact: true });
    await scheduleTab.focus();
    await page.keyboard.press('Enter');
    await page.getByTestId('stripboard-day').first().waitFor({ timeout: 15000 });

    let rowId = '';
    let durationLabel = '';
    let sceneIdentity = '';
    for (let i = 0; i < 15 && !rowId; i++) {
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      const probe = await page.evaluate(() => {
        const ae = document.activeElement as HTMLElement | null;
        const editor = ae?.closest?.('[data-schedule-duration-editor]') as HTMLElement | null;
        const row = (editor?.getAttribute('data-duration-row')
          ? document.querySelector(`[data-row-id="${editor.getAttribute('data-duration-row')}"]`)
          : ae?.closest?.('[data-row-id]')) as HTMLElement | null;
        return {
          tag: ae?.tagName || '',
          col: ae?.getAttribute('data-col') || (editor ? 'duration' : ''),
          rowId: row?.getAttribute('data-row-id') || '',
          hasScene: !!row?.querySelector('[data-ribbon-field="sceneNumber"]'),
          label: ae?.getAttribute('aria-label') || '',
        };
      });
      if (probe.tag === 'INPUT' && probe.col === 'duration' && probe.hasScene) {
        rowId = probe.rowId;
        durationLabel = probe.label;
        sceneIdentity = probe.label.split(' — ')[0];
        break;
      }
      await page.keyboard.press('Escape');
    }
    expect(rowId, 'found a scene row with the keyboard').toBeTruthy();
    expect(durationLabel).toMatch(/^Scene .+ — Duration$/);
    expect(sceneIdentity).toMatch(/^Scene /);

    const sectionOf = (id: string) => page.evaluate((rowId) => {
      const b: any = (window as any).__lemonSchedule;
      const { sections } = b.getRows();
      const idx = sections.findIndex((s: any) => s.rows.includes(rowId));
      const current = sections[idx];
      const next = sections.slice(idx + 1).find((s: any) => !s.isPinned);
      return { label: current?.label || '', nextLabel: next?.label || '', idx };
    }, id);
    const before = await sectionOf(rowId);
    expect(before.nextLabel).toBeTruthy();

    // Edit duration from the focused field: auto-select on focus, type replaces.
    await page.keyboard.type('45m');
    await page.keyboard.press('Enter');
    await expect.poll(async () => page.evaluate((id) => {
      const input = document.querySelector(`[data-row-id="${id}"] [data-col="duration"]`) as HTMLInputElement | null;
      return input?.value || '';
    }, rowId)).toBe('45m');
    await expect.poll(async () => (await page.evaluate(() => (window as any).__a11yAnnouncements)) as string[])
      .toContain(`${sceneIdentity} — Duration set to 45m.`);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

    // Move to the next production day with Alt+Down until it crosses the day boundary (no drag).
    const positionOf = (id: string) => page.evaluate((rowId) => {
      const b: any = (window as any).__lemonSchedule;
      const snap = b.getRows();
      const si = snap.sections.findIndex((s: any) => s.rows.includes(rowId));
      return { si, ri: si >= 0 ? snap.sections[si].rows.indexOf(rowId) : -1 };
    }, id);
    const stepsToCross = await page.evaluate((id) => {
      const { sections } = (window as any).__lemonSchedule.getRows();
      const sec = sections.find((s: any) => s.rows.includes(id));
      if (!sec) return 1;
      return sec.rows.length - sec.rows.indexOf(id);
    }, rowId);
    for (let i = 0; i < stepsToCross; i++) {
      const prevPos = await positionOf(rowId);
      await page.keyboard.press('Alt+ArrowDown');
      await expect.poll(async () => {
        const p = await positionOf(rowId);
        return `${p.si}:${p.ri}`;
      }).not.toBe(`${prevPos.si}:${prevPos.ri}`);
    }
    await expect.poll(async () => (await sectionOf(rowId)).label).toBe(before.nextLabel);
    await expect.poll(async () => (await page.evaluate(() => (window as any).__a11yAnnouncements)) as string[])
      .toContain(`Moved ${sceneIdentity} to ${before.nextLabel}.`);
    // Selection stays on the moved row; focus is not stolen into an editable field.
    await expect.poll(async () => page.evaluate((id) =>
      !!document.querySelector(`[data-testid="stripboard-day"] [data-row-id="${id}"].z-10`), rowId)).toBe(true);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await expect.poll(async () => (await page.evaluate(() => (window as any).__a11yAnnouncements)) as string[], { timeout: 4000 })
      .toContain('Saved.');
    // No drag handle was introduced.
    expect(await page.evaluate(() => document.querySelectorAll('[data-row-drag-handle]').length)).toBe(0);
  });

  test('spatial keyboard: Left/Right pane memory, Alt reorder/cross days, Alt boneyard unschedule/restore, multi-select block', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule' }).click();
    await page.getByTestId('stripboard-day').first().waitFor({ timeout: 15000 });

    const selectedStrip = () => page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-testid="stripboard-day"] [data-row-id]'))
        .filter(el => el.classList.contains('z-10')).map(el => el.getAttribute('data-row-id') || ''),
    );
    const selectedBone = () => page.evaluate(() =>
      Array.from(document.querySelectorAll('#boneyard_rows_container [data-row-id]'))
        .filter(el => el.classList.contains('z-10')).map(el => el.getAttribute('data-row-id') || ''),
    );
    const rowContainer = (id: string) => page.evaluate((rowId) => {
      const p = (window as any).__lemonSchedule.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const row = v.rows.find((r: any) => r.id === rowId);
      return row ? row.containerId : 'missing';
    }, id);
    const readState = () => page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const snap = b.getRows();
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const typeById: Record<string, string> = {};
      for (const r of v.rows) typeById[r.id] = r.type;
      return {
        typeById,
        sections: snap.sections.filter((s: any) => !s.isPinned).map((s: any) => ({ index: s.index, label: s.label, rows: s.rows as string[] })),
        boneyardIds: snap.rows.filter((r: any) => r.containerId == null && r.type !== 'DAYBREAK')
          .sort((a: any, c: any) => a.order - c.order).map((r: any) => r.id as string),
      };
    });
    const rowSection = (id: string) => page.evaluate((rowId) => {
      const snap = (window as any).__lemonSchedule.getRows();
      const sec = snap.sections.find((s: any) => s.rows.includes(rowId));
      return sec ? { index: sec.index, label: sec.label, rows: sec.rows as string[] } : null;
    }, id);

    let state = await readState();
    if (state.boneyardIds.length < 2) {
      await page.evaluate((count) => {
        const b: any = (window as any).__lemonSchedule;
        for (let i = 0; i < count; i++) {
          b.insertRow({ row: { id: crypto.randomUUID(), type: 'NOTE', noteText: `A11Y SPATIAL BONE ${i}` }, container: 'boneyard' });
        }
      }, 2 - state.boneyardIds.length);
      await expect.poll(async () => (await readState()).boneyardIds.length).toBeGreaterThanOrEqual(2);
      state = await readState();
    }
    const stripCard = (id: string) => page.locator(`[data-testid="stripboard-day"] [data-row-id="${id}"]`).first();

    // Plain Left/Right cross stripboard <-> boneyard and restore each pane's remembered scene ribbon.
    const sceneSections = state.sections
      .map(s => ({ ...s, sceneRows: s.rows.filter(id => state.typeById[id] === 'SCENE') }))
      .filter(s => s.sceneRows.length >= 1);
    expect(sceneSections.length).toBeGreaterThan(0);
    const memorySection = sceneSections.find(s => s.rows.length >= 2) || sceneSections[0];
    const stripA = memorySection.sceneRows[0];
    const boneScenes = state.boneyardIds.filter(id => state.typeById[id] === 'SCENE');
    const boneA = boneScenes[0] || state.boneyardIds[0];
    const boneB = boneScenes[1] || state.boneyardIds[1];
    await stripCard(stripA).click();
    await expect.poll(selectedStrip).toEqual([stripA]);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(selectedBone).toEqual([boneA]);
    await expect.poll(selectedStrip).toEqual([]);
    await page.locator(`#boneyard_rows_container [data-row-id="${boneB}"]`).first().click();
    await expect.poll(selectedBone).toEqual([boneB]);
    await page.keyboard.press('ArrowRight');
    await expect.poll(selectedStrip).toEqual([stripA]);
    await expect.poll(selectedBone).toEqual([]);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(selectedBone).toEqual([boneB]);

    // Multi-selection block reorders in order and stays selected.
    const pairSection = state.sections
      .map(s => ({ ...s, sceneRows: s.rows.filter(id => state.typeById[id] === 'SCENE') }))
      .filter(s => s.sceneRows.length >= 2)
      .sort((a, c) => c.sceneRows.length - a.sceneRows.length)[0];
    expect(pairSection).toBeTruthy();
    let multiFirst = pairSection.sceneRows[0];
    let multiSecond = pairSection.sceneRows[1];
    // Prefer two scene rows that are adjacent in the section so the range selection is contiguous.
    for (let i = 0; i + 1 < pairSection.rows.length; i++) {
      if (state.typeById[pairSection.rows[i]] === 'SCENE' && state.typeById[pairSection.rows[i + 1]] === 'SCENE') {
        multiFirst = pairSection.rows[i];
        multiSecond = pairSection.rows[i + 1];
        break;
      }
    }
    await stripCard(multiFirst).click();
    await expect.poll(selectedStrip).toEqual([multiFirst]);
    await stripCard(multiSecond).click({ modifiers: ['Shift'] });
    await expect.poll(selectedStrip).toEqual([multiFirst, multiSecond]);
    const beforeMulti = await rowSection(multiFirst);
    await page.keyboard.press('Alt+ArrowDown');
    await expect.poll(async () => {
      const sec = await rowSection(multiFirst);
      const i1 = sec?.rows.indexOf(multiFirst) ?? -1;
      const i2 = sec?.rows.indexOf(multiSecond) ?? -1;
      return i1 > (beforeMulti?.rows.indexOf(multiFirst) ?? 99) && i2 === i1 + 1;
    }).toBe(true);
    expect(await selectedStrip()).toEqual([multiFirst, multiSecond]);

    // Single Alt+Up/Down reorders within the day.
    const fresh1 = await readState();
    const reorderSection = fresh1.sections
      .map(s => ({ ...s, sceneRows: s.rows.filter(id => fresh1.typeById[id] === 'SCENE') }))
      .find(s => s.rows.length >= 3 && s.sceneRows.some(id => s.rows.indexOf(id) < s.rows.length - 1));
    expect(reorderSection).toBeTruthy();
    const reorderId = reorderSection!.sceneRows.find(id => reorderSection!.rows.indexOf(id) < reorderSection!.rows.length - 1)!;
    await stripCard(reorderId).click();
    await expect.poll(selectedStrip).toEqual([reorderId]);
    const beforeReorder = await rowSection(reorderId);
    await page.keyboard.press('Alt+ArrowDown');
    await expect.poll(async () => (await rowSection(reorderId))?.rows.indexOf(reorderId)).toBe((beforeReorder?.rows.indexOf(reorderId) ?? 0) + 1);
    await expect.poll(async () => page.evaluate(() => document.querySelector('[data-a11y-live]')?.textContent || '')).toContain('down within');
    await page.keyboard.press('Alt+ArrowUp');
    await expect.poll(async () => (await rowSection(reorderId))?.rows.indexOf(reorderId)).toBe(beforeReorder?.rows.indexOf(reorderId));

    // Alt+Left unschedules selected rows to boneyard; Alt+Right restores remembered stripboard position.
    const unschedState = await readState();
    const unschedSec = unschedState.sections.find(s => s.rows.some(id => unschedState.typeById[id] === 'SCENE'))!;
    const unschedId = unschedSec.rows.find(id => unschedState.typeById[id] === 'SCENE')!;
    const beforeUnsched = await rowSection(unschedId);
    await stripCard(unschedId).click();
    await expect.poll(selectedStrip).toEqual([unschedId]);
    await page.keyboard.press('Alt+ArrowLeft');
    await expect.poll(() => rowContainer(unschedId)).toBeNull();
    await expect.poll(selectedBone).toEqual([unschedId]);
    await expect.poll(async () => page.evaluate(() => document.querySelector('[data-a11y-live]')?.textContent || '')).toContain('Boneyard');
    await page.keyboard.press('Alt+ArrowRight');
    await expect.poll(() => rowContainer(unschedId)).toBe(1);
    await expect.poll(async () => (await rowSection(unschedId))?.index).toBe(beforeUnsched?.index);
    await expect.poll(async () => (await rowSection(unschedId))?.rows.indexOf(unschedId)).toBe(beforeUnsched?.rows.indexOf(unschedId));

    // Alt+Down from the last row of a day crosses into the next production day.
    const edgeState = await readState();
    const edgeDay = edgeState.sections.find(s => {
      const next = edgeState.sections.find(x => x.index > s.index);
      return s.rows.length > 0 && !!next && edgeState.typeById[s.rows[s.rows.length - 1]] === 'SCENE';
    })!;
    expect(edgeDay).toBeTruthy();
    const nextDay = edgeState.sections.find(x => x.index > edgeDay.index)!;
    const edgeRow = edgeDay.rows[edgeDay.rows.length - 1];
    await stripCard(edgeRow).click();
    await expect.poll(selectedStrip).toEqual([edgeRow]);
    await page.keyboard.press('Alt+ArrowDown');
    await expect.poll(async () => (await rowSection(edgeRow))?.index).toBe(nextDay.index);
    await expect.poll(async () => page.evaluate(() => document.querySelector('[data-a11y-live]')?.textContent || '')).toContain(`to ${nextDay.label}.`);
  });

  test('daybreak keyboard: select via arrows, Alt+Up/Down moves boundary with call time/meta, pinned blocked, undo', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule' }).click();
    await page.getByTestId('stripboard-day').first().waitFor({ timeout: 15000 });
    await page.evaluate(() => {
      const w = window as any;
      w.__dbAnnouncements = [];
      const record = () => {
        const msg = document.querySelector('[data-a11y-live]')?.textContent?.trim();
        if (msg && w.__dbAnnouncements[w.__dbAnnouncements.length - 1] !== msg) w.__dbAnnouncements.push(msg);
      };
      new MutationObserver(record).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    const announced = (needle: string) => expect.poll(async () =>
      ((await page.evaluate(() => (window as any).__dbAnnouncements || [])) as string[]).some(m => m.includes(needle)),
    ).toBe(true);

    const selectedStrip = () => page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-testid="stripboard-day"] [data-row-id]'))
        .filter(el => el.classList.contains('z-10')).map(el => el.getAttribute('data-row-id') || ''),
    );
    const readRaw = () => page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const strip = v.rows
        .filter((r: any) => r.containerId === 1)
        .sort((a: any, c: any) => (a.containerId || 0) - (c.containerId || 0) || a.order - c.order);
      return {
        versionId: v.id,
        strip: strip.map((r: any) => ({
          id: r.id, type: r.type, pinned: !!r.pinned, order: r.order,
          containerId: r.containerId, daybreakCallTime: r.daybreakCallTime,
          daybreakMeta: r.daybreakMeta,
        })),
        past: b.pastCount(),
      };
    });
    const stripCard = (id: string) => page.locator(`[data-testid="stripboard-day"] [data-row-id="${id}"]`).first();

    const initial = await readRaw();
    const pinned = initial.strip.find(r => r.type === 'DAYBREAK' && r.pinned)!;
    const candidates = initial.strip
      .map((r, idx) => ({ r, idx }))
      .filter(({ r, idx }) => {
        if (r.type !== 'DAYBREAK' || r.pinned) return false;
        const next = initial.strip.slice(idx + 1).find(x => x.type !== 'DAYBREAK');
        const prev = [...initial.strip.slice(0, idx)].reverse().find(x => x.type !== 'DAYBREAK');
        return !!next && next.type === 'SCENE' && !!prev;
      });
    expect(candidates.length).toBeGreaterThan(0);
    const chosen = candidates[Math.min(1, candidates.length - 1)];
    const daybreakId = chosen.r.id;
    const nextContent = initial.strip.slice(chosen.idx + 1).find(x => x.type !== 'DAYBREAK')!;

    // Distinct call time + day properties travel with the boundary.
    await page.evaluate(({ versionId, rowId }) => {
      (window as any).__lemonSchedule.dispatch({
        type: 'UPDATE_ROW',
        payload: { versionId, rowId, updates: { daybreakCallTime: '06:45', daybreakMeta: { note: 'DB META' } } },
      });
    }, { versionId: initial.versionId, rowId: daybreakId });

    // Up from the row after the daybreak selects the daybreak row via the keyboard.
    await stripCard(nextContent.id).click();
    await expect.poll(selectedStrip).toEqual([nextContent.id]);
    await page.keyboard.press('ArrowUp');
    await expect.poll(selectedStrip).toEqual([daybreakId]);

    const before = await readRaw();
    const idxBefore = before.strip.findIndex(r => r.id === daybreakId);
    expect(before.strip.find(r => r.id === daybreakId)!.type).toBe('DAYBREAK');
    await page.keyboard.press('Alt+ArrowDown');
    await expect.poll(async () => (await readRaw()).strip.findIndex(r => r.id === daybreakId)).toBe(idxBefore + 1);
    const afterDown = await readRaw();
    const moved = afterDown.strip.find(r => r.id === daybreakId)!;
    expect(moved.type).toBe('DAYBREAK');
    expect(moved.daybreakCallTime).toBe('06:45');
    expect((moved.daybreakMeta as any)?.note).toBe('DB META');
    expect(afterDown.past).toBe(before.past + 1);
    await expect.poll(selectedStrip).toEqual([daybreakId]);
    await announced('down within');

    // One undo entry restores the boundary position.
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => (await readRaw()).strip.map(r => r.id)).toEqual(before.strip.map(r => r.id));

    // Alt+ArrowUp moves the boundary up one visual row.
    const beforeUp = await readRaw();
    const idxUp = beforeUp.strip.findIndex(r => r.id === daybreakId);
    await page.keyboard.press('Alt+ArrowUp');
    await expect.poll(async () => (await readRaw()).strip.findIndex(r => r.id === daybreakId)).toBe(idxUp - 1);
    expect((await readRaw()).strip.find(r => r.id === daybreakId)!.daybreakCallTime).toBe('06:45');

    // Horizontal Alt+Left never moves a daybreak to the boneyard.
    await page.keyboard.press('Alt+ArrowLeft');
    await announced('cannot move to Boneyard');
    const afterLeft = await readRaw();
    expect(afterLeft.strip.find(r => r.id === daybreakId)!.containerId).toBe(1);

    // Pinned daybreak is selectable but never movable.
    await stripCard(pinned.id).click({ position: { x: 4, y: 4 } });
    await expect.poll(selectedStrip).toEqual([pinned.id]);
    const beforePinned = (await readRaw()).strip.map(r => r.id);
    await page.keyboard.press('Alt+ArrowDown');
    await announced('pinned day break cannot be moved');
    expect((await readRaw()).strip.map(r => r.id)).toEqual(beforePinned);
  });

  test('keyboard guards: Help modal and toolbar controls own Tab/Alt+Arrow shortcuts; selection/moves stay untouched', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule', exact: true }).click();
    await page.getByTestId('stripboard-day').first().waitFor({ timeout: 15000 });

    const stripRaw = () => page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      return v.rows
        .filter((r: any) => r.containerId != null && r.containerId !== -1)
        .sort((a: any, c: any) => (a.containerId || 0) - (c.containerId || 0) || a.order - c.order)
        .map((r: any) => ({ id: r.id, type: r.type, order: r.order }));
    });
    const selectedStrip = () => page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-testid="stripboard-day"] [data-row-id]'))
        .filter(el => el.classList.contains('z-10')).map(el => el.getAttribute('data-row-id') || ''),
    );
    const initial = await stripRaw();
    const sceneRow = initial.find(r => r.type === 'SCENE')!;
    await page.locator(`[data-testid="stripboard-day"] [data-row-id="${sceneRow.id}"]`).first().click();
    await expect.poll(selectedStrip).toEqual([sceneRow.id]);
    const orderBefore = initial.map(r => r.id);

    // Open Help modal: Tab stays in the modal, selection and order untouched.
    await page.getByRole('button', { name: 'Help & Shortcuts' }).click();
    await expect(page.getByText('Help & Shortcuts', { exact: true })).toBeVisible();
    const dialog = page.locator('[role="dialog"]').last();
    const closeBtn = dialog.getByRole('button', { name: 'Close' }).first();
    await closeBtn.focus();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-modal-stack]'))).toBe(true);
    await expect.poll(selectedStrip).toEqual([sceneRow.id]);
    await page.keyboard.press('Alt+ArrowDown');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect((await stripRaw()).map(r => r.id)).toEqual(orderBefore);
    await expect.poll(selectedStrip).toEqual([sceneRow.id]);
    await page.keyboard.press('Escape');
    await expect(page.getByText('Help & Shortcuts', { exact: true })).toBeHidden();

    // A focused toolbar button blocks row shortcuts and keeps normal Tab focus movement.
    const helpBtn = page.getByRole('button', { name: 'Help & Shortcuts' });
    await helpBtn.focus();
    await page.keyboard.press('Alt+ArrowDown');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect((await stripRaw()).map(r => r.id)).toEqual(orderBefore);
    await expect.poll(selectedStrip).toEqual([sceneRow.id]);
    const beforeTag = await page.evaluate(() => document.activeElement?.getAttribute('data-presence-anchor') || '');
    await page.keyboard.press('Tab');
    const afterFocus = await page.evaluate(() => document.activeElement?.getAttribute('data-presence-anchor') || document.activeElement?.tagName || '');
    expect(afterFocus).not.toBe(beforeTag);
    await expect.poll(selectedStrip).toEqual([sceneRow.id]);
  });

  test('schedule keyboard: persisted collapsed boneyard is skipped and works after expand/collapse', async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('lemon_schedule_sidebar_collapsed', 'true'); } catch { /* noop */ } });
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule', exact: true }).click();
    await page.getByTestId('stripboard-day').first().waitFor({ timeout: 15000 });
    await expect(page.locator('#boneyard_rows_container')).toHaveCount(0);

    const selectedStrip = () => page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-testid="stripboard-day"] [data-row-id]'))
        .filter(el => el.classList.contains('z-10')).map(el => el.getAttribute('data-row-id') || ''),
    );
    const firstScene = await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      return v.rows.find((r: any) => r.type === 'SCENE' && r.containerId === 1)?.id as string;
    });
    expect(firstScene).toBeTruthy();
    await page.locator(`[data-testid="stripboard-day"] [data-row-id="${firstScene}"]`).first().click();
    await expect.poll(selectedStrip).toEqual([firstScene]);

    // Collapsed on load: Left/Tab never select a hidden boneyard row.
    await page.keyboard.press('ArrowLeft');
    await expect.poll(selectedStrip).toEqual([firstScene]);
    await page.keyboard.press('Tab');
    await expect.poll(selectedStrip).toEqual([firstScene]);

    // Expand: Left/Right and Tab now reach the visible boneyard, restoring memory.
    await page.locator('[data-presence-anchor="toolbar:boneyard:toggle"]').click();
    await expect(page.locator('#boneyard_rows_container')).toBeVisible();
    await page.locator(`[data-testid="stripboard-day"] [data-row-id="${firstScene}"]`).first().click();
    await page.keyboard.press('ArrowLeft');
    const selectedAll = () => page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-row-id]')).filter(el => el.classList.contains('z-10')).map(el => el.getAttribute('data-row-id') || ''),
    );
    await expect.poll(async () => (await selectedAll()).length).toBe(1);
    const boneId = (await selectedAll())[0];
    expect(await page.evaluate((id) => {
      const p = (window as any).__lemonSchedule.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      return v.rows.find((r: any) => r.id === id)?.containerId;
    }, boneId)).toBeNull();
    await page.keyboard.press('ArrowRight');
    await expect.poll(selectedStrip).toEqual([firstScene]);

    // Collapse via toolbar toggle: hidden boneyard selection is dropped; expand restores Tab.
    await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await selectedAll()).length).toBe(1);
    await page.locator('[data-presence-anchor="toolbar:boneyard:toggle"]').click();
    await expect(page.locator('#boneyard_rows_container')).toHaveCount(0);
    await expect.poll(selectedAll).toEqual([]);
    await page.locator('[data-presence-anchor="toolbar:boneyard:toggle"]').click();
    await expect(page.locator('#boneyard_rows_container')).toBeVisible();
    await page.locator(`[data-testid="stripboard-day"] [data-row-id="${firstScene}"]`).first().click();
    await page.keyboard.press('Tab');
    await expect.poll(async () => (await selectedAll()).length).toBe(1);
    expect(await page.evaluate((id) => {
      const p = (window as any).__lemonSchedule.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      return v.rows.find((r: any) => r.id === id)?.containerId;
    }, (await selectedAll())[0])).toBeNull();
  });

  test('schedule keyboard: Alt+Arrow inside duration input moves the caret, not the row; Alt move works outside input', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule', exact: true }).click();
    await page.getByTestId('stripboard-day').first().waitFor({ timeout: 15000 });
    const target = await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const snap = b.getRows();
      for (const sec of snap.sections.filter((s: any) => !s.isPinned)) {
        const idx = sec.rows.findIndex((id: string) => {
          const p = b.getProject();
          const v = p.versions.find((x: any) => x.id === p.activeVersionId);
          return v.rows.find((r: any) => r.id === id)?.type === 'SCENE';
        });
        if (idx >= 0 && idx < sec.rows.length - 1) return { rowId: sec.rows[idx], index: idx };
      }
      return null;
    });
    expect(target).toBeTruthy();
    const rowId = target!.rowId;
    const positionOf = () => page.evaluate((id) => {
      const snap = (window as any).__lemonSchedule.getRows();
      const si = snap.sections.findIndex((s: any) => s.rows.includes(id));
      return { si, ri: si >= 0 ? snap.sections[si].rows.indexOf(id) : -1 };
    }, rowId);
    await page.locator(`[data-testid="stripboard-day"] [data-row-id="${rowId}"]`).first().click();
    await expect.poll(async () => page.evaluate((id) =>
      Array.from(document.querySelectorAll('[data-testid="stripboard-day"] [data-row-id]'))
        .filter(el => el.classList.contains('z-10')).map(el => el.getAttribute('data-row-id')),
    rowId)).toEqual([rowId]);

    await page.keyboard.press('Enter');
    await expect.poll(async () => page.evaluate(() => {
      const ae = document.activeElement as HTMLElement | null;
      return {
        tag: ae?.tagName || '',
        col: ae?.getAttribute('data-col') || (ae?.closest?.('[data-schedule-duration-editor]') ? 'duration' : ''),
      };
    })).toEqual({ tag: 'INPUT', col: 'duration' });
    const before = await positionOf();
    await page.keyboard.press('Alt+ArrowDown');
    await page.keyboard.press('Alt+ArrowRight');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect(await positionOf()).toEqual(before);
    expect(await page.evaluate(() => { const ae = document.activeElement as HTMLElement | null; return ae?.getAttribute('data-col') || (ae?.closest?.('[data-schedule-duration-editor]') ? 'duration' : null); })).toBe('duration');

    await page.keyboard.press('Escape');
    await expect.poll(async () => page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await page.keyboard.press('Alt+ArrowDown');
    await expect.poll(async () => (await positionOf()).ri).toBe(before.ri + 1);
  });
});

test.describe('Digit scheduling to a day (roadmap 47)', () => {
  test('type-a-digit schedules boneyard rows to the section with Enter-commit', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule' }).click();

    const dayCount = await page.evaluate(() => {
      const { sections } = (window as any).__lemonSchedule.getRows();
      return sections.filter((s: any) => !s.isPinned).length;
    });
    expect(dayCount).toBeGreaterThan(2);

    const boneyardRows = page.locator('#boneyard_rows_container [data-row-id]');
    await expect(boneyardRows.first()).toBeAttached({ timeout: 5000 });
    const firstId = await boneyardRows.first().getAttribute('data-row-id');
    const secondId = await boneyardRows.nth(1).getAttribute('data-row-id');
    expect(firstId && secondId).toBeTruthy();
    expect(firstId).not.toBe(secondId);

    await boneyardRows.first().click();
    await boneyardRows.nth(1).click({ modifiers: ['Shift'] });

    const targetDay = 3;
    await page.keyboard.type(String(targetDay));
    await page.keyboard.press('Enter');

    await expect.poll(async () => {
      const { sections } = await page.evaluate(() => (window as any).__lemonSchedule.getRows());
      return sectionForLabel(sections, `Day ${targetDay}`)?.rows ?? [];
    }, { timeout: 5000 }).toEqual(expect.arrayContaining([firstId!, secondId!]));

    for (const id of [firstId!, secondId!]) {
      const row = await rawRow(page, id);
      expect(row.containerId).toBe(1);
    }

    const dayOrder = await page.evaluate(([a, b]) => {
      const { sections } = (window as any).__lemonSchedule.getRows();
      const day = sections.find((s: any) => s.label === 'Day 3');
      if (!day) return -1;
      const ia = day.rows.indexOf(a);
      const ib = day.rows.indexOf(b);
      return ia >= 0 && ib >= 0 && ia < ib ? 1 : 0;
    }, [firstId!, secondId!] as const);
    expect(dayOrder).toBe(1);
  });

  test('out-of-range day numbers leave the boneyard untouched (phantom day + far-out)', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule' }).click();

    const dayCount = await page.evaluate(() => {
      const { sections } = (window as any).__lemonSchedule.getRows();
      return sections.filter((s: any) => !s.isPinned).length;
    });

    const boneyardRows = page.locator('#boneyard_rows_container [data-row-id]');
    await expect(boneyardRows.first()).toBeAttached({ timeout: 5000 });
    const firstId = await boneyardRows.first().getAttribute('data-row-id');
    expect(firstId).toBeTruthy();

    const snapshot = () =>
      page.evaluate((rowId) => {
        const p: any = (window as any).__lemonSchedule.getProject();
        const v = p.versions.find((x: any) => x.id === p.activeVersionId);
        const r = v.rows.find((x: any) => x.id === rowId);
        return { containerId: r?.containerId, order: r?.order };
      }, firstId!);

    await boneyardRows.first().click();

    for (const n of [dayCount + 1, 99]) {
      await page.keyboard.type(String(n));
      await page.keyboard.press('Enter');
      await page.waitForTimeout(100);
      const beforeState = await snapshot();
      expect(beforeState.containerId, `day ${n} must not schedule`).toBeNull();
    }
  });

  test('last production day schedules into the final section', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule' }).click();

    const dayCount = await page.evaluate(() => {
      const { sections } = (window as any).__lemonSchedule.getRows();
      return sections.filter((s: any) => !s.isPinned).length;
    });
    expect(dayCount).toBeGreaterThan(1);

    const boneyardRows = page.locator('#boneyard_rows_container [data-row-id]');
    await expect(boneyardRows.first()).toBeAttached({ timeout: 5000 });
    const firstId = await boneyardRows.first().getAttribute('data-row-id');
    expect(firstId).toBeTruthy();

    await boneyardRows.first().click();
    await page.keyboard.type(String(dayCount));
    await page.keyboard.press('Enter');

    await expect.poll(async () => {
      const { sections } = await page.evaluate(() => (window as any).__lemonSchedule.getRows());
      return sectionForLabel(sections, `Day ${dayCount}`)?.rows ?? [];
    }, { timeout: 5000 }).toContain(firstId);

    const row = await rawRow(page, firstId!);
    expect(row.containerId).toBe(1);
  });
});
test.describe('Schedule duration editing (roadmap 479)', () => {
  const openSchedule = async (page: import('@playwright/test').Page) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule', exact: true }).click();
    await page.getByTestId('stripboard-day').first().waitFor({ timeout: 15000 });
  };

  const seedThreeScenes = async (page: import('@playwright/test').Page) => {
    return page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const scenes = v.rows
        .filter((r: any) => r.type === 'SCENE' && r.containerId === 1)
        .sort((a: any, c: any) => a.order - c.order)
        .slice(0, 3);
      const durations = [45, 70, 30];
      b.batch(() => {
        scenes.forEach((r: any, i: number) => {
          b.dispatch({
            type: 'UPDATE_ROW',
            payload: { versionId: v.id, rowId: r.id, updates: { estimatedDuration: durations[i] } },
          });
        });
      });
      return scenes.map((r: any) => r.id as string);
    });
  };

  const stripRow = (page: import('@playwright/test').Page, id: string) =>
    page.locator(`[data-testid="stripboard-day"] [data-row-id="${id}"]`).first();
  const durationTrigger = (page: import('@playwright/test').Page, id: string) =>
    stripRow(page, id).locator('[data-col="duration"]').first();
  const selectedRows = (page: import('@playwright/test').Page) => page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="stripboard-day"] [data-row-id]'))
      .filter(el => el.classList.contains('z-10')).map(el => el.getAttribute('data-row-id') || ''),
  );
  const durations = (page: import('@playwright/test').Page, ids: string[]) => page.evaluate((rowIds) => {
    const p = (window as any).__lemonSchedule.getProject();
    const v = p.versions.find((x: any) => x.id === p.activeVersionId);
    return rowIds.map(id => {
      const r = v.rows.find((x: any) => x.id === id);
      return r?.estimatedDuration ?? null;
    });
  }, ids);

  const openEditor = async (page: import('@playwright/test').Page, rowId: string) => {
    await stripRow(page, rowId).scrollIntoViewIfNeeded();
    await durationTrigger(page, rowId).click();
    const editor = page.locator('[data-schedule-duration-editor]');
    await expect(editor).toBeVisible();
    const input = editor.locator('input');
    await expect(input).toBeFocused();
    return input;
  };

  test('selected scene durations preview per cell, commit as one undo entry and cancel cleanly', async ({ page }) => {
    await openSchedule(page);
    const ids = await seedThreeScenes(page);

    await stripRow(page, ids[0]).click();
    await expect.poll(async () => selectedRows(page)).toEqual([ids[0]]);
    await stripRow(page, ids[1]).click({ modifiers: ['Shift'] });
    await expect.poll(async () => selectedRows(page)).toEqual([ids[0], ids[1]]);

    // Plain Enter opens the duration editor on the anchor while every selected
    // scene is snapshotted for the commit.
    await page.keyboard.press('Enter');
    const editor = page.locator('[data-schedule-duration-editor]');
    await expect(editor).toBeVisible();
    await expect(editor).toHaveAttribute('data-duration-row', ids[0]);
    const input = editor.locator('input');
    await expect(input).toBeFocused();
    await page.keyboard.type('+20');
    await expect(input).toHaveValue('+20');
    await expect(page.locator('[data-formula-popover] [data-formula-result]')).toHaveText('1h 5m');
    await expect(page.locator(`[data-duration-cue-row="${ids[1]}"]`)).toHaveText('1h 30m');
    await expect(page.locator(`[data-duration-cue-row="${ids[2]}"]`)).toHaveCount(0);

    // Transient only: the store still has both snapshots before Enter.
    expect(await durations(page, ids)).toEqual([45, 70, 30]);

    await page.keyboard.press('Enter');
    await expect(page.locator('[data-schedule-duration-editor]')).toHaveCount(0);
    await expect.poll(async () => durations(page, ids)).toEqual([65, 90, 30]);

    // One undo reverts the whole selected set.
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => durations(page, ids)).toEqual([45, 70, 30]);

    // Percentage adjustment previews own minutes, then Escape cancels with no write.
    await openEditor(page, ids[0]);
    await page.keyboard.type('+10%');
    await expect(page.locator('[data-formula-popover] [data-formula-result]')).toHaveText('50m');
    await expect(page.locator(`[data-duration-cue-row="${ids[1]}"]`)).toHaveText('1h 17m');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-schedule-duration-editor]')).toHaveCount(0);
    await expect(page.locator('[data-duration-cue]')).toHaveCount(0);
    await expect(page.locator('[data-formula-popover]')).toHaveCount(0);
    expect(await durations(page, ids)).toEqual([45, 70, 30]);

    // A negative result rejects atomically and highlights the failing cells in place.
    await openEditor(page, ids[0]);
    await page.keyboard.type('-100m');
    await expect(page.locator('[data-formula-popover] [data-formula-result]')).toHaveText('Negative');
    await expect(page.locator(`[data-duration-cue-row="${ids[1]}"][data-duration-cue-error]`)).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-schedule-duration-editor]')).toBeVisible();
    await expect(page.locator('[data-formula-popover] [data-formula-result]')).toHaveText('Not saved');
    expect(await durations(page, ids)).toEqual([45, 70, 30]);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-duration-cue]')).toHaveCount(0);
    expect(await durations(page, ids)).toEqual([45, 70, 30]);
  });

  test('untouched duration editor dismisses without writing; typing the anchor value replaces the selection', async ({ page }) => {
    await openSchedule(page);
    const ids = await seedThreeScenes(page);
    await stripRow(page, ids[0]).click();
    await expect.poll(async () => selectedRows(page)).toEqual([ids[0]]);
    await stripRow(page, ids[1]).click({ modifiers: ['Shift'] });
    await expect.poll(async () => selectedRows(page)).toEqual([ids[0], ids[1]]);
    const past = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());

    const input = await openEditor(page, ids[0]);
    await expect(input).toHaveValue('45m');
    await expect(page.locator('[data-formula-popover]')).toHaveCount(0);
    await expect(page.locator('[data-duration-cue]')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-schedule-duration-editor]')).toHaveCount(0);
    expect(await durations(page, ids)).toEqual([45, 70, 30]);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(past);

    // Deliberately typing the anchor's own value still replaces the selection.
    const again = await openEditor(page, ids[0]);
    await page.keyboard.type('45m');
    await expect(again).toHaveValue('45m');
    await expect(page.locator('[data-formula-popover] [data-formula-result]')).toHaveText('45m');
    await expect(page.locator(`[data-duration-cue-row="${ids[1]}"]`)).toHaveText('45m');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-schedule-duration-editor]')).toHaveCount(0);
    await expect.poll(async () => durations(page, ids)).toEqual([45, 45, 30]);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(past + 1);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(async () => durations(page, ids)).toEqual([45, 70, 30]);
  });

  test('ArrowUp/ArrowDown and Shift+Enter commit and move between row duration editors with selection following', async ({ page }) => {
    await openSchedule(page);
    const ids = await seedThreeScenes(page);
    await stripRow(page, ids[0]).click();
    await expect.poll(async () => selectedRows(page)).toEqual([ids[0]]);
    await page.keyboard.press('Enter');
    const editor = page.locator('[data-schedule-duration-editor]');
    await expect(editor).toBeVisible();
    await expect(editor).toHaveAttribute('data-duration-row', ids[0]);
    const input = editor.locator('input');
    await expect(input).toBeFocused();

    await page.keyboard.type('+5');
    await page.keyboard.press('ArrowDown');
    await expect.poll(async () => durations(page, ids)).toEqual([50, 70, 30]);
    await expect(editor).toHaveAttribute('data-duration-row', ids[1]);
    await expect(editor.locator('input')).toBeFocused();
    await expect(editor.locator('input')).toHaveValue('1h 10m');
    await expect.poll(() => selectedRows(page)).toEqual([ids[1]]);

    // Moving through an untouched cell navigates without writing or previewing.
    await page.keyboard.press('ArrowUp');
    await expect(editor).toHaveAttribute('data-duration-row', ids[0]);
    await expect(editor.locator('input')).toHaveValue('50m');
    await expect.poll(() => selectedRows(page)).toEqual([ids[0]]);
    expect(await durations(page, ids)).toEqual([50, 70, 30]);

    // Shift+Arrow stays native text selection and never commits or navigates.
    await page.keyboard.press('Shift+ArrowDown');
    await expect(editor).toHaveAttribute('data-duration-row', ids[0]);
    await expect.poll(() => selectedRows(page)).toEqual([ids[0]]);
    expect(await durations(page, ids)).toEqual([50, 70, 30]);

    await editor.locator('input').evaluate((el: HTMLInputElement) => el.select());
    await page.keyboard.type('+10m');
    await page.keyboard.press('Shift+Enter');
    await expect.poll(async () => durations(page, ids)).toEqual([60, 70, 30]);
    await expect(editor).toHaveAttribute('data-duration-row', ids[1]);
    await expect(editor.locator('input')).toBeFocused();
    await expect.poll(() => selectedRows(page)).toEqual([ids[1]]);

    // An invalid draft keeps the editor on the failing row and writes nothing.
    await page.keyboard.type('-100m');
    await page.keyboard.press('ArrowDown');
    await expect(editor).toBeVisible();
    await expect(editor).toHaveAttribute('data-duration-row', ids[1]);
    await expect(page.locator('[data-formula-popover] [data-formula-result]')).toHaveText('Not saved');
    await expect.poll(() => selectedRows(page)).toEqual([ids[1]]);
    expect(await durations(page, ids)).toEqual([60, 70, 30]);
    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);

    // An input event and navigation key in the same task commit the live draft.
    await page.keyboard.press('Enter');
    await expect(editor).toHaveAttribute('data-duration-row', ids[1]);
    await page.evaluate(() => {
      const input = document.querySelector('[data-schedule-duration-editor] input') as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, '+20');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    });
    await expect.poll(async () => durations(page, ids)).toEqual([60, 90, 30]);
    await expect(editor).toHaveAttribute('data-duration-row', ids[0]);
    await expect(editor.locator('input')).toBeFocused();
    await expect.poll(() => selectedRows(page)).toEqual([ids[0]]);
    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);

    // Boundary ArrowUp keeps the editor open with focus instead of dropping it.
    const firstTrigger = page.locator('[data-testid="stripboard-day"] [data-schedule-duration-trigger]').first();
    const firstRowId = await firstTrigger.evaluate(el => el.closest('[data-row-id]')?.getAttribute('data-row-id'));
    await firstTrigger.click();
    await expect(editor).toBeVisible();
    await expect(editor).toHaveAttribute('data-duration-row', firstRowId!);
    await page.keyboard.press('ArrowUp');
    await expect(editor).toHaveAttribute('data-duration-row', firstRowId!);
    await expect(editor.locator('input')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
  });

  test('stale snapshot and concurrent changes reject without partial writes; unselected row edits only itself', async ({ page }) => {
    await openSchedule(page);
    const ids = await seedThreeScenes(page);

    await stripRow(page, ids[0]).click();
    await expect.poll(async () => selectedRows(page)).toEqual([ids[0]]);
    const input = await openEditor(page, ids[0]);
    await page.keyboard.type('+20');
    await expect(page.locator('[data-formula-popover] [data-formula-result]')).toHaveText('1h 5m');
    await expect(input).toHaveValue('+20');

    // Simulate a peer/save change after the session snapshot.
    await page.evaluate((rowId) => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      b.dispatch({ type: 'UPDATE_ROW', payload: { versionId: v.id, rowId, updates: { estimatedDuration: 50 } } });
    }, ids[0]);
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-schedule-duration-editor]')).toBeVisible();
    await expect(page.locator('[data-formula-popover] [data-formula-result]')).toHaveText('Not saved');
    expect(await durations(page, ids)).toEqual([50, 70, 30]);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-duration-cue]')).toHaveCount(0);

    // An unselected scene is edited on its own even though another row is selected.
    await expect.poll(async () => selectedRows(page)).toEqual([ids[0]]);
    const secondInput = await openEditor(page, ids[1]);
    await page.keyboard.type('+20');
    await expect(secondInput).toHaveValue('+20');
    await expect(page.locator('[data-formula-popover] [data-formula-result]')).toHaveText('1h 30m');
    await expect(page.locator(`[data-duration-cue-row="${ids[0]}"]`)).toHaveCount(0);
    await expect(page.locator(`[data-duration-cue-row="${ids[2]}"]`)).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-schedule-duration-editor]')).toHaveCount(0);
    await expect.poll(async () => durations(page, ids)).toEqual([50, 90, 30]);
    await expect.poll(async () => selectedRows(page)).toEqual([ids[0]]);
  });

  test('offscreen selected previews report a compact count, clear on scroll back and still commit', async ({ page }) => {
    await openSchedule(page);
    const ids = await seedThreeScenes(page);
    // Pad Day 1 below the selected scenes so the stripboard scrolls well past
    // the viewport without touching the selected rows.
    await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const closing = v.rows.find((r: any) => r.type === 'DAYBREAK' && !r.pinned);
      for (let i = 0; i < 26; i++) {
        b.insertRow({ row: { id: crypto.randomUUID(), type: 'NOTE', noteText: `Spacer note ${i}` }, beforeRowId: closing?.id });
      }
    });
    const stripScroll = page.locator('[data-testid="stripboard-day"]').first()
      .locator('xpath=ancestor::*[@data-marquee-container]');
    await expect.poll(() => stripScroll.evaluate(el => el.scrollHeight > el.clientHeight + 300)).toBe(true);

    await stripRow(page, ids[0]).scrollIntoViewIfNeeded();
    await stripRow(page, ids[0]).click();
    await expect.poll(async () => selectedRows(page)).toEqual([ids[0]]);
    await stripRow(page, ids[1]).click({ modifiers: ['Shift'] });
    await stripRow(page, ids[2]).click({ modifiers: ['Shift'] });
    await expect.poll(async () => {
      const selected = await selectedRows(page);
      return ids.every(id => selected.includes(id));
    }).toBe(true);

    const input = await openEditor(page, ids[0]);
    await page.keyboard.type('+20');
    await expect(page.locator('[data-formula-popover] [data-formula-result]')).toHaveText('1h 5m');
    await expect(page.locator('[data-duration-cue]')).toHaveCount(2);
    await expect(page.locator('[data-duration-offscreen]')).toHaveCount(0);

    // Scrolling the selected rows out of the stripboard viewport keeps the
    // editor open, drops offscreen cues and reserves a compact count.
    await stripScroll.evaluate(el => {
      el.scrollTop = el.scrollHeight;
      el.dispatchEvent(new Event('scroll'));
    });
    await expect(page.locator('[data-duration-offscreen]')).toHaveText('+3 offscreen');
    await expect(page.locator('[data-duration-cue]')).toHaveCount(0);
    await expect(page.locator('[data-formula-popover] [data-formula-result]')).toHaveText('1h 5m');
    await expect(page.locator('[data-schedule-duration-editor]')).toBeVisible();

    // Scrolling back restores per-cell cues and clears the badge.
    await stripScroll.evaluate(el => {
      el.scrollTop = 0;
      el.dispatchEvent(new Event('scroll'));
    });
    await expect(page.locator('[data-duration-offscreen]')).toHaveCount(0);
    await expect(page.locator('[data-duration-cue]')).toHaveCount(2);
    await expect(input).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(page.locator('[data-schedule-duration-editor]')).toHaveCount(0);
    await expect.poll(async () => durations(page, ids)).toEqual([65, 90, 50]);
  });

  test('offline lock keeps duration cells read-only, opens no editor and writes nothing', async ({ page }) => {
    await openSchedule(page);
    const ids = await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      return v.rows
        .filter((r: any) => r.type === 'SCENE' && r.containerId === 1)
        .sort((a: any, c: any) => a.order - c.order)
        .slice(0, 3)
        .map((r: any) => r.id as string);
    });
    const before = await durations(page, ids);
    await page.addInitScript(() => {
      try { Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }); } catch { /* ignore */ }
    });
    await page.reload();
    await page.waitForFunction(() => !!(window as any).__lemonSchedule, undefined, { timeout: 10000 });
    const offlineOk = page.getByRole('button', { name: 'OK', exact: true });
    await expect.poll(async () =>
      (await offlineOk.isVisible().catch(() => false)) || (await page.getByRole('button', { name: 'Breakdown', exact: true }).isVisible().catch(() => false)),
    { timeout: 10000 }).toBe(true);
    if (await offlineOk.isVisible().catch(() => false)) await offlineOk.click();
    await ensureProject(page);
    await expect.poll(async () => page.evaluate(() => (window as any).__lemonSchedule.diagnostics().readOnly)).toBe(true);
    const past = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());

    await page.getByRole('button', { name: 'Schedule', exact: true }).click();
    await page.getByTestId('stripboard-day').first().waitFor({ timeout: 15000 });
    await stripRow(page, ids[0]).scrollIntoViewIfNeeded();
    const trigger = durationTrigger(page, ids[0]);
    await expect(trigger).toHaveAttribute('aria-disabled', 'true');
    await trigger.click({ force: true });
    await trigger.focus();
    await trigger.press('Enter');
    await page.getByRole('button', { name: 'Production' }).click();
    await page.getByRole('button', { name: 'Day Manager', exact: true }).click();
    await expect(page.locator('[data-day-manager]')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('[data-schedule-duration-editor]')).toHaveCount(0);
    await expect(page.locator('[data-schedule-duration-mobile]')).toHaveCount(0);
    expect(await durations(page, ids)).toEqual(before);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(past);
  });
});

test.describe('Schedule duration editing touch keypad (roadmap 479)', () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    userAgent: devices['Pixel 7'].userAgent,
    deviceScaleFactor: devices['Pixel 7'].deviceScaleFactor,
    viewport: { width: 1280, height: 800 },
  });

  test('nonempty prefill: first key replaces it, Cancel and untouched backdrop never write', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule', exact: true }).tap();
    await page.getByTestId('stripboard-day').first().waitFor({ timeout: 15000 });

    const ids = await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const scenes = v.rows
        .filter((r: any) => r.type === 'SCENE' && r.containerId === 1)
        .sort((a: any, c: any) => a.order - c.order)
        .slice(0, 3);
      const values = [45, 70, 30];
      b.batch(() => {
        scenes.forEach((r: any, i: number) => {
          b.dispatch({
            type: 'UPDATE_ROW',
            payload: { versionId: v.id, rowId: r.id, updates: { estimatedDuration: values[i] } },
          });
        });
      });
      return scenes.map((r: any) => r.id as string);
    });
    const stripRow = (id: string) =>
      page.locator(`[data-testid="stripboard-day"] [data-row-id="${id}"]`).first();
    const trigger = (id: string) => stripRow(id).locator('[data-col="duration"]').first();
    const durations = () => page.evaluate((rowIds) => {
      const p = (window as any).__lemonSchedule.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      return rowIds.map((id: string) => v.rows.find((r: any) => r.id === id)?.estimatedDuration ?? null);
    }, ids);
    const selectedRows = () => page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-testid="stripboard-day"] [data-row-id]'))
        .filter(el => el.classList.contains('z-10')).map(el => el.getAttribute('data-row-id') || ''),
    );

    // Select two touch rows with different starting durations.
    await stripRow(ids[0]).tap();
    await expect.poll(selectedRows).toEqual([ids[0]]);
    await stripRow(ids[1]).tap({ modifiers: ['Shift'] });
    await expect.poll(selectedRows).toEqual([ids[0], ids[1]]);
    const past = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());

    // Tapping the scrim on an untouched prefilled field dismisses without writing.
    await stripRow(ids[0]).scrollIntoViewIfNeeded();
    await trigger(ids[0]).tap();
    const mobile = page.locator('[data-schedule-duration-mobile]');
    await expect(mobile).toBeVisible();
    await expect(mobile.locator('[data-duration-draft] > div').first()).toHaveText('45m');
    await page.locator('[data-duration-mobile-scrim]').tap({ position: { x: 8, y: 8 } });
    await expect(mobile).toHaveCount(0);
    expect(await durations()).toEqual([45, 70, 30]);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(past);

    // First tapped key replaces the 45m prefill: `+` then 20 → +20.
    await trigger(ids[0]).tap();
    const panel = page.locator('[data-schedule-duration-mobile]');
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: '+', exact: true }).tap();
    await expect(panel.locator('[data-duration-draft] > div').first()).toHaveText('+');
    await panel.getByRole('button', { name: '2', exact: true }).tap();
    await panel.getByRole('button', { name: '0', exact: true }).tap();
    await expect(panel.locator('[data-duration-draft] > div').first()).toHaveText('+20');
    await expect(panel.locator('[data-duration-preview]')).toHaveText('→ 1h 5m');
    await expect(page.locator(`[data-duration-cue-row="${ids[1]}"]`)).toHaveText('1h 30m');
    await panel.getByRole('button', { name: 'Cancel', exact: true }).tap();
    await expect(mobile).toHaveCount(0);
    expect(await durations()).toEqual([45, 70, 30]);

    // Cancel is reachable with an invalid draft (no Escape key on a phone).
    await trigger(ids[0]).tap();
    const invalidPanel = page.locator('[data-schedule-duration-mobile]');
    await expect(invalidPanel).toBeVisible();
    await invalidPanel.getByRole('button', { name: '÷', exact: true }).tap();
    await invalidPanel.getByRole('button', { name: '0', exact: true }).tap();
    await expect(invalidPanel.locator('[data-duration-preview]')).toHaveAttribute('data-duration-error', 'true');
    await invalidPanel.getByRole('button', { name: 'Cancel', exact: true }).tap();
    await expect(mobile).toHaveCount(0);
    expect(await durations()).toEqual([45, 70, 30]);

    // A digit first replaces the prefill too; Enter commits one atomic batch.
    await expect.poll(selectedRows).toEqual([ids[0], ids[1]]);
    await expect.poll(selectedRows).toEqual([ids[0], ids[1]]);
    await trigger(ids[0]).tap();
    const commitPanel = page.locator('[data-schedule-duration-mobile]');
    await expect(commitPanel).toBeVisible();
    await commitPanel.getByRole('button', { name: '5', exact: true }).tap();
    await expect(commitPanel.locator('[data-duration-draft] > div').first()).toHaveText('5');
    await commitPanel.getByRole('button', { name: '0', exact: true }).tap();
    await expect(commitPanel.locator('[data-duration-preview]')).toHaveText('→ 50m');
    await expect(page.locator(`[data-duration-cue-row="${ids[1]}"]`)).toHaveText('50m');
    await commitPanel.getByRole('button', { name: 'Enter', exact: true }).tap();
    await expect(mobile).toHaveCount(0);
    await expect.poll(durations).toEqual([50, 50, 30]);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.pastCount())).toBe(past + 1);
    await page.evaluate(() => (window as any).__lemonSchedule.undo());
    await expect.poll(durations).toEqual([45, 70, 30]);
  });
});

test.describe('Schedule warning-list equality integration (RM-453)', () => {
  test('warning content updates immediately while flag count stays constant', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule', exact: true }).click();
    await page.getByTestId('stripboard-day').first().waitFor({ timeout: 15000 });
    const target = await page.evaluate(() => {
      const b = (window as any).__lemonSchedule;
      const p = b.getProject();
      const v = p.versions.find((x: any) => x.id === p.activeVersionId);
      const row = v.rows
        .filter((r: any) => r.type === 'SCENE' && r.containerId === 1 && r.sceneId)
        .sort((a: any, c: any) => a.order - c.order)
        .find((r: any) => {
          const scene = p.scenes.find((s: any) => s.id === r.sceneId);
          return !!scene && String(scene.cast || '').split(',').some((x: string) => x.trim());
        });
      if (!row) return null;
      const scene = p.scenes.find((s: any) => s.id === row.sceneId);
      const castId = String(scene.cast).split(',').map((x: string) => x.trim()).filter(Boolean)[0];
      b.dispatch({ type: 'UPDATE_ROW', payload: { versionId: v.id, rowId: row.id, updates: { estimatedDuration: 45 } } });
      b.dispatch({ type: 'ADD_RULE', payload: { id: 'rm453-warning-content', type: 'MAX_HOURS', castId, maxHours: 0.001 } });
      return { rowId: row.id as string, castId };
    });
    expect(target).toBeTruthy();

    const sceneFlags = page.locator('[data-testid="scene-violation-flag"]');
    const targetFlag = page.locator(`[data-testid="stripboard-day"] [data-row-id="${target!.rowId}"] [data-testid="scene-violation-flag"]`).first();
    await expect(targetFlag).toBeVisible({ timeout: 5000 });
    const flagCount = await sceneFlags.count();
    expect(flagCount).toBeGreaterThan(0);

    await targetFlag.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Can only work 0.001h');
    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.evaluate((t) => {
      (window as any).__lemonSchedule.dispatch({
        type: 'UPDATE_RULE',
        payload: { id: 'rm453-warning-content', type: 'MAX_HOURS', castId: t.castId, maxHours: 0.002 },
      });
    }, target);

    // Same flag count, changed warning detail: comparison must not stop at length/count.
    await expect.poll(() => sceneFlags.count()).toBe(flagCount);
    await targetFlag.click();
    await expect(dialog).toContainText('Can only work 0.002h');
    await expect(dialog).not.toContainText('Can only work 0.001h');
  });
});
