import { test, expect, type Page } from '@playwright/test';
import { openSeededReportsDesigner } from './helpers';

// Reports designer — per-block item filter (roadmap 100): a crew repeat
// filtered to one role renders only that role's people.

/** Seeds the seed project with one test design active and opens Reports
 *  Designer on the REAL default editor surface (docked, roadmap 205). */
async function openFilterDesigner(page: Page, design: any, patch?: (project: any) => void) {
  await openSeededReportsDesigner(page, (project) => {
    project.reportDesigns = [design];
    project.activeReportId = design.id;
    patch?.(project);
  }, { editorMode: null });
}

test('report item filter narrows a repeat to the chosen field values', async ({ page }) => {
  const design = {
    id: 'filter-test', name: 'Filter Test', createdAt: Date.now(), page: 'portrait' as const,
    blocks: [
      {
        id: 'rep', type: 'repeat', collection: 'crew',
        itemFilter: { field: 'role', values: ['Producer'] },
        children: [{ id: 'txt', type: 'text', text: '{{crewName}}|{{role}}' }],
      },
    ],
    header: [], footer: [],
  };

  await openFilterDesigner(page, design, (project) => {
    project.crewRoles = [{ key: 'director', label: 'Director' }, { key: 'producer', label: 'Producer' }];
    project.crew = { director: [{ id: 'c1', name: 'Alice' }], producer: [{ id: 'c2', name: 'Bob' }] };
  });

  await expect(page.getByText('Bob|Producer', { exact: false })).toBeVisible({ timeout: 8000 });
  await expect(page.getByText('Alice|Director', { exact: false })).toHaveCount(0);
});

test('filter field picker persists the chosen field and resets values only on a real change', async ({ page }) => {
  const design = {
    id: 'filter-pick', name: 'Filter Pick', createdAt: Date.now(), page: 'portrait' as const,
    blocks: [{
      id: 'rep', type: 'repeat', collection: 'scenes',
      itemFilter: { field: 'intExt', values: ['INT'] },
      children: [{ id: 'txt', type: 'text', text: '{{sceneNumber}} {{intExt}}' }],
    }],
    header: [], footer: [],
  };

  await openFilterDesigner(page, design);
  await page.locator('.block-card.block-type-repeat').first().click({ position: { x: 3, y: 3 } });

  const filter = () => page.evaluate(() => (window as any).__lemonSchedule
    .getProject().reportDesigns.find((d: any) => d.id === 'filter-pick')?.blocks?.[0]?.itemFilter);

  // The trigger is the shared report FieldPicker (kit SearchMenu): click the
  // closed trigger, type into its expanded field, pick the matching option.
  const openPicker = async () => page.getByRole('button', { name: /Filter field/ }).click();
  const chooseField = async (label: string) => {
    await page.getByRole('combobox').fill(label);
    const row = page.getByRole('option', { name: label, exact: true }).last();
    await expect(row).toBeVisible({ timeout: 3000 });
    await row.click();
  };

  // Picking the SAME field is a no-op — its values survive.
  await openPicker();
  await chooseField('Int/Ext');
  await expect.poll(filter).toEqual({ field: 'intExt', values: ['INT'] });

  // Picking a DIFFERENT field commits it and resets the values.
  await openPicker();
  await chooseField('Scene #');
  await expect.poll(filter).toEqual({ field: 'sceneNumber', values: [] });
});

test('nested element table scope menu writes one patch and undo reverts it', async ({ page }) => {
  const design = {
    id: 'filter-scope', name: 'Filter Scope', createdAt: Date.now(), page: 'portrait' as const,
    blocks: [{
      id: 'days', type: 'repeat', collection: 'days',
      children: [{
        id: 'elements', type: 'table', collection: 'elements',
        columns: [{ id: 'c1', field: 'elementName', label: 'Name', width: 100 }],
      }],
    }],
    header: [], footer: [],
  };

  await openFilterDesigner(page, design);
  await page.locator('.block-card.block-type-table').first().click({ position: { x: 3, y: 3 } });

  const blockState = () => page.evaluate(() => {
    const d = (window as any).__lemonSchedule.getProject().reportDesigns.find((x: any) => x.id === 'filter-scope');
    const b = d.blocks[0].children[0];
    return { scopedToParent: b.scopedToParent, scheduledOnly: b.scheduledOnly };
  });

  // Undefined scope is ON — the menu names the parent context, nothing written.
  await expect(page.getByRole('button', { name: 'Scope', exact: true })).toContainText('Elements in this day');
  await page.getByRole('button', { name: 'Scope', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Scheduled elements', exact: true }).click();
  await expect.poll(blockState).toEqual({ scopedToParent: false, scheduledOnly: true });

  // One pick = one undo entry; the block returns to its implicit defaults.
  await page.evaluate(() => (window as any).__lemonSchedule.undo());
  await expect.poll(blockState).toEqual({});
});

// Item 100 UX: fields with a finite value set get a multi-select dropdown of
// real values; only free-text fields keep the comma box.
test('discrete filter fields use a value dropdown, not a free-text box', async ({ page }) => {
  const design = {
    id: 'filter-dd', name: 'Filter Dropdown', createdAt: Date.now(), page: 'portrait' as const,
    blocks: [{
      id: 'rep', type: 'repeat', collection: 'scenes',
      itemFilter: { field: 'intExt', values: [] },
      children: [{ id: 'txt', type: 'text', text: '{{sceneNumber}} {{intExt}}' }],
    }],
    header: [], footer: [],
  };

  await openFilterDesigner(page, design);
  await page.locator('.block-card.block-type-repeat').first().click({ position: { x: 3, y: 3 } });

  // The values control is the shared PickerField (a value dropdown), not a
  // free-text box: it lists the field's real values.
  const trigger = page.locator('[data-picker-field]').first();
  await expect(trigger).toBeVisible({ timeout: 5000 });

  // Picking a value writes it to the block filter when the field commits
  // (an outside click closes + commits the draft).
  await trigger.locator('button').click();
  await page.locator('[data-search-item="INT"]').click();
  await page.getByRole('button', { name: 'Values', exact: true }).click();
  await expect.poll(() => page.evaluate(() => {
    const b = (window as any).__lemonSchedule;
    return b.getProject().reportDesigns.find((d: any) => d.id === 'filter-dd')?.blocks?.[0]?.itemFilter?.values;
  })).toEqual(['INT']);
});
