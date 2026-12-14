import { ReportBlock } from '../../types';
import { parseCssPx, logicalScale, foldBlockTitle, reserveRepeatedTitles, shouldKeepRepeatChildWithNext } from '../../lib/reportPaginator';
import { summaryTableIds } from '../../lib/reportBlocks';
import type { FlowAtomMeta } from '../../lib/reportFlow';

// DOM flattening + measurement for the report paginator: the offscreen
// measurement container's DOM becomes FlatUnit pages/rows/ribbons. Kept
// non-React so the hook stays the composition root.

/** One step of a repeat fragment path: the item index at this nesting level
 *  and (for a child container) which child of it. A WHOLE item ends with a
 *  childless `{ item }` step. */
export interface FlatStep {
  item: number;
  child?: number;
}

/** DOM-data contract between the measurement container and the walker. */
export interface FlatUnit {
  h: number;
  gapBefore: number;
  /** Extra height consumed when this unit OPENS a page (a repeated table
   *  header renders at the top of a continuation chunk). */
  pageStartExtra: number;
  el: HTMLElement;
  local: number;
  blockEl: HTMLElement;
  /** Dissolved repeat metadata: the `{ item, child }` path from the top-level
   *  repeat down to the unit's leaf (undefined for top-level non-repeat
   *  blocks). `local` is the leaf position (row/strip/nested-item index; -1 =
   *  table header). A `unitKind: 'break'` unit is a hard page boundary (h=0). */
  path?: FlatStep[];
  unitKind?: 'whole' | 'ribbon' | 'table' | 'repeat' | 'break';
  /** The block's title (item 140) is FOLDED into this unit (its height is
   *  included) — the fragment holding it renders the title. The title can
   *  therefore never be separated from the block's first content. */
  titleOn?: boolean;
  /** Crew table (roadmap 298): the block's header-repeat policy — `true` when
   *  the toggle is on (default), `false` when off; undefined for every other
   *  block. The assembly derives `repeatHeader` from it at any nesting depth. */
  gridHeaderRepeat?: boolean;
  /** Unit must START a new page (a pageBreak exists inside an unsplittable
   *  container — the whole container moves to the next page). */
  breakBefore?: boolean;
  /** Table rows only: the row is a category/account header that must never be
   *  the last row on a page — fillPages carries it to the next page with the
   *  row it introduces (`data-rm-keep-with-next`). */
  keepWithNext?: boolean;
  /** Repeat levels whose summary tables (`.rm-once`) folded their height into
   *  THIS unit, keyed by the repeat's path prefix (JSON of its `FlatStep[]`;
   *  `[]` for a top-level repeat). The chunk holding the unit renders that
   *  repeat's once tables — even when the unit is a split last item's final
   *  fragment (roadmap 377). */
  onceTail?: string[];
  flowAtom?: FlowAtomMeta;
}

export type MeasureHeight = (el: HTMLElement) => number;

/** Fractional, logical-unit height measurement. getBoundingClientRect is the
 *  only API that exposes sub-pixel layout; offsetHeight rounds every row/unit
 *  to an integer and accumulates ~0.5px error per row. Any ancestor CSS zoom
 *  or transform scales the rendered rect too — divide it out so measurements
 *  stay in the paginator's logical CSS-px budget. */
export function createHeightMeasure(container: HTMLElement): MeasureHeight {
  const declaredWidth = parseCssPx(container.style.width, 0);
  const scale = logicalScale(container.getBoundingClientRect().width, declaredWidth);
  return (el) => el.getBoundingClientRect().height / scale;
}

function marginTopOf(el: HTMLElement): number {
  return parseCssPx(getComputedStyle(el).marginTop, 0);
}

function wholeUnit(wrapper: HTMLElement, mh: MeasureHeight, extra: Partial<FlatUnit> = {}): FlatUnit {
  // The wrapper's marginTop is the block's gap (roadmap 33) — read it into
  // gapBefore so page budgets include the spacing between stacked blocks
  // (mirrors the header-margin and repeat rowGap reads). The first wrapper in
  // a page has margin 0 (.rm-body > :first-child / inline isFirst), so a block
  // that opens a page never pays the gap.
  return { h: mh(wrapper), gapBefore: marginTopOf(wrapper), pageStartExtra: 0, el: wrapper, local: 0, blockEl: wrapper, ...extra };
}

/** Columns-grid table: one unit per row, plus a header unit (local -1) when
 *  showHeader. The optional title (item 140) folds into the first unit via
 *  `titleOn`; continuation rows reserve the repeated header height. */
function flattenTable(scope: HTMLElement, blockEl: HTMLElement, kind: 'table' | 'whole', mh: MeasureHeight, path?: FlatStep[]): FlatUnit[] {
  const containers = scope.querySelectorAll('.report-table-cols');
  const first = containers[0] as HTMLElement | undefined;
  // The scope wrapper's marginTop is the block's gap (roadmap 33) — paid
  // before the block's first unit so tables budget its spacing too.
  const blockGap = marginTopOf(scope);
  // Optional title above the table (item 140): its height folds into the
  // block's FIRST unit (`titleOn`) so the page budget counts it and it can
  // never land on its own pagination fragment; `titleRepeat` reserves its
  // height on continuation pages (but never again on the title's own unit).
  const titleEl = scope.querySelector(':scope > .report-block-title') as HTMLElement | null;
  const titleH = titleEl ? mh(titleEl) : 0;
  const titleRepeat = scope.getAttribute('data-rm-title-repeat') === '1';
  const withTitle = (units: FlatUnit[]): FlatUnit[] => {
    foldBlockTitle(units, titleH);
    if (titleRepeat) reserveRepeatedTitles(units, titleH);
    return units;
  };
  if (first && first.classList.contains('rm-row')) {
    // rows-matrix: one self-contained grid per row group (label header is
    // inside each group) — no repeated header needed. Each grid container's
    // border-box height includes its own outer top border; the flex column gap
    // between groups must be budgeted too (TableRowsMatrix uses gap: 8).
    const parent = first.parentElement;
    const rowGap = parseCssPx(parent ? getComputedStyle(parent).rowGap : null, 0);
    const units = Array.from(containers).map((c, i): FlatUnit => ({
      h: mh(c as HTMLElement),
      gapBefore: i === 0 ? blockGap : rowGap,
      pageStartExtra: 0,
      el: c as HTMLElement,
      local: i,
      blockEl,
      path,
      unitKind: 'table',
    }));
    return withTitle(units);
  }
  if (first) {
    // `.report-table-cols` draws borderTop + borderLeft; rows only carry the
    // cell borders, so the container's outer top border is extra height. It
    // is paid once on the table's first unit and again whenever a continuation
    // chunk renders a fresh table container.
    const outerBorderTop = parseCssPx(getComputedStyle(first).borderTopWidth, 0);
    const headerEl = first.querySelector(':scope > .rm-header') as HTMLElement | null;
    const headerH = headerEl ? mh(headerEl) : 0;
    // Crew/budget tables: the header is a plain `.rm-row` (marked
    // `data-rm-header`) — opt-out via `data-rm-header-repeat="0"` (the toggle;
    // default on). Continuation rows reserve its height like a table's
    // repeated `.rm-header`, and the renderer re-renders it from `repeatHeader`.
    const gridHeaderEl = headerEl ? null : (first.querySelector(':scope > [data-rm-header]') as HTMLElement | null);
    const gridRepeatOn = !!gridHeaderEl && scope.getAttribute('data-rm-header-repeat') !== '0';
    const gridHeaderH = gridHeaderEl && gridRepeatOn ? mh(gridHeaderEl) : 0;
    const repeatHeadH = gridHeaderH;
    const rows = Array.from(first.children).filter(c => c.classList.contains('rm-row')) as HTMLElement[];
    const units = rows.map((el, i): FlatUnit => {
      // Classic header: a continuation chunk repeats the header inside a new
      // bordered table container (headerH + outerBorderTop). Grid/budget:
      // row 0 carries the outer top border in its own height; later rows
      // opening a chunk need the new container's border plus the repeated head.
      const pageStartExtra = headerEl
        ? headerH + outerBorderTop
        : (i === 0 ? 0 : outerBorderTop + repeatHeadH);
      return {
        // The outer container border (first row only) and a row's OWN
        // marginTop stay in h (they apply even when the row opens a page; only
        // the block-wrapper gap is suppressed at a page top).
        h: mh(el) + (!headerEl && i === 0 ? outerBorderTop : 0) + marginTopOf(el),
        // The block's own gap rides on the FIRST unit (the title folds into it)
        // — a later unit below gets it instead.
        gapBefore: i === 0 && !headerEl ? blockGap : 0,
        pageStartExtra,
        gridHeaderRepeat: gridHeaderEl ? gridRepeatOn : undefined,
        keepWithNext: el.getAttribute('data-rm-keep-with-next') === '1' ? true : undefined,
        el,
        local: i,
        blockEl,
        path,
        unitKind: 'table',
      };
    });
    if (headerEl) {
      units.unshift({
        h: headerH + outerBorderTop,
        gapBefore: blockGap,
        pageStartExtra: 0,
        el: headerEl,
        local: -1,
        blockEl,
        path,
        unitKind: 'table',
        // Classic table header never strands at a page bottom: carry it with
        // the first data row whenever the pair fits on one page.
        keepWithNext: true,
      } as FlatUnit);
    }
    return withTitle(units);
  }
  return [{ ...wholeUnit(scope, mh, { blockEl, path, unitKind: kind }) } as FlatUnit];
}

/** Consume ribbon keep hints from ReportRibbonView's rendered units (item
 *  386): a daybreak header keeps with the next unit in the same ribbon, and an
 *  END OF DAY footer keeps the preceding content unit with it. Both work
 *  through the existing keepWithNext chain in fillPages. Units are always the
 *  units of ONE ribbon block, so ties never cross ribbon boundaries; footers
 *  only link to adjacent content (never across a header/footer boundary or an
 *  empty day). */
function applyRibbonKeepFlags(units: FlatUnit[]): void {
  const isContent = (u: FlatUnit) => u.unitKind === 'ribbon'
    && u.h > 0
    && !u.breakBefore
    && u.el.getAttribute('data-rm-keep-with-next') !== '1'
    && u.el.getAttribute('data-rm-keep-with-previous') !== '1';
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.el.getAttribute('data-rm-keep-with-next') === '1' && i + 1 < units.length && isContent(units[i + 1])) {
      u.keepWithNext = true;
    }
    if (u.el.getAttribute('data-rm-keep-with-previous') === '1' && i > 0 && isContent(units[i - 1])) {
      units[i - 1].keepWithNext = true;
    }
  }
}

/** One repeat item's children: each child block flows independently (whole
 *  children move whole, ribbons split between strips, tables between rows,
 *  nested repeats dissolve RECURSIVELY) and a pageBreak child is a hard break.
 *  `prefix` is the path to this item's repeat level; every unit gets a path
 *  step `{ item: itemIndex, child: ci }` so `assembleChunks` can rebuild the
 *  nested part tree at ANY depth. The child's kind comes from `data-rm-kind`
 *  (the block type), NEVER from a descendant query — a nested repeat contains
 *  a table, and matching that table would flatten the repeat as one giant
 *  table (the overflow bug). */
function flattenFragChildren(
  fragChildren: HTMLElement[],
  blockEl: HTMLElement,
  itemIndex: number,
  prefix: FlatStep[],
  mh: MeasureHeight,
  childBlocks: ReportBlock[] | undefined,
  repeatBlock: ReportBlock | undefined,
): FlatUnit[] {
  const units: FlatUnit[] = [];
  for (let ci = 0; ci < fragChildren.length; ci++) {
    const el = fragChildren[ci];
    const path = [...prefix, { item: itemIndex, child: ci }];
    const start = units.length;
    if (el.querySelector(':scope > [data-rm-pagebreak]')) {
      units.push({ h: 0, gapBefore: 0, pageStartExtra: 0, el, local: -1, blockEl, path, unitKind: 'break' });
    } else {
      const kind = el.getAttribute('data-rm-kind') || 'block';
      if (kind === 'ribbon') {
        const ribbonUnits = Array.from(el.querySelectorAll('.rm-ribbon-unit')) as HTMLElement[];
        if (ribbonUnits.length > 0) {
          const blockGap = marginTopOf(el);
          const flatRibbon = ribbonUnits.map((ru, ri) => ({ h: mh(ru), gapBefore: ri === 0 ? blockGap : 0, pageStartExtra: 0, el: ru, local: ri, blockEl, path, unitKind: 'ribbon' as const }));
          applyRibbonKeepFlags(flatRibbon);
          units.push(...flatRibbon);
        } else {
          units.push({
            ...wholeUnit(el, mh, { blockEl, path, unitKind: 'whole', breakBefore: !!el.querySelector('[data-rm-pagebreak]') }),
          });
        }
      } else if (kind === 'table') {
        units.push(...flattenTable(el, blockEl, 'table', mh, path));
      } else if (kind === 'repeat') {
        // A nested repeat dissolves into ITS items — and each of those items
        // dissolves again (flattenRepeatContent recurses), so a tall nested item
        // splits at row/strip granularity instead of overflowing (roadmap 120).
        units.push(...flattenRepeatContent(el, blockEl, path, mh, childBlocks?.[ci]));
      } else {
        units.push({
          ...wholeUnit(el, mh, { blockEl, path, unitKind: 'whole', breakBefore: !!el.querySelector('[data-rm-pagebreak]') }),
        });
      }
    }
    if (shouldKeepRepeatChildWithNext(childBlocks, ci, repeatBlock, (idx) => {
      const el = fragChildren[idx];
      return !!el?.querySelector('.report-table-cols .rm-row, .report-table-cols.rm-row');
    })) {
      for (let k = units.length - 1; k >= start; k--) {
        const u = units[k];
        if (u.unitKind === 'break') continue;
        if (u.h > 0 && !u.breakBefore) u.keepWithNext = true;
        break;
      }
    }
  }
  return units;
}

/** Repeat/relative items. When the item has child wrappers (`.rm-frag-child`)
 *  they dissolve into independent units (universal fragment splitting); an
 *  item without children stays one atomic unit. `prefix` is the path to this
 *  repeat's items (empty for a top-level repeat; the parent `{ item, child }`
 *  step for a nested one). */
function flattenRepeatContent(scope: HTMLElement, blockEl: HTMLElement, prefix: FlatStep[], mh: MeasureHeight, repeatBlock?: ReportBlock): FlatUnit[] {
  const col = scope.querySelector('.rm-repeat-col');
  const items = col ? Array.from(col.children).filter(c => c.classList.contains('rm-item')) as HTMLElement[] : [];
  // Optional title (item 140): its height folds into the FIRST content unit
  // (`titleOn`) so the page budget counts it and it can never land on its own
  // fragment; `titleRepeat` reserves its height on continuation pages.
  const titleEl = scope.querySelector(':scope > .report-block-title') as HTMLElement | null;
  const titleH = titleEl ? mh(titleEl) : 0;
  const titleRepeat = scope.getAttribute('data-rm-title-repeat') === '1';
  if (items.length === 0) return [{ ...wholeUnit(scope, mh, { blockEl, path: prefix, unitKind: 'repeat' }) } as FlatUnit];
  // Report-tree metadata aligned with the rendered `.rm-frag-child` order
  // (summary tables render once outside the items).
  const allChildren = repeatBlock?.children || [];
  const onceIds = summaryTableIds(allChildren, repeatBlock?.collection);
  const childBlocks = allChildren.filter(cb => !onceIds.has(cb.id));
  // Explicit gap: 0 must stay 0 (the old `|| 8` inflated every gap-0 item).
  const gap = parseCssPx(getComputedStyle(col).rowGap, 8);
  // Only THIS repeat's summary tables — a nested repeat inside an item has its
  // own `.rm-once`, whose height must not be folded into the outer repeat too.
  const once = scope.querySelector(':scope > .rm-repeat-col > .rm-once') as HTMLElement | null;
  // The scope wrapper's marginTop is the block's gap (roadmap 33) — paid
  // before the repeat's FIRST content unit so it budgets its spacing too.
  // A nested scope reads its own `.rm-frag-child` wrapper margin.
  const blockGap = marginTopOf(scope);
  const units: FlatUnit[] = [];
  for (let ii = 0; ii < items.length; ii++) {
    const itemEl = items[ii];
    const children = Array.from(itemEl.children).filter(c => c.classList.contains('rm-frag-child')) as HTMLElement[];
    if (children.length === 0) {
      units.push({ h: mh(itemEl), gapBefore: ii === 0 ? blockGap : gap, pageStartExtra: 0, el: itemEl, local: 0, blockEl, path: [...prefix, { item: ii }], unitKind: 'whole' });
      continue;
    }
    const start = units.length;
    units.push(...flattenFragChildren(children, blockEl, ii, prefix, mh, childBlocks, repeatBlock));
    // The block gap (first item) / item gap (later items) applies before the
    // item's first CONTENT unit (breaks never consume it).
    const firstContent = units.slice(start).findIndex(u => u.unitKind !== 'break');
    if (firstContent >= 0) units[start + firstContent].gapBefore += ii === 0 ? blockGap : gap;
  }
  // Summary tables (`rm-once` — e.g. elementsOfCategory tables) fold into the
  // last item: they render once after the final item (renderOnce logic).
  if (once) {
    const lastUnit = [...units].reverse().find(u => u.unitKind !== 'break');
    if (lastUnit) {
      lastUnit.h += mh(once) + gap;
      // Remember which repeat level folded its summary tables into this unit:
      // the chunk HOLDING the unit renders that level's `.rm-once` — also when
      // the unit is a split last item's final fragment (roadmap 377).
      (lastUnit.onceTail ||= []).push(JSON.stringify(prefix));
    } else {
      units.push(wholeUnit(scope, mh, { blockEl, path: prefix, unitKind: 'repeat' }));
    }
  }
  foldBlockTitle(units, titleH);
  if (titleRepeat) reserveRepeatedTitles(units, titleH);
  return units;
}

export function flattenBlock(wrapper: HTMLElement, mh: MeasureHeight, block?: ReportBlock): FlatUnit[] {
  const kind = wrapper.getAttribute('data-rm-kind') || 'block';
  if (kind === 'repeat') {
    return flattenRepeatContent(wrapper, wrapper, [], mh, block);
  }
  if (kind === 'table') {
    return flattenTable(wrapper, wrapper, 'table', mh);
  }
  if (kind === 'ribbon') {
    const units = Array.from(wrapper.querySelectorAll('.rm-ribbon-unit')) as HTMLElement[];
    if (units.length === 0) return [wholeUnit(wrapper, mh)];
    const blockGap = marginTopOf(wrapper);
    const flatRibbon = units.map((el, i) => ({ h: mh(el), gapBefore: i === 0 ? blockGap : 0, pageStartExtra: 0, el, local: i, blockEl: wrapper, unitKind: 'ribbon' as const }));
    applyRibbonKeepFlags(flatRibbon);
    return flatRibbon;
  }
  // 'block' (whole): text/field/columns/callSheetEdit/… — an unsplittable
  // container (columns/callSheetEdit) with a pageBreak inside starts a new
  // page as a unit.
  return [{ ...wholeUnit(wrapper, mh, { breakBefore: !!wrapper.querySelector('[data-rm-pagebreak]') }) } as FlatUnit];
}
