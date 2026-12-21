import { parseSearchTags } from '@gabriel/ui-kit';
import { excludedDependencyLineNames, type BudgetModel, type ComputedBudgetLine } from './calc';
import type { CostReportModel, CostRow } from './costReport';
import type { BudgetSettings } from '../../types';
import { formatMoney, formatPercent } from './format';
import { budgetGroupRollup } from './model';
import { RATE_REVIEW_FILTER_TAG, type BudgetReviewStatus } from './priceReview';

/**
 * The Budget sheet's flattened row models (roadmap 334 phase 2 + 342 + 349).
 * One builder per view feeds the grid, the display-only row filter and the
 * unit tests — the component never re-derives row text. Both views share the
 * same band/search/collapse contract (`SheetRowBase`).
 */
export type BudgetRowKind = 'category' | 'account' | 'line' | 'markup';
export type CostGridRowKind = 'category' | 'account' | 'line' | 'unallocated';

/** The fields every sheet row must expose so filter/collapse work unchanged. */
export interface SheetRowBase extends Record<string, string> {
  key: string;
  kind: string;
  id: string;
  /** Ancestor ids (bands) — the filter keeps a band when a child matches. */
  catId: string;
  accId: string;
  /** `'1'` when the band actually has child rows (the disclosure chevron is
   *  only shown then — roadmap 340 follow-up). Always `''` for leaves. */
  hasChildren: string;
  /** Everything a filter tag may match (never the raw money strings). */
  searchText: string;
  item: string;
}

/**
 * Copy contract (roadmap 403): every data column key holds a spreadsheet-ready
 * raw value — numbers/IDs/names with no currency symbols, grouping commas or
 * prose — so whole-table copy and TSV round-trip into Excel/Numbers/Sheets.
 * Money amounts are decimal display units with two places (`(cents/100).toFixed(2)`);
 * signed variance keeps the engine sign (positive = under budget, negative =
 * over); percent is the engine's 0–100 value with one decimal (no `%` sign).
 * Formatted display strings live in the companion `*Display` fields and are
 * passed to Glide as `displayData` by the grids.
 */
export interface BudgetGridRow extends SheetRowBase {
  kind: BudgetRowKind;
  qty: string;
  unit: string;
  rate: string;
  x: string;
  cur: string;
  curSymbol: string;
  /** Line: applied fringe names (incl. group-derived). Band: raw base-currency fringe amount (decimal). */
  fringes: string;
  fringesDisplay: string;
  groups: string;
  /** Raw amount in the line currency (lines) or base currency (bands/markups). */
  total: string;
  totalDisplay: string;
  /** `'1'` when excluded by this version's section/custom group scenario. */
  excluded: string;
  /** Short reason + recorded-spend flag for excluded rows (display only). */
  exclusionDisplay: string;
  /** Included line referencing an excluded line's effective total (disclosure). */
  dependencyDisplay: string;
  /** Compact exclusion presentation (status chip text, reason, spend, total note). */
  excludedStatus: string;
  excludedReason: string;
  excludedSpend: string;
  excludedTotalNote: string;
}

export interface CostGridRow extends SheetRowBase {
  kind: CostGridRowKind;
  /** The budget line edited by the ETC/reason cells ('' on bands). */
  lineId: string;
  /** `'1'` when ETC is an explicit override, not the computed remainder. */
  hasEtc: string;
  /** `'1'` for an out-of-budget category and its children. */
  notInBudget: string;
  /** `'1'` when excluded in this version (section or custom group). */
  excluded: string;
  exclusionDisplay: string;
  budget: string;
  budgetDisplay: string;
  actual: string;
  actualDisplay: string;
  committed: string;
  committedDisplay: string;
  /** Editable seed on lines; raw numeric ETC on band/unallocated rows. */
  etc: string;
  etcDisplay: string;
  /** Resolved ETC in integer cents (the no-op guard for inline edits). */
  etcCents: string;
  efc: string;
  efcDisplay: string;
  /** Signed raw variance (positive = under, negative = over, zero = 0.00). */
  variance: string;
  /** Human wording ("On budget", "↓ £500 under", …) for the grid cell only. */
  varianceDisplay: string;
  varianceTone: '' | 'good' | 'bad';
  /** Raw percent (0–100, one decimal, no % sign). */
  percent: string;
  percentDisplay: string;
  reason: string;
}

/** Spreadsheet-ready raw money value from integer cents. */
function rawMoney(cents: number): string {
  return (cents / 100).toFixed(2);
}

function itemLabel(number: string | undefined, name: string): string {
  return number ? `${number}  ${name}` : name;
}

function lineTotalLabel(line: ComputedBudgetLine, settings: BudgetSettings): string {
  return formatMoney(line.localTotalCents, { ...settings, currencySymbol: line.currencySymbol });
}

const norm = (parts: (string | undefined | null)[]) => parts.filter(Boolean).join(' ').toLowerCase();

/** Flatten the computed model into grid rows (category → account → line, then
 *  markups). `focusCategoryId` narrows to one category like the rail. */
export function buildBudgetRows(
  model: BudgetModel,
  focusCategoryId: string | null,
  settings: BudgetSettings,
  reviewStatus?: BudgetReviewStatus | null,
): BudgetGridRow[] {
  const units = model.budget.units || [];
  const groups = model.budget.groups || [];
  const unitName = (id: string) => units.find(u => u.id === id)?.name || '';
  const namesById = (ids: string[] | undefined, list: { id: string; name: string }[]) =>
    (ids || []).map(id => list.find(x => x.id === id)?.name || '').filter(Boolean).join(', ');
  /** Roadmap 411 — the shared read model drives the rate-review filter tag so
   *  the sheet, the toolbar count and the review modal agree on the same set. */
  const rateReviewIds = new Set(reviewStatus?.pricing.needsReviewLineIds ?? []);
  const sectionName = (kind: string) => {
    const group = (model.budget.groups || []).find(item => budgetGroupRollup(item.id) === kind);
    return group?.name || kind;
  };
  const lineExclusion = (line: ComputedBudgetLine): string => {
    if (line.included) return '';
    const reasons = line.exclusionReasons.join(' · ');
    const spend = line.excludedWithSpend
      ? ` · ${formatMoney(line.recordedSpendCents, settings)} recorded spend`
      : '';
    return `${reasons}${spend}`;
  };
  const excludedLineDetail = (line: ComputedBudgetLine) => {
    if (line.included) return { status: '', reason: '', spend: '', totalNote: '' };
    const symbolSettings = { ...settings, currencySymbol: line.currencySymbol };
    const reason = line.exclusionReasons.join(' · ') || 'Excluded in this version';
    const spend = line.excludedWithSpend ? `${formatMoney(line.recordedSpendCents, settings)} recorded spend` : '';
    return {
      status: 'Excluded',
      reason,
      spend,
      totalNote: `${formatMoney(line.localTotalCents, symbolSettings)} estimate · ${formatMoney(0, symbolSettings)} included`,
    };
  };

  const out: BudgetGridRow[] = [];
  for (const cat of model.categories) {
    if (focusCategoryId && cat.category.id !== focusCategoryId) continue;
    const catText = norm([cat.category.number, cat.category.name]);
    const sectionExcluded = !cat.inBudget;
    const sectionReason = sectionExcluded ? `${sectionName(cat.category.group)} excluded` : '';
    out.push({
      key: `cat:${cat.category.id}`, kind: 'category', id: cat.category.id,
      catId: cat.category.id, accId: '',
      hasChildren: cat.accounts.length > 0 ? '1' : '',
      searchText: norm([catText, sectionReason]),
      item: itemLabel(cat.category.number, cat.category.name),
      qty: '', unit: '', rate: '', x: '', cur: '', curSymbol: '',
      fringes: rawMoney(cat.fringeCents),
      fringesDisplay: formatMoney(cat.fringeCents, settings),
      groups: '',
      total: rawMoney(cat.totalCents),
      totalDisplay: formatMoney(cat.totalCents, settings),
      excluded: sectionExcluded ? '1' : '',
      exclusionDisplay: sectionExcluded ? 'Excluded' : '',
      dependencyDisplay: '',
      excludedStatus: sectionExcluded ? 'Excluded' : '',
      excludedReason: sectionExcluded ? sectionReason : '',
      excludedSpend: '',
      excludedTotalNote: sectionExcluded ? 'Excluded in this version' : '',
    });
    for (const acc of cat.accounts) {
      const accText = norm([cat.category.number, cat.category.name, acc.account.number, acc.account.name]);
      out.push({
        key: `acc:${acc.account.id}`, kind: 'account', id: acc.account.id,
        catId: cat.category.id, accId: acc.account.id,
        hasChildren: acc.lines.length > 0 ? '1' : '',
        searchText: norm([accText, sectionReason]),
        item: itemLabel(acc.account.number, acc.account.name),
        qty: '', unit: '', rate: '', x: '', cur: '', curSymbol: '',
        fringes: rawMoney(acc.fringeCents),
        fringesDisplay: formatMoney(acc.fringeCents, settings),
        groups: '',
        total: rawMoney(acc.totalCents),
        totalDisplay: formatMoney(acc.totalCents, settings),
        excluded: sectionExcluded ? '1' : '',
        exclusionDisplay: sectionExcluded ? 'Excluded' : '',
        dependencyDisplay: '',
        excludedStatus: sectionExcluded ? 'Excluded' : '',
        excludedReason: sectionExcluded ? sectionReason : '',
        excludedSpend: '',
        excludedTotalNote: sectionExcluded ? 'Excluded in this version' : '',
      });
      for (const line of acc.lines) {
        const unit = unitName(line.line.unit);
        // Applied fringes from the canonical engine (direct + group-derived),
        // matching the line's fringe total and CSV/report output.
        const fringeNames = line.fringes.map(fringe => fringe.name).join(', ');
        const groupNames = namesById(line.line.groups, groups);
        const exclusionDisplay = lineExclusion(line);
        const exclusionDetail = excludedLineDetail(line);
        const dependencyNames = excludedDependencyLineNames(model, line);
        const dependencyDisplay = dependencyNames.length > 0
          ? `Uses excluded: ${dependencyNames.join(', ')}`
          : '';
        out.push({
          key: `line:${line.line.id}`, kind: 'line', id: line.line.id,
          catId: cat.category.id, accId: acc.account.id,
          hasChildren: '',
          searchText: norm([
            catText, accText, line.line.description, line.line.notes, unit,
            line.currency, fringeNames, groupNames, exclusionDisplay, exclusionDetail.status,
            exclusionDetail.reason, exclusionDetail.spend, dependencyDisplay,
            rateReviewIds.has(line.line.id) ? RATE_REVIEW_FILTER_TAG : '',
          ]),
          item: line.line.description,
          qty: String(line.qty),
          unit,
          rate: (line.rateCents / 100).toFixed(2),
          x: String(line.multiplier),
          cur: line.currency,
          curSymbol: line.currencySymbol,
          fringes: fringeNames,
          fringesDisplay: fringeNames,
          groups: groupNames,
          total: rawMoney(line.localTotalCents),
          totalDisplay: lineTotalLabel(line, settings),
          excluded: line.included ? '' : '1',
          exclusionDisplay: exclusionDisplay ? `Excluded · ${exclusionDisplay}` : '',
          dependencyDisplay,
          excludedStatus: exclusionDetail.status,
          excludedReason: exclusionDetail.reason,
          excludedSpend: exclusionDetail.spend,
          excludedTotalNote: exclusionDetail.totalNote,
        });
      }
    }
  }
  for (const markup of model.markups) {
    const signed = markup.sign * markup.cents;
    const item = `${markup.markup.name} — ${markup.markup.calc === 'percent' ? `${markup.markup.percent || 0}%` : 'flat'}`;
    out.push({
      key: `markup:${markup.markup.id}`, kind: 'markup', id: markup.markup.id,
      catId: '', accId: '',
      hasChildren: '',
      searchText: norm([markup.markup.name, item]),
      item,
      qty: '', unit: '', rate: '', x: '', cur: '', curSymbol: '',
      fringes: '', fringesDisplay: '', groups: '',
      total: rawMoney(signed),
      totalDisplay: formatMoney(signed, settings),
      excluded: '', exclusionDisplay: '',
      dependencyDisplay: '',
      excludedStatus: '', excludedReason: '', excludedSpend: '', excludedTotalNote: '',
    });
  }
  return out;
}

/** Roadmap 407 — zero variance is stated explicitly as "On budget" (not an
 *  ambiguous dash), and non-zero variance uses the canonical money formatter. */
export function varianceLabel(cents: number, settings: BudgetSettings): string {
  if (cents === 0) return 'On budget';
  return cents > 0
    ? `↓ ${formatMoney(cents, settings)} under`
    : `↑ ${formatMoney(-cents, settings)} over`;
}

function costAmounts(row: CostRow, settings: BudgetSettings) {
  return {
    budget: rawMoney(row.budgetCents),
    budgetDisplay: formatMoney(row.budgetCents, settings),
    actual: rawMoney(row.actualCents),
    actualDisplay: formatMoney(row.actualCents, settings),
    committed: rawMoney(row.committedCents),
    committedDisplay: formatMoney(row.committedCents, settings),
    // Raw numeric ETC on every row (bands carry the computed aggregate) so
    // whole-table copy stays spreadsheet-ready; the line cell still uses it as
    // its editable seed and renders etcDisplay.
    etc: rawMoney(row.etcCents),
    etcDisplay: formatMoney(row.etcCents, settings),
    etcCents: String(row.etcCents),
    efc: rawMoney(row.efcCents),
    efcDisplay: formatMoney(row.efcCents, settings),
    variance: rawMoney(row.varianceCents),
    varianceDisplay: varianceLabel(row.varianceCents, settings),
    varianceTone: row.varianceCents > 0 ? 'good' as const : row.varianceCents < 0 ? 'bad' as const : '' as const,
    percent: row.percentUsed.toFixed(1),
    percentDisplay: formatPercent(row.percentUsed, 1),
    reason: row.etcReason || '',
    hasEtc: row.etcOverride ? '1' : '',
  };
}

/** Flatten `computeCostReport` into the same sheet contract as the Budget
 *  rows (category → account → line, plus the two Unallocated buckets). */
export function buildCostRows(
  report: CostReportModel,
  focusCategoryId: string | null,
  settings: BudgetSettings = report.settings,
): CostGridRow[] {
  const out: CostGridRow[] = [];
  for (const cat of report.categories) {
    if (focusCategoryId && cat.categoryId !== focusCategoryId) continue;
    const notInBudget = cat.inBudget ? '' : '1';
    const catText = norm([cat.number, cat.name, notInBudget ? 'not in budget' : '']);
    out.push({
      key: `cat:${cat.categoryId}`, kind: 'category', id: cat.categoryId,
      catId: cat.categoryId, accId: '',
      hasChildren: cat.accounts.length > 0 ? '1' : '',
      searchText: catText,
      item: itemLabel(cat.number, cat.name) + (notInBudget ? ' (not in budget)' : ''),
      lineId: '', notInBudget,
      excluded: notInBudget ? '1' : '',
      exclusionDisplay: notInBudget ? 'Excluded' : '',
      ...costAmounts(cat.row, settings),
    });
    for (const acc of cat.accounts) {
      const accText = norm([catText, acc.number, acc.name]);
      out.push({
        key: `acc:${acc.accountId}`, kind: 'account', id: acc.accountId,
        catId: cat.categoryId, accId: acc.accountId,
        hasChildren: acc.lines.length > 0 || !!acc.unallocated ? '1' : '',
        searchText: accText,
        item: itemLabel(acc.number, acc.name),
        lineId: '', notInBudget,
        excluded: notInBudget ? '1' : '',
        exclusionDisplay: notInBudget ? 'Excluded' : '',
        ...costAmounts(acc.row, settings),
      });
      for (const line of acc.lines) {
        const lineId = line.lineId || '';
        const lineOut = line.inBudget ? '' : '1';
        const spendFlag = line.excludedWithSpend
          ? ` · ${formatMoney(line.actualCents + line.committedCents, settings)} recorded spend`
          : '';
        const reason = line.exclusionReasons?.length ? `${line.exclusionReasons.join(' · ')}${spendFlag}` : 'Excluded';
        out.push({
          key: lineId ? `line:${lineId}` : line.key, kind: 'line', id: lineId,
          catId: cat.categoryId, accId: acc.accountId,
          hasChildren: '',
          searchText: norm([accText, line.name, line.line?.notes, line.etcReason, lineOut ? reason : '']),
          item: line.name,
          lineId, notInBudget: lineOut || notInBudget,
          excluded: lineOut ? '1' : (notInBudget ? '1' : ''),
          exclusionDisplay: lineOut ? `Excluded · ${reason}` : (notInBudget ? 'Excluded' : ''),
          ...costAmounts(line, settings),
        });
      }
      if (acc.unallocated) {
        out.push({
          key: `unalloc:${acc.accountId}`, kind: 'unallocated', id: '',
          catId: cat.categoryId, accId: acc.accountId,
          hasChildren: '',
          searchText: norm([accText, 'unallocated']),
          item: 'Unallocated',
          lineId: '', notInBudget,
          excluded: notInBudget ? '1' : '',
          exclusionDisplay: notInBudget ? 'Excluded' : '',
          ...costAmounts(acc.unallocated, settings),
        });
      }
    }
  }
  if (report.unallocated) {
    out.push({
      key: 'unallocated:project', kind: 'unallocated', id: '',
      catId: '', accId: '',
      hasChildren: '',
      searchText: 'unallocated project',
      item: 'Unallocated (project)',
      lineId: '', notInBudget: '',
      excluded: '', exclusionDisplay: '',
      ...costAmounts(report.unallocated, settings),
    });
  }
  return out;
}

/**
 * Display-only row filter (roadmap 342): comma tags AND together over the
 * category/account/line text. A band stays when it OR any descendant matches,
 * a child stays when it OR an ancestor band matches — never reorders rows.
 */
export function filterBudgetRows<T extends SheetRowBase>(rows: T[], query: string): T[] {
  const tags = parseSearchTags(query).map(t => t.toLowerCase());
  if (tags.length === 0) return rows;
  const matches = (row: T) => tags.every(tag => row.searchText.includes(tag));

  const matchedCats = new Set<string>();
  const matchedAccs = new Set<string>();
  const descendantsByCat = new Map<string, boolean>();
  const descendantsByAcc = new Map<string, boolean>();
  for (const row of rows) {
    if (!matches(row)) continue;
    if (row.kind === 'category') matchedCats.add(row.id);
    else if (row.kind === 'account') {
      matchedAccs.add(row.id);
      if (row.catId) matchedCats.add(row.catId);
    } else if (row.kind === 'line' || row.kind === 'unallocated') {
      if (row.catId) descendantsByCat.set(row.catId, true);
      if (row.accId) descendantsByAcc.set(row.accId, true);
    }
  }
  return rows.filter(row => {
    if (matches(row)) return true;
    if (row.kind === 'category') return descendantsByCat.get(row.id) === true;
    if (row.kind === 'account') return descendantsByAcc.get(row.id) === true || matchedCats.has(row.catId);
    if (row.kind === 'line' || row.kind === 'unallocated') return matchedCats.has(row.catId) || matchedAccs.has(row.accId);
    return false;
  });
}

/** View-only collapse (roadmap 340): drop children of collapsed bands. */
export function collapseBudgetRows<T extends SheetRowBase>(
  rows: T[],
  collapsedCategories: ReadonlySet<string>,
  collapsedAccounts: ReadonlySet<string>,
): T[] {
  return rows.filter(row => {
    if (row.kind === 'category') return true;
    if (row.catId && collapsedCategories.has(row.catId)) return false;
    if (row.kind === 'account') return true;
    return !row.accId || !collapsedAccounts.has(row.accId);
  });
}

/**
 * Roadmap 401 — map a row key that is NOT visible in the collapsed grid to
 * the visible collapsed heading that hides it (`cat:` / `acc:` key), or null
 * when the row is filtered out / deleted / unknown. Shared by the Budget and
 * Cost Report grids for BOTH local selection reconciliation (collapse keeps
 * focus on the heading) and peer shadow-activity markers. A filtered row
 * deliberately has no anchor, so a hidden peer target never lands on a
 * neighbouring account.
 */
export function collapsedRowAnchorLookup<T extends SheetRowBase>(
  rowsBeforeCollapse: readonly T[],
  collapsedCategories: ReadonlySet<string>,
  collapsedAccounts: ReadonlySet<string>,
): (rowKey: string) => string | null {
  const byKey = new Map(rowsBeforeCollapse.map(row => [row.key, row]));
  return (rowKey: string) => {
    const row = byKey.get(rowKey);
    if (!row || row.kind === 'category') return null;
    if (row.catId && collapsedCategories.has(row.catId)) return `cat:${row.catId}`;
    if (row.kind !== 'account' && row.accId && collapsedAccounts.has(row.accId)) return `acc:${row.accId}`;
    return null;
  };
}
/** Roadmap 401 — Budget/Cost peer-selection scopes include the ACTIVE BUDGET
 *  VERSION: duplicate versions share chart ids and line ids (copy-on-write
 *  clone), so a version-less scope would let a peer outline land on the same
 *  line id in a different version. Same version on both clients → same scope;
 *  different version → no highlight at all. */
export function budgetGridPresenceScope(mode: 'detail' | 'cost', versionId: string): string {
  return `budget:${mode}:${versionId}`;
}

/** Sticky ancestor row indexes for the Budget sheet (RM-472): category first,
 *  then account, for the current top visible row. Rows are the visible
 *  (filtered/collapsed) sequence; missing/hidden ancestors are skipped. */
/**
 * Smooth push-out lookup for the Budget sheet's sticky headers (RM-472): the
 * next category or account header row after a pinned row pushes it up as it
 * reaches the pinned band. Returns undefined when no sibling follows.
 */
export function stickyBudgetRowPush(
  rows: readonly Pick<BudgetGridRow, 'kind'>[],
  pinnedRow: number,
): number | undefined {
  const pinned = rows[pinnedRow];
  if (!pinned || (pinned.kind !== 'category' && pinned.kind !== 'account')) return undefined;
  for (let index = pinnedRow + 1; index < rows.length; index++) {
    const row = rows[index];
    if (row.kind === 'category') return index;
    if (pinned.kind === 'account' && row.kind === 'account') return index;
  }
  return undefined;
}

export function stickyBudgetRowAncestors(
  rows: readonly Pick<BudgetGridRow, 'kind' | 'id' | 'catId' | 'accId'>[],
  topRow: number,
): number[] {
  const top = rows[topRow];
  if (!top) return [];
  const out: number[] = [];
  const catId = top.kind === 'category' ? top.id : top.catId;
  if (catId) {
    const catIndex = rows.findIndex(r => r.kind === 'category' && r.id === catId);
    if (catIndex >= 0) out.push(catIndex);
  }
  if (top.kind !== 'category') {
    const accId = top.kind === 'account' ? top.id : top.accId;
    if (accId) {
      const accIndex = rows.findIndex(r => r.kind === 'account' && r.id === accId);
      if (accIndex >= 0 && !out.includes(accIndex)) out.push(accIndex);
    }
  }
  return out;
}
