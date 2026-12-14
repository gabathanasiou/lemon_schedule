import { test, expect, type Locator, type Page } from '@playwright/test';
import fs from 'node:fs';
import { openSeededReportsDesigner, openReportPrintView } from './helpers';
import { designPageSetup, pageGeometry } from '../src/lib/reportPage';

// Measured pagination spec. Runs on every project in the config (Desktop
// Chrome + iPad WebKit via playwright.ipad.config.ts) so both engines must
// satisfy the SAME invariants:
//  - the page content box is the setup's physical paper minus its margins,
//  - header/footer repeat on every page (unless skip-first) and are not clipped,
//  - the table's column header repeats on continuation pages and never strands,
//  - every scene row and full-schedule ribbon unit survives pagination,
//  - Chromium counts REAL PDF pages == page-div count and checks sheet size.
//
// The design is injected into the seeded project before boot: a header and a
// footer block, a scenes table with enough rows to split across pages, and a
// top-level ribbon (full schedule) so strips continue between pages.

const B = (n: string) => `pg-${n}`;
const GEO = pageGeometry(designPageSetup({ page: 'portrait' }));

function paginationTestDesign(opts: { id?: string; name?: string; headerSkipFirst?: boolean; footerSkipFirst?: boolean; spacerHeight?: number } = {}) {
  return {
    id: opts.id ?? 'pg-test-design',
    name: opts.name ?? 'Pagination Test',
    createdAt: Date.now(),
    page: 'portrait' as const,
    ...(opts.headerSkipFirst ? { headerSkipFirst: true } : {}),
    ...(opts.footerSkipFirst ? { footerSkipFirst: true } : {}),
    header: [
      { id: B('h1'), type: 'text', text: 'TEST HEADER — {{pageNumber}}/{{pageCount}}', fontSize: 12, bold: true } as any,
    ],
    footer: [
      { id: B('f1'), type: 'text', text: 'TEST FOOTER — {{pageNumber}}' } as any,
    ],
    blocks: [
      ...(opts.spacerHeight !== undefined ? [{ id: B('gap'), type: 'spacer', height: opts.spacerHeight }] : []),
      {
        id: B('t1'),
        type: 'table',
        collection: 'scenes',
        showHeader: true,
        columns: [
          { id: B('c1'), field: 'sceneNumber', width: 10 },
          { id: B('c2'), field: 'set', width: 30 },
          { id: B('c3'), field: 'description', width: 45 },
          { id: B('c4'), field: 'pageCount', width: 15 },
        ],
      } as any,
      {
        id: B('r1'),
        type: 'ribbon',
        ribbonDayBreaks: true,
        ribbonCallTimes: true,
        ribbonNotes: false,
      } as any,
    ],
  };
}

/** Installs the pagination test design on the seed. */
function withDesign(design: any = paginationTestDesign()) {
  return (project: any) => { project.reportDesigns = [design, ...(project.reportDesigns || [])]; project.activeReportId = design.id; };
}

/** Physical boxes, header/footer rects and direct content children per page. */
async function measure(pages: Locator) {
  return pages.evaluateAll((els) => (els as HTMLElement[]).map((el) => {
    const r = (n: Element | null) => {
      if (!n) return null;
      const b = n.getBoundingClientRect() as DOMRect, h = n as HTMLElement;
      return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height, over: h.scrollHeight - h.clientHeight };
    };
    return {
      page: r(el)!, body: r(el.querySelector('.report-page-body'))!,
      header: r(el.querySelector('.report-page-header')), footer: r(el.querySelector('.report-page-footer')),
      children: Array.from(el.querySelectorAll('.report-page-content > *')).map((c) => r(c)!),
    };
  }));
}
type PageBoxes = Awaited<ReturnType<typeof measure>>;

function expectFits(boxes: PageBoxes, opts: { preview?: boolean; skipFirst?: boolean }) {
  const eps = 1.5, near = (a: number, b: number) => Math.abs(a - b) <= 2;
  const inside = (a: any, b: any) => a.l >= b.l - eps && a.r <= b.r + eps && a.t >= b.t - eps && a.b <= b.b + eps;
  boxes.forEach((p, i) => {
    const label = `page ${i + 1}`;
    expect(near(p.page.w, opts.preview ? GEO.pageWidth : GEO.contentWidth), `${label} width`).toBe(true);
    expect(near(p.page.h, opts.preview ? GEO.pageHeight : GEO.contentHeight), `${label} height`).toBe(true);
    expect(near(p.body.w, GEO.contentWidth), `${label} content width`).toBe(true);
    expect(near(p.body.h, GEO.contentHeight), `${label} content height`).toBe(true);
    expect(inside(p.body, p.page), `${label} content box inside paper`).toBe(true);
    const zones = !(opts.skipFirst && i === 0);
    expect(!!p.header, `${label} header presence`).toBe(zones);
    expect(!!p.footer, `${label} footer presence`).toBe(zones);
    if (zones) {
      expect(inside(p.header!, p.body), `${label} header inside content box`).toBe(true);
      expect(inside(p.footer!, p.body), `${label} footer inside content box`).toBe(true);
      expect(p.header!.over, `${label} header not clipped`).toBeLessThanOrEqual(1);
      expect(p.footer!.over, `${label} footer not clipped`).toBeLessThanOrEqual(1);
      expect(p.header!.b, `${label} header above footer`).toBeLessThanOrEqual(p.footer!.t + eps);
    }
    const bottom = p.footer ? p.footer.t : p.body.b;
    for (const c of p.children) {
      expect(c.b, `${label} content above footer/page edge`).toBeLessThanOrEqual(bottom + eps);
      expect(c.l, `${label} content left edge`).toBeGreaterThanOrEqual(p.body.l - eps);
      expect(c.r, `${label} content right edge`).toBeLessThanOrEqual(p.body.r + eps);
      if (p.header) expect(c.t, `${label} content below header`).toBeGreaterThanOrEqual(p.header.b - eps);
    }
    expect(p.body.over, `${label} content box not overflowing`).toBeLessThanOrEqual(1);
  });
}

/** Rows, repeated headers, orphan headings and full-schedule ribbon units. */
async function guardContent(page: Page, pages: Locator, opts: { ribbon: boolean }) {
  const expected = await page.evaluate(() => {
    const b: any = (window as any).__lemonSchedule;
    const data = b.getRows();
    const scenes = new Map<string, any>((b.getProject().scenes || []).map((s: any) => [String(s.id), s]));
    const rows = new Map<string, any>((data.rows || []).map((r: any) => [String(r.id), r]));
    const sceneNumbers: string[] = [];
    let ribbonScenes = 0;
    let days = 0;
    for (const sec of data.sections || []) {
      if (!sec.isPinned) days++;
      for (const rid of sec.rows || []) {
        const r = rows.get(String(rid));
        if (r?.type !== 'SCENE' || !scenes.has(String(r.sceneId))) continue;
        sceneNumbers.push(String(scenes.get(String(r.sceneId)).sceneNumber ?? '').trim());
        if (!sec.isPinned) ribbonScenes++;
      }
    }
    return { sceneNumbers, ribbonUnits: days * 2 + ribbonScenes };
  });
  const rendered = await pages.evaluateAll((els) => (els as HTMLElement[]).map((el) => ({
    tables: Array.from(el.querySelectorAll('.report-table-cols'))
      .filter((t) => t.querySelector(':scope > .rm-header') || t.querySelector(':scope > .rm-row'))
      .map((t) => ({
        hasHeader: !!t.querySelector(':scope > .rm-header'),
        rowCount: t.querySelectorAll(':scope > .rm-row').length,
        cells: Array.from(t.querySelectorAll(':scope > .rm-row')).map((r) => (r.firstElementChild?.textContent || '').trim()),
      })),
    ribbonUnits: el.querySelectorAll('.rm-ribbon-unit').length,
  })));
  expect(rendered.flatMap((p) => p.tables.flatMap((t) => t.cells)).sort(), 'every scene row survives').toEqual([...expected.sceneNumbers].sort());
  expect(rendered.filter((p) => p.tables.some((t) => t.hasHeader)).length, 'table header repeats').toBeGreaterThanOrEqual(2);
  for (const p of rendered) {
    for (const t of p.tables) {
      expect(t.hasHeader, 'table fragment repeats its column header').toBe(true);
      expect(t.rowCount, 'column heading never strands without rows').toBeGreaterThan(0);
    }
  }
  if (opts.ribbon) {
    expect(rendered.reduce((n, p) => n + p.ribbonUnits, 0), 'all ribbon units survive').toBe(expected.ribbonUnits);
  }
}

async function expectPdf(page: Page, pages: Locator, browserName: string, opts: { preview?: boolean; skipFirst?: boolean } = {}) {
  if (browserName !== 'chromium') return;
  await page.emulateMedia({ media: 'print' });
  expectFits(await measure(pages), opts);
  const count = await pages.count();
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const raw = pdf.toString('binary');
  expect((raw.match(/\/Type\s*\/Page\b/g) || []).length, 'PDF physical pages').toBe(count);
  const boxes = [...raw.matchAll(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/g)]
    .map((m) => ({ w: Number(m[3]) - Number(m[1]), h: Number(m[4]) - Number(m[2]) }));
  expect(boxes.length, 'PDF sheet size present').toBeGreaterThan(0);
  for (const box of boxes) {
    expect(Math.abs(box.w - GEO.pageWidth * 0.75), 'PDF sheet width matches setup paper').toBeLessThanOrEqual(1.5);
    expect(Math.abs(box.h - GEO.pageHeight * 0.75), 'PDF sheet height matches setup paper').toBeLessThanOrEqual(1.5);
  }
}

test('report print: header/footer repeat, table header repeats, no page overflows', async ({ page, browserName }) => {
  await openSeededReportsDesigner(page, withDesign(), { stubPrint: true });
  const pages = await openReportPrintView(page, 2);

  const count = await pages.count();
  expect(count).toBeGreaterThanOrEqual(2);

  // Header + footer text present on EVERY page div (the reported bug: footer
  // only on the last physical page).
  for (let i = 0; i < count; i++) {
    await expect(pages.nth(i)).toContainText('TEST HEADER', { timeout: 5000 });
    await expect(pages.nth(i)).toContainText('TEST FOOTER', { timeout: 5000 });
  }
  expectFits(await measure(pages), { preview: false });
  await guardContent(page, pages, { ribbon: true });

  // WebKit: forced breaks on structural page divs (rule 3: computed style).
  if (browserName === 'webkit') {
    const second = await pages.nth(1).evaluate((el) => getComputedStyle(el as HTMLElement).pageBreakBefore);
    expect(second).toBe('always');
  }
  await expectPdf(page, pages, browserName);
});

test('report print: skip-first header/footer and orphan column heading', async ({ page, browserName }) => {
  const design = paginationTestDesign({ id: 'pg-skip-design', name: 'Pagination Skip/Orphan', headerSkipFirst: true, footerSkipFirst: true, spacerHeight: 0 });
  await openSeededReportsDesigner(page, withDesign(design), { stubPrint: true });

  // First pass measures the real page box, table header and row; the spacer
  // then leaves room for the heading (plus its block gap) but not its first
  // row — without keep-with-next the heading strands at the page bottom.
  await openReportPrintView(page, 2);
  const measured = await page.evaluate(() => {
    const root = document.querySelector('.report-root')!;
    const pageEl = root.querySelector<HTMLElement>('.report-page')!;
    const header = root.querySelector<HTMLElement>('.rm-header')!;
    const row = root.querySelector<HTMLElement>('.rm-row')!;
    const tableWrap = Array.from(root.querySelectorAll<HTMLElement>('.report-page-content > *')).find((el) => el.querySelector('.rm-header'))!;
    const table = tableWrap.querySelector<HTMLElement>('.report-table-cols')!;
    return {
      box: Math.floor(pageEl.getBoundingClientRect().height),
      headerH: header.offsetHeight + (parseFloat(getComputedStyle(table).borderTopWidth) || 0),
      rowH: row.offsetHeight,
      gap: parseFloat(getComputedStyle(tableWrap).marginTop) || 0,
    };
  });
  expect(measured.headerH).toBeGreaterThan(0);
  expect(measured.rowH).toBeGreaterThan(0);
  const height = Math.max(0, Math.floor(measured.box - measured.gap - measured.headerH - 1));
  await page.evaluate(({ id, height }) => {
    const b: any = (window as any).__lemonSchedule;
    const d = b.getProject().reportDesigns.find((x: any) => x.id === id);
    const blocks = d.blocks.map((blk: any) => (blk.id === 'pg-gap' ? { ...blk, height } : blk));
    b.dispatch({ type: 'UPDATE_REPORT_DESIGN', payload: { id, blocks } });
  }, { id: design.id, height });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page.getByRole('button', { name: 'Design', exact: true })).toBeVisible();
  const pages = await openReportPrintView(page, 2);
  const count = await pages.count();
  expect(count).toBeGreaterThanOrEqual(2);

  // The heading moved with its first row: page 1 is spacer only.
  const first = await pages.nth(0).evaluate((el) => ({
    headers: el.querySelectorAll('.rm-header').length,
    rows: el.querySelectorAll('.report-table-cols .rm-row').length,
  }));
  expect(first.headers, 'page 1 does not strand a column heading').toBe(0);
  expect(first.rows, 'page 1 has no table rows').toBe(0);

  await expect(pages.nth(0)).not.toContainText(/TEST (HEADER|FOOTER)/);
  for (let i = 1; i < count; i++) await expect(pages.nth(i)).toContainText(/TEST HEADER[\s\S]*TEST FOOTER/, { timeout: 5000 });
  expectFits(await measure(pages), { preview: false, skipFirst: true });
  await guardContent(page, pages, { ribbon: true });
  await expectPdf(page, pages, browserName, { skipFirst: true });
});

test('report preview: same pagination, header/footer per card, exit works', async ({ page }) => {
  await openSeededReportsDesigner(page, withDesign(), { stubPrint: true });

  await page.getByRole('button', { name: 'Preview' }).click();
  const cards = page.locator('.report-page');
  await expect(cards.first()).toBeVisible({ timeout: 15000 });
  await page.waitForFunction(() => document.querySelectorAll('[data-paginated="true"] .report-page').length >= 2, null, { timeout: 15000 });

  const count = await cards.count();
  expect(count).toBeGreaterThanOrEqual(2);
  for (let i = 0; i < count; i++) {
    await expect(cards.nth(i)).toContainText('TEST HEADER', { timeout: 5000 });
    await expect(cards.nth(i)).toContainText('TEST FOOTER', { timeout: 5000 });
  }
  expectFits(await measure(cards), { preview: true });
  await guardContent(page, cards, { ribbon: false });

  await page.getByRole('button', { name: 'Exit Preview' }).click();
  await expect(cards).toHaveCount(0);
});

test('report export: delayed cold engine blocks overlap, 503 fails cleanly and retry downloads one PDF', async ({ page }) => {
  await openSeededReportsDesigner(page, withDesign(), { stubPrint: true });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let requests = 0;
  await page.route(/\/fulgur_wasm_bg[^/]*\.wasm$/, async (route) => {
    requests++;
    if (requests === 1) {
      await gate;
      await route.fulfill({ status: 503, contentType: 'text/plain', body: 'Service Unavailable' });
    } else {
      await route.continue();
    }
  });
  const downloads: string[] = [];
  page.on('download', (d) => downloads.push(d.suggestedFilename()));

  await page.getByRole('button', { name: 'Print', exact: true }).click();
  await page.getByRole('button', { name: 'Export PDF', exact: true }).click();
  await expect.poll(() => requests).toBe(1);

  // While the cold engine request is delayed, the busy state is visible and a
  // second Print dialog cannot submit an overlapping export.
  const busy = page.locator('[data-pdf-export-feedback="busy"]');
  await expect(busy).toBeVisible();
  await expect(busy).toContainText('Pagination Test');
  await page.getByRole('button', { name: 'Print', exact: true }).click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Print — Pagination Test' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Export PDF', exact: true })).toBeDisabled();
  await expect(dialog).toContainText(/A PDF export is in progress/);
  expect(requests).toBe(1);
  expect(downloads).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();

  // Release the 503: the job fails with an actionable error and Retry (not a
  // stuck "Building PDF…"), then the retry completes one real download.
  release();
  const error = page.locator('[data-pdf-export-feedback="error"]');
  await expect(error).toBeVisible();
  await expect(error).toContainText(/PDF export failed/);
  const downloadPromise = page.waitForEvent('download');
  await error.getByRole('button', { name: 'Retry', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/Pagination Test\.pdf$/);
  const raw = fs.readFileSync((await download.path())!).toString('binary');
  expect(raw.slice(0, 5)).toBe('%PDF-');
  expect((raw.match(/\/Type\s*\/Page\b/g) || []).length).toBeGreaterThanOrEqual(2);
  expect(requests).toBe(2);
  expect(downloads).toHaveLength(1);
  await expect(page.locator('[data-pdf-export-feedback]')).toHaveCount(0);
});

test('report print: oversized rich-text block keeps markers, final bold link and page boxes', async ({ page }) => {
  const paragraphs = Array.from({ length: 60 }, (_, i) => {
    const n = String(i + 1).padStart(2, '0');
    const tail = i === 59
      ? `<b>FINAL-BOLD <a href="https://example.com/final-link">FINAL-LINK</a> | END-NOTE-${n}</b>`
      : `<b>END-NOTE-${n}</b>`;
    return `<p><b>NOTE-${n}</b> | ${'Oversized report paragraph wraps across lines. '.repeat(8)} | ${tail}</p>`;
  }).join('');
  const design = {
    id: B('overflow-design'), name: 'Pagination Overflow', createdAt: Date.now(), page: 'portrait' as const,
    header: [{ id: B('overflow-h'), type: 'text', text: 'OVERFLOW HEADER' }],
    footer: [{ id: B('overflow-f'), type: 'text', text: 'OVERFLOW FOOTER' }],
    blocks: [
      { id: B('overflow-text'), type: 'text', text: paragraphs, fontSize: 9, paddingV: 1, paddingH: 4 },
      { id: B('overflow-after'), type: 'text', text: 'AFTER-OVERFLOW-BLOCK', fontSize: 9 },
    ],
  };
  await openSeededReportsDesigner(page, withDesign(design), { stubPrint: true });
  const pages = await openReportPrintView(page, 2);
  expect(await pages.count()).toBeGreaterThan(1);
  const rawText = await pages.evaluateAll((els) => (els as HTMLElement[]).map((el) => el.querySelector<HTMLElement>('.report-page-content')?.innerText || ''));
  const text = rawText.join('\n');
  const expected = Array.from({ length: 60 }, (_, i) => {
    const n = String(i + 1).padStart(2, '0');
    return [`NOTE-${n}`, `END-NOTE-${n}`];
  }).flat();
  expect(text.match(/END-NOTE-\d{2}|NOTE-\d{2}/g)).toEqual(expected);
  expect(rawText.filter((t) => /NOTE-\d{2}/.test(t)).length).toBeGreaterThan(1);
  const finalPage = pages.filter({ hasText: 'FINAL-BOLD' });
  await expect(finalPage).toHaveCount(1);
  const finalBold = finalPage.locator('b').filter({ hasText: 'FINAL-BOLD' });
  await expect(finalBold).toContainText('END-NOTE-60');
  await expect(finalBold.locator('a[href="https://example.com/final-link"]')).toHaveText('FINAL-LINK');
  expect(await pages.locator('a[href="https://example.com/final-link"]').count()).toBe(1);
  expect(text.match(/AFTER-OVERFLOW-BLOCK/g)).toHaveLength(1);
  expect(text.indexOf('AFTER-OVERFLOW-BLOCK')).toBeGreaterThan(text.indexOf('END-NOTE-60'));
  expectFits(await measure(pages), { preview: false });
});
