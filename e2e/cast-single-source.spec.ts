import { glideMetrics } from './glideGeometry';
import { test, expect } from '@playwright/test';
import { openSeededProject, loadSeedProject, waitForPersistedProject, importScenesViaMenu, bridgeProject, openGlideCellEditor, glideCellId } from './helpers';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

type Project = any;

// Seed-agnostic member handles: the lead (id 1) and two more cast members the
// seed is guaranteed to have (id 2, id 4 for a sequential-id seed).
const seedCast = () => (loadSeedProject().data.castMembers || []);
const memberBy = (id: string) => seedCast().find((m: any) => String(m.id) === String(id)) || seedCast()[0];
const m1 = () => seedCast()[0];
const m2 = () => seedCast()[1] || m1();
const m4 = () => memberBy('4') || m1();

async function getProject(page: import('@playwright/test').Page): Promise<Project> {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.startsWith('lemon_schedule_project_v1'));
    return key ? (window as any).__lemonSchedule.decodeProject(localStorage.getItem(key)!) : null;
  });
}

/** Builds a legacy-shaped project from the seed: cast names only live in the
 *  breakdownElements.cast mirror (built from castMembers — the current seed
 *  exports no mirror). */
function makeLegacyCastProject(opts: { dropCastMembers?: boolean; conflictName?: string; extraMirrorMembers?: { id: string; name: string }[] } = {}): Project {
  const seed = loadSeedProject().data;
  const legacy = JSON.parse(JSON.stringify(seed));
  if (!legacy.breakdownElements.cast) {
    legacy.breakdownElements.cast = (legacy.castMembers || []).map((m: any) => ({ id: String(m.id), name: m.name }));
  }
  if (opts.dropCastMembers) {
    delete legacy.castMembers;
  } else if (opts.conflictName) {
    legacy.castMembers = legacy.castMembers.map((m: any) => String(m.id) === String(m1().id) ? { ...m, name: opts.conflictName } : m);
  }
  if (opts.extraMirrorMembers) {
    legacy.breakdownElements.cast = [...legacy.breakdownElements.cast, ...opts.extraMirrorMembers];
  }
  return legacy;
}

async function seedLegacyProject(page: import('@playwright/test').Page, legacy: Project) {
  const meta = JSON.stringify({ id: legacy.id, title: legacy.title, lastModified: Date.now(), createdAt: Date.now() });
  const projectJson = JSON.stringify(legacy);
  await page.addInitScript(({ projectJson, meta }) => {
    const project = JSON.parse(projectJson);
    localStorage.setItem('lemon_schedule_project_v1_' + project.id, JSON.stringify(project));
    localStorage.setItem('lemon_schedule_project_index', JSON.stringify([JSON.parse(meta)]));
  }, { projectJson, meta });
  await page.goto('/lemon_schedule/');
  await page.getByText(legacy.title, { exact: true }).first().click({ timeout: 8000 });
  await expect(page.getByRole('button', { name: 'Breakdown', exact: true })).toBeVisible({ timeout: 10000 });
}

async function openElementManagerCast(page: import('@playwright/test').Page) {
  await openSeededProject(page);
  await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
  await page.getByRole('button', { name: 'Element Manager' }).click();
  await page.locator('aside').getByRole('button', { name: /Cast/ }).click();
  await expect(page.locator('[data-presence-grid="element-manager:cast"]')).toBeVisible({ timeout: 8000 });
}

/** Glide grid geometry for the Element Manager cast grid (no row markers;
 *  fixed actions lane 48 · Board ID 68 · Lock 44 · Name 190). */
async function castGridGeo(page: import('@playwright/test').Page) {
  const grid = page.locator('[data-presence-grid="element-manager:cast"]');
  const sr = (await grid.locator('.dvn-scroller').boundingBox())!;
  const fs = await page.evaluate(() => {
    const v = parseFloat(localStorage.getItem('lemon_schedule_glide_font_size') || '');
    return Number.isFinite(v) ? v : 11;
  });
  const scale = fs / 11;
  const { headerH, rowH } = glideMetrics(scale);
  const widths = [48, 68, 44, 190].map(w => Math.round(w * scale));
  const namesStart = widths[0] + widths[1] + widths[2];
  return {
    grid,
    sr,
    headerH,
    rowH,
    nameX: sr.x + namesStart + widths[3] / 2,
    rowY: (r: number) => sr.y + headerH + r * rowH + rowH / 2,
  };
}

async function findCastRowByName(page: import('@playwright/test').Page, name: string): Promise<number> {
  let found = -1;
  await expect.poll(async () => {
    const cells = await page.locator('[id^="glide-cell-3-"]').evaluateAll(els =>
      els.map(e => ({ id: e.id, text: (e.textContent || '').trim() }))
        .filter(x => /^glide-cell-3-\d+$/.test(x.id)),
    );
    const hit = cells.find(c => c.text === name);
    found = hit ? Number(hit.id.split('-').pop()) : -1;
    return found;
  }, { timeout: 8000 }).toBeGreaterThanOrEqual(0);
  return found;
}

/** Adds a cast row through Glide's trailing add row (no top Add button), then
 *  commits its Name cell. */
async function addCastRow(page: import('@playwright/test').Page, name: string) {
  const g = await castGridGeo(page);
  const scroller = g.grid.locator('.dvn-scroller');
  const rowsBefore = Number(await g.grid.getAttribute('data-glide-visible-rows'));
  await page.mouse.move(g.sr.x + 300, g.sr.y + Math.min(200, g.sr.height / 2));
  await page.mouse.wheel(0, 100000);
  await expect.poll(async () => {
    const s = await scroller.evaluate(el => ({ st: el.scrollTop, sh: el.scrollHeight, ch: el.clientHeight }));
    return s.st >= s.sh - s.ch - 2;
  }, { timeout: 5000 }).toBe(true);
  const scrollTop = await scroller.evaluate(el => el.scrollTop);
  const trailingY = g.sr.y + g.headerH + rowsBefore * g.rowH - scrollTop + g.rowH / 2;
  await page.mouse.click(g.nameX, trailingY);
  const editor = page.locator('#portal textarea, #portal input').first();
  await expect(editor).toBeAttached({ timeout: 5000 });
  await expect.poll(
    async () => editor.evaluate(el => { el.focus(); return document.activeElement === el; }).catch(() => false),
    { timeout: 5000 },
  ).toBe(true);
  await editor.fill(name);
  await editor.press('Enter');
  await expect.poll(async () => {
    const p = await bridgeProject(page);
    return (p.castMembers || []).some((m: any) => m.name === name);
  }, { timeout: 8000 }).toBe(true);
}

test.describe('cast single source of truth (castMembers)', () => {
  test.describe.configure({ mode: 'serial' });

  test('legacy cast conversion: .lemon import via Project Manager recovers cast names', async ({ page }) => {
    const legacy = makeLegacyCastProject({ dropCastMembers: true });
    const lemonPath = path.join(os.tmpdir(), 'lemon-legacy-cast.lemon');
    fs.writeFileSync(lemonPath, JSON.stringify(legacy));

    await page.goto('/lemon_schedule/');
    await page.getByRole('button', { name: 'Import', exact: true }).click({ timeout: 8000 });
    await page.getByRole('dialog').locator('input[type="file"]').last().setInputFiles(lemonPath);
    await waitForPersistedProject(page, '!p.breakdownElements.cast && (p.castMembers || []).length > 0');
    const project = await getProject(page);
    expect(project).toBeTruthy();
    const names = (project.castMembers || []).map((m: any) => m.name);
    expect(names).toContain(m1().name);
    expect(names).toContain(m2().name);
    expect(project.breakdownElements.cast).toBeUndefined();
  });

  test('element manager cast edits land in castMembers and never re-create the mirror', async ({ page }) => {
    await openElementManagerCast(page);

    // rename the lead cast member via the Glide Name cell editor
    const rowIndex = await findCastRowByName(page, m1().name);
    const g = await castGridGeo(page);
    const editor = await openGlideCellEditor(page, { x: g.nameX, y: g.rowY(rowIndex) }, glideCellId(3, rowIndex));
    await editor.fill(`${m1().name} II`);
    await editor.press('Enter');

    await waitForPersistedProject(page, `(p.castMembers.find(m => String(m.id) === '${m1().id}') || {}).name === '${m1().name} II'`);

    const project = await getProject(page);
    const member = (project.castMembers || []).find((m: any) => String(m.id) === String(m1().id));
    expect(member).toBeTruthy();
    expect(member.name).toBe(`${m1().name} II`);
    expect(project.breakdownElements.cast).toBeUndefined();
    // scene cast references still by id
    const castVals = project.scenes.map((s: any) => s.cast || '').join(', ');
    expect(castVals.includes(String(m1().id))).toBe(true);
  });

  test('adding several cast rows gives each the next free Board ID (no overwrite)', async ({ page }) => {
    await openElementManagerCast(page);

    const before = ((await bridgeProject(page)).castMembers || []).length;
    for (const name of ['FIRST NEW', 'SECOND NEW']) {
      await addCastRow(page, name);
      await expect.poll(async () => {
        const texts = await page.locator('[id^="glide-cell-3-"]').evaluateAll(els =>
          els.map(e => (e.textContent || '').trim()),
        );
        return texts.includes(name);
      }, { timeout: 5000 }).toBe(true);
    }

    const project = await bridgeProject(page);
    const members = project.castMembers || [];
    const added = members.filter((m: any) => m.name === 'FIRST NEW' || m.name === 'SECOND NEW');
    // Roadmap 250: cast is id-keyed — blank-id adds used to collide and the
    // second member silently OVERWROTE the first.
    expect(members.length).toBe(before + 2);
    expect(added.length).toBe(2);
    expect(new Set(added.map((m: any) => String(m.id))).size).toBe(2);
    for (const m of added) expect(String(m.id)).toMatch(/^\d+$/);
  });

  test('scene sheet cast dropdown lists members from castMembers', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Breakdown', exact: true }).click();
    await page.getByRole('button', { name: 'Sheet', exact: true }).click();

    // The Cast box renders an EntityDropdown with `wrapValue` (Scene Sheet) —
    // the editor is a <textarea>; clicking it opens a panel with member items.
    const castInput = page
      .locator('[data-scene-field="cast"]')
      .locator('textarea')
      .first();
    await castInput.click();

    await expect(page.getByText(m1().name, { exact: true }).first()).toBeVisible({ timeout: 5000 });
    await expect(page.getByText(m2().name, { exact: true }).first()).toBeVisible({ timeout: 5000 });
    await page.keyboard.press('Escape');
  });

  test('reports element breakdown shows cast members for the cast category', async ({ page }) => {
    await openSeededProject(page);
    await page.getByRole('button', { name: 'Reports' }).click();
    await page.getByRole('button', { name: 'Element Breakdown' }).click();
    await page.locator('aside').getByRole('button', { name: /Cast/ }).click();

    // members with scenes show as "id. name"
    await expect(page.getByText(`${m1().id}. ${m1().name}`, { exact: false }).first()).toBeVisible({ timeout: 5000 });
    await expect(page.getByText(`${m4().id}. ${m4().name}`, { exact: false }).first()).toBeVisible({ timeout: 5000 });
  });

  test('CSV import: cast members land in castMembers, scenes reference ids, elements in breakdownElements', async ({ page }) => {
    const csvPath = path.join(os.tmpdir(), 'lemon-import-cast.csv');
    const csv = [
      'Scene #,INT/EXT,Set,Day/Night,Cast,Props,Vehicles,Description',
      '1,INT,KITCHEN,DAY,"AMY, BOB","Gun, Mug","Boat","AMY talks to BOB"',
      '2,EXT,STREET,NIGHT,"AMY","Gun","Car","BOB watches"',
    ].join('\n');
    fs.mkdirSync(path.dirname(csvPath), { recursive: true });
    fs.writeFileSync(csvPath, csv);

    await openSeededProject(page);
    await importScenesViaMenu(page, csvPath);
    await waitForPersistedProject(page, "(p.castMembers || []).some(m => m.name === 'AMY')");

    const project = await getProject(page);
    const names = (project.castMembers || []).map((m: any) => m.name);
    expect(names).toContain('AMY');
    expect(names).toContain('BOB');

    const amy = (project.castMembers || []).find((m: any) => m.name === 'AMY');
    expect(amy).toBeTruthy();
    // scenes reference cast by id, not name (amy.id is freshly assigned, referenced only by imported scenes)
    const scene1 = project.scenes.find((s: any) => (s.cast || '').includes(String(amy.id)));
    expect(scene1).toBeTruthy();
    expect(scene1.cast.split(',').map((x: string) => x.trim())).toContain(String(amy.id));
    expect(scene1.cast.toLowerCase()).not.toContain('amy');

    // non-cast elements in breakdownElements, cast NOT mirrored
    expect(project.breakdownElements.cast).toBeUndefined();
    const vehNames = (project.breakdownElements.vehicles || []).map((e: any) => e.name);
    expect(vehNames).toContain('Boat');
    const propNames = (project.breakdownElements.props || []).map((e: any) => e.name);
    expect(propNames).toContain('Gun');
  });

  test('FDX import: characters become castMembers, scenes reference ids', async ({ page }) => {
    const fdxPath = path.join(os.tmpdir(), 'lemon-import-cast.fdx');
    const fdx = `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<FinalDraft DocumentType="Script" Template="No" Version="1">
<Content>
<Paragraph Type="Scene Heading" Number="1"><Text>INT. KITCHEN - DAY</Text><SceneProperties Length="1.0"/></Paragraph>
<Paragraph Type="Character"><Text>AMY</Text></Paragraph>
<Paragraph Type="Action"><Page Number="2"/><Text>AMY talks to BOB.</Text></Paragraph>
<Paragraph Type="Scene Heading" Number="2"><Text>EXT. STREET - NIGHT</Text><SceneProperties Length="1.0"/></Paragraph>
<Paragraph Type="Character"><Text>BOB</Text></Paragraph>
<Paragraph Type="Action"><Text>BOB watches.</Text></Paragraph>
</Content>
</FinalDraft>`;
    fs.writeFileSync(fdxPath, fdx);

    await openSeededProject(page);
    await importScenesViaMenu(page, fdxPath);
    await waitForPersistedProject(page, "(p.castMembers || []).some(m => m.name === 'AMY')");

    const project = await getProject(page);
    const names = (project.castMembers || []).map((m: any) => m.name);
    expect(names).toContain('AMY');
    expect(names).toContain('BOB');

    const amy = (project.castMembers || []).find((m: any) => m.name === 'AMY');
    expect(amy).toBeTruthy();
    const scene1 = project.scenes.find((s: any) => (s.cast || '').includes(String(amy.id)));
    expect(scene1).toBeTruthy();
    expect(scene1.cast.split(',').map((x: string) => x.trim())).toContain(String(amy.id));
    expect(scene1.cast.toLowerCase()).not.toContain('amy');
    expect(project.breakdownElements.cast).toBeUndefined();
    // script page numbers from FDX <Page> break markers (scene 2 starts on p.2).
    // Existing projects take the road-map-38 in-place diff, so scenes 1/2 are the
    // (updated) seed scenes and scene 2 picks up the incoming page marker.
    const scene2 = [...project.scenes].reverse().find((s: any) => s.sceneNumber === '2');
    expect(scene2.scriptPageNumbers).toBe('2');
  });

  test('modals & prints: DOODs dialog, rule cards and printed cast list all read castMembers', async ({ page }) => {
    await openSeededProject(page);

    // Rules tab — color rule cards render cast conditions as "id. name"
    await page.getByRole('button', { name: 'Rules' }).click();
    await expect(page.getByText(`${m1().id}. ${m1().name}`, { exact: false }).first()).toBeVisible({ timeout: 5000 });

    // Reports -> Day Out of Days -> Print dialog lists members
    await page.getByRole('button', { name: 'Reports' }).click();
    await page.getByRole('button', { name: 'Print' }).click();
    await expect(page.getByText(`${m1().id}. ${m1().name}`, { exact: false }).first()).toBeVisible({ timeout: 5000 });
    await expect(page.getByText(`${m4().id}. ${m4().name}`, { exact: false }).first()).toBeVisible({ timeout: 5000 });
    await page.keyboard.press('Escape');

    // Schedule -> Print -> Cast List renders in the print output
    await page.evaluate(() => { window.print = () => {}; });
    await page.getByRole('button', { name: 'Schedule' }).click();
    await page.getByRole('button', { name: 'Print', exact: true }).click();
    await page.getByRole('button', { name: 'Print / Save PDF' }).click();
    await expect(page.locator('.print-root')).toBeAttached({ timeout: 5000 });
    await expect(page.getByText(m1().name, { exact: false }).first()).toBeVisible({ timeout: 5000 });
    await expect(page.getByText(m4().name, { exact: false }).first()).toBeVisible({ timeout: 5000 });
  });
});
