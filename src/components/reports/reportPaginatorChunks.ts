import { ReportBlock } from '../../types';
import { BodyChunk, FragmentPartUnit, PageChunk } from '../../lib/reportPagination';
import { fillPages, parseCssPx } from '../../lib/reportPaginator';
import { summaryTableIds } from '../../lib/reportBlocks';
import { expandOversizedFlowUnits, freshBodyBudget, measureTableRowFlow, measureTextBlockFlow } from '../../lib/reportFlow';
import { createHeightMeasure, flattenBlock, type FlatStep, type FlatUnit } from './reportPaginatorFlatten';
import { buildFlowRowParts, buildFlowTextSlice, flowRowId, flowTextId, textFlowRoot } from './reportPaginatorFlow';

// Chunk assembly + page measurement for the report paginator: turns measured
// FlatUnits into PageChunks via fillPages. Kept non-React.

function tableHeaderDecision(
  block: ReportBlock | undefined,
  gridRepeat: boolean | undefined,
  pageHasHeaderUnit: boolean,
  pageHasSlicedRow: boolean,
  minRow: number,
): boolean {
  if (!block?.showHeader) return false;
  if (gridRepeat === false) return pageHasHeaderUnit;
  return pageHasHeaderUnit || pageHasSlicedRow || minRow > 0;
}

/** Count non-break units keyed by every path prefix (item and child nodes).
 *  A node is FULLY present on a page iff its page count equals its total. */
function countByPrefix(units: FlatUnit[]): Map<string, number> {
  const counts = new Map<string, number>();
  const bump = (k: string) => counts.set(k, (counts.get(k) || 0) + 1);
  for (const u of units) {
    if (!u.path || u.unitKind === 'break') continue;
    for (let d = 0; d < u.path.length; d++) {
      const step = u.path[d];
      const ik = `${JSON.stringify(u.path.slice(0, d))}#i${step.item}`;
      bump(ik);
      if (step.child !== undefined) bump(`${ik}#c${step.child}`);
    }
  }
  return counts;
}

function nodeFull(key: string, totals: Map<string, number>, present: Map<string, number>): boolean {
  const t = totals.get(key);
  return t !== undefined && t > 0 && present.get(key) === t;
}

function perItemChildBlock(repeatBlock: ReportBlock | undefined, child: number): ReportBlock | undefined {
  const all = repeatBlock?.children || [];
  const once = summaryTableIds(all, repeatBlock?.collection);
  return all.filter(cb => !once.has(cb.id))[child];
}

/** A collection table's summary footer row (RM-361 Wave 6). It rides the last
 *  data-row fragment (its height was measured as its own row unit); it is never
 *  a data row of its own. */
function isTableFooterUnit(unit: FlatUnit): boolean {
  return unit.el?.getAttribute('data-rm-table-footer') === '1';
}

/** One child container's fragment: a whole child (`childIndex` only) when every
 *  unit is present, else a row/strip range, a measured flow slice (item 386),
 *  or — for a nested repeat — a nested `itemRange` + `itemParts`. */
function buildChildPart(
  childUnits: FlatUnit[],
  totals: Map<string, number>,
  present: Map<string, number>,
  depth: number,
  prefix: FlatStep[],
  item: number,
  child: number,
  repeatBlock?: ReportBlock,
): FragmentPartUnit {
  const childKey = `${JSON.stringify(prefix)}#i${item}#c${child}`;
  // The block's title (item 140) rides its FIRST unit (`titleOn`) — the
  // fragment holding that unit renders the title.
  const showTitle = childUnits.some(u => u.titleOn);
  if (nodeFull(childKey, totals, present)) return { childIndex: child, showTitle };
  const childBlock = perItemChildBlock(repeatBlock, child);
  if (childUnits.some(u => u.path!.length > depth + 1)) {
    const nested = buildRepeatLevel(childUnits, totals, present, depth + 1, [...prefix, { item, child }], childBlock);
    // The nested repeat's summary tables ride its own LAST content unit — show
    // them on the fragment holding that unit (roadmap 377).
    const onceKey = JSON.stringify([...prefix, { item, child }]);
    const showOnce = childUnits.some(u => u.onceTail?.includes(onceKey));
    return { childIndex: child, itemRange: [nested.itemStart, nested.itemEnd], itemParts: nested.perItemParts, showTitle, showOnce };
  }
  const contentUnits = childUnits.filter(u => u.unitKind !== 'break');
  if (contentUnits.length && contentUnits.every(u => u.flowAtom?.kind === 'text')) {
    const flow = buildFlowTextSlice(contentUnits);
    if (flow) return { childIndex: child, showTitle, flow };
  }
  const dataRowUnits = contentUnits.filter(u => u.local >= 0 && !isTableFooterUnit(u));
  if (dataRowUnits.some(u => u.flowAtom?.kind === 'row')) {
    const rowParts = buildFlowRowParts(dataRowUnits);
    const hasHeader = contentUnits.some(u => u.local === -1);
    const gridRepeat = contentUnits.find(u => u.gridHeaderRepeat !== undefined)?.gridHeaderRepeat;
    const minRow = dataRowUnits[0]!.local;
    const maxRow = Math.max(...dataRowUnits.map(u => u.local));
    const hasSliced = rowParts.some(p => 'slice' in p);
    const showTableHeader = tableHeaderDecision(childBlock, gridRepeat, hasHeader, hasSliced, minRow);
    return {
      childIndex: child, showTitle, rowParts, showTableHeader,
      tableRowRange: [Math.max(0, minRow), maxRow + 1],
      repeatTableHeader: showTableHeader,
    };
  }
  const locals = dataRowUnits.map(u => u.local);
  const kind = contentUnits[0]?.unitKind || 'whole';
  if (kind === 'ribbon') {
    const min = Math.min(...locals);
    const max = Math.max(...locals);
    return { childIndex: child, ribbonRange: [min, max + 1], showTitle };
  }
  if (kind === 'table') {
    const hasHeader = contentUnits.some(u => u.local === -1);
    // A fragment with no data rows (the budgeted header, or nothing but the
    // folded title) renders exactly what its units contain — never an
    // unbudgeted repeated header; the continuation page renders it with rows.
    if (locals.length === 0) return { childIndex: child, tableRowRange: hasHeader ? [0, 0] : [1, 0], repeatTableHeader: false, showTitle };
    const min = Math.min(...locals);
    const max = Math.max(...locals);
    const gridRepeat = contentUnits.find(u => u.gridHeaderRepeat !== undefined)?.gridHeaderRepeat;
    return { childIndex: child, tableRowRange: [min, max + 1], repeatTableHeader: gridRepeat === false ? false : (!hasHeader && min > 0), showTitle };
  }
  return { childIndex: child, showTitle };
}

/** Rebuild the nested per-item parts for ONE repeat level present on a page.
 *  `depth` indexes the path step for this level; `prefix` is the shared path
 *  prefix (length = depth). A `null` entry = the item renders whole. */
function buildRepeatLevel(
  pageUnits: FlatUnit[],
  totals: Map<string, number>,
  present: Map<string, number>,
  depth: number,
  prefix: FlatStep[],
  repeatBlock?: ReportBlock,
): { itemStart: number; itemEnd: number; perItemParts: (FragmentPartUnit[] | null)[] } {
  const prefixJson = JSON.stringify(prefix);
  const byItem = new Map<number, FlatUnit[]>();
  for (const u of pageUnits) {
    const it = u.path![depth].item;
    const arr = byItem.get(it);
    if (arr) arr.push(u); else byItem.set(it, [u]);
  }
  const items = [...byItem.keys()].sort((a, b) => a - b);
  const itemStart = items[0];
  const itemEnd = items[items.length - 1] + 1;
  const perItemParts: (FragmentPartUnit[] | null)[] = Array.from({ length: itemEnd - itemStart }, () => null);
  for (const it of items) {
    const itemUnits = byItem.get(it)!;
    if (nodeFull(`${prefixJson}#i${it}`, totals, present)) continue; // whole item
    const byChild = new Map<number, FlatUnit[]>();
    for (const u of itemUnits) {
      const c = u.path![depth].child;
      if (c === undefined) continue;
      const arr = byChild.get(c);
      if (arr) arr.push(u); else byChild.set(c, [u]);
    }
    const parts: FragmentPartUnit[] = [];
    for (const [c, childUnits] of [...byChild.entries()].sort((a, b) => a[0] - b[0])) {
      parts.push(buildChildPart(childUnits, totals, present, depth, prefix, it, c, repeatBlock));
    }
    perItemParts[it - itemStart] = parts;
  }
  return { itemStart, itemEnd, perItemParts };
}

function assembleChunks(page: number[], flat: FlatUnit[], blockById: Map<string, ReportBlock>): BodyChunk[] {
  const out: BodyChunk[] = [];
  let i = 0;
  while (i < page.length) {
    const first = flat[page[i]];
    const blockEl = first.blockEl;
    const kind = blockEl.getAttribute('data-rm-kind') || 'block';
    const block = blockById.get(blockEl.getAttribute('data-rm-block-id') || '');
    let j = i;
    while (j + 1 < page.length && flat[page[j + 1]].blockEl === blockEl) j++;
    const last = flat[page[j]];
    i = j + 1;
    const blockUnits = flat.filter(u => u.blockEl === blockEl && u.unitKind !== 'break');
    if (kind === 'block') {
      if (!block) continue;
      const pageUnits = page.map(k => flat[k]).filter(u => u.blockEl === blockEl && u.unitKind !== 'break');
      const flow = pageUnits.some(u => u.flowAtom?.kind === 'text') ? buildFlowTextSlice(pageUnits) : null;
      out.push(flow ? { kind: 'block', block, flow } : { kind: 'block', block });
      continue;
    }
    if (kind === 'repeat') {
      // Dissolved repeat: group the page's units by their nested path. A page
      // may hold whole items (part = null) and partial items (parts) at ANY
      // depth — a nested repeat child carries its own itemRange + itemParts.
      const pageUnits = page.map(k => flat[k]).filter(u => u.blockEl === blockEl && u.unitKind !== 'break');
      if (!pageUnits.some(u => u.path && u.path.length > 0)) {
        // Not dissolved (empty/once-only repeat): the whole block moves as one.
        if (block) out.push({ kind: 'block', block });
        continue;
      }
      const blockUnits = flat.filter(u => u.blockEl === blockEl);
      // The title rides the first non-break content unit (`titleOn`) — the
      // fragment holding that unit renders the title (item 140).
      const showTitle = pageUnits.some(u => u.titleOn);
      const totals = countByPrefix(blockUnits);
      const present = countByPrefix(pageUnits);
      const built = buildRepeatLevel(pageUnits, totals, present, 0, [], block);
      // The chunk holding the repeat's last content unit renders its summary
      // tables — the same unit their height was folded into (roadmap 377).
      const showOnce = pageUnits.some(u => u.onceTail?.includes('[]'));
      if (block) out.push({ kind: 'repeat', block, itemStart: built.itemStart, itemEnd: built.itemEnd, perItemParts: built.perItemParts, showTitle, showOnce });
      continue;
    }
    const hasFlowRows = blockUnits.some(u => u.flowAtom?.kind === 'row');
    const total = blockUnits.length;
    if (!hasFlowRows && first.local === 0 && last.local === total - 1) {
      out.push({ kind: 'block', block });
      continue;
    }
    if (kind === 'table') {
      // Table units include the column-header unit (local -1) when showHeader
      // — rowStart/rowEnd are ROW indices (locals >= 0). The header repeats on
      // continuation chunks (rowStart > 0); the chunk holding the header unit
      // renders the real header (rowStart === 0).
      const pageUnits = page.map(k => flat[k]).filter(u => u.blockEl === blockEl && u.unitKind !== 'break');
      const pageDataUnits = pageUnits.filter(u => !isTableFooterUnit(u));
      const pageRows = pageDataUnits.filter(u => u.local >= 0);
      const pageHasHeader = pageDataUnits.some(u => u.local === -1);
      // Crew table (roadmap 298): the toggle-off policy forces `repeatHeader`
      // false at every depth (its head unit has no local -1).
      const gridRepeat = flat.find(u => u.blockEl === blockEl && u.gridHeaderRepeat !== undefined)?.gridHeaderRepeat;
      if (hasFlowRows) {
        const rowParts = buildFlowRowParts(pageRows);
        const minRow = pageRows.length > 0 ? Math.min(...pageRows.map(u => u.local)) : -1;
        const maxRow = pageRows.length > 0 ? Math.max(...pageRows.map(u => u.local)) : -1;
        const hasSliced = rowParts.some(p => 'slice' in p);
        const showTableHeader = tableHeaderDecision(block, gridRepeat, pageHasHeader, hasSliced, minRow);
        out.push({
          kind: 'table', block,
          rowStart: pageRows.length > 0 ? Math.max(0, minRow) : (pageHasHeader ? 0 : 1),
          rowEnd: pageRows.length > 0 ? maxRow + 1 : 0,
          repeatHeader: showTableHeader,
          showTitle: pageUnits.some(u => u.titleOn),
          rowParts,
          showTableHeader,
        });
        continue;
      }
      const minRow = pageRows.length > 0 ? pageRows[0].local : -1;
      const maxRow = pageRows.length > 0 ? pageRows[pageRows.length - 1].local : -1;
      const rowTotal = flat.filter(u => u.blockEl === blockEl && u.local >= 0 && !isTableFooterUnit(u)).length;
      if (pageHasHeader && minRow === 0 && maxRow === rowTotal - 1) {
        out.push({ kind: 'block', block });
      } else {
        // No data rows on the page: [0,0] renders the (budgeted) header, [1,0]
        // renders nothing — a title-only page (item 140) must not pull in an
        // unbudgeted header.
        const rowStart = pageRows.length > 0 ? Math.max(0, minRow) : (pageHasHeader ? 0 : 1);
        const rowEnd = pageRows.length > 0 ? maxRow + 1 : 0;
        out.push({ kind: 'table', block, rowStart, rowEnd, repeatHeader: gridRepeat === false ? false : (!pageHasHeader && minRow > 0), showTitle: pageUnits.some(u => u.titleOn) });
      }
    } else if (kind === 'ribbon') {
      out.push({ kind: 'ribbon', block, unitStart: first.local, unitEnd: last.local + 1 });
    }
  }
  return out;
}

export function computeChunks(
  container: HTMLElement,
  pages: ReportBlock[][],
  headerSkipFirst: boolean,
  footerSkipFirst: boolean,
  contentHeight: number,
): PageChunk[] {
  const out: PageChunk[] = [];
  const mh = createHeightMeasure(container);
  const pageEls = container.querySelectorAll('.rm-page');
  for (let pi = 0; pi < pageEls.length; pi++) {
    const pageEl = pageEls[pi];
    const headerZone = pageEl.querySelector('.rm-header-zone') as HTMLElement | null;
    const footerZone = pageEl.querySelector('.rm-footer-zone') as HTMLElement | null;
    // Measurement always renders the header/footer zones (even when
    // skip-first hides them on physical page 1) so their heights are known for
    // the continuation pages that DO render them.
    const headerH = headerZone ? mh(headerZone) : 0;
    const footerH = footerZone ? mh(footerZone) : 0;
    // Box height excludes margins; mirror the render's .report-page-header
    // margin-bottom in the budget when a header is actually rendered.
    const headerMargin = headerZone ? parseCssPx(getComputedStyle(headerZone).marginBottom, 0) : 0;
    const bodyEl = pageEl.querySelector('.rm-body');
    const blocks = bodyEl ? Array.from(bodyEl.children).filter(c => c.classList.contains('rm-block')) as HTMLElement[] : [];
    const flat: FlatUnit[] = [];
    const blockById = new Map<string, ReportBlock>();
    const items = pages[pi] || [];
    for (const wrapper of blocks) {
      const id = wrapper.getAttribute('data-rm-block-id') || '';
      const block = id ? items.find(it => it.id === id) : undefined;
      if (block) blockById.set(id, block);
      const blockUnits = flattenBlock(wrapper, mh, block);
      // A table footer never strands on a page without the last data row:
      // keep the preceding row with it (its own height is already budgeted as
      // a row unit, so the pair carries together when the footer overflows).
      for (let ui = 0; ui < blockUnits.length; ui++) {
        const u = blockUnits[ui];
        if (!isTableFooterUnit(u)) continue;
        for (let p = ui - 1; p >= 0; p--) {
          const prev = blockUnits[p];
          if (prev.unitKind === 'break') continue;
          if (prev.blockEl === u.blockEl) prev.keepWithNext = true;
          break;
        }
      }
      flat.push(...blockUnits);
    }
    // A structural page whose blocks rendered nothing (empty table/repeat at
    // top level, header/footer-only pages) is dropped — only pages from
    // consecutive top-level pageBreaks ([], items.length === 0) are blank.
    if (items.length > 0 && !flat.some(u => u.h > 0)) continue;
    const baseIdx = out.length;
    if (items.length === 0 && flat.length === 0) {
      const header = !(headerSkipFirst && baseIdx === 0);
      const footer = !(footerSkipFirst && baseIdx === 0);
      out.push({ header, footer, body: [] });
      continue;
    }
    // Budget is charged PER PHYSICAL PAGE: skip-first hides header/footer only
    // on physical page 1 (the report's first output page), so its budget is
    // larger than every continuation page that renders them.
    const budgetFor = (localPage: number): number => {
      const idx = baseIdx + localPage;
      const showHeader = !(headerSkipFirst && idx === 0);
      const showFooter = !(footerSkipFirst && idx === 0);
      return contentHeight
        - (showHeader ? headerH + headerMargin : 0)
        - (showFooter ? footerH : 0);
    };
    // Item 386: expand only units taller than a fresh continuation body
    // (including pageStartExtra repeated heading/title) into paragraph/line
    // atoms. Normal units skip DOM measurement entirely.
    const flowUnits = expandOversizedFlowUnits(flat, {
      budget: budgetFor(1),
      flowIdOf: unit => flowRowId(unit) ?? flowTextId(unit),
      getPlan: unit => {
        if (flowRowId(unit)) return measureTableRowFlow(unit.el);
        const root = textFlowRoot(unit.el);
        return root ? measureTextBlockFlow(root, freshBodyBudget(unit, budgetFor(1))) : null;
      },
    });
    const fill = fillPages(flowUnits, budgetFor);
    for (const page of fill) {
      const idx = out.length;
      const h = !(headerSkipFirst && idx === 0);
      const f = !(footerSkipFirst && idx === 0);
      out.push({ header: h, footer: f, body: assembleChunks(page, flowUnits, blockById) });
    }
  }
  return out;
}
