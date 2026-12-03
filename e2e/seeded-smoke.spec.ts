import { test, expect } from '@playwright/test';
import { openSeededProject, reloadProject, expectChromeAligned } from './helpers';

test.describe('Seeded Project Smoke Tests', () => {
  test.describe.configure({ mode: 'serial' });

  test('loads the seeded project and renders the schedule stripboard', async ({ page }) => {
    // Roadmap 285: collect any CSP violations across the whole boot.
    await page.addInitScript(() => {
      (window as any).__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (e) => {
        (window as any).__cspViolations.push(`${e.violatedDirective} -> ${e.blockedURI}`);
      });
    });

    await openSeededProject(page);

    const scheduleBtn = page.getByRole('button', { name: 'Schedule' });
    await expect(scheduleBtn).toBeVisible({ timeout: 8000 });
    await scheduleBtn.click();

    await expect(page.locator('[data-row-id]').first()).toBeAttached({ timeout: 5000 });
    const rowCount = await page.locator('[data-row-id]').count();
    expect(rowCount).toBeGreaterThan(5);

    const boneyard = page.locator('text=BONEYARD').first();
    await expect(boneyard).toBeVisible({ timeout: 3000 });

    await expectChromeAligned(page);

    // Roadmap 285: the page carries the meta CSP + referrer policy
    // (src/lib/csp.ts, injected by vite.config.ts) and this boot ran clean
    // under it. The dev server serves the relaxed variant; the default run
    // (production preview) asserts the strict directive exactly.
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    expect(csp).toBeTruthy();
    const isDevServer = await page.evaluate(() => !!document.querySelector('script[src*="@vite/client"]'));
    const scriptSrc = csp!.split('; ').find((d) => d.startsWith('script-src '));
    if (isDevServer) {
      expect(scriptSrc).toContain("'unsafe-inline'"); // react-refresh preamble
    } else {
      expect(scriptSrc).toBe("script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com");
    }
    expect(csp!).toContain("object-src 'none'");
    expect(csp!).not.toContain('frame-ancestors'); // meta can't carry it — docs/SECURITY.md §7
    await expect(page.locator('meta[name="referrer"]'))
      .toHaveAttribute('content', 'strict-origin-when-cross-origin');

    const violations = await page.evaluate(() => (window as any).__cspViolations as string[]);
    expect(violations).toEqual([]);
  });

  test('calendar shows month cells for the project', async ({ page }) => {
    await openSeededProject(page);

    await page.getByRole('button', { name: 'Calendar' }).click();

    await expect(page.locator('.dvn-underlay')).not.toBeAttached();
    await expect(page.locator('[data-cal-month]').first()).toBeAttached({ timeout: 5000 });

    await expectChromeAligned(page);
  });

  test('glide breakdown shows seeded scenes and scene count persists', async ({ page }) => {
    await openSeededProject(page);

    await page.getByRole('button', { name: 'Glide Breakdown' }).click();

    const scroller = page.locator('.dvn-scroller');
    await expect(scroller).toBeAttached({ timeout: 5000 });

    const sceneCount = await page.evaluate(() => {
      try {
        const key = Object.keys(localStorage).find(k => k.startsWith('lemon_schedule_project_v1'));
        if (!key) return -1;
        const project = (window as any).__lemonSchedule.decodeProject(localStorage.getItem(key)!);
        return project.scenes?.length || 0;
      } catch { return -1; }
    });
    expect(sceneCount).toBeGreaterThan(0);
  });
});

test.describe('Schedule Tab Toolbar & Context Menu', () => {
  test('toolbar renders with days count, Edit, Print, Day Breaks and Banners', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule' }).click();

    await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Day Breaks' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Banners' })).toBeVisible();
    await expect(page.locator('text=days').first()).toBeVisible();
  });

  test('context menu opens on right-click of a strip', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule' }).click();

    const row = page.locator('[data-row-id]').first();
    await row.click({ button: 'right', force: true });
    await expect(page.getByRole('menuitem', { name: 'Add Note Below' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Add Day Break Below' })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('view menu shows ribbon layouts and stripboard view', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule' }).click();

    await page.getByRole('button', { name: 'View', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Ribbon Layout' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Cell Borders' })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('edit mode: an entity-dropdown item click keeps the editor and commits on Enter', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule' }).click();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();

    /* Regression: the portaled panel's click used to bubble through the React
       tree into the schedule container's clear-editing handler, unmounting the
       editor before a multi-select value could commit (silent loss). */
    const castCell = page.locator('[data-ribbon-field="cast"]').first();
    await castCell.click();
    const panel = page.locator('.click-outside-ignore');
    await expect(panel).toBeVisible({ timeout: 5000 });

    const unchecked = panel.locator('button:not([data-checked="true"])').first();
    const pickId = (await unchecked.innerText()).replace(/\n/g, '').match(/^(\d+)\./)?.[1];
    expect(pickId).toBeTruthy();
    await unchecked.click();

    // The panel stays open and the row stays in edit mode (editor mounted).
    await expect(panel).toBeVisible();
    await expect(castCell.locator('input, textarea')).toHaveCount(1);

    // Enter commits the toggled value to the scene (cast stores Board IDs).
    // Focus the dropdown input (mouse-opened panels don't autofocus it), then
    // the input's Enter handler commits and closes.
    await castCell.locator('input').click();
    await page.keyboard.press('Enter');
    await expect(panel).toBeHidden({ timeout: 5000 });
    await expect.poll(async () => page.evaluate(() => {
      const el = document.querySelector('[data-ribbon-field="cast"]');
      const rid = el?.closest('[data-row-id]')?.getAttribute('data-row-id');
      const st = (window as any).__lemonSchedule.getState();
      const version = st.present.versions.find((v: any) => v.id === st.present.activeVersionId);
      const row = version.rows.find((r: any) => r.id === rid);
      const scene = st.present.scenes.find((s: any) => s.id === row?.sceneId);
      return (scene?.cast || '').split(',').map((x: string) => x.trim());
    })).toContain(pickId);
  });
});

test.describe('Design Tab', () => {
  test('design tab renders ribbon designer with palette and toolbar', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Design' }).click();
  await expect(page.getByText('Editing:')).toBeVisible();
  await expect(page.getByText('Fields')).toBeVisible();
  await expect(page.getByText('Structure', { exact: true })).toBeVisible();
  await expect(page.getByText('Designer', { exact: true })).toBeVisible();
  await expect(page.getByText('Live Preview')).toBeVisible();
  await expectChromeAligned(page);
});
});

test.describe('Print', () => {
  test('print dialog renders the schedule as printable output', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    // Stub window.print so the print view stays mounted (headless fires afterprint synchronously)
    await page.addInitScript(() => {
      window.print = () => {};
    });
    await openSeededProject(page);

    await page.getByRole('button', { name: 'Schedule' }).click();
    await page.getByRole('button', { name: 'Print', exact: true }).click();

    await page.getByRole('button', { name: 'Print / Save PDF' }).click();

    await expect(page.locator('.print-root').first()).toBeAttached({ timeout: 5000 });
    await expect(page.locator('text=START OF DAY').first()).toBeVisible();
    await expect(page.locator('text=End of Day').first()).toBeVisible();
    await expect(page.locator('text=CALL').first()).toBeVisible();
    await expect(page.locator('text=Schedule Version').first()).toBeVisible();
  });
});

test.describe('Daybreak Context Actions', () => {
  test('add day break via context menu creates a DAYBREAK row', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Schedule' }).click();

  const daybreakCount = () => (window as any).__lemonSchedule?.getRows()?.rows.filter((r: any) => r.type === 'DAYBREAK').length ?? -1;

  // Right-click the first scene row (2nd [data-row-id], first is pinned daybreak)
  const before = await page.evaluate(daybreakCount);
  const row = page.locator('[data-row-id]').nth(1);
  await row.click({ button: 'right', force: true });
  await page.getByRole('menuitem', { name: 'Add Day Break Below' }).click();
  await expect(page.locator('[data-testid="daybreak-row"]').first()).toBeAttached({ timeout: 5000 });
  const after = await page.evaluate(daybreakCount);
  expect(after).toBe(before + 1);
});
});

test.describe('Calendar Keyboard', () => {
  test('calendar arrow keys navigate selection in boneyard', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Calendar' }).click();

  // Select a boneyard card then arrow-down
  const boneyardCard = page.locator('#boneyard_rows_container [data-row-id], [data-row-id]').last();
  await boneyardCard.click();

  await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');

  // Escape clears selection without errors; page still renders
  await expect(page.locator('[data-cal-month]').first()).toBeAttached({ timeout: 3000 });
});
});

test.describe('Stripboard Keyboard', () => {
  test('stripboard keyboard: Cmd+A selects all and arrows navigate', async ({ page }) => {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Schedule' }).click();

  await page.locator('[data-row-id]').nth(1).click();
  await page.keyboard.press('Meta+A');
  await expect(page.locator('text=strips selected').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  await page.locator('[data-row-id]').nth(1).click();
  await page.keyboard.press('ArrowDown');

  // No crash, stripboard still renders
  await expect(page.locator('[data-row-id]').first()).toBeAttached({ timeout: 3000 });
});
});

test.describe('App Navigation (roadmap 176)', () => {
  test('tabs, sub-tabs and the Days mode push history; browser back/forward + reload restore', async ({ page }) => {
    await openSeededProject(page);
    await expect(page).toHaveURL(/#\/breakdown\/glide$/);

    // Tab + sub-tab navigation are history places.
    await page.getByRole('button', { name: 'Calendar', exact: true }).click();
    await expect(page).toHaveURL(/#\/calendar\/calendar$/);
    await page.getByRole('button', { name: 'Day Types' }).click();
    await expect(page).toHaveURL(/#\/calendar\/dayTypes$/);

    await page.goBack();
    await expect(page).toHaveURL(/#\/calendar\/calendar$/);
    await page.goForward();
    await expect(page).toHaveURL(/#\/calendar\/dayTypes$/);

    // Production → Days: Day Manager and the Call Sheet editor are separate places.
    await page.getByRole('button', { name: 'Production', exact: true }).click();
    await expect(page).toHaveURL(/#\/production\/days$/);
    // Overview is the default category tab (roadmap 315).
    await expect(page.locator('[data-day-tab="overview"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-day-tab="all"]')).toHaveAttribute('aria-selected', 'false');
    await expect(page.locator('[data-section="scenes"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Call Sheet view' }).click();
    await expect(page.locator('[data-call-sheet-edit]')).toBeVisible();
    await expect(page).toHaveURL(/#\/production\/days\/callsheet$/);
    // The dark Call Sheet toolbar uses the same rails/scale as the light bars.
    await expectChromeAligned(page);
    await page.goBack();
    await expect(page).toHaveURL(/#\/production\/days$/);
    await page.goForward();
    await expect(page).toHaveURL(/#\/production\/days\/callsheet$/);

    // Reload auto-opens the last project and restores the route (roadmap 178).
    await reloadProject(page);
    await expect(page.locator('[data-call-sheet-edit]')).toBeVisible();
    await expect(page).toHaveURL(/#\/production\/days\/callsheet$/);

    // Day Manager category tabs are history places too (roadmap 315).
    await page.goBack();
    await expect(page).toHaveURL(/#\/production\/days$/);
    await page.locator('[data-day-tab="scenes"]').click();
    await expect(page).toHaveURL(/#\/production\/days\/manager\/scenes$/);
    await expect(page.locator('[data-section="scenes"]')).toBeVisible();
    await page.locator('[data-day-tab="callTimes"]').click();
    await expect(page).toHaveURL(/#\/production\/days\/manager\/callTimes$/);
    await expect(page.locator('[data-section="callTimes"]')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/#\/production\/days\/manager\/scenes$/);
    await expect(page.locator('[data-section="scenes"]')).toBeVisible();
    await reloadProject(page);
    await expect(page).toHaveURL(/#\/production\/days\/manager\/scenes$/);
    await expect(page.locator('[data-section="scenes"]')).toBeVisible();
  });
});
