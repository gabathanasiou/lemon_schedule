// Pure page-fill helpers for the measured report paginator
// (`useReportPaginator`). Kept DOM-free so exact-fit, keep-with-next chains,
// per-physical-page budgets and oversized-unit placement are unit-testable.

import type { ReportBlock } from '../types';

/** A category repeat's `categoryLabel` field child directly followed by its
 *  `elementsOfCategory` table (Category Breakdown). Uses report-tree metadata
 *  — never a DOM guess that could drag a spacer/image/unrelated note together
 *  with a table. */
export function isCategoryHeadingBeforeTable(
  prev: ReportBlock | undefined,
  next: ReportBlock | undefined,
  repeatBlock: ReportBlock | undefined,
): boolean {
  if (!repeatBlock || repeatBlock.collection !== 'categories') return false;
  if (!prev || prev.type !== 'field' || prev.field !== 'categoryLabel') return false;
  return !!next && next.type === 'table' && next.collection === 'elementsOfCategory';
}

const isElementNameLabel = (b: ReportBlock | undefined): boolean =>
  !!b && b.type === 'field' && b.field === 'elementName';
const isElementScenesTable = (b: ReportBlock | undefined): boolean =>
  !!b && b.type === 'table' && b.collection === 'scenesOfElement';

/** Whether repeat child `index`'s last unit should keep with the following
 *  child. Narrow, metadata-backed template patterns only:
 *  - Category Breakdown: categoryLabel field → elementsOfCategory table (only
 *    when the table rendered data rows);
 *  - Element Breakdown: elementName label → short summary text → scenesOfElement
 *    table. The label keeps with the summary even when the table is empty; the
 *    summary only keeps with the table when it rendered real rows, so an empty
 *    table never links the summary to the next repeat item.
 *  `tableHasRows(childIndex)` reports whether that sibling rendered data rows. */
export function shouldKeepRepeatChildWithNext(
  childBlocks: (ReportBlock | undefined)[] | undefined,
  index: number,
  repeatBlock: ReportBlock | undefined,
  tableHasRows: (childIndex: number) => boolean = () => true,
): boolean {
  if (!childBlocks || !repeatBlock) return false;
  const current = childBlocks[index];
  const next = childBlocks[index + 1];
  if (!current) return false;

  if (isCategoryHeadingBeforeTable(current, next, repeatBlock)) {
    return tableHasRows(index + 1);
  }

  if (repeatBlock.collection === 'elements') {
    if (isElementNameLabel(current)) {
      // label → summary → scenes table: label stays with the summary even if
      // the table turns out empty; label → table directly needs real rows.
      if (next?.type === 'text' && isElementScenesTable(childBlocks[index + 2])) return true;
      if (isElementScenesTable(next)) return tableHasRows(index + 1);
      return false;
    }
    if (current.type === 'text' && isElementScenesTable(next)) {
      // Only the introductory summary belonging to an elementName label.
      return isElementNameLabel(childBlocks[index - 1]) && tableHasRows(index + 1);
    }
  }
  return false;
}

export interface PaginationUnit {
  h: number;
  gapBefore: number;
  /** Extra height consumed only when this unit OPENS a fresh page (repeated
   *  table header, repeated block title, top border of a new table fragment). */
  pageStartExtra: number;
  unitKind?: 'whole' | 'ribbon' | 'table' | 'repeat' | 'break';
  /** Unit must start a new page (a pageBreak inside an unsplittable block). */
  breakBefore?: boolean;
  /** Keep this unit together with the unit that follows (header/heading row). */
  keepWithNext?: boolean;
  /** The block's title height is folded into this unit. */
  titleOn?: boolean;
}

/** CSS values are fractional (e.g. 8pt = 10.666666…px). Treat sums within
 *  this tolerance as exact fits so accumulated float error never pushes a
 *  page that mathematically fits. */
export const PAGE_FIT_EPSILON = 1e-4;

/** Parse a computed CSS length and preserve an explicit zero (the old
 *  `parseFloat(x) || fallback` turned `gap: 0` into the fallback 8px). */
export function parseCssPx(value: string | null | undefined, fallback = 0): number {
  const n = parseFloat(value ?? '');
  return Number.isFinite(n) ? n : fallback;
}

/** Ratio between rendered viewport pixels and logical CSS pixels for the
 *  measurement container (ancestor CSS zoom / transform scale). Rendered
 *  rect heights are divided by this so measurements stay in the paginator's
 *  logical units. */
export function logicalScale(renderedWidth: number, declaredWidth: number): number {
  if (!(renderedWidth > 0) || !(declaredWidth > 0) || !Number.isFinite(renderedWidth) || !Number.isFinite(declaredWidth)) return 1;
  return renderedWidth / declaredWidth;
}

export type PageBudget = number | ((pageIndex: number) => number);

/** Greedy page fill over a flat unit list. Returns unit-index lists, one per
 *  page.
 *
 *  - `break` units close the current page only when it holds real content
 *    (no-op at a page start, so empty items never make blank pages);
 *  - `breakBefore` units close the current page first;
 *  - zero-height units never create or close a page;
 *  - a unit whose height plus its fresh-page extra exceeds the page budget is
 *    emitted ALONE on its own fresh page (never appended to prior content);
 *  - when a unit overflows the current page, the trailing `keepWithNext`
 *    chain — or the longest suffix of it that fits — is carried with it to
 *    the next page. At least the first unit stays on the current page, so a
 *    chain taller than a page can never produce a blank page or loop;
 *  - `budget` may be a function of the physical page index (header/footer
 *    skip-first gives page 0 a larger budget than continuation pages).
 */
export function fillPages<T extends PaginationUnit>(units: T[], budget: PageBudget): number[][] {
  const budgetAt = typeof budget === 'function' ? budget : () => budget;
  const pages: number[][] = [];
  let cur: number[] = [];
  let used = 0;
  // Zero-height units render nothing but can still be structural (empty child
  // placeholders, titles, once tails). Keep them on a page for chunk assembly
  // without letting them cost height, close a page, or create one.
  let pendingZero: number[] = [];

  const fits = (cost: number, limit: number) => cost <= limit + PAGE_FIT_EPSILON;

  // Cost of putting a list of units on a fresh page: the opening unit pays
  // its pageStartExtra (not its gapBefore); later units pay gapBefore.
  const freshCost = (indices: number[]): number => {
    let total = 0;
    for (let k = 0; k < indices.length; k++) {
      const u = units[indices[k]];
      total += (k === 0 ? u.pageStartExtra : u.gapBefore) + u.h;
    }
    return total;
  };

  const closePage = () => {
    if (cur.length > 0) pages.push(cur);
    cur = [];
    used = 0;
  };

  const startFresh = (index: number) => {
    const hasLeadingZero = pendingZero.length > 0;
    // A zero-height unit still renders its first-child wrapper, so the next
    // block's CSS top margin (gapBefore) is NOT suppressed by :first-child.
    const freshSingle = units[index].pageStartExtra + units[index].h
      + (hasLeadingZero ? units[index].gapBefore : 0);
    const withZero = hasLeadingZero ? [...pendingZero, index] : [index];
    pendingZero = [];
    if (!fits(freshSingle, budgetAt(pages.length))) {
      // Oversized on a fresh page: emit alone so the next unit starts another
      // page instead of being appended to overflowing content.
      pages.push(withZero);
      return;
    }
    cur = withZero;
    used = freshSingle;
  };

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.unitKind === 'break') {
      if (cur.length > 0) closePage();
      continue;
    }
    if (u.breakBefore && cur.length > 0) closePage();
    if (u.h <= 0) {
      if (cur.length === 0) {
        pendingZero.push(i);
        continue;
      }
      // A zero-height structural unit (e.g. an empty nested repeat child) can
      // still contribute its top margin inside its parent item. Charge that
      // margin; if it cannot fit, carry the unit to the next page where a
      // leading wrapper's margin is suppressed (:first-child).
      if (u.gapBefore > 0) {
        if (fits(used + u.gapBefore, budgetAt(pages.length))) {
          used += u.gapBefore;
          cur.push(i);
        } else {
          closePage();
          pendingZero.push(i);
        }
      } else {
        cur.push(i);
      }
      continue;
    }

    if (cur.length === 0) {
      startFresh(i);
      continue;
    }

    const pageBudget = budgetAt(pages.length);
    const afterCost = u.gapBefore + u.h;
    if (fits(used + afterCost, pageBudget)) {
      used += afterCost;
      cur.push(i);
      continue;
    }

    // Overflow on a page with content. Find the trailing keep-with-next chain.
    let keepFrom = cur.length;
    while (keepFrom > 0 && units[cur[keepFrom - 1]].keepWithNext) keepFrom--;
    // Never move the whole page away: keep at least its first content unit so
    // no empty page is emitted and the same units can never loop.
    if (keepFrom === 0) keepFrom = 1;

    // Carry the longest feasible suffix of the trailing keep chain with unit i
    // onto the next page (full chain first, then shorter suffixes).
    const nextBudget = budgetAt(pages.length + 1);
    let carryFrom = -1;
    let carriedCost = 0;
    for (let s = keepFrom; s < cur.length; s++) {
      const cost = freshCost([...cur.slice(s), i]);
      if (fits(cost, nextBudget)) {
        carryFrom = s;
        carriedCost = cost;
        break;
      }
    }

    if (carryFrom >= 0) {
      pages.push(cur.slice(0, carryFrom)); // carryFrom >= 1 ⇒ non-empty prefix
      cur = [...cur.slice(carryFrom), i];
      used = carriedCost;
      continue;
    }

    // Chain does not fit the next page: keep the current page as-is and put
    // unit i on a fresh page (alone if it cannot fit there either).
    closePage();
    startFresh(i);
  }

  if (cur.length > 0) pages.push(cur);
  else if (pendingZero.length > 0 && pages.length > 0) pages[pages.length - 1].push(...pendingZero);
  return pages;
}

/** Fold a block title's height into the first non-break content unit (even
 *  when that unit already carries a nested block's title height). Returns the
 *  same array for chaining. */
export function foldBlockTitle<T extends PaginationUnit>(units: T[], titleH: number): T[] {
  if (titleH > 0) {
    const target = units.find(u => u.unitKind !== 'break');
    if (target) {
      target.h += titleH;
      target.titleOn = true;
    }
  }
  return units;
}

/** Reserve the repeated title height on every unit that can open a later
 *  chunk. Only the FIRST non-break unit carries THIS block's title in `h`
 *  (nested block titles may mark later units `titleOn` too); it must not get
 *  the page-start extra again, while every later unit does. */
export function reserveRepeatedTitles<T extends PaginationUnit>(units: T[], titleH: number): T[] {
  if (titleH > 0) {
    let skippedCarrier = false;
    for (const u of units) {
      if (u.unitKind === 'break') continue;
      if (!skippedCarrier) {
        skippedCarrier = true;
        continue;
      }
      u.pageStartExtra += titleH;
    }
  }
  return units;
}
