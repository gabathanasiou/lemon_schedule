import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import {
  openSeededProject,
  openCalendarSetting,
  reloadProject,
  expectChromeAligned,
  APP_URL,
  APP_BOOT_ANCHOR,
  loadSeedProject,
  writeTempFile,
  clickSubmenuItem,
} from './helpers';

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

  test('INT/NIGHT strips render the palette white text (no contrast override)', async ({ page }) => {
    let target = { rowId: '', sceneId: '' };
    await openSeededProject(page, (project) => {
      const version = project.versions.find((v: any) => v.id === project.activeVersionId) || project.versions[0];
      const row = version.rows.find((r: any) => r.type === 'SCENE' && project.scenes.some((s: any) => s.id === r.sceneId));
      const scene = project.scenes.find((s: any) => s.id === row.sceneId);
      scene.intExt = 'INT';
      scene.dayNight = 'NIGHT';
      target = { rowId: row.id, sceneId: scene.id };
      project.colorPalette = project.colorPalette || {};
      project.colorPalette.colorRules = [];
      const entries = project.colorPalette.sceneColors || [];
      const existing = entries.find((e: any) => e.intExt.toUpperCase() === 'INT' && e.dayNight.toUpperCase() === 'NIGHT');
      if (existing) { existing.background = '#41a31a'; existing.text = '#ffffff'; }
      else entries.push({ intExt: 'INT', dayNight: 'NIGHT', background: '#41a31a', text: '#ffffff' });
      project.colorPalette.sceneColors = entries;
    });
    await page.getByRole('button', { name: 'Schedule' }).click();
    await expect(page.locator(`[data-row-id="${target.rowId}"]`).first()).toBeAttached({ timeout: 5000 });
    const style = await page.evaluate((rowId) => {
      const root = document.querySelector(`[data-row-id="${rowId}"]`);
      if (!root) return null;
      const nodes = [root, ...Array.from(root.querySelectorAll('*'))] as HTMLElement[];
      const strip = nodes.find(el => getComputedStyle(el).backgroundColor === 'rgb(65, 163, 26)');
      if (!strip) return null;
      return { background: getComputedStyle(strip).backgroundColor, color: getComputedStyle(strip).color };
    }, target.rowId);
    expect(style).toEqual({ background: 'rgb(65, 163, 26)', color: 'rgb(255, 255, 255)' });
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

  test('violations button accessible name includes the visible dynamic count', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Schedule' }).click();
    await page.getByTestId('stripboard-day').first().waitFor({ timeout: 15000 });

    const violations = page.locator('[data-presence-anchor="toolbar:schedule:violations"]');
    const originalRules = await page.evaluate(() => (window as any).__lemonSchedule.getProject().rules || []);
    const activeRules = originalRules.length > 0
      ? originalRules
      : [{ id: 'a11y-test-rule', type: 'CAST_SCENE_FLAG', castIds: ['1'] }];
    if (originalRules.length === 0) {
      // Seed-agnostic: add a rule that flags cast scenes so the button renders.
      await page.evaluate((rules) => (window as any).__lemonSchedule.dispatch({ type: 'UPDATE_PROJECT', payload: { rules } }), activeRules);
    }
    await expect(violations).toBeVisible();
    const name = (await violations.getAttribute('aria-label')) || '';
    const match = name.match(/^(\d+) Violations$/);
    expect(match, `accessible name exposes the visible count (got "${name}")`).not.toBeNull();
    const count = Number(match![1]);
    expect(count).toBeGreaterThan(0);
    await expect(violations).toContainText(String(count));
    await expect(violations).toContainText('Violations');

    // Removing the rules removes the button; restoring them restores the named count.
    await page.evaluate(() => (window as any).__lemonSchedule.dispatch({ type: 'UPDATE_PROJECT', payload: { rules: [] } }));
    await expect(violations).toHaveCount(0);
    await page.evaluate((restored) => (window as any).__lemonSchedule.dispatch({ type: 'UPDATE_PROJECT', payload: { rules: restored } }), activeRules);
    await expect(violations).toBeVisible();
    await expect(violations).toHaveAttribute('aria-label', `${count} Violations`);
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
    await openCalendarSetting(page, 'Day Types');
    await expect(page).toHaveURL(/#\/calendar\/dayTypes$/);

    await page.goBack();
    await expect(page).toHaveURL(/#\/calendar\/calendar$/);
    const dayTypes = page.getByRole('dialog', { name: 'Day Types' });
    await expect(dayTypes).toBeHidden();
    await page.goForward();
    await expect(page).toHaveURL(/#\/calendar\/dayTypes$/);
    await expect(dayTypes).toBeVisible();
    await expect(dayTypes.locator('[data-modal-close]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/#\/calendar\/calendar$/);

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

test.describe('Local saves (roadmap 382)', () => {
  /** Seeds projects once per browser context: unlike openSeededProject's
   *  per-navigation init script, the app's own saves must survive reloads. */
  async function seedOnce(page: import('@playwright/test').Page, projects: any[], openId: string) {
    await page.addInitScript((seedList) => {
      for (const p of seedList) {
        const key = 'lemon_schedule_project_v1_' + p.id;
        if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(p));
      }
      if (!localStorage.getItem('lemon_schedule_project_index')) {
        localStorage.setItem('lemon_schedule_project_index', JSON.stringify(seedList.map((p) => ({
          id: p.id, title: p.title, lastModified: Date.now(), createdAt: Date.now(),
        }))));
      }
    }, projects);
    await page.goto(`${APP_URL}/lemon_schedule/`);
    const open = projects.find((p) => p.id === openId)!;
    await page.getByText(open.title, { exact: true }).first().click({ timeout: 8000 });
    await expect(APP_BOOT_ANCHOR(page)).toBeVisible({ timeout: 10000 });
    return open;
  }

  const seedCopy = () => JSON.parse(loadSeedProject().raw);

  /** Force every local project-storage write to fail from this point on
   *  (quota DOMException vs a generic write error). Counts attempts so tests
   *  can wait for a deterministic failed flush without sleeps. */
  async function forceProjectWriteFailure(page: import('@playwright/test').Page, mode: 'quota' | 'write') {
    await page.evaluate((failureMode) => {
      const orig = Storage.prototype.setItem;
      (window as any).__origSetItem = orig;
      (window as any).__projectWriteAttempts = 0;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (String(key).startsWith('lemon_schedule_project_v1_')) {
          (window as any).__projectWriteAttempts += 1;
          if (failureMode === 'quota') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
          throw new Error('Simulated write failure');
        }
        return orig.call(this, key, value);
      };
    }, mode);
  }

  async function restoreProjectStorage(page: import('@playwright/test').Page) {
    await page.evaluate(() => {
      if ((window as any).__origSetItem) Storage.prototype.setItem = (window as any).__origSetItem;
    });
  }

  async function persistedSceneField(page: import('@playwright/test').Page, sceneId: string, field: string) {
    return page.evaluate(({ id, field: f }) => {
      const b: any = (window as any).__lemonSchedule;
      const key = Object.keys(localStorage).find(k => k.startsWith('lemon_schedule_project_v1_'));
      if (!key) return null;
      const project = b.decodeProject(localStorage.getItem(key)!);
      return project.scenes.find((s: any) => s.id === id)?.[f] ?? null;
    }, { id: sceneId, field });
  }

  test('committed field and bridge edits survive immediate reload without sleeps', async ({ page }) => {
    const seed = seedCopy();
    await seedOnce(page, [seed], seed.id);

    // Real committed field edit: Sheet → Notes textarea, committed on blur.
    await page.getByRole('button', { name: 'Sheet', exact: true }).click();
    const notes = page.locator('[data-scene-field="notes"] textarea').first();
    await expect(notes).toBeVisible();
    const noteText = `Immediate reload note ${Date.now()}`;
    // Deterministically hold the 500ms debounced autosave timer so the
    // pre-reload absence assertion can never race the timer: only the unload
    // flush can make this edit durable before reload.
    await page.evaluate(() => {
      const orig = window.setTimeout;
      (window as any).__origSetTimeout = orig;
      window.setTimeout = function (fn: TimerHandler, ms?: number, ...args: any[]) {
        if (ms === 500) return 0 as any;
        return orig.call(window, fn, ms, ...args);
      } as typeof window.setTimeout;
    });
    await notes.fill(noteText);
    await page.keyboard.press('Tab');
    const committed = await page.evaluate((text) => {
      const b: any = (window as any).__lemonSchedule;
      const live = b.getProject().scenes.find((s: any) => s.notes === text);
      const key = Object.keys(localStorage).find(k => k.startsWith('lemon_schedule_project_v1_'));
      const persisted = key ? b.decodeProject(localStorage.getItem(key)!) : null;
      return { id: live?.id ?? null, persisted: persisted?.scenes.find((s: any) => s.id === live?.id)?.notes ?? null };
    }, noteText);
    expect(committed.id).toBeTruthy();
    // Debounced write has not run yet — only the unload flush can save it.
    expect(committed.persisted).not.toBe(noteText);
    const notedSceneId = committed.id;
    await page.evaluate(() => {
      const orig = (window as any).__origSetTimeout;
      if (orig) window.setTimeout = orig;
    });

    const reloadDialogs: string[] = [];
    const onDialog = async (dialog: import('@playwright/test').Dialog) => {
      reloadDialogs.push(dialog.type());
      await dialog.dismiss();
    };
    page.on('dialog', onDialog);
    await reloadProject(page);
    expect(await page.evaluate((id) => {
      const b: any = (window as any).__lemonSchedule;
      return b.getProject().scenes.find((s: any) => s.id === id)?.notes;
    }, notedSceneId)).toBe(noteText);

    // Bridge edit to a scene description + immediate reload (no sleeps).
    const description = `Immediate bridge description ${Date.now()}`;
    const edited = await page.evaluate((d) => {
      const b: any = (window as any).__lemonSchedule;
      const s = b.getProject().scenes[0];
      b.dispatch({ type: 'UPDATE_SCENE', payload: { id: s.id, description: d } });
      const key = Object.keys(localStorage).find(k => k.startsWith('lemon_schedule_project_v1_'));
      const persisted = key ? b.decodeProject(localStorage.getItem(key)!) : null;
      return { id: s.id, persisted: persisted?.scenes.find((x: any) => x.id === s.id)?.description ?? null };
    }, description);
    expect(edited.persisted).not.toBe(description);
    await reloadProject(page);
    page.off('dialog', onDialog);
    // Clean local saves never trigger a leave confirmation.
    expect(reloadDialogs).toEqual([]);
    expect(await page.evaluate(({ id }) => {
      const b: any = (window as any).__lemonSchedule;
      return b.getProject().scenes.find((s: any) => s.id === id)?.description;
    }, { id: edited.id })).toBe(description);
  });

  test('bridge LOAD commits local content, survives reload, and rejects mismatched ids', async ({ page }) => {
    const seed = seedCopy();
    await seedOnce(page, [seed], seed.id);

    const loadDescription = `Immediate LOAD description ${Date.now()}`;
    const result = await page.evaluate((d) => {
      const b: any = (window as any).__lemonSchedule;
      const s = b.getProject().scenes[0];
      b.dispatch({ type: 'UPDATE_SCENE', payload: { id: s.id, description: 'pending before load' } });
      const p = b.getProject();
      p.scenes[0].description = d;
      b.dispatch({ type: 'LOAD', payload: p });
      const key = Object.keys(localStorage).find(k => k.startsWith('lemon_schedule_project_v1_'));
      const persisted = key ? b.decodeProject(localStorage.getItem(key)!) : null;
      let mismatchError = '';
      try {
        b.dispatch({ type: 'LOAD', payload: { ...p, id: '00000000-0000-4000-8000-000000000999' } });
      } catch (e) {
        mismatchError = String(e);
      }
      return {
        sceneId: s.id,
        persisted: persisted?.scenes.find((x: any) => x.id === s.id)?.description ?? null,
        live: b.getProject().scenes.find((x: any) => x.id === s.id)?.description,
        mismatchError,
      };
    }, loadDescription);
    expect(result.persisted).not.toBe(loadDescription);
    expect(result.live).toBe(loadDescription);
    expect(result.mismatchError).toMatch(/Cannot LOAD/);

    await reloadProject(page);
    expect(await page.evaluate(({ id }) => {
      const b: any = (window as any).__lemonSchedule;
      return b.getProject().scenes.find((s: any) => s.id === id)?.description;
    }, { id: result.sceneId })).toBe(loadDescription);
  });

  test('committed edit survives switching projects away and back without waits', async ({ page }) => {
    const seed = seedCopy();
    const other = { ...seedCopy(), id: '00000000-0000-4000-8000-000000000382', title: `${seed.title} Two` };
    await seedOnce(page, [seed, other], seed.id);

    const description = `Switch persistence ${Date.now()}`;
    const sceneId = await page.evaluate((d) => {
      const b: any = (window as any).__lemonSchedule;
      const s = b.getProject().scenes[0];
      b.dispatch({ type: 'UPDATE_SCENE', payload: { id: s.id, description: d } });
      return s.id;
    }, description);

    const openFromManager = async (title: string) => {
      await page.getByRole('button', { name: 'File' }).click();
      await page.getByRole('menuitem', { name: 'Project Manager' }).click();
      await page.getByText(title, { exact: true }).first().click();
    };
    await openFromManager(other.title);
    await expect.poll(() => page.evaluate(() => (window as any).__lemonSchedule.getCurrentProjectId())).toBe(other.id);
    await openFromManager(seed.title);
    await expect.poll(() => page.evaluate(() => (window as any).__lemonSchedule.getCurrentProjectId())).toBe(seed.id);

    expect(await page.evaluate(({ id }) => {
      const b: any = (window as any).__lemonSchedule;
      return b.getProject().scenes.find((s: any) => s.id === id)?.description;
    }, { id: sceneId })).toBe(description);
  });

  for (const mode of ['quota', 'write'] as const) {
    test(`explicit close retains the project and offers export on ${mode} save failure`, async ({ page }) => {
      const seed = seedCopy();
      await seedOnce(page, [seed], seed.id);

      const sceneId = await page.evaluate(() => (window as any).__lemonSchedule.getProject().scenes[0].id);
      // Patch BEFORE the dispatch so the very first local write fails.
      await forceProjectWriteFailure(page, mode);
      const description = `Unsaveable ${mode} description ${Date.now()}`;
      await page.evaluate(({ id, d }) => {
        const b: any = (window as any).__lemonSchedule;
        b.dispatch({ type: 'UPDATE_SCENE', payload: { id, description: d } });
      }, { id: sceneId, d: description });

      await page.getByRole('button', { name: 'File' }).click();
      await page.getByRole('menuitem', { name: 'Close project' }).click();

      const alert = page.getByTestId('local-save-error');
      await expect(alert).toBeVisible();
      await expect(alert).toHaveAttribute('role', 'alert');
      await expect(alert).toContainText(mode === 'quota' ? /Storage is full/i : /Simulated write failure/i);
      await expect(alert).toContainText(/edits are still open here/i);

      // Retained: same project open, last-project record not cleared.
      expect(await page.evaluate(() => (window as any).__lemonSchedule.getCurrentProjectId())).toBe(seed.id);
      await expect(APP_BOOT_ANCHOR(page)).toBeVisible();
      const last = await page.evaluate(() => JSON.parse(localStorage.getItem('lemon_schedule_last_project') || 'null'));
      expect(last?.id).toBe(seed.id);

      // The in-memory edit is still there and recoverable via Export copy.
      expect(await page.evaluate(({ id }) => {
        const b: any = (window as any).__lemonSchedule;
        return b.getProject().scenes.find((s: any) => s.id === id)?.description;
      }, { id: sceneId })).toBe(description);
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Export copy' }).click(),
      ]);
      const exported = JSON.parse(fs.readFileSync((await download.path())!, 'utf8'));
      expect(exported.scenes.find((s: any) => s.id === sceneId)?.description).toBe(description);
    });
  }

  test('failed local save blocks project switch and import without wrong-project mutation', async ({ page }) => {
    const seed = seedCopy();
    const other = { ...seedCopy(), id: '00000000-0000-4000-8000-000000000383', title: `${seed.title} Three` };
    await seedOnce(page, [seed, other], seed.id);

    const sceneId = await page.evaluate(() => (window as any).__lemonSchedule.getProject().scenes[0].id);
    await forceProjectWriteFailure(page, 'quota');
    const description = `Blocked switch ${Date.now()}`;
    await page.evaluate(({ id, d }) => {
      const b: any = (window as any).__lemonSchedule;
      b.dispatch({ type: 'UPDATE_SCENE', payload: { id, description: d } });
    }, { id: sceneId, d: description });

    // Attempted project switch aborts; Project Manager stays open.
    await page.getByRole('button', { name: 'File' }).click();
    await page.getByRole('menuitem', { name: 'Project Manager' }).click();
    await page.getByText(other.title, { exact: true }).first().click();
    const alert = page.getByTestId('local-save-error');
    await expect(alert).toBeVisible();
    expect(await page.evaluate(() => (window as any).__lemonSchedule.getCurrentProjectId())).toBe(seed.id);
    await expect(page.getByRole('button', { name: 'New Project', exact: true })).toBeVisible();

    // Attempted import also aborts; no new project appears and the open
    // project is not treated as the new id.
    const listBefore = await page.evaluate(() => (window as any).__lemonSchedule.getProjectList().length);
    await page.evaluate(() => { (window as any).__projectWriteAttempts = 0; });
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Import', exact: true }).click(),
    ]);
    await chooser.setFiles(writeTempFile('lemon-blocked-import.lemon', JSON.stringify(seedCopy())));
    await expect.poll(() => page.evaluate(() => (window as any).__projectWriteAttempts)).toBeGreaterThan(0);
    await expect(page.getByText('Import Failed')).toBeVisible();
    await page.getByRole('button', { name: 'OK' }).click();
    expect(await page.evaluate(() => (window as any).__lemonSchedule.getProjectList().length)).toBe(listBefore);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.getCurrentProjectId())).toBe(seed.id);
    await expect(page.getByRole('button', { name: 'New Project', exact: true })).toBeVisible();
    await expect(alert).toBeVisible();
  });

  test('failed copy writes report to the calling flow without poisoning the open project banner', async ({ page }) => {
    const seed = seedCopy();
    await seedOnce(page, [seed], seed.id);
    const listBefore = await page.evaluate(() => (window as any).__lemonSchedule.getProjectList().length);
    await forceProjectWriteFailure(page, 'quota');

    await page.getByRole('button', { name: 'File' }).click();
    await page.getByRole('menuitem', { name: 'Project Manager' }).click();
    const alert = page.getByTestId('local-save-error');

    // Import .lemon copy write fails.
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Import', exact: true }).click(),
    ]);
    await chooser.setFiles(writeTempFile('lemon-clean-import-fail.lemon', JSON.stringify(seedCopy())));
    await expect(page.getByText('Import Failed')).toBeVisible();
    await page.getByRole('button', { name: 'OK' }).click();
    await expect(alert).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.getCurrentProjectId())).toBe(seed.id);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.getProjectList().length)).toBe(listBefore);

    // Duplicate copy write fails.
    await page.getByTitle('Duplicate').first().click();
    await expect(page.getByText('Duplicate Failed')).toBeVisible();
    await page.getByRole('button', { name: 'OK' }).click();
    await expect(alert).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.getProjectList().length)).toBe(listBefore);

    // New project copy write fails.
    await page.getByRole('button', { name: 'New Project', exact: true }).click();
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.getByText('Create Failed')).toBeVisible();
    await page.getByRole('button', { name: 'OK' }).click();
    await expect(alert).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.getCurrentProjectId())).toBe(seed.id);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.getProjectList().length)).toBe(listBefore);
  });

  test('index write failure keeps error/export and retry clears after recovery', async ({ page }) => {
    const seed = seedCopy();
    await seedOnce(page, [seed], seed.id);
    const sceneId = await page.evaluate(() => (window as any).__lemonSchedule.getProject().scenes[0].id);
    await page.evaluate(() => {
      const orig = Storage.prototype.setItem;
      (window as any).__origSetItem = orig;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (String(key) === 'lemon_schedule_project_index') {
          throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        }
        return orig.call(this, key, value);
      };
    });
    const description = `Index failure ${Date.now()}`;
    await page.evaluate(({ id, d }) => {
      const b: any = (window as any).__lemonSchedule;
      b.dispatch({ type: 'UPDATE_SCENE', payload: { id, description: d } });
    }, { id: sceneId, d: description });

    await page.getByRole('button', { name: 'File' }).click();
    await page.getByRole('menuitem', { name: 'Close project' }).click();
    const alert = page.getByTestId('local-save-error');
    await expect(alert).toBeVisible();
    await expect(page.getByRole('button', { name: 'Export copy' })).toBeVisible();
    expect(await page.evaluate(() => (window as any).__lemonSchedule.getCurrentProjectId())).toBe(seed.id);

    await restoreProjectStorage(page);
    await page.getByRole('button', { name: 'Retry save' }).click();
    await expect(alert).toHaveCount(0);
    await expect.poll(() => persistedSceneField(page, sceneId, 'description')).toBe(description);
    await reloadProject(page);
    expect(await page.evaluate(({ id }) => {
      const b: any = (window as any).__lemonSchedule;
      return b.getProject().scenes.find((s: any) => s.id === id)?.description;
    }, { id: sceneId })).toBe(description);
  });

  test('retry save persists pending edits and clears the error', async ({ page }) => {
    const seed = seedCopy();
    await seedOnce(page, [seed], seed.id);

    const sceneId = await page.evaluate(() => (window as any).__lemonSchedule.getProject().scenes[0].id);
    await forceProjectWriteFailure(page, 'quota');
    const description = `Retry recovery ${Date.now()}`;
    await page.evaluate(({ id, d }) => {
      const b: any = (window as any).__lemonSchedule;
      b.dispatch({ type: 'UPDATE_SCENE', payload: { id, description: d } });
    }, { id: sceneId, d: description });

    await page.getByRole('button', { name: 'File' }).click();
    await page.getByRole('menuitem', { name: 'Close project' }).click();
    const alert = page.getByTestId('local-save-error');
    await expect(alert).toBeVisible();

    await restoreProjectStorage(page);
    await page.getByRole('button', { name: 'Retry save' }).click();
    await expect(alert).toHaveCount(0);
    await expect.poll(() => persistedSceneField(page, sceneId, 'description')).toBe(description);

    await reloadProject(page);
    expect(await page.evaluate(({ id }) => {
      const b: any = (window as any).__lemonSchedule;
      return b.getProject().scenes.find((s: any) => s.id === id)?.description;
    }, { id: sceneId })).toBe(description);
  });

  test('failed local save guards page unload with a beforeunload confirmation', async ({ page }) => {
    const seed = seedCopy();
    await seedOnce(page, [seed], seed.id);
    // User activation so Chromium raises the beforeunload confirmation.
    await page.getByRole('button', { name: 'Sheet', exact: true }).click();

    const sceneId = await page.evaluate(() => (window as any).__lemonSchedule.getProject().scenes[0].id);
    await forceProjectWriteFailure(page, 'write');
    await page.evaluate(({ id }) => {
      const b: any = (window as any).__lemonSchedule;
      b.dispatch({ type: 'UPDATE_SCENE', payload: { id, description: 'Unload guard edit' } });
    }, { id: sceneId });

    let dialogType = '';
    let dismissDialog: () => void = () => {};
    const dialogHandled = new Promise<void>((resolve) => { dismissDialog = resolve; });
    page.once('dialog', async (dialog) => {
      dialogType = dialog.type();
      await dialog.dismiss();
      dismissDialog();
    });
    // Trigger the reload from inside the page so Playwright is not left
    // awaiting a navigation that the dismissed beforeunload cancels.
    void page.evaluate(() => { window.location.reload(); }).catch(() => {});
    await expect.poll(() => dialogType).toBe('beforeunload');
    await dialogHandled;

    await expect(page.getByTestId('local-save-error')).toBeVisible();
    expect(await page.evaluate(() => (window as any).__lemonSchedule.getCurrentProjectId())).toBe(seed.id);
  });
});

test.describe('Shared save conflicts (roadmap 383)', () => {
  test('conflict banner preserves both copies, offers review exports, and requires explicit recovery', async ({ page }) => {
    await openSeededProject(page);

    const setup = await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const local = b.getProject();
      const sceneId = local.scenes[0].id;
      // B's local edit from the older revision.
      b.dispatch({ type: 'UPDATE_SCENE', payload: { id: sceneId, notes: 'B local note' } });
      // A's newer server copy (different description + call time, no B note).
      const server = b.getProject();
      server.scenes[0].notes = '';
      server.scenes[0].description = 'A newer shared description';
      const version = server.versions.find((v: any) => v.id === server.activeVersionId) || server.versions[0];
      const daybreak = version.rows.find((r: any) => r.type === 'DAYBREAK');
      daybreak.daybreakCallTime = '09:30';
      const injected = b.simulateOnlineConflict({ expectedRevision: 4, currentRevision: 5, serverProject: server });
      return { sceneId, injected };
    });
    expect(setup.injected).toBe(true);

    const banner = page.getByTestId('online-conflict-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toHaveAttribute('role', 'alert');
    await expect(banner).toContainText(/newer shared version/i);
    await expect(banner).toContainText(/weren’t uploaded|weren't uploaded/i);
    await expect(banner).toContainText(/saving is paused/i);
    await expect(page.getByTestId('online-conflict-indicator')).toBeVisible();
    // Refresh latest is always available while conflicted (never hidden behind
    // a missing/failed snapshot) so the exported latest copy cannot go stale.
    await expect(page.getByTestId('online-conflict-refresh')).toBeVisible();

    const diag = await page.evaluate(() => (window as any).__lemonSchedule.diagnostics());
    expect(diag.onlineConflict).toMatchObject({
      expectedRevision: 4,
      currentRevision: 5,
      hasServerCopy: true,
      serverFetchError: null,
    });

    // B's local copy stays open and intact.
    const localBefore = await page.evaluate((id) => {
      const b: any = (window as any).__lemonSchedule;
      const s = b.getProject().scenes.find((x: any) => x.id === id);
      return { notes: s.notes, description: s.description };
    }, setup.sceneId);
    expect(localBefore.notes).toBe('B local note');
    expect(localBefore.description).not.toBe('A newer shared description');

    // Export my copy carries B's local edit.
    const [localDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('online-conflict-export-local').click(),
    ]);
    const exportedLocal = JSON.parse(fs.readFileSync((await localDownload.path())!, 'utf8'));
    expect(exportedLocal.scenes.find((s: any) => s.id === setup.sceneId)?.notes).toBe('B local note');

    // Export latest copy carries A's server edit and NOT B's note.
    const [serverDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('online-conflict-export-server').click(),
    ]);
    const exportedServer = JSON.parse(fs.readFileSync((await serverDownload.path())!, 'utf8'));
    expect(exportedServer.scenes.find((s: any) => s.id === setup.sceneId)?.description).toBe('A newer shared description');
    expect(exportedServer.scenes.find((s: any) => s.id === setup.sceneId)?.notes).not.toBe('B local note');

    // Editing locally remains possible; the conflict stays unresolved/visible.
    const editedNote = `B follow-up ${Date.now()}`;
    await page.evaluate(({ id, note }) => {
      const b: any = (window as any).__lemonSchedule;
      b.dispatch({ type: 'UPDATE_SCENE', payload: { id, notes: note } });
    }, { id: setup.sceneId, note: editedNote });
    expect(await page.evaluate((id) => {
      const b: any = (window as any).__lemonSchedule;
      return b.getProject().scenes.find((x: any) => x.id === id)?.notes;
    }, setup.sceneId)).toBe(editedNote);
    await expect(banner).toBeVisible();

    // Exporting after the follow-up edit carries the latest local edit.
    const [downloadAfterEdit] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('online-conflict-export-local').click(),
    ]);
    const exportedAfterEdit = JSON.parse(fs.readFileSync((await downloadAfterEdit.path())!, 'utf8'));
    expect(exportedAfterEdit.scenes.find((s: any) => s.id === setup.sceneId)?.notes).toBe(editedNote);

    // Refresh latest is a read-only snapshot re-read action: local edits stay
    // untouched and the conflict stays visible.
    await page.getByTestId('online-conflict-refresh').click();
    await expect(banner).toBeVisible();
    expect(await page.evaluate((id) => {
      const b: any = (window as any).__lemonSchedule;
      return b.getProject().scenes.find((x: any) => x.id === id)?.notes;
    }, setup.sceneId)).toBe(editedNote);

    // "Load latest…" asks for confirmation; cancel keeps the local copy.
    await page.getByTestId('online-conflict-load-latest').click();
    await expect(page.getByText('Load latest shared version?')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(banner).toBeVisible();
    expect(await page.evaluate((id) => {
      const b: any = (window as any).__lemonSchedule;
      return b.getProject().scenes.find((x: any) => x.id === id)?.notes;
    }, setup.sceneId)).toBe(editedNote);

    // Closing the project warns about the unsaved conflict; cancel keeps it open.
    await page.getByRole('button', { name: 'File' }).click();
    await page.getByRole('menuitem', { name: 'Close project' }).click();
    await expect(page.getByText('Close project?')).toBeVisible();
    await expect(page.getByTestId('modal-body').getByText(/local changes weren’t uploaded/i)).toBeVisible();
    await expect(page.getByTestId('modal-body').getByText(/discard this local copy/i)).toBeVisible();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(banner).toBeVisible();

    // Confirm close clears the project-scoped conflict (and loses local copy only
    // after the explicit confirmation).
    await page.getByRole('button', { name: 'File' }).click();
    await page.getByRole('menuitem', { name: 'Close project' }).click();
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(banner).toHaveCount(0);
    await expect(page.getByRole('button', { name: /New Project/i })).toBeVisible();
  });
});

test.describe('Shared save conflicts — discard guard (roadmap 383)', () => {
  async function seedTwoProjects(page: import('@playwright/test').Page) {
    const seed = loadSeedProject();
    const first = JSON.parse(seed.raw);
    const second = { ...JSON.parse(seed.raw), id: '00000000-0000-4000-8000-000000000383', title: `${first.title} Other` };
    await page.addInitScript((list) => {
      for (const p of list) {
        const key = 'lemon_schedule_project_v1_' + p.id;
        if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(p));
      }
      if (!localStorage.getItem('lemon_schedule_project_index')) {
        localStorage.setItem('lemon_schedule_project_index', JSON.stringify(list.map((p) => ({
          id: p.id, title: p.title, lastModified: Date.now(), createdAt: Date.now(),
        }))));
      }
    }, [first, second]);
    await page.goto(`${APP_URL}/lemon_schedule/`);
    await page.getByText(first.title, { exact: true }).first().click({ timeout: 8000 });
    await expect(APP_BOOT_ANCHOR(page)).toBeVisible({ timeout: 10000 });
    return { first, second };
  }

  test('switching projects while conflicted warns first; cancel retains project/conflict/local edits, confirm switches and clears', async ({ page }) => {
    const { first, second } = await seedTwoProjects(page);
    const sceneId = await page.evaluate(() => {
      const b: any = (window as any).__lemonSchedule;
      const id = b.getProject().scenes[0].id;
      b.dispatch({ type: 'UPDATE_SCENE', payload: { id, notes: 'B switch note' } });
      b.simulateOnlineConflict({
        expectedRevision: 1,
        currentRevision: 2,
        serverProject: { ...b.getProject(), scenes: b.getProject().scenes.map((s: any) => s.id === id ? { ...s, notes: '', description: 'A server edit' } : s) },
      });
      return id;
    });
    const banner = page.getByTestId('online-conflict-banner');
    await expect(banner).toBeVisible();

    const openProjectManager = async () => {
      await page.getByRole('button', { name: 'File' }).click();
      await page.getByRole('menuitem', { name: 'Project Manager' }).click();
    };

    // Project switch via the Project Manager is intercepted; Cancel keeps everything.
    await openProjectManager();
    await page.getByText(second.title, { exact: true }).first().click();
    await expect(page.getByText('Switch projects?')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(banner).toBeVisible();
    expect(await page.evaluate(() => (window as any).__lemonSchedule.getCurrentProjectId())).toBe(first.id);
    expect(await page.evaluate((id) => {
      const b: any = (window as any).__lemonSchedule;
      return b.getProject().scenes.find((s: any) => s.id === id)?.notes;
    }, sceneId)).toBe('B switch note');
    expect(await page.evaluate(() => (window as any).__lemonSchedule.diagnostics().onlineConflict)).not.toBeNull();

    // Confirm switches and clears the conflict; switching back does not resurrect it.
    await page.getByText(second.title, { exact: true }).first().click();
    await expect(page.getByText('Switch projects?')).toBeVisible();
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__lemonSchedule.getCurrentProjectId())).toBe(second.id);
    await expect(banner).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__lemonSchedule.diagnostics().onlineConflict)).toBeNull();
  });
});

test.describe('Global Help search (RM-415)', () => {
  test('header SearchMenu, in-modal search and File → Help fallback share one Help index', async ({ page }) => {
    await openSeededProject(page);
    const header = page.locator('header');
    const trigger = header.locator('[data-help-search-open]');
    await expect(trigger).toBeVisible();
    await trigger.click();
    const input = header.locator('[data-search-input]');
    await input.fill('add line below');
    const panel = page.locator('[data-search-panel]');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('Budget Help');
    await panel.getByRole('option').first().click();

    await expect(page.getByText('Help & Shortcuts', { exact: true })).toBeVisible();
    const budgetDialog = page.locator('[role="dialog"]').last();
    await expect(budgetDialog.getByRole('tab', { name: 'Sheet', exact: true })).toHaveAttribute('aria-selected', 'true');
    const highlighted = budgetDialog.locator('[data-help-modal="Budget"] [data-help-highlighted="true"]');
    await expect(highlighted).toHaveCount(1);
    await expect(highlighted).toContainText('directly below the clicked line');
    await budgetDialog.getByRole('button', { name: 'Close' }).first().click();

    await trigger.click();
    await input.fill('LINK_QTY');
    await expect(panel).toBeVisible();
    await panel.getByRole('option').filter({ hasText: /LINK_QTY/ }).first().click();
    await expect(page.getByText('Formula book', { exact: true })).toBeVisible();
    await expect(page.locator('[data-formula-browser-variant="book"] input').first()).toHaveValue('LINK_QTY');
    await page.keyboard.press('Escape');
    await expect(page.getByText('Formula book', { exact: true })).toBeHidden();

    await trigger.click();
    await input.fill('multiplayer');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('Wiki ›');
    await panel.getByRole('option').first().click();
    const violetDialog = page.locator('[role="dialog"]').last();
    await expect(violetDialog).toContainText('Sign in, open the project');
    await page.keyboard.press('Escape');
    await expect(violetDialog).toBeHidden();

    await page.getByRole('button', { name: 'Schedule', exact: true }).click();
    await page.getByRole('button', { name: 'Help & Shortcuts' }).click();
    const scheduleDialog = page.locator('[role="dialog"]').last();
    const modalInput = scheduleDialog.locator('[data-help-search-input]');
    await modalInput.fill('Right-click START OF');
    await expect(scheduleDialog.locator('[data-help-hit]').first()).toBeVisible();
    await scheduleDialog.locator('[data-help-hit]').first().click();
    await expect(scheduleDialog.getByRole('tab', { name: 'Moving', exact: true })).toHaveAttribute('aria-selected', 'true');
    const scheduleHighlighted = scheduleDialog.locator('[data-help-modal="Schedule"] [data-help-highlighted="true"]');
    await expect(scheduleHighlighted).toHaveCount(1);
    await expect(scheduleHighlighted).toContainText('Day Manager');
    await expect(modalInput).toHaveValue('');
    await modalInput.fill('Call time');
    await expect(scheduleDialog.locator('[data-help-hit]').first()).toBeVisible();
    await scheduleDialog.getByRole('button', { name: 'Clear Help search' }).click();
    await expect(modalInput).toHaveValue('');
    await expect(scheduleDialog.getByRole('tab', { name: 'Moving', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(scheduleDialog.locator('[data-help-modal="Schedule"]')).toContainText('Mouse & Context');
    await scheduleDialog.getByRole('button', { name: 'Close' }).first().click();

    await page.setViewportSize({ width: 800, height: 800 });
    await expect(header.locator('[data-help-search-open]')).toHaveCount(0);
    await page.locator('[data-presence-anchor="toolbar:header:file"]').click();
    const helpItem = page.getByRole('menuitem', { name: 'Help', exact: true });
    const searchItem = page.getByRole('menuitem', { name: 'Search Help…', exact: true });
    await clickSubmenuItem(page, helpItem, searchItem);
    const searchDialog = page.locator('[role="dialog"]').last();
    await expect(searchDialog.getByText('Search Help', { exact: true })).toBeVisible();
    await searchDialog.locator('[data-help-search-input]').fill('add line below');
    const hit = searchDialog.locator('[data-help-hit]').first();
    await expect(hit).toBeVisible();
    await hit.click();
    await expect(page.getByText('Help & Shortcuts', { exact: true })).toBeVisible();
    const fallbackHelpDialog = page.locator('[role="dialog"]').last();
    await expect(fallbackHelpDialog.getByRole('tab', { name: 'Sheet', exact: true })).toHaveAttribute('aria-selected', 'true');
  });
});
