import { test, expect } from '@playwright/test';
import { openSeededProject } from './helpers';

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
        const row = ae?.closest?.('[data-row-id]') as HTMLElement | null;
        return {
          tag: ae?.tagName || '',
          col: ae?.getAttribute('data-col') || '',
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

    // Move to the next production day with the keyboard shortcut (no drag).
    await page.keyboard.press('Alt+ArrowRight');
    await expect.poll(async () => (await sectionOf(rowId)).label).toBe(before.nextLabel);
    await expect.poll(async () => (await page.evaluate(() => (window as any).__a11yAnnouncements)) as string[])
      .toContain(`Moved ${sceneIdentity} to ${before.nextLabel}.`);
    // Focus lands on the moved scene's existing duration field (focus continuity).
    await expect.poll(async () => page.evaluate(() => document.activeElement?.getAttribute('aria-label')))
      .toBe(durationLabel);
    await expect.poll(async () => (await page.evaluate(() => (window as any).__a11yAnnouncements)) as string[], { timeout: 4000 })
      .toContain('Saved.');
    // No drag handle was introduced.
    expect(await page.evaluate(() => document.querySelectorAll('[data-row-drag-handle]').length)).toBe(0);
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