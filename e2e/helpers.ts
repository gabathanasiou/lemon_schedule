import { Page, Locator, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Committed seed fixture — makes the suite hermetic (CI + any machine).
 *  A demo project ("IT'S A WONDERFUL LIFE"); specs are seed-agnostic. */
const FIXTURE_SEED = fileURLToPath(new URL('./fixtures/seed.lemon', import.meta.url));

/** App boot anchor: the top-tab header only renders once the Project Manager
 *  closes and a project is loaded — a web-first replacement for sleep-boot. */
export const APP_BOOT_ANCHOR = (page: Page) =>
  page.getByRole('button', { name: 'Breakdown', exact: true });

/**
 * Creates a new project from the Project Manager screen if no project is open.
 * The app boots into the Project Manager when localStorage is empty.
 *
 * `isVisible()` does NOT wait (its timeout option is ignored), so the old
 * immediate check raced a slow cold boot: under full-suite load the Project
 * Manager hadn't painted yet, the create step was silently skipped, and the
 * spec died later on a button that never appeared (KNOWN-TEST-FAILURES §I).
 * Wait for EITHER boot screen first, then decide which path applies.
 */
export async function ensureProject(page: Page) {
  const newProjectBtn = page.getByRole('button', { name: /New Project/i });
  const bootAnchor = APP_BOOT_ANCHOR(page);
  await expect.poll(
    async () => (await newProjectBtn.isVisible()) || (await bootAnchor.isVisible()),
    { timeout: 15000, message: 'app booted (Project Manager or an open project)' },
  ).toBe(true);
  if (await newProjectBtn.isVisible()) {
    await newProjectBtn.click();
    await page.getByRole('button', { name: 'Create' }).click();
  }
  await expect(bootAnchor).toBeVisible({ timeout: 10000 });
}

/**
 * Reads the seed project (.lemon = JSON export). Source priority: an explicit
 * `LEMON_SEED_PATH` override → the committed `e2e/fixtures/seed.lemon` (the
 * default, so local runs and CI share the SAME data) → a legacy copy in
 * `~/Downloads`. Cached per mtime (one read + parse per suite run, not per test).
 */
let seedCache: { raw: string; data: any; mtimeMs: number } | null = null;
export function loadSeedProject(): { raw: string; data: any } {
  const candidates = [
    process.env.LEMON_SEED_PATH,
    FIXTURE_SEED,
    path.join(os.homedir(), 'Downloads', "IT'S A WONDERFUL LIFE.lemon"),
  ];
  for (const c of candidates) {
    if (!c) continue;
    try {
      const st = fs.statSync(c);
      if (seedCache && seedCache.mtimeMs === st.mtimeMs) return seedCache;
      const raw = fs.readFileSync(c, 'utf8');
      const data = JSON.parse(raw);
      seedCache = { raw, data, mtimeMs: st.mtimeMs };
      return seedCache;
    } catch {
      /* try next */
    }
  }
  throw new Error('Seed project not found. Set LEMON_SEED_PATH to a .lemon file.');
}

/**
 * Builds an init script that seeds the project into localStorage before the
 * app boots, matching the app's storage contract:
 *  - project key: `lemon_schedule_project_v1_{id}`
 *  - index key:   `lemon_schedule_project_index`
 * The script string is cached per PROJECT JSON (tests share the identical
 * seed object from loadSeedProject — but most tests patch their own copy, so
 * the cache key must be the raw project, never the file mtime).
 */
const scriptCache = new Map<string, string>();
const SCRIPT_CACHE_MAX = 8;
export function seedProjectScript(seed: { raw: string }): string {
  const hit = scriptCache.get(seed.raw);
  if (hit) return hit;
  const project = JSON.parse(seed.raw);
  const meta = JSON.stringify({
    id: project.id,
    title: project.title,
    lastModified: Date.now(),
    createdAt: Date.now(),
  });
  const projectJson = JSON.stringify(project);
  const script = `
    (() => {
      const project = ${projectJson};
      const meta = ${meta};
      localStorage.setItem('lemon_schedule_project_v1_' + project.id, JSON.stringify(project));
      localStorage.setItem('lemon_schedule_project_index', JSON.stringify([meta]));
    })();
  `;
  if (scriptCache.size >= SCRIPT_CACHE_MAX) {
    const oldest = scriptCache.keys().next().value;
    scriptCache.delete(oldest);
  }
  scriptCache.set(seed.raw, script);
  return script;
}

/** The seeded project's title (for specs that assert the app header). */
export function seedTitle(): string {
  return loadSeedProject().data.title;
}

/** Escape a string for use inside a `RegExp` (locator text filters, etc.). */
export const escRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Chrome symmetry audit (roadmap 264): every rendered `data-chrome-bar`
 * (app header, PageToolbar mini bars, popout toolbar) must match the shared
 * spacing scale — 16px edge rails, 4/8/16px gaps. A new toolbar item that
 * drifts fails here instead of shipping; `window.__lemonSchedule.auditChrome()`
 * reports the same violations interactively.
 */
export async function expectChromeAligned(page: Page) {
  const violations = await page.evaluate(() => (window as any).__lemonSchedule?.auditChrome() ?? []);
  expect(violations).toEqual([]);
}

/** Clicks a kit menu/popover row by its exact text via a deferred native click
 *  (the row is often a non-button element the role locator can't reach). */
export async function clickMenuText(page: Page, text: string) {
  await page.getByText(text, { exact: true }).evaluate((el) => (el as HTMLElement).click());
}

/** Click a row inside a Radix dropdown submenu/flyout. The flyout may open on
 *  either side of its parent; a single mouse teleport leaves Radix's pointer-
 *  direction grace state stale and closes the flyout, so hover the parent, wait
 *  for the child, then walk the pointer across in steps like a real mouse. */
export async function clickSubmenuItem(page: Page, parent: Locator, item: Locator) {
  await parent.hover();
  await expect(item).toBeVisible();
  const parentBox = await parent.boundingBox();
  if (parentBox) await page.mouse.move(parentBox.x + parentBox.width / 2, parentBox.y + parentBox.height / 2);
  const itemBox = await item.boundingBox();
  if (itemBox) await page.mouse.move(itemBox.x + itemBox.width / 2, itemBox.y + itemBox.height / 2, { steps: 12 });
  await item.click();
}

/** A manager grid's NAME cell holding the given value. Manager name cells are
 *  auto-wrapping textareas (`data-manager-name`) so long names wrap to two
 *  lines — `input[value=…]` no longer matches them. Matches the value EXACTLY
 *  and case-sensitively (the merge specs distinguish "FISHING BOAT" from
 *  "fishing boat"). */
export function nameCell(page: Page, value: string) {
  return page.locator('textarea[data-manager-name]').filter({ hasText: new RegExp(`^${escRegExp(value)}$`) }).first();
}

/** The app under test (prod-preview `vite preview` on :3001 by default). */
export const APP_URL = `http://localhost:${process.env.PLAYWRIGHT_PORT || '3001'}`;

/** Seeds a full project object into localStorage before the app boots. */
export async function seedProject(page: Page, project: any) {
  const meta = JSON.stringify({
    id: project.id,
    title: project.title,
    lastModified: Date.now(),
    createdAt: Date.now(),
  });
  const projectJson = JSON.stringify(project);
  await page.addInitScript(({ projectJson, meta }) => {
    const p = JSON.parse(projectJson);
    localStorage.setItem('lemon_schedule_project_v1_' + p.id, JSON.stringify(p));
    localStorage.setItem('lemon_schedule_project_index', JSON.stringify([JSON.parse(meta)]));
  }, { projectJson, meta });
}

/**
 * Seeds the demo project and opens it from the Project Manager screen.
 * Pass `mutate` to patch a copy of the seed (add a report design, point an
 * active id at a new block, …) before it is written — replaces the per-spec
 * `seedWithDesign` / `seedProject` copy-paste. `opts.editorMode` seeds the
 * Reports Designer surface preference before boot (`'floating'` for specs
 * that drive the floating chrome / palette workflows; omit for the real
 * default — docked, roadmap 205).
 */
export async function openSeededProject(
  page: Page,
  mutate?: (project: any) => void,
  opts: { editorMode?: 'floating' | 'toolbar' | null } = {},
) {
  if (opts.editorMode) {
    await page.addInitScript((m) => {
      try { localStorage.setItem('lemon_schedule_report_editor_mode', m); } catch { /* ignore */ }
    }, opts.editorMode);
  }
  if (mutate) {
    const project = JSON.parse(loadSeedProject().raw);
    mutate(project);
    await seedProject(page, project);
    await page.goto(`${APP_URL}/lemon_schedule/`);
    await page.getByText(project.title, { exact: true }).first().click({ timeout: 8000 });
  } else {
    const seed = loadSeedProject();
    await page.addInitScript(seedProjectScript(seed));
    await page.goto(`${APP_URL}/lemon_schedule/`);
    await page.getByText(seed.data.title, { exact: true }).first().click({ timeout: 8000 });
  }
  await expect(APP_BOOT_ANCHOR(page)).toBeVisible({ timeout: 10000 });
}

// ---------------------------------------------------------------------------
// Seed-agnostic data accessors. The suite must not assume the seed project's
// cast/dates/elements (the seed is a real exported .lemon and can change) —
// every spec resolves what it needs from the live debug bridge instead of
// hardcoding "FISHERMAN" / "2026-08-10" / etc.
// ---------------------------------------------------------------------------

/** The seed's lead cast member: the one appearing in the most scheduled
 *  scenes. `{ id, name }` — cast is referenced by ID everywhere. */
export async function seedLeadCast(page: Page): Promise<{ id: string; name: string }> {
  return page.evaluate(() => {
    const b: any = (window as any).__lemonSchedule;
    const p = b.getProject();
    const cast: any[] = p.castMembers || [];
    const rows = b.getRows();
    const sceneIdByRow = new Map(
      (rows.rows || []).filter((r: any) => r.type === 'SCENE' && r.sceneId).map((r: any) => [r.id, r.sceneId]),
    );
    const counts = new Map<string, number>();
    for (const s of rows.sections || []) {
      if (s.isPinned) continue;
      for (const rid of s.rows || []) {
        const sc = p.scenes.find((x: any) => x.id === sceneIdByRow.get(rid));
        if (!sc) continue;
        for (const id of String(sc.cast || '').split(',').map((x: string) => x.trim()).filter(Boolean)) {
          counts.set(id, (counts.get(id) || 0) + 1);
        }
      }
    }
    let best = cast[0];
    let bestN = -1;
    for (const m of cast) {
      const n = counts.get(String(m.id)) || 0;
      if (n > bestN) { bestN = n; best = m; }
    }
    return { id: String(best?.id ?? ''), name: best?.name ?? '' };
  });
}

/** The active calendar version (production window / nonShootDates source). */
export async function activeCalendar(page: Page): Promise<any> {
  return page.evaluate(() => {
    const b: any = (window as any).__lemonSchedule;
    const p = b.getProject();
    return (p.calendarVersions || []).find((c: any) => c.id === p.activeCalendarVersionId) || (p.calendarVersions || [])[0] || null;
  });
}

/** The schedule's production day dates (excludes the pinned daybreak anchor),
 *  in calendar order — index 0 is DAY 1. */
export async function seedDayDates(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const b: any = (window as any).__lemonSchedule;
    const rows = b.getRows();
    return (rows.sections || []).filter((s: any) => !s.isPinned).map((s: any) => s.date);
  });
}

/** A named element in a breakdown category, or the first one when no name is
 *  given. Resolves to `{ id, name }`. */
export async function seedElement(page: Page, category: string, name?: string): Promise<{ id: string; name: string }> {
  return page.evaluate(({ category, name }) => {
    const b: any = (window as any).__lemonSchedule;
    const p = b.getProject();
    let list: any[] = [];
    if (category === 'cast') list = p.castMembers || [];
    else list = (p.breakdownElements || {})[category] || [];
    const found = name ? list.find((e: any) => e.name === name) : list[0];
    return { id: String(found?.id ?? ''), name: found?.name ?? '' };
  }, { category, name });
}

/** Waits until the PERSISTED project in localStorage satisfies `expr` (a
 *  plain-JS expression over `p`, e.g. `'p.scenes.length > 10'`). Replaces
 *  blind sleeps before localStorage reads — the debounced save + any
 *  persist-time normalization (e.g. stripping the legacy cast mirror) landed
 *  by the time the expression holds.
 *
 *  The expression is evaluated NODE-side (expect.poll): the page runs under
 *  the strict meta CSP (no 'unsafe-eval'), so `new Function` inside
 *  page.waitForFunction is REFUSED by the browser and the wait would never
 *  satisfy. Read + decode from the page, evaluate in the test process. */
export async function waitForPersistedProject(page: Page, expr: string, timeout = 8000) {
  await expect.poll(async () => {
    const decoded = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(k => k.startsWith('lemon_schedule_project_v1'));
      if (!key) return null;
      try {
        const raw = localStorage.getItem(key)!;
        return (window as any).__lemonSchedule.decodeProject(raw);
      } catch {
        return null;
      }
    });
    if (!decoded) return false;
    try {
      return new Function('p', `return (${expr})`)(decoded) === true;
    } catch {
      return false;
    }
  }, { timeout }).toBe(true);
}

/** Waits for overlay/modal morphs (kit `useOverlayMorph` + the Modal FLIP,
 *  ~220ms trigger-anchored scale+fade) AND the surrounding layout to settle
 *  before the next interaction. The morph keeps a CLOSING menu/panel mounted
 *  with `data-state="open"` for its duration, so fast open→close→open
 *  sequences momentarily see TWO "open" overlays (strict-mode locator
 *  violations); a mid-morph panel sits at a transformed position and an
 *  opacity-0 one is invisible to hit-testing, so a click lands on whatever is
 *  underneath. On iPad a virtualized grid can keep re-rendering UNDER a fixed
 *  menu, nudging it via the scroll-follow re-measure so the item never reads
 *  as stable. Polls every open overlay's rect + opacity and returns once they
 *  hold still for ~150ms — web-first, no fixed sleep. */
export async function waitForOverlaySettle(page: Page, timeout = 3000) {
  const started = Date.now();
  let prev = '';
  let stableCount = 0;
  let seen = false;
  while (Date.now() - started < timeout) {
    const sig = await page.evaluate(() => {
      const open = document.querySelectorAll(
        '[role="menu"][data-state="open"], [data-modal-stack][data-state="open"], .click-outside-ignore',
      );
      return Array.from(open).map((el) => {
        const r = el.getBoundingClientRect();
        const o = getComputedStyle(el).opacity;
        return `${Math.round(r.left)}|${Math.round(r.top)}|${Math.round(r.width)}|${Math.round(r.height)}|${o}`;
      }).join(';');
    });
    // Radix portals the content a commit AFTER the trigger click — an empty
    // sample means the overlay hasn't mounted yet, never a settled state.
    if (sig !== '') seen = true;
    if (seen && sig === prev && ++stableCount >= 3) return;
    if (sig !== prev) {
      stableCount = 0;
      prev = sig;
    }
    await page.waitForTimeout(50);
  }
}

// ---------------------------------------------------------------------------
// Shared navigation + data helpers. Extracted so specs don't each re-invent
// the Design→Reports-Designer / Production→Day-Manager routes, the print-view
// stub, and the raw bridge reads.
// ---------------------------------------------------------------------------

/** Opens Reports Designer (Design tab → Reports Designer sub-tab). Assumes a
 *  project is already open (use {@link openSeededReportsDesigner} to seed too). */
export async function openReportsDesigner(page: Page) {
  await page.getByRole('button', { name: 'Design', exact: true }).click();
  await page.getByRole('button', { name: 'Reports Designer', exact: true }).click();
}

/** Seeds the demo project, opens it, and lands in Reports Designer. Pass
 *  `stubPrint` for specs that render the print view (blocks the weather/geocode
 *  fetches that otherwise dangle headless). `editorMode` seeds the editor
 *  surface preference before boot (default `'floating'` so the floating-chrome
 *  specs keep their target); `null` leaves the REAL default (docked, roadmap
 *  205) in place. */
export async function openSeededReportsDesigner(
  page: Page,
  mutate?: (project: any) => void,
  opts: { stubPrint?: boolean; editorMode?: 'floating' | 'toolbar' | null } = {},
) {
  if (opts.stubPrint) await stubPrintNetwork(page);
  await openSeededProject(page, mutate, { editorMode: opts.editorMode === undefined ? 'floating' : opts.editorMode });
  await openReportsDesigner(page);
}

/** Selects a report design by name from the "Editing: …" picker. */
export async function selectReportDesign(page: Page, name: string) {
  await page.getByText(/^Editing: /).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
}

/** Stubs `window.print` and fails the sun/weather + geocode fetches (they
 *  dangle headless and block handleReportPrint's print-view handoff). */
export async function stubPrintNetwork(page: Page) {
  await page.addInitScript(() => {
    window.print = () => {};
    const realFetch = window.fetch.bind(window);
    window.fetch = (input: any, init?: any) => {
      const url = String(typeof input === 'string' ? input : input?.url || input);
      if (url.includes('open-meteo') || url.includes('nominatim')) return Promise.reject(new Error('blocked for test'));
      return realFetch(input as any, init as any);
    };
  });
}

/** From Reports Designer: Print → the print dialog's NATIVE action
 *  ("Print…", the direct-PDF sibling is "Export PDF"), then waits for the
 *  paginated `.report-page` divs. The single "Print / Save PDF" label is the
 *  no-export fallback only (Modals Studio fixture) — production always passes
 *  `onExportPdf`, so native-print specs must go through here, never re-declare
 *  the locator. Returns the page locator. */
export async function openReportPrintView(page: Page, minPages = 1) {
  await page.getByRole('button', { name: 'Print', exact: true }).click();
  await page.getByRole('button', { name: 'Print…', exact: true }).click();
  const pages = page.locator('.report-root .report-page');
  await expect(pages.first()).toBeVisible({ timeout: 15000 });
  await page.waitForFunction(
    (n) => document.querySelectorAll('.report-root .report-page').length >= n
      && document.querySelector('.report-root')?.getAttribute('data-paginated') === 'true',
    minPages,
    { timeout: 15000 },
  );
  return pages;
}

// ---- Report SOURCE picker (expandable kit SearchMenu, roadmap 373) ----------
// The editor's Source control (repeat/table `CollectionMenu`) is the kit
// expandable SearchMenu: the closed face is a trigger button
// (`aria-haspopup="listbox"`) showing the current collection label; clicking it
// morphs into a focused "Search sources…" combobox whose listbox groups records
// (Collections / Elements / Locations / Budget). Records are
// `[role="option"][data-search-item="<collection|elements:<cat>|locations:<type>>"]`;
// self-redundant collections are absent from the catalogue, a self-redundant
// element category stays listed but disabled (`opacity-30 pointer-events-none`).
// The block CONTEXT menu keeps its Radix `.ui-menu` submenus — these helpers
// address the picker only.

/** The selected block's source picker closed face (trigger showing `label`). */
export const reportSourceTrigger = (page: Page, label: string) =>
  page.getByRole('button', { name: label, exact: true }).and(page.locator('button[aria-haspopup="listbox"]'));

/** The open source picker's listbox panel. */
export const reportSourcePanel = (page: Page) => page.locator('[data-search-panel]');

/** Opens the selected block's source picker and returns the focused search field. */
export async function openReportSourceSearch(page: Page, currentLabel: string) {
  const trigger = reportSourceTrigger(page, currentLabel);
  await expect(trigger).toBeVisible({ timeout: 3000 });
  await trigger.click();
  const input = page.getByPlaceholder('Search sources…');
  await expect(input).toBeVisible({ timeout: 3000 });
  return input;
}

/** Types `query` into the open source search and clicks the option with the
 *  given SearchMenu item id (a collection, or `elements:<category>`). */
export async function pickReportSource(page: Page, currentLabel: string, query: string, itemId: string) {
  const input = await openReportSourceSearch(page, currentLabel);
  await input.fill(query);
  const option = reportSourcePanel(page).locator(`[role="option"][data-search-item="${itemId}"]`);
  await expect(option).toBeVisible({ timeout: 3000 });
  await option.click();
}

/** Navigates Production → Day Manager from an already-open project and waits
 *  for the page shell (use when the spec seeded its own custom project). */
/** Opens Breakdown → Script and waits for the screenplay body to be mounted.
 *  The surface mounts a frame after the click (roadmap 263 — the pill glide
 *  keeps its frame), so a raw `page.evaluate` right after the click can beat
 *  the canvas; web-first assertions wait on their own, DOM walks do not. */
export async function openScriptTab(page: Page) {
  await page.getByRole('button', { name: 'Script', exact: true }).click();
  await expect(page.locator('[data-script-block]').first()).toBeAttached({ timeout: 10000 });
}

export async function gotoDayManager(page: Page) {
  await page.getByRole('button', { name: 'Production' }).click();
  await page.getByRole('button', { name: 'Day Manager', exact: true }).click();
  await expect(page.locator('[data-day-manager]')).toBeVisible({ timeout: 8000 });
}

/** Seeds the project (optionally mutating it) and opens Production → Day
 *  Manager on the full stacked page. The page lands on Overview by default
 *  (roadmap 315); the pre-tabs specs below expect every section, so select All
 *  here. A tab-specific spec can switch after this helper. */
export async function openDayManager(page: Page, mutate?: (project: any) => void) {
  await openSeededProject(page, mutate);
  await gotoDayManager(page);
  await page.locator('[data-day-tab="all"]').click();
}

/** Reloads and waits for the last project to auto-open (roadmap 178). */
export async function reloadProject(page: Page) {
  await page.reload();
  await expect(APP_BOOT_ANCHOR(page)).toBeVisible({ timeout: 10000 });
}

/** Opens the full-surface call-sheet editor via the toolbar view switcher. */
export async function openCallSheetEdit(page: Page) {
  await page.getByRole('button', { name: 'Call Sheet view' }).click();
  await expect(page.locator('[data-call-sheet-edit]')).toBeVisible({ timeout: 8000 });
}

/** Production → Crew with the Glide view active (toolbar segments, roadmaps 405/434). */
export async function openCrewGlide(page: Page) {
  await page.getByRole('button', { name: 'Production', exact: true }).click();
  await page.getByRole('button', { name: 'Crew', exact: true }).click();
  const glide = page.getByRole('button', { name: 'Glide view' });
  await glide.click();
  await expect(glide).toHaveAttribute('aria-pressed', 'true', { timeout: 8000 });
}

/** Production → Locations with the Glide view active (toolbar segments, roadmaps 405/434). */
export async function openLocationsGlide(page: Page) {
  await page.getByRole('button', { name: 'Production', exact: true }).click();
  await page.getByRole('button', { name: 'Locations', exact: true }).click();
  const glide = page.getByRole('button', { name: 'Glide view' });
  await glide.click();
  await expect(glide).toHaveAttribute('aria-pressed', 'true', { timeout: 8000 });
}

/** Expands a collapsible Day Manager section and returns it. */
export async function expandDaySection(page: Page, sectionId: string, probe: string) {
  const section = page.locator(`[data-section="${sectionId}"]`);
  if (!(await section.locator(probe).count())) await section.getByRole('button').first().click();
  return section;
}

// --- Glide overlay-editor activation (docs/KNOWN-TEST-FAILURES.md §E) ------
// Glide's `cellActivationBehavior="double-click"` activates a cell only when
// the selection captured at the SECOND mousedown (`mouse.previousSelection`)
// equals the clicked cell. Playwright dispatches a dblclick's two clicks
// back-to-back: while the first click's selection commit is still pending
// (a React render under CPU load), the second click sees the stale selection
// and the editor silently never opens — or opens and is remounted when the
// late commit lands. A cell that is ALREADY selected activates regardless of
// inter-click render timing, so every editor open goes through these helpers.

/** Glide's hidden a11y-table cell id (`#glide-cell-<col>-<row>`). `col` counts
 *  the row marker: marker OFF (InlineGlideTable grids) → the app column index;
 *  marker ON (the Breakdown/Crew/Locations grids) → the app column index + 1. */
export function glideCellId(col: number, row: number): string {
  return `glide-cell-${col}-${row}`;
}

/** Waits until Glide's COMMITTED selection covers the cell. The a11y tree
 *  trails the app's `gridSelection` state by its 200ms debounce, so
 *  `aria-selected="true"` is the DOM proof that the click really landed. */
export async function waitForGlideCellSelected(page: Page, cellId: string) {
  await expect(page.locator(`#${cellId}[aria-selected="true"]`)).toBeAttached({ timeout: 5000 });
}

/** Selects a Glide cell (a no-op when it IS already the current cell — Glide
 *  keeps an existing range) and waits for the selection to commit. */
export async function selectGlideCell(page: Page, point: { x: number; y: number }, cellId: string) {
  await page.mouse.click(point.x, point.y);
  await waitForGlideCellSelected(page, cellId);
}

/** Opens the Glide overlay editor on the cell at `point` — the §E select-first
 *  recipe (see the block note above). Pass `{ select: false }` when a drag just
 *  made the cell the current selection: wait only, so an extra click can't
 *  collapse the range before the drag's commit lands. Returns the portal
 *  editor locator.
 *
 *  The double-click is PACED past Glide's 500ms window (it treats ANY two
 *  pointerups <500ms apart as one): a pre-click/drag that recent would let the
 *  dblclick's FIRST click activate too, and the second click would then land on
 *  the freshly opened editor — remounting a text overlay and closing an entity
 *  dropdown (the commit is lost). Past the window only the SECOND click
 *  activates, cleanly. */
export async function openGlideCellEditor(
  page: Page,
  point: { x: number; y: number },
  cellId: string,
  opts: { select?: boolean } = {},
) {
  const t0 = await page.evaluate(() => Date.now());
  if (opts.select === false) await waitForGlideCellSelected(page, cellId);
  else await selectGlideCell(page, point, cellId);
  await page.waitForFunction((t) => Date.now() - t >= 650, t0, { polling: 50 });
  await page.mouse.dblclick(point.x, point.y);
  const editor = page.locator(':is(#portal, [data-glide-overlay-layer]) :is(textarea, input)').first();
  await expect(editor).toBeAttached({ timeout: 5000 });
  // Hand back a FOCUSED editor: Glide's canvas/a11y focus churn can steal focus
  // right after an overlay opens (glideEditor.tsx reclaims it for text editors,
  // and trailing add rows are the reported case) — a keystroke or Enter typed
  // meanwhile lands on the grid and the edit never commits. focus() doesn't
  // move the caret or clear the editor's select-all.
  await expect.poll(
    async () => {
      try {
        return await editor.evaluate((el: HTMLElement) => { el.focus(); return document.activeElement === el; });
      } catch {
        return false;
      }
    },
    { timeout: 5000 },
  ).toBe(true);
  return editor;
}

/** Opens Day Manager, expands the Call Times grid, and waits for it to settle. */
export async function openCallTimesSection(page: Page) {
  await openDayManager(page);
  await expandDaySection(page, 'callTimes', '[data-day-times-glide]');
  const grid = page.locator('[data-day-times-glide]').first();
  await expect(grid).toBeVisible({ timeout: 8000 });
  await expect(grid.locator('.dvn-scroller').first()).toBeAttached({ timeout: 8000 });
  await grid.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-day-times-glide] .dvn-scroller') as HTMLElement | null;
    if (!el) return false;
    const w = el.clientWidth;
    const prev = (window as any).__dtgWidth;
    (window as any).__dtgWidth = w;
    return w > 0 && prev === w;
  }, undefined, { timeout: 5000 });
}

/** Month names — shared by the date-picker specs for trigger labels. */
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

export async function openCalendarSetting(page: Page, name: 'Day Types' | 'Production Dates') {
  await page.locator('[data-presence-anchor="toolbar:calendar:settings"]').click();
  await page.getByRole('menuitem', { name, exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

export async function openProdDates(page: Page) {
  await page.getByRole('banner').getByRole('button', { name: 'Calendar', exact: true }).click();
  await openCalendarSetting(page, 'Production Dates');
}

/** Types a cast value into the Scene Sheet's cast cell and commits it. */
export async function setCast(page: Page, value: string) {
  const castInput = page.locator('[data-scene-field="cast"]').first().locator('textarea').first();
  await castInput.click();
  await page.keyboard.press('Meta+A');
  await page.keyboard.insertText(value);
  await page.keyboard.press('Tab');
}

/** The live project straight from the store (sync post-dispatch) — prefer
 *  over decoding localStorage, which waits on the debounced save. */
export async function bridgeProject(page: Page): Promise<any> {
  return page.evaluate(() => (window as any).__lemonSchedule?.getProject());
}

/** Runs a plain-JS expression against the debug bridge `b` in the page. */
export async function bridgeEval<T = any>(page: Page, expr: string): Promise<T> {
  return page.evaluate((body) => {
    const b: any = (window as any).__lemonSchedule;
    return new Function('b', `return (${body})`)(b);
  }, expr) as Promise<T>;
}

/** Day 1's cast ids in first-appearance order (the sheet's row order). */
export async function day1CastIds(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const b: any = (window as any).__lemonSchedule;
    const rows = b.getRows();
    const p = b.getProject();
    const sceneIdByRow = new Map(
      (rows.rows || []).filter((r: any) => r.type === 'SCENE' && r.sceneId).map((r: any) => [r.id, r.sceneId]),
    );
    const sec = (rows.sections || []).filter((s: any) => !s.isPinned)[0];
    const out: string[] = [];
    for (const rid of sec?.rows || []) {
      const sc = p.scenes.find((x: any) => x.id === sceneIdByRow.get(rid));
      if (!sc) continue;
      for (const id of String(sc.cast || '').split(',').map((x: string) => x.trim()).filter(Boolean)) {
        if (!out.includes(id)) out.push(id);
      }
    }
    return out;
  });
}

/** The pinned daybreak's stored `elementCalls.cast[id]` override, or null. */
export async function callsFor(page: Page, castId: string) {
  return page.evaluate((id) => {
    const b: any = (window as any).__lemonSchedule;
    const p = b.getProject();
    const v = p.versions.find((x: any) => x.id === p.activeVersionId);
    const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
    return gov?.daybreakMeta?.elementCalls?.cast?.[id] || null;
  }, castId);
}

/** First stage column label from the project's call-time settings. */
export async function firstStageLabel(page: Page): Promise<string> {
  return page.evaluate(() => {
    const b: any = (window as any).__lemonSchedule;
    const p = b.getProject();
    const s = p.productionInfo?.callTimes;
    const stages = (s?.stages?.length ? s.stages : [
      { key: 'pickup', label: 'Pickup' }, { key: 'arrive', label: 'Arrive' },
      { key: 'hmua', label: 'HMU' }, { key: 'costume', label: 'Costume' }, { key: 'onSet', label: 'On Set' },
    ]);
    return stages[0]?.label || '';
  });
}

const STAGE_BASE_WIDTHS = [48, 220, 48, 88, 88, 88, 88, 88];
/** Cast grids carry an Artiste column after the Character name (roadmap 157). */
const CAST_STAGE_BASE_WIDTHS = [48, 220, 180, 48, 88, 88, 88, 88, 88];

/** Center of a stage cell in a day-times Glide grid. Mirrors the component's
 *  fit-to-card column math (desktop defaults: 11px font → 30px header, 28px
 *  rows). `scope` narrows to one grid (defaults to the first on the page). */
export async function stageCellPoint(
  page: Page,
  row: number,
  stageIndex: number,
  scope?: import('@playwright/test').Locator,
) {
  const wrapper = (scope || page).locator('[data-day-times-glide]').first();
  const category = await wrapper.getAttribute('data-category');
  const isCast = category === 'cast';
  const baseWidths = isCast ? CAST_STAGE_BASE_WIDTHS : STAGE_BASE_WIDTHS;
  const stageStart = isCast ? 4 : 3;
  const base = wrapper.locator('.dvn-scroller').first();
  const box = (await base.boundingBox())!;
  const target = Math.max(120, Math.floor(box.width) - 1);
  const total = baseWidths.reduce((s, w) => s + w, 0);
  const widths = baseWidths.map(w => Math.max(40, Math.floor((w / total) * target)));
  const sum = widths.reduce((s, w) => s + w, 0);
  widths[1] += target - sum;
  const before = widths.slice(0, stageStart).reduce((s, w) => s + w, 0);
  const rowH = 28;
  const headerH = 30;
  return {
    x: box.x + before + stageIndex * widths[stageStart] + widths[stageStart] / 2,
    y: box.y + headerH + row * rowH + rowH / 2,
    stageW: widths[stageStart],
    rowH,
  };
}

// ---------------------------------------------------------------------------
// Import flow helpers (File → Import → screenplay file → picker).
// ---------------------------------------------------------------------------

/** Writes `contents` to a temp file and returns its path. */
export function writeTempFile(name: string, contents: string): string {
  const p = path.join(os.tmpdir(), name);
  fs.writeFileSync(p, contents);
  return p;
}

/** Opens the APPEND screenplay import picker (File → Import → .fdx/.fountain/.csv)
 *  and attaches `filePath`. The review dialog is left for the caller to drive. */
export async function importFileViaMenu(page: Page, filePath: string) {
  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('menuitem', { name: 'Import', exact: true }).click();
  await page.getByRole('menuitem', { name: /\.fdx, \.fountain, \.csv/ }).click();
  await page.locator('input[type="file"]').first().setInputFiles(filePath);
}

/** File ▸ Import ▸ screenplay → picker, then confirm the "Import/Update N
 *  Scenes" review dialog. */
export async function importScenesViaMenu(page: Page, filePath: string) {
  await importFileViaMenu(page, filePath);
  const submit = page.getByRole('button', { name: /(?:Import|Update) \d+ Scenes/ });
  await expect(submit).toBeVisible({ timeout: 8000 });
  await submit.click();
}

/** Opens the "Update script…" review modal with `filePath` and waits for it. */
export async function openUpdateScriptModal(page: Page, filePath: string) {
  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('menuitem', { name: 'Import', exact: true }).click();
  await page.getByRole('menuitem', { name: /Update script/ }).click();
  await page.locator('input[type="file"]').nth(1).setInputFiles(filePath);
  await expect(page.getByRole('dialog').getByText(/Update Script/)).toBeVisible({ timeout: 8000 });
}

/** Accessible name of a kit DatePicker day button (v0.2.22+): the full
 *  localized date, plus the localized "today" suffix on today's cell. Computed
 *  in the browser so it matches the component's Intl labels/locale. */
export async function dateButtonName(page: Page, year: number, month: number, day: number): Promise<string> {
  return page.evaluate(({ y, m, d }) => {
    const date = new Date(y, m - 1, d);
    const full = date.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    const now = new Date();
    const isToday = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
    if (!isToday) return full;
    try {
      return `${full}, ${new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(0, 'day')}`;
    } catch {
      return `${full}, today`;
    }
  }, { y: year, m: month, d: day });
}
