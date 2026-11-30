import { test, expect } from '@playwright/test';
import { openSeededReportsDesigner, openReportPrintView } from './helpers';

// Universal page-break semantics (roadmap 30 + 32). A `pageBreak` block adds a
// page break AT ITS POSITION in the render — top level, or nested in
// repeat/relative children. There is NO "one page per item" expansion anymore:
// a repeat whose children end with a pageBreak produces one item per page
// naturally; without breaks, items fill pages contiguously. Items that render
// nothing produce no pages (no blank pages); consecutive TOP-LEVEL breaks
// still produce an explicit blank page; an unsplittable container (columns)
// with a break inside starts on a new page as a unit.
//
// Every test runs on Desktop Chrome + iPad WebKit (playwright.ipad.config.ts).

const B = (n: string) => `pb-${n}`;

// LOAD re-adds the built-in location types (DEFAULT_LOCATION_TYPES, reducer.ts)
// in default order, so a test that replaces `project.locationTypes` must list
// them all to keep the resolved type list deterministic.
const BUILTIN_LOCATION_TYPES = [
  { key: 'set', label: 'Set' },
  { key: 'unitBase', label: 'Unit Base' },
  { key: 'hospital', label: 'Hospital' },
  { key: 'policeStation', label: 'Police Station' },
];

const text = (id: string, t: string, extra: any = {}): any => ({ id, type: 'text', text: t, ...extra });
const field = (id: string, f: string, extra: any = {}): any => ({ id, type: 'field', field: f, ...extra });
const pageBreak = (id: string): any => ({ id, type: 'pageBreak' });
const spacer = (id: string, height: number): any => ({ id, type: 'spacer', height });
const repeat = (id: string, collection: string, children: any[], extra: any = {}): any => ({ id, type: 'repeat', collection, gap: 8, children, ...extra });
const table = (id: string, collection: string, extra: any = {}): any => ({
  id, type: 'table', collection, showHeader: true,
  columns: [{ id: `${id}-c`, field: 'elementName', width: 100 }],
  ...extra,
});

function design(name: string = 'Page Breaks Test', blocks: any[]): any {
  return { id: 'pb-test-design', name, createdAt: Date.now(), page: 'portrait', blocks };
}

/** Installs this spec's design on the seed (drop the seed design + activate
 *  the test one). Passed to {@link openSeededReportsDesigner}. */
function withDesign(design: any, patch?: (project: any) => void) {
  return (project: any) => {
    project.reportDesigns = [design, ...(project.reportDesigns || [])];
    project.activeReportId = design.id;
    patch?.(project);
  };
}

/** Two controlled categories (props + wardrobe) and no cast. The design below
 *  never prints element names per item, so a summary table is the ONLY place
 *  they can appear — a dropped summary is visible in the page text. */
function summarySeed(p: any) {
  p.customCategories = [];
  p.hiddenCategories = [];
  p.castMembers = [];
  const el = (id: string, name: string, boardId: string) => ({ id, name, boardId });
  // Clear every scene category field so scene-derived elements can't widen the
  // lists (the stores are the controlled source of truth here).
  for (const k of Object.keys(p.breakdownElements || {})) {
    p.breakdownElements[k] = [];
    for (const s of p.scenes || []) s[k] = '';
  }
  p.breakdownElements.props = [el('pb-sum-a', 'PB PROP ALPHA', '701'), el('pb-sum-b', 'PB PROP BETA', '702')];
  p.breakdownElements.wardrobe = [el('pb-sum-c', 'PB WARD COAT', '703'), el('pb-sum-d', 'PB WARD HAT', '704')];
  for (const s of p.scenes || []) s.cast = '';
}

/** Categories → elements cascade: every element item is taller than one page,
 *  so each category's LAST item always splits across a page — the roadmap 377
 *  regression trigger. `wrapped` puts the summary table inside a `columns`
 *  block (a transparent layout wrapper). */
function summaryDesign(name: string, wrapped = false): any {
  const summary = table('pb-sum', 'elementsOfCategory');
  return design(name, [
    repeat('pb-cats', 'categories', [
      text('pb-cat', 'CATEGORY {{categoryLabel}}'),
      repeat('pb-els', 'elementsOfCategory', [
        spacer('pb-s1', 500),
        text('pb-it', 'ITEM'),
        spacer('pb-s2', 500),
        wrapped
          ? { id: 'pb-sumcol', type: 'columns', cols: [{ id: 'pb-sumcol-c', width: 1, blocks: [summary] }] }
          : summary,
      ]),
    ]),
  ]);
}

/** Production day count straight from the store's debug bridge (the
 *  authoritative `useDaybreakSections` computation — never re-derived). */
async function productionDayCount(page: any): Promise<number> {
  return page.evaluate(() => {
    const rows = (window as any).__lemonSchedule?.getRows?.();
    return (rows?.sections || []).filter((s: any) => !s.isPinned).length;
  });
}

async function pageTexts(pages: any): Promise<string[]> {
  return pages.evaluateAll((els) => (els as HTMLElement[]).map(el => el.innerText || ''));
}

test('repeat with a trailing pageBreak per item: one page per item, no trailing blank', async ({ page }) => {
  await openSeededReportsDesigner(page, withDesign(design('PB Call Sheet', [
    repeat('pb-r', 'days', [text('pb-d', 'DAY {{dayNumber}} — {{dayDate}}'), pageBreak('pb-brk')]),
  ])), { stubPrint: true });
  const n = await productionDayCount(page);
  const pages = await openReportPrintView(page);
  const texts = await pageTexts(pages);
  expect(n).toBeGreaterThan(1);
  expect(texts.length).toBe(n); // one page per production day
  texts.forEach((t, i) => expect(t).toContain(`DAY ${i + 1}`));
});

test('repeat WITHOUT pageBreaks: items fill pages contiguously — never one page per item', async ({ page }) => {
  await openSeededReportsDesigner(page, withDesign(design('PB No Breaks', [
    repeat('pb-r', 'days', [text('pb-a', 'D{{dayNumber}}'), text('pb-b', 'X{{dayNumber}}')]),
  ])), { stubPrint: true });
  const pages = await openReportPrintView(page);
  const texts = await pageTexts(pages);
  // 64 small rows ≈ 2–3 pages — but never 32 (the old "auto page break" bug).
  expect(texts.length).toBeLessThan(6);
});

test('mid-item pageBreak splits the item: content after the break starts a new page', async ({ page }) => {
  await openSeededReportsDesigner(page, withDesign(design('PB Mid Split', [
    repeat('pb-r', 'days', [
      spacer('pb-sp', 740),
      text('pb-a', '[[A{{dayNumber}}]]'),
      pageBreak('pb-brk'),
      text('pb-b', '[[B{{dayNumber}}]]'),
    ]),
  ])), { stubPrint: true });
  const n = await productionDayCount(page);
  const pages = await openReportPrintView(page);
  const texts = await pageTexts(pages);
  expect(texts.length).toBeGreaterThanOrEqual(2);
  for (let i = 1; i <= n; i++) {
    const idxA = texts.findIndex(t => t.includes(`[[A${i}]]`));
    const idxB = texts.findIndex(t => t.includes(`[[B${i}]]`));
    expect(idxA).toBeGreaterThanOrEqual(0);
    expect(idxB).toBeGreaterThan(idxA); // same item, but the break forces B to a later page
  }
});

test('items that render nothing produce no page (no blank pages)', async ({ page }) => {
  // "Filled" sits on a built-in type; every other type gets an EMPTY label and
  // its only child hides on empty. skipEmptyCategories is OFF so the empty
  // types iterate — but each renders nothing, so its pageBreak is a no-op
  // before the content and leaves no trailing blank page after it.
  await openSeededReportsDesigner(page, withDesign(design('PB Empty Item', [
    repeat('pb-r', 'locationTypes', [
      field('pb-f', 'locationTypeLabel', { emptyBehavior: 'hideBlock' }),
      pageBreak('pb-brk'),
    ], { skipEmptyCategories: false }),
  ]), p => {
    p.locationTypes = BUILTIN_LOCATION_TYPES.map(t => ({ ...t, label: t.key === 'unitBase' ? 'Filled' : '' }));
    p.locations = [{ id: 'pb-l1', name: 'Studio A', type: 'unitBase', address: '', place: '', lat: 0, lng: 0 }];
  }), { stubPrint: true });
  const pages = await openReportPrintView(page);
  const texts = await pageTexts(pages);
  // One page per NON-empty label; empty-label items produce no page (and no
  // trailing blank page after "Filled").
  const labels: string[] = await page.evaluate(() =>
    (window as any).__lemonSchedule.getProject().locationTypes.map((t: any) => String(t.label ?? '')));
  expect(texts.length).toBe(labels.filter(l => l.trim() !== '').length);
  expect(texts.some(t => t.includes('Filled'))).toBe(true);
  texts.forEach(t => expect(t.trim()).not.toBe(''));
});

test('skip-empty: location types without locations are skipped by default; checkbox exists', async ({ page }) => {
  await openSeededReportsDesigner(page, withDesign(design('PB Skip Empty', [
    repeat('pb-r', 'locationTypes', [field('pb-f', 'locationTypeLabel'), pageBreak('pb-brk')]),
  ]), p => {
    p.locationTypes = [{ key: 'filled', label: 'Filled' }, { key: 'other', label: 'Other' }];
    p.locations = [{ id: 'pb-l1', name: 'Studio A', type: 'filled', address: '', place: '', lat: 0, lng: 0 }];
  }), { stubPrint: true });

  // The block chrome's Filters section exposes the shared skip-empty checkbox
  // for location types (mirroring the categories one). Click the repeat card's
  // own corner — a center click lands on the field child inside it.
  const repeatCard = page.locator('.block-card.block-type-repeat').first();
  await repeatCard.click({ position: { x: 3, y: 3 } });
  await expect(page.getByText('Skip types with no locations', { exact: true })).toBeVisible({ timeout: 5000 });

  // Default ON: the empty type never iterates — 1 page, only 'Filled'.
  await page.getByRole('button', { name: 'Print', exact: true }).click();
  await page.getByRole('button', { name: /Print \/ Save PDF/ }).click();
  const pages = page.locator('.report-root .report-page');
  await expect(pages.first()).toBeVisible({ timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('.report-root')?.getAttribute('data-paginated') === 'true', null, { timeout: 15000 });
  const texts = await pageTexts(pages);
  expect(texts.length).toBe(1);
  expect(texts[0]).toContain('Filled');
  expect(texts[0]).not.toContain('Other');
});

test('skip-empty opt-out (skipEmptyCategories: false): empty types iterate again', async ({ page }) => {
  // The built-in types (no locations) plus one type WITH a location and one
  // without. skipEmptyCategories is OFF, so EVERY type iterates and prints a
  // page — including the 0-location ones the default would have skipped.
  await openSeededReportsDesigner(page, withDesign(design('PB Skip Empty Off', [
    repeat('pb-r', 'locationTypes', [field('pb-f', 'locationTypeLabel'), pageBreak('pb-brk')], { skipEmptyCategories: false }),
  ]), p => {
    p.locationTypes = [
      ...BUILTIN_LOCATION_TYPES,
      { key: 'filled', label: 'Filled' },
      { key: 'other', label: 'Other' },
    ];
    p.locations = [{ id: 'pb-l1', name: 'Studio A', type: 'filled', address: '', place: '', lat: 0, lng: 0 }];
  }), { stubPrint: true });
  const pages = await openReportPrintView(page);
  const texts = await pageTexts(pages);
  const labels: string[] = await page.evaluate(() =>
    (window as any).__lemonSchedule.getProject().locationTypes.map((t: any) => String(t.label ?? '')));
  expect(texts.length).toBe(labels.length); // one page per type again
  expect(texts.join('\n')).toContain('Filled');
  expect(texts.join('\n')).toContain('Other'); // the type with no locations printed too
});

test('consecutive TOP-LEVEL pageBreaks still produce an explicit blank page', async ({ page }) => {
  await openSeededReportsDesigner(page, withDesign(design('PB Blank Top', [
    text('pb-t1', 'TOP1'),
    pageBreak('pb-b1'),
    pageBreak('pb-b2'),
    text('pb-t2', 'TOP2'),
  ])), { stubPrint: true });
  const pages = await openReportPrintView(page);
  const texts = await pageTexts(pages);
  expect(texts.length).toBe(3);
  expect(texts[0]).toContain('TOP1');
  expect(texts[1].trim()).toBe(''); // the explicit blank page
  expect(texts[2]).toContain('TOP2');
});

test('pageBreak inside a columns block: the whole columns block starts a new page', async ({ page }) => {
  await openSeededReportsDesigner(page, withDesign(design('PB Columns', [
    text('pb-pre', 'PRE'),
    {
      id: 'pb-col',
      type: 'columns',
      cols: [
        { id: 'pb-c1', width: 1, blocks: [text('pb-ca', 'COL-A'), pageBreak('pb-brk'), text('pb-cb', 'COL-B')] },
        { id: 'pb-c2', width: 1, blocks: [text('pb-cc', 'COL-C')] },
      ],
    },
  ])), { stubPrint: true });
  const pages = await openReportPrintView(page);
  const texts = await pageTexts(pages);
  expect(texts.length).toBe(2); // PRE page, then the whole columns block
  expect(texts[0]).toContain('PRE');
  expect(texts[0]).not.toContain('COL');
  const colPage = texts[1];
  expect(colPage).toContain('COL-A');
  expect(colPage).toContain('COL-B');
  expect(colPage).toContain('COL-C');
});

// Regression: a nested repeat containing a table used to be misclassified as a
// table by the fragment walker (descendant query), so it never split — the
// pages overflowed massively and content was clipped. The child's kind now
// comes from the block type (`data-rm-kind`).
test('nested repeats containing tables split across pages (no overflow)', async ({ page }) => {
  await openSeededReportsDesigner(page, withDesign(design('PB Nested Table', [
    repeat('pb-cast', 'cast', [
      text('pb-name', '{{castIdName}}'),
      repeat('pb-days', 'daysOfCast', [
        text('pb-day', 'Day {{dayNumber}}'),
        repeat('pb-scenes', 'scenesOfDay', [
          text('pb-sc', '#{{sceneNumber}}'),
          {
            id: 'pb-tbl', type: 'table', collection: 'elementsOfScene', showHeader: true,
            columns: [
              { id: 'pb-c1', field: 'elementName', width: 60 },
              { id: 'pb-c2', field: 'elementCategory', width: 40 },
            ],
          },
        ]),
      ]),
    ]),
  ])), { stubPrint: true });
  const pages = await openReportPrintView(page);
  const texts = await pageTexts(pages);
  // Thousands of rows must spread over many pages, not a handful of overflowing ones.
  expect(texts.length).toBeGreaterThan(10);
  const overflow = await pages.evaluateAll(els => (els as HTMLElement[]).map(el => el.scrollHeight - el.clientHeight));
  expect(Math.max(...overflow)).toBeLessThanOrEqual(20); // sub-pixel drift only
  expect(texts.join('\n')).toContain('Day 1');
});

// Roadmap 120: the fragment model recurses to ANY depth. A tall item at the
// (cast, day) level used to overflow its page (the nested items stayed whole);
// now a day dissolves into its scenes, and a scene into its spacer/table, so
// every page fits. The spacer makes each scene tall enough that a multi-scene
// day can never fit a page as one unit.
test('deeply nested repeats dissolve to row/child granularity (no overflow)', async ({ page, browserName }) => {
  await openSeededReportsDesigner(page, withDesign(design('PB Deep Nest', [
    repeat('pb-cast', 'cast', [
      text('pb-name', '{{castIdName}}'),
      repeat('pb-days', 'daysOfCast', [
        text('pb-day', 'DAY-{{dayNumber}}'),
        spacer('pb-daygap', 700),
        repeat('pb-scenes', 'scenesOfDay', [
          text('pb-sc', 'SC-{{sceneNumber}}'),
          spacer('pb-sp', 260),
          {
            id: 'pb-tbl', type: 'table', collection: 'elementsOfScene', showHeader: true,
            columns: [
              { id: 'pb-c1', field: 'elementName', width: 60 },
              { id: 'pb-c2', field: 'elementCategory', width: 40 },
            ],
          },
        ]),
      ]),
    ]),
  ])), { stubPrint: true });
  const pages = await openReportPrintView(page);
  const texts = await pageTexts(pages);
  expect(texts.length).toBeGreaterThan(5);
  const overflow = await pages.evaluateAll(els => (els as HTMLElement[]).map(el => el.scrollHeight - el.clientHeight));
  expect(Math.max(...overflow)).toBeLessThanOrEqual(20); // sub-pixel drift only
  expect(texts.join('\n')).toContain('DAY-1');

  // Chromium: measured pagination == what actually reaches paper.
  if (browserName === 'chromium') {
    await page.emulateMedia({ media: 'print' });
    const pdf = await page.pdf({ format: 'A4', printBackground: true });
    const pdfPages = (pdf.toString('binary').match(/\/Type\s*\/Page[^s]/g) || []).length;
    expect(pdfPages).toBe(texts.length);
  }
});

// Regression: the filter values box committed per keystroke (one undo entry
// per typed character). It is a draft now — commits once on blur/Enter.
test('filter values commit on blur (one undo entry), not per keystroke', async ({ page }) => {
  await openSeededReportsDesigner(page, withDesign(design('PB Filter Draft', [
    repeat('pb-r', 'crew', [text('pb-t', '{{crewName}}')], { itemFilter: { field: 'role', values: [] } }),
  ])), { stubPrint: true });
  await page.locator('.block-card.block-type-repeat').first().click({ position: { x: 3, y: 3 } });
  const input = page.getByPlaceholder('Values…').first();
  await expect(input).toBeVisible({ timeout: 5000 });
  const before = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
  await input.click();
  await page.keyboard.type('Producer', { delay: 40 });
  const mid = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
  await page.keyboard.press('Tab');
  await expect
    .poll(() => page.evaluate(() => (window as any).__lemonSchedule.pastCount()), { timeout: 2000 })
    .toBe(before + 1);
  const after = await page.evaluate(() => (window as any).__lemonSchedule.pastCount());
  expect(mid - before).toBe(0);   // typing alone adds no undo entries
  expect(after - before).toBe(1); // blur commits once
});

// Roadmap 298 — the crew table (item 225's ONE flat table) repeats its column
// header at the top of every continuation page (default on). The budget math
// is the silent-break risk: an unbudgeted repeated header would overflow the
// page and clip print output.
test('crew table repeats its column header on a continuation page (roadmap 298)', async ({ page }) => {
  await openSeededReportsDesigner(page, withDesign(design('PB Crew Header', [
    repeat('pb-r', 'days', [
      spacer('pb-sp', 620),
      { id: 'pb-crew', type: 'crewTable', collection: 'crewOfDay' } as any,
    ]),
  ]), (p: any) => {
    // A roster long enough to overflow one page after the spacer. The seed's
    // crew is tiny; the header-labels assertion stays seed-agnostic (labels
    // come from the field registry, not project data).
    p.crew = { cameraOperator: Array.from({ length: 45 }, (_, i) => ({ id: `pb-cam-${i}`, name: `PERSON ${i + 1}` })) };
  }), { stubPrint: true });
  const pages = await openReportPrintView(page);
  const texts = await pageTexts(pages);
  expect(texts.length).toBeGreaterThanOrEqual(2);
  // Page 2 starts INSIDE the first crew table: the header must be re-rendered
  // ABOVE the continuing rows.
  const p2 = texts[1];
  expect(p2).toContain('PERSON');
  expect(p2).toContain('Phone');
  expect(p2.indexOf('Phone')).toBeLessThan(p2.indexOf('PERSON'));
});

// Roadmap 377 — a summary table (`onceTable`) folds its height into the last
// repeat item's final unit. When that item SPLITS across a page, the old
// "last item whole" test dropped the table on every chunk and left its gap.
test('summary table survives a SPLIT last repeat item (roadmap 377)', async ({ page }) => {
  await openSeededReportsDesigner(page, withDesign(summaryDesign('PB Summary Split'), summarySeed), { stubPrint: true });
  const pages = await openReportPrintView(page);
  const text = (await pageTexts(pages)).join('\n');
  // One summary per category: the category's element names print ONLY there.
  expect(text).toContain('PB PROP ALPHA');
  expect(text).toContain('PB WARD COAT');
  expect(await page.locator('.report-root .rm-once').count()).toBe(2);
});

// Roadmap 377 — a summary table inside a transparent `columns` wrapper is
// still a summary: the whole wrapper moves to the once-per-category area
// (before: it rendered one table per element, never as `.rm-once`).
test('summary table wrapped in a columns block renders once per category (roadmap 377)', async ({ page }) => {
  await openSeededReportsDesigner(page, withDesign(summaryDesign('PB Summary Columns', true), summarySeed), { stubPrint: true });
  const pages = await openReportPrintView(page);
  const text = (await pageTexts(pages)).join('\n');
  expect(text).toContain('PB PROP ALPHA');
  expect(text).toContain('PB WARD COAT');
  expect(await page.locator('.report-root .rm-once').count()).toBe(2);
});