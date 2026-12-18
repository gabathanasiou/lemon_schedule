import { test, expect } from '@playwright/test';
import {
  openSeededReportsDesigner,
  reportSourceTrigger as sourceTrigger,
  reportSourcePanel as sourcePanel,
  openReportSourceSearch as openSourceSearch,
  pickReportSource as pickSource,
} from './helpers';

// The editor's Source control is the expandable kit SearchMenu (see
// helpers.ts §Report SOURCE picker for the DOM contract): typed search picks
// through `pickSource`; absent rows are hidden, `opacity-30` rows are disabled.

test('repeat menu hides self-redundant days under a days parent', async ({ page }) => {
  await openSeededReportsDesigner(page);

  // Top-level repeat, switch it to over Days through the typed search.
  await page.getByRole('button', { name: 'Repeat', exact: true }).click();
  await pickSource(page, 'Scenes', 'Days', 'days');
  await expect(sourceTrigger(page, 'Days')).toBeVisible({ timeout: 3000 });

  // Nest another repeat inside the Days repeat.
  await page.getByRole('button', { name: 'Repeat', exact: true }).dragTo(page.locator('.repeat-drop-empty').last());

  // The child's picker offers the contextual scenes (of this day) + base
  // collections (grouped), but NOT Days — a Days repeat inside a Days repeat
  // is self-redundant and hidden from the catalogue.
  const input = await openSourceSearch(page, 'Scenes (of this day)');
  const panel = sourcePanel(page);
  await expect(panel.getByRole('option', { name: 'Scenes (of this day)', exact: true })).toBeVisible({ timeout: 3000 });
  await expect(panel.getByRole('option', { name: 'Scenes', exact: true })).toBeVisible();
  await expect(panel.locator('[role="option"][data-search-item="days"]')).toHaveCount(0);
  await expect(panel.locator('[data-search-group="elements"]')).toContainText('Elements');
  await expect(panel.locator('[role="option"][data-search-item="elements:props"]')).toBeVisible();
  await expect(panel.getByRole('option', { name: 'Categories', exact: true })).toBeVisible();
  await expect(panel.getByRole('option', { name: 'Crew', exact: true })).toBeVisible();
  await expect(panel.getByRole('option', { name: 'Violation Types', exact: true })).toBeVisible();

  // Hidden, not merely filtered: typing the self-redundant collection finds no
  // row at all (the catalogue never carries it into the search results).
  await input.fill('Days');
  await expect(panel.getByRole('option', { name: 'Days', exact: true })).toHaveCount(0);
  await expect(panel.locator('[data-search-empty]')).toBeVisible({ timeout: 3000 });
  await page.keyboard.press('Escape');
});

test('repeat menu hides scenes under a scenes parent once the child is not over scenes', async ({ page }) => {
  await openSeededReportsDesigner(page);

  // Top-level repeat defaults to Scenes — this is the parent.
  await page.getByRole('button', { name: 'Repeat', exact: true }).click();

  // Nest a repeat inside it (child defaults to Scenes too — that IS the
  // current value, so it stays listed as exempted).
  await page.getByRole('button', { name: 'Repeat', exact: true }).dragTo(page.locator('.repeat-drop-empty').last());
  await expect(sourceTrigger(page, 'Scenes (of this scene)')).toBeVisible({ timeout: 3000 });

  // Switch the child to Days.
  await pickSource(page, 'Scenes (of this scene)', 'Days', 'days');
  await expect(sourceTrigger(page, 'Days (of this scene)')).toBeVisible({ timeout: 3000 });

  // Reopen: Scenes is now self-redundant (scenes under a scenes parent) and
  // must be hidden; Days is the current value, stays listed and is the
  // selected option.
  const input = await openSourceSearch(page, 'Days (of this scene)');
  const panel = sourcePanel(page);
  const daysOption = panel.locator('[role="option"][data-search-item="days"]');
  await expect(daysOption).toBeVisible({ timeout: 3000 });
  await expect(daysOption).toHaveClass(/ui-item-selected/);
  await expect(panel.locator('[role="option"][data-search-item="scenes"]')).toHaveCount(0);
  await expect(panel.getByRole('option', { name: 'Elements (of this scene)', exact: true })).toBeVisible();

  // Typed search cannot surface the hidden self-repeat either.
  await input.fill('Scenes');
  await expect(panel.getByRole('option', { name: 'Scenes', exact: true })).toHaveCount(0);
  await expect(panel.locator('[data-search-empty]')).toBeVisible({ timeout: 3000 });
  await page.keyboard.press('Escape');
});

test('repeat menu scopes children under a crew parent and hides self-redundant crew', async ({ page }) => {
  await openSeededReportsDesigner(page);

  await page.getByRole('button', { name: 'Repeat', exact: true }).click();
  await pickSource(page, 'Scenes', 'Crew', 'crew');
  await expect(sourceTrigger(page, 'Crew')).toBeVisible({ timeout: 3000 });

  // Nest a repeat inside the Crew repeat.
  await page.getByRole('button', { name: 'Repeat', exact: true }).dragTo(page.locator('.repeat-drop-empty').last());

  // Crew is rule-bearing (roadmap 11 — position → categories): the child label
  // is scoped, and the picker still hides Crew (self-redundant under a crew parent).
  await expect(sourceTrigger(page, 'Scenes (of this crew member)')).toBeVisible({ timeout: 3000 });

  const input = await openSourceSearch(page, 'Scenes (of this crew member)');
  const panel = sourcePanel(page);
  await expect(panel.getByRole('option', { name: 'Days', exact: true })).toBeVisible({ timeout: 3000 });
  await expect(panel.locator('[role="option"][data-search-item="crew"]')).toHaveCount(0);
  await input.fill('Crew');
  await expect(panel.getByRole('option', { name: 'Crew', exact: true })).toHaveCount(0);
  await expect(panel.locator('[data-search-empty]')).toBeVisible({ timeout: 3000 });
  await page.keyboard.press('Escape');
  await expect(sourcePanel(page)).toHaveCount(0);
});

test('elements submenu grays the parent own category under a cast parent', async ({ page }) => {
  await openSeededReportsDesigner(page);

  // Top-level repeat → the elements group → Cast, through the typed search.
  await page.getByRole('button', { name: 'Repeat', exact: true }).click();
  await pickSource(page, 'Scenes', 'Cast', 'elements:cast');
  await expect(sourceTrigger(page, 'Elements · Cast')).toBeVisible({ timeout: 3000 });

  // Nest a repeat inside the Cast repeat.
  await page.getByRole('button', { name: 'Repeat', exact: true }).dragTo(page.locator('.repeat-drop-empty').last());
  await expect(sourceTrigger(page, 'Scenes (of this element)')).toBeVisible({ timeout: 3000 });

  // Child over Scenes (default) — open its Elements group: Cast is the
  // parent's own category ("cast of this cast member") and must be disabled.
  await openSourceSearch(page, 'Scenes (of this element)');
  const panel = sourcePanel(page);
  await expect(panel.locator('[data-search-group="elements"]')).toContainText('Elements');
  const castOption = panel.locator('[role="option"][data-search-item="elements:cast"]');
  await expect(castOption).toBeVisible({ timeout: 3000 });
  await expect(castOption).toHaveClass(/opacity-30/);
  await expect(castOption).toHaveClass(/pointer-events-none/);
  const propsOption = panel.locator('[role="option"][data-search-item="elements:props"]');
  await expect(propsOption).toBeVisible();
  await expect(propsOption).not.toHaveClass(/opacity-30/);

  // A disabled pick can never commit: the chosen row can't be hit by the
  // pointer (pointer-events-none), and even a synthetic click leaves the block
  // on Scenes and the store untouched.
  const repeatSources = () => page.evaluate(() => {
    const p = (window as any).__lemonSchedule.getProject();
    const walk = (bs: any[]): any[] => (bs || []).flatMap((b: any) => [b, ...walk(b.children)]);
    return (p.reportDesigns || []).flatMap((d) => walk(d.blocks))
      .filter((b: any) => b.type === 'repeat' && b.collection === 'elements' && b.category === 'cast').length;
  });
  const castRepeats = await repeatSources();
  await castOption.dispatchEvent('click');
  // The disabled click is inert and the expandable picker stays open; close it
  // (Escape) to confirm the face still reads the child's Scenes scope.
  await expect(sourcePanel(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sourceTrigger(page, 'Scenes (of this element)')).toBeVisible();
  await expect.poll(repeatSources).toBe(castRepeats);

  // A valid category is selectable from the same group; the pick is typed in
  // the search and lands in the store on the nested repeat.
  const input2 = await openSourceSearch(page, 'Scenes (of this element)');
  await input2.fill('Props');
  await expect(panel.locator('[role="option"][data-search-item="elements:cast"]')).toHaveCount(0);
  const props2 = panel.locator('[role="option"][data-search-item="elements:props"]');
  await expect(props2).toBeVisible({ timeout: 3000 });
  await props2.click();
  await expect(sourceTrigger(page, 'Elements (of this element) · Props')).toBeVisible({ timeout: 3000 });
  await expect.poll(async () => page.evaluate(() => {
    const p = (window as any).__lemonSchedule.getProject();
    const walk = (bs: any[]): any[] => (bs || []).flatMap((b: any) => [b, ...walk(b.children)]);
    return (p.reportDesigns || []).flatMap((d) => walk(d.blocks))
      .some((b: any) => b.type === 'repeat' && b.collection === 'elements' && b.category === 'props');
  })).toBe(true);
});

test('table over menu hides self-redundant collections under a days parent', async ({ page }) => {
  await openSeededReportsDesigner(page);

  await page.getByRole('button', { name: 'Repeat', exact: true }).click();
  await pickSource(page, 'Scenes', 'Days', 'days');
  await expect(sourceTrigger(page, 'Days')).toBeVisible({ timeout: 3000 });

  // Nest a table inside the Days repeat.
  await page.getByRole('button', { name: 'Table', exact: true }).dragTo(page.locator('.repeat-drop-empty').last());

  // Nested table over picker: contextual scenes (of this day) + the base
  // collections, grouped — minus the self-redundant Days.
  const input = await openSourceSearch(page, 'Scenes (of this day)');
  const panel = sourcePanel(page);
  await expect(panel.getByRole('option', { name: 'Scenes', exact: true })).toBeVisible({ timeout: 3000 });
  await expect(panel.locator('[data-search-group="elements"]')).toContainText('Elements');
  await expect(panel.locator('[role="option"][data-search-item="elements:props"]')).toBeVisible();
  await expect(panel.getByRole('option', { name: 'Crew', exact: true })).toBeVisible();
  await expect(panel.getByRole('option', { name: 'Categories', exact: true })).toBeVisible();
  await expect(panel.getByRole('option', { name: 'Violation Types', exact: true })).toBeVisible();
  await expect(panel.locator('[role="option"][data-search-item="days"]')).toHaveCount(0);

  // Hidden from search too.
  await input.fill('Days');
  await expect(panel.getByRole('option', { name: 'Days', exact: true })).toHaveCount(0);
  await expect(panel.locator('[data-search-empty]')).toBeVisible({ timeout: 3000 });
  await page.keyboard.press('Escape');
});
