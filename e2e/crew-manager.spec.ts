import { glideMetrics } from './glideGeometry';
import { test, expect } from '@playwright/test';
import { openSeededProject, nameCell, bridgeProject, reloadProject, openGlideCellEditor, glideCellId } from './helpers';

test.describe('Crew Manager', () => {
  test.describe.configure({ mode: 'serial' });

  test('commit-on-blur editing: add, undo, merge, sort, trash restore', async ({ page }) => {
    await openSeededProject(page);

    await page.getByRole('button', { name: 'Production' }).click();
        await page.getByRole('button', { name: 'Crew', exact: true }).click();
    // Roles sidebar with seeded roles, counts, and add button — no Save button
    await expect(page.getByText('Roles', { exact: true })).toBeVisible();
    const directorRow = page.locator('button', { hasText: 'Director' }).first();
    await expect(directorRow).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add Role' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Revert', exact: true })).toHaveCount(0);

    // Select a role -> sidebar shows its member count
    await directorRow.click();
    await expect(page.getByRole('button', { name: 'Add Member' })).toBeVisible();
    await expect(page.locator('button[data-sidebar-row="director"] span.tabular-nums')).toHaveText('0');

    // Add a member: a blank local row; naming it commits on Enter
    await page.getByRole('button', { name: 'Add Member' }).click();
    const nameInput = page.getByPlaceholder('Name').last();
    await nameInput.fill('Jane Doe');
    await nameInput.press('Enter');
    await expect(nameCell(page, 'JANE DOE')).toBeVisible();
    let project = await bridgeProject(page);
    expect(JSON.stringify(project.crew)).toContain('JANE DOE');

    // Phone commits on Enter; switching roles and back reloads from the store
    await page.getByPlaceholder('Phone').fill('555-0123');
    await page.getByPlaceholder('Phone').press('Enter');
    await page.locator('button', { hasText: 'Producer' }).first().click();
    await page.locator('button', { hasText: 'Director' }).first().click();
        await expect(nameCell(page, 'JANE DOE')).toBeVisible();
    await expect(page.locator('button[data-sidebar-row="director"] span.tabular-nums')).toHaveText('1');
    await expect(page.locator('input[value="555-0123"]')).toBeVisible();

    // Another phone edit, committed on Enter — Cmd+Z undoes the COMMITTED edit
    await page.getByPlaceholder('Phone').fill('555-9999');
    await page.getByPlaceholder('Phone').press('Enter');
    await expect(page.locator('input[value="555-9999"]')).toBeVisible();
    await page.keyboard.press('Meta+z');
    await expect(page.locator('input[value="555-0123"]')).toBeVisible();

    // Merge on commit: a second member with the same name asks to merge
    await page.getByRole('button', { name: 'Add Member' }).click();
    const second = page.getByPlaceholder('Name').last();
    await second.fill('jane doe');
    await second.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('dialog')).toContainText('Merge Members');
    await page.getByRole('button', { name: 'Merge', exact: true }).click();
        await expect(nameCell(page, 'JANE DOE')).toBeVisible();
        await expect(nameCell(page, 'jane doe')).toHaveCount(0);
    await expect(page.locator('button[data-sidebar-row="director"] span.tabular-nums')).toHaveText('1');

    // Sort menu works
    await page.getByRole('button', { name: 'Sort ▾' }).click();
    await page.getByRole('menuitem', { name: 'By Phone' }).click();

    // Delete member -> the removal commits at once; crew trash has it
    await page.locator('button[title="Delete member"]').click();
        await expect(page.locator('button[data-sidebar-row="director"] span.tabular-nums')).toHaveText('0');

    await page.getByRole('button', { name: 'File' }).click();
    await page.getByRole('menuitem', { name: 'Trash...' }).click();
    await expect(page.getByRole('heading', { name: 'Trash' })).toBeVisible();
    const crewSection = page.locator('[data-trash-section="crew"]');
    await expect(crewSection).toBeVisible();
    const janeTrashRow = crewSection.locator('[data-trash-item="crew"]').filter({ hasText: 'JANE DOE' });
    await expect(janeTrashRow).toBeVisible();
    await janeTrashRow.getByTitle('Restore').click();
        await expect(janeTrashRow).toHaveCount(0);
    await page.keyboard.press('Escape');
        await expect(nameCell(page, 'JANE DOE')).toBeVisible();

    // Add a custom role via the modal; it becomes the active selection
    await page.getByRole('button', { name: 'Add Role' }).click();
    const roleInput = page.getByRole('dialog').getByRole('textbox');
    await roleInput.fill('Sound Designer');
    await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
    await expect(page.locator('button[aria-current="true"]', { hasText: 'Sound Designer' })).toBeVisible();

    // Rename the custom role via the modal (row actions are sibling buttons)
    const sdRow = page.locator('button[data-sidebar-row="sounddesigner"]');
    await sdRow.hover();
    await page.locator('[data-sidebar-row-actions="sounddesigner"] button[title="Rename role"]').click();
    const renameInput = page.getByRole('dialog').getByRole('textbox');
    await expect(renameInput).toHaveValue('Sound Designer');
    await renameInput.fill('Sound Design');
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('button[aria-current="true"]', { hasText: 'Sound Design' })).toBeVisible();

    // Delete the custom role -> confirm dialog, role disappears from sidebar
    const sdRow2 = page.locator('button[data-sidebar-row="sounddesigner"]');
    await sdRow2.hover();
    await page.locator('[data-sidebar-row-actions="sounddesigner"] button[title="Delete role"]').click();
    await expect(page.getByRole('dialog')).toContainText('Delete "Sound Design"?');
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.locator('button', { hasText: 'Sound Design' })).toHaveCount(0);
  });

  test('a typed name commits on blur — no prompt, no Save', async ({ page }) => {
    await openSeededProject(page);

    await page.getByRole('button', { name: 'Production' }).click();
        await page.getByRole('button', { name: 'Crew', exact: true }).click();

    await page.locator('button', { hasText: 'Director' }).first().click();
    await page.getByRole('button', { name: 'Add Member' }).click();
    await page.getByPlaceholder('Name').last().fill('Blur Committed');

    // Clicking another sub-tab blurs the field (commit) — no prompt appears.
    await page.getByRole('button', { name: 'Day Manager', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Back to Crew: the member was committed by the blur.
    await page.getByRole('button', { name: 'Crew', exact: true }).click();
        await page.locator('button', { hasText: 'Director' }).first().click();
    await expect(nameCell(page, 'BLUR COMMITTED')).toBeVisible();
    const project = await bridgeProject(page);
    expect(JSON.stringify(project.crew)).toContain('BLUR COMMITTED');
  });
});


test.describe('Crew unified workspace (roadmap 405)', () => {
  function seedWorkspaceCrew(project: any) {
    project.crewRoles = [...(project.crewRoles || []), { key: 'zzz405', label: 'ZZZ 405' }, { key: 'zzz406', label: 'ZZZ 406' }];
    project.crew = {
      ...(project.crew || {}),
      zzz405: [
        { id: 'zzz-405-a', name: 'ZZZ ALPHA', phone: '555-0100', email: 'alpha@test.com' },
        { id: 'zzz-405-b', name: 'ZZZ BETA', phone: '555-0200', email: 'beta@test.com' },
      ],
      zzz406: [
        { id: 'zzz-406-a', name: 'ZZZ GAMMA', phone: '555-0300', email: 'gamma@test.com' },
      ],
    };
  }

  test('pending edit commits on view switch, selection follows the record, search + remembered pref + history work', async ({ page, context }) => {
    await openSeededProject(page, seedWorkspaceCrew);
    await page.getByRole('button', { name: 'Production', exact: true }).click();
    await page.getByRole('button', { name: 'Crew', exact: true }).click();
    await page.locator('[data-sidebar-row="zzz405"]').click();

    const rowA = page.locator('[data-manager-row="zzz-405-a"]');
    await expect(rowA).toBeVisible();
    // Leave a typed phone value pending (no Enter) and the row selected.
    const phone = rowA.locator('input').first();
    await phone.click();
    await phone.fill('555-9999');
    await expect(rowA).toHaveAttribute('data-selected', 'true');

    // Switch to Glide: the focused field blur/commits; the shared row buffer
    // flushes and the route/history place updates.
    await page.getByRole('button', { name: 'Glide view' }).click();
    await expect(page).toHaveURL(/#\/production\/crew\/glide$/);
    const grid = page.locator('[data-presence-grid="crew-glide"]');
    await expect(grid).toBeVisible({ timeout: 8000 });
    await expect.poll(async () => {
      const p = await bridgeProject(page);
      return (p.crew?.zzz405 || []).find((person: any) => person.id === 'zzz-405-a')?.phone;
    }, { timeout: 5000 }).toBe('555-9999');

    // Selection travels by stable record key (row id), not row index.
    await expect.poll(async () =>
      page.locator('[id^="glide-cell-"][aria-selected="true"]').evaluateAll(els => els.map(e => (e.textContent || '').trim())),
    { timeout: 5000 }).toContain('ZZZ ALPHA');

    // The sidebar stays available in Glide: shared deep search selects the record.
    const search = page.locator('[data-search-input]');
    await search.click();
    await search.fill('ZZZ BETA');
    await page.locator('[data-search-item="zzz405::zzz-405-b"]').click();
    await expect.poll(async () =>
      page.locator('[id^="glide-cell-"][aria-selected="true"]').evaluateAll(els => els.map(e => (e.textContent || '').trim())),
    { timeout: 5000 }).toContain('ZZZ BETA');

    // Sidebar role jump in Glide lands on the role's first record (shared
    // category navigation without leaving the fast grid).
    await page.locator('[data-sidebar-row="zzz406"]').click();
    await expect.poll(async () =>
      page.locator('[id^="glide-cell-"][aria-selected="true"]').evaluateAll(els => els.map(e => (e.textContent || '').trim())),
    { timeout: 5000 }).toContain('ZZZ GAMMA');

    // The view choice is a local per-user/project/area preference.
    const pref = await page.evaluate(() =>
      Object.entries(localStorage).find(([k]) => k.startsWith('lemon_schedule_manager_view_v1:crew:')) ?? null);
    expect(pref?.[1]).toBe('glide');

    // Back/forward undo/replay the view place; the selected row returns to classic.
    await page.goBack();
    await expect(page).toHaveURL(/#\/production\/crew$/);
    await expect(page.locator('table.manager-table')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('[data-manager-row="zzz-406-a"]')).toHaveAttribute('data-selected', 'true');
    await page.goForward();
    await expect(page).toHaveURL(/#\/production\/crew\/glide$/);
    await expect(grid).toBeVisible({ timeout: 5000 });

    // Linking: the shared Links action lives under More in both views (roadmap 434).
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Links', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');

    // Reload keeps the route (Glide), and Classic switches back + rewrites pref.
    await reloadProject(page);
    await expect(grid).toBeVisible({ timeout: 8000 });
    await page.getByRole('button', { name: 'Classic view' }).click();
    await expect(page.locator('table.manager-table')).toBeVisible({ timeout: 5000 });
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Links', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await page.evaluate(() =>
      Object.entries(localStorage).find(([k]) => k.startsWith('lemon_schedule_manager_view_v1:crew:')) ?? null))?.[1]).toBe('classic');

    // Leaving and returning via the top tab restores the remembered view
    // (currently Classic; switch to Glide first and check the other direction).
    await page.getByRole('button', { name: 'Glide view' }).click();
    await expect(grid).toBeVisible({ timeout: 8000 });
    await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
    await page.getByRole('button', { name: 'Production', exact: true }).click();
    await expect(page).toHaveURL(/#\/production\/crew\/glide$/);
    await expect(grid).toBeVisible({ timeout: 8000 });

    // Pop-out: shift-click the Crew sub-tab opens the same unified workspace
    // with both views and its own switcher; switching there updates the project
    // view state and closes cleanly.
    const [popup] = await Promise.all([
      context.waitForEvent('page'),
      page.locator('[data-presence-anchor="nav:subtab:crew"]').click({ modifiers: ['Shift'] }),
    ]);
    await expect(popup.locator('[data-presence-grid="crew-glide"]')).toBeVisible({ timeout: 8000 });
    await popup.getByRole('button', { name: 'Classic view' }).click();
    await expect(popup.locator('table.manager-table')).toBeVisible({ timeout: 8000 });
    await expect(popup.locator('[data-sidebar-row="zzz405"]')).toBeVisible();
    await popup.close();
  });

  test('pending Glide cell edit commits before switching to Classic', async ({ page }) => {
    await openSeededProject(page, seedWorkspaceCrew);
    await page.getByRole('button', { name: 'Production', exact: true }).click();
    await page.getByRole('button', { name: 'Crew', exact: true }).click();
    await page.locator('[data-sidebar-row="zzz405"]').click();
    await page.getByRole('button', { name: 'Glide view' }).click();
    const grid = page.locator('[data-presence-grid="crew-glide"]');
    await expect(grid).toBeVisible({ timeout: 8000 });

    const rowIndex = await page.evaluate(() => {
      const p = (window as any).__lemonSchedule.getProject();
      const byId = new Map<string, string>();
      for (const r of p.crewRoles || []) for (const c of p.crew?.[r.key] || []) byId.set(c.id, r.key);
      const order = p.crewOrder && p.crewOrder.length > 0 ? p.crewOrder : [...byId.keys()];
      // Glide keeps the sidebar's chosen zzz405 filter when switching from Classic.
      const scoped = order.filter((id: string) => byId.get(id) === 'zzz405');
      return scoped.indexOf('zzz-405-a');
    });
    expect(rowIndex).toBeGreaterThanOrEqual(0);
    const box = (await page.locator('.dvn-scroller').boundingBox())!;
    const size = await page.evaluate(() => {
      const v = parseFloat(localStorage.getItem('lemon_schedule_glide_font_size') || '');
      return Number.isFinite(v) ? v : 11;
    });
    const { headerH, rowH } = glideMetrics(size / 11);
    const markerW = 50;
    const actionsW = Math.round((36 * size) / 11);
    const nameW = Math.round((200 * size) / 11);
    const input = await openGlideCellEditor(
      page,
      { x: box.x + markerW + actionsW + nameW / 2, y: box.y + headerH + rowIndex * rowH + rowH / 2 },
      glideCellId(2, rowIndex),
    );
    await input.fill('ZZZ ALPHA GLIDE EDIT');

    // Click the Classic switcher while the Glide overlay editor is still open:
    // the pending value commits before the table swaps.
    await page.getByRole('button', { name: 'Classic view' }).click();
    await expect(page.locator('table.manager-table')).toBeVisible({ timeout: 8000 });
    await expect.poll(async () => {
      const p = await bridgeProject(page);
      return (p.crew?.zzz405 || []).find((person: any) => person.id === 'zzz-405-a')?.name;
    }, { timeout: 5000 }).toBe('ZZZ ALPHA GLIDE EDIT');
  });

  test('pending merge confirmation keeps ownership in the unified workspace; cancel restores, switch resumes', async ({ page }) => {
    await openSeededProject(page, seedWorkspaceCrew);
    await page.getByRole('button', { name: 'Production', exact: true }).click();
    await page.getByRole('button', { name: 'Crew', exact: true }).click();
    await page.locator('[data-sidebar-row="zzz405"]').click();

    // Add a duplicate-named member -> the merge confirmation owns the commit.
    await page.getByRole('button', { name: 'Add Member' }).click();
    const last = page.locator('textarea[data-manager-name]').last();
    await last.fill('ZZZ ALPHA');
    await last.press('Enter');
    const merge = page.getByRole('dialog').filter({ hasText: 'Merge Members' });
    await expect(merge).toBeVisible({ timeout: 5000 });
    // The workspace stays on its classic view while the diff is pending.
    await expect(page).not.toHaveURL(/#\/production\/crew\/glide$/);
    await expect(page.locator('[data-presence-grid="crew-glide"]')).toHaveCount(0);

    await merge.getByRole('button', { name: 'Cancel' }).click();
    await expect(merge).toBeHidden();

    // After cancelling, the switch works normally and the store is unchanged.
    await page.getByRole('button', { name: 'Glide view' }).click();
    await expect(page.locator('[data-presence-grid="crew-glide"]')).toBeVisible({ timeout: 8000 });
    const p = await bridgeProject(page);
    expect((p.crew?.zzz405 || []).filter((person: any) => person.name === 'ZZZ ALPHA')).toHaveLength(1);
  });
});
