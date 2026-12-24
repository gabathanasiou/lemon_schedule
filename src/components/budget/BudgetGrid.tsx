import React from 'react';
import type { DataEditorProps, GridCell } from '@glideapps/glide-data-grid';
import { kitActionFieldCell } from '@gabriel/ui-kit/glide-controls';
import { glideColumnStoreKey, type RecordEdit, type RecordEditOutcome } from '@gabriel/ui-kit';
import type { EntityItem } from '../EntityDropdown';
import type { BudgetDefinitionKind } from './BudgetDefinitionEditor';
import { InlineGlideTable, type InlineGlideCellAnchor, type InlineGlideColumn, type InlineGlideEdit } from '../InlineGlideTable';
import { textCell, disclosureGlyphCell, multiActionFieldCell } from '../../lib/glideCells';
import { notifyGlideLocalChange } from '../../lib/glideFlash';
import { useGlideColumnWidths } from '../../lib/glideColumns';
import { ContextMenuItem } from '../ContextMenu';
import { buildBudgetRows, budgetGridPresenceScope, collapseBudgetRows, collapsedRowAnchorLookup, filterBudgetRows, stickyBudgetRowAncestors, stickyBudgetRowPush, type BudgetGridRow } from '../../lib/budget/gridRows';
import { formatMoney } from '../../lib/budget/format';
import { pickBudgetRowAfterDelete } from '../../lib/budget/lineSelection';
import type { BudgetModel, ComputedBudgetLine } from '../../lib/budget/calc';
import type { BudgetReviewStatus } from '../../lib/budget/priceReview';
import type { BudgetLine, BudgetLineSource, BudgetSettings, Project } from '../../types';
import { buildFormulaLineRefLabels, evaluateFormula, type LineRefProperty } from '../../lib/budget/formula';
import { applyRelativeOperator, parseAbsoluteDraft, parseRelativeDraft, replaceCellToken } from '../../lib/relativeExpression';
import { formulaHighlights } from '../../lib/budget/formulaHighlights';
import { buildFormulaLineRefTargets, type FormulaLineRefsContext } from '../../lib/budget/formulaLinePicker';
import { lineLinkQtyContext, scheduleSourceDescription, scheduleSourceKey } from '../../lib/budget/scheduleSync';
import type { LineDialogTab } from '../../lib/budget/lineDialog';
import { budgetQtyState } from '../../lib/budget/lineQty';
import { isBudgetLineResetField, planBudgetLineCellReset } from '../../lib/budget/cellReset';
import { fringeAssignment } from '../../lib/budget/fringes';
import { budgetGroupRollup } from '../../lib/budget/model';
import { budgetBandTheme } from './budgetBandTheme';
import { buildFormulaBook } from '../../lib/budget/formulaBook';
import { groupDotColor } from './GroupColorDot';
import {
  FORMULA_FIELD_LABEL, FORMULA_FIELD_PLACEHOLDER, formulaFieldErrorCode, previewFormulaDraft,
  FORMULA_FIELD_KEY, isFormulaFieldKey,
} from '../../lib/budget/formulaEntry';
import { BUDGET_COLUMN_LAYOUT } from '../../lib/budget/columnLayout';
import {
  BUDGET_HEADER_MEMBER_SET, resolveCurrentBudgetHeaderLayout, resolveCurrentGlideVisibleKeys,
} from '../../lib/budget/headerSpan';
import { useSupabaseAuth } from '../../lib/supabase/auth';
import {
  buildScheduleLinkOptions, scheduleSourceDisplayLabel,
  type ScheduleLinkEditorConfig,
} from './ScheduleLinkField';
import { FormulaTooltip } from './FormulaTooltip';
import { useResponsiveBudgetColumns } from './useResponsiveBudgetColumns';
import type { GlideViewRestore, GlideViewState } from '../../lib/glideViewState';
import {
  collapsedAccountIds, collapsedCategoryIds, isAccountCollapsed, isCategoryCollapsed,
  toggleAccountCollapse, toggleCategoryCollapse,
} from './sheetCollapse';

/** One semantic edit from the budget grid (already translated from a Glide
 *  cell edit), committed by the view in one undo entry. */
export interface BudgetGridCommit {
  kind: 'line' | 'category' | 'account';
  id: string;
  /** Stable grid row key (`line:<id>`, `acc:<id>`, `cat:<id>`) — lets the
   *  view anchor validation feedback near the rejected cell. */
  rowKey: string;
  colKey: string;
  value: string;
  /** Inline formula overlay commit (expression without the entry prefix);
   *  present even when clearing. Kept separate from numeric parsing. */
  formula?: string;
  /** Structured schedule-link choice from the Qty `@` overlay (canonical
   *  BudgetLineSource or 'unlink'), never numeric/formula text. */
  scheduleLink?: BudgetLineSource | 'unlink';
  /** Deliberate single-cell Delete/Backspace/Clear (roadmap 442): the view
   *  applies the canonical reset patch instead of parsing `value`. */
  reset?: boolean;
  /** Picker commit in the stable-id key space (known ids + raw create text);
   *  pasted/typed names omit it. */
  valueKind?: 'id';
}

const EDITABLE = new Set(['item', 'qty', 'unit', 'rate', 'x', 'cur', 'fringes', 'groups']);
/** Formula error cells show the canonical error code instead of a plausible 0. */
const FORMULA_ERROR_THEME = { textDark: '#b91c1c', textMedium: '#b91c1c', textLight: '#b91c1c' };
/** Roadmap 437 — referenced property → the sheet column that shows it. */
const FORMULA_HIGHLIGHT_COLUMN: Record<LineRefProperty, string> = {
  Qty: 'qty', Rate: 'rate', Mult: 'x', Total: 'total',
};
/** Glide blends a highlight-region colour into the cell fill and strokes the
 *  ring at full opacity — turn the opaque palette background (the saturated
 *  hue shared with the formula editor token) into a clear tint, never a
 *  near-white wash, so cell text stays readable while the colour matches. */
function formulaHighlightTint(color: string, alpha = 0.32): string {
  const match = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return color;
  const hex = Number.parseInt(match[1], 16);
  return `rgba(${(hex >> 16) & 255}, ${(hex >> 8) & 255}, ${hex & 255}, ${alpha})`;
}

/** First character capitalized; source descriptions keep their own casing. */
function capitalizeSourceLabel(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return text;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function scheduleDayCount(count: number): string {
  return `${count} ${count === 1 ? 'day' : 'days'}`;
}

/** Roadmap 437 — a referenced target is only painted while its cell honestly
 *  shows the referenced value: Total is the pre-fringe base (skip cells with
 *  fringes, whose painted total includes them), and unresolved `#REF!`/
 *  `#CYCLE!` targets (or an errored Total) stay unhighlighted. */
function formulaHighlightTargetVisible(computed: ComputedBudgetLine, property: LineRefProperty): boolean {
  if (property === 'Total') {
    if (computed.localTotalCents !== computed.localBaseCents) return false;
    if (computed.errors.some(error => error.startsWith('Line total'))) return false;
    const codes = [
      formulaFieldErrorCode(computed.errors, 'qty'),
      formulaFieldErrorCode(computed.errors, 'rate'),
      formulaFieldErrorCode(computed.errors, 'x'),
    ];
    return !codes.some(code => code === '#REF!' || code === '#CYCLE!');
  }
  const field = property === 'Qty' ? 'qty' : property === 'Rate' ? 'rate' : 'x';
  const code = formulaFieldErrorCode(computed.errors, field);
  return code !== '#REF!' && code !== '#CYCLE!';
}

/**
 * The editable budget detail sheet — the shared `InlineGlideTable` recipe with
 * category/account headers expanded in place (`docs/BUDGETING-SURFACES.md` §2).
 * Cells use the shared painted pickers/entity dropdowns (unit, currency,
 * fringes, groups); there is no second grid engine.
 */
export function BudgetGrid({
  model, project, readOnly, focusCategoryId, filter, reviewStatus, onFilterCounts, viewEpoch = 0, projectId,
  onCommit, onUnpinLine, onUnlinkLine, onOpenLine, onOpenNode, onAddAccount, onQuickAddLine, onQuickAddAccountLine, onQuickAddLineBelow, onQuickAddLastLine,
  onBulkAddLines, onDuplicateLine,
  onDeleteCategory, onDeleteAccount, onDeleteLine, onDeleteMarkup, onOpenMarkup, onEditDefinition,
  viewRestore, onViewChange, onRestoreCell, onRegisterCellAnchor, onBeginRangeBatch, onEndRangeBatch, viewMenuPortalTarget,
}: {
  model: BudgetModel;
  /** Project read for schedule source health (LINK_QTY) and line refs. */
  project?: Project;
  /** Scope for the user's saved column widths (per project, per sheet). */
  projectId: string;
  readOnly: boolean;
  onBeginRangeBatch?: () => void;
  onEndRangeBatch?: () => void;
  focusCategoryId: string | null;
  /** Display-only row filter (roadmap 342) — comma tags AND-match. */
  filter: string;
  /** Shared freshness + pricing read model (roadmap 411) — drives the
   *  `#rate-review` filter tag so sheet and toolbar agree. */
  reviewStatus?: BudgetReviewStatus | null;
  /** Reports visible (filtered) vs all sheet rows for the toolbar count. */
  onFilterCounts?: (shown: number, total: number) => void;
  /** Bumped by the rail on every category pick (unfold-all re-render even when
   *  the focused category is unchanged). */
  viewEpoch?: number;
  onCommit: (commits: BudgetGridCommit[]) => void;
  onUnpinLine: (id: string) => void;
  /** Layered Delete on a live linked Qty: unlink keeping the effective qty. */
  onUnlinkLine?: (id: string, keepQty: number) => void;
  onOpenLine: (line: BudgetLine, tab?: LineDialogTab) => void;
  onOpenNode: (kind: 'category' | 'account', id: string) => void;
  onAddAccount: (categoryId: string) => void;
  /** Category row "+": add a line directly (no modal). Returns the line id. */
  onQuickAddLine: (categoryId: string) => string | null;
  /** Account row context "Add line": add directly (no modal). Returns the line id. */
  onQuickAddAccountLine: (accountId: string) => string;
  /** Line row "Add line below" / Shift+Enter on a line: insert directly below the anchor in its account. Returns the line id. */
  onQuickAddLineBelow: (anchorLineId: string) => string | null;
  /** Shift+Enter with nothing focused: append to the sheet's last account. */
  onQuickAddLastLine: () => string | null;
  /** Context-menu "Add line…": ask a count, create N lines in one batch. */
  onBulkAddLines: (kind: 'category' | 'account', id: string) => void;
  onDuplicateLine: (lineId: string) => void;
  onDeleteCategory: (id: string) => void;
  onDeleteAccount: (id: string) => void;
  /** Confirms and deletes a line; resolves true only when the delete landed. */
  onDeleteLine: (id: string) => Promise<boolean>;
  onDeleteMarkup: (id: string) => void;
  /** Opens the shared markup editor (roadmap 410). */
  onOpenMarkup: (id: string) => void;
  /** Opens the shared fringe/group definition editor from a sheet picker row
   *  (roadmap 449) without selecting/closing the cell picker. */
  onEditDefinition?: (kind: BudgetDefinitionKind, id: string) => Promise<RecordEditOutcome>;
  viewRestore?: GlideViewRestore | null;
  onViewChange?: (state: GlideViewState) => void;
  viewMenuPortalTarget?: HTMLElement | null;
  /** Moves focus/selection to a row key + column key after a confirmed row delete. */
  onRestoreCell?: (rowKey: string, colKey: string) => void;
  /** Registers the cell/grid rect resolver so BudgetView can anchor floating
   *  validation feedback near a rejected cell. */
  onRegisterCellAnchor?: (anchor: InlineGlideCellAnchor | null) => void;
}) {
  const units = model.budget.units || [];
  const currencies = model.budget.currencies || [];
  const fringes = model.budget.fringes || [];
  const groups = model.budget.groups || [];
  const settings = model.settings;
  /** Item 362 — the user's column widths win over the fill sizing. */
  const [columnWidths, , resetColumnWidths, setAllColumnWidths] = useGlideColumnWidths(`lemon_schedule_glide_cols_budget_${projectId}`);
  const hasSavedWidths = Object.keys(columnWidths).length > 0;
  const responsive = useResponsiveBudgetColumns({ layout: BUDGET_COLUMN_LAYOUT });
  const responsiveKeys = React.useMemo(() => responsive.columns.map(column => column.key), [responsive.columns]);
  const auth = useSupabaseAuth();
  const userId = auth.account?.id ?? 'local';
  const gridPresenceScope = budgetGridPresenceScope('detail', model.version.id);
  /** Same 402 store key InlineGlideTable's column view reads — used on demand
   *  in getCellContent so a reorder/hide made inside the child grid is seen
   *  immediately by the heading span fallback (R3 review). */
  const columnStorageKey = React.useMemo(
    () => glideColumnStoreKey({ userId, projectId, gridKey: gridPresenceScope }),
    [userId, projectId, gridPresenceScope],
  );

  /** View-only disclosure state lives in the module sets; this revision bump
   *  re-renders the flattened rows (never a project/undo write). */
  const [viewRev, bumpView] = React.useReducer((x: number) => x + 1, 0);
  const toggleCategory = React.useCallback((id: string) => {
    toggleCategoryCollapse(id);
    bumpView();
  }, []);
  const toggleAccount = React.useCallback((id: string) => {
    toggleAccountCollapse(id);
    bumpView();
  }, []);

  /** One builder feeds the grid + the filter (`lib/budget/gridRows.ts`). */
  const allRows = React.useMemo(
    () => buildBudgetRows(model, focusCategoryId, settings, reviewStatus),
    [model, focusCategoryId, settings, reviewStatus],
  );
  const filteredRows = React.useMemo(() => filterBudgetRows(allRows, filter), [allRows, filter]);
  const rows = React.useMemo(
    () => collapseBudgetRows(filteredRows, collapsedCategoryIds(), collapsedAccountIds()),
    // viewRev/viewEpoch are the mutation signals for the module-level collapse
    // sets (local toggle vs rail-driven unfold-all).
    [filteredRows, viewRev, viewEpoch],
  );
  /** Whole-table copy scope (403 + 407): the grid receives the current view
   *  rows (text row filter + collapsed bands + category focus applied).
   *  `filtered`/`totalRowCount`, `hiddenByCollapse` and the category-focus
   *  label disclose every narrowing so hidden rows are never omitted silently.
   *  `copyAllColumns` carries the FULL canonical layout (before responsive
   *  hiding) so Copy all data columns includes width-hidden optional columns. */
  const focusLabel = React.useMemo(() => {
    if (!focusCategoryId) return undefined;
    const category = model.categories.find(c => c.category.id === focusCategoryId)?.category;
    return category ? [category.number, category.name].filter(Boolean).join(' ') : undefined;
  }, [model, focusCategoryId]);
  /** Whole-sheet row count before the category focus (disclosure only). */
  const focusTotalRowCount = React.useMemo(
    () => (focusCategoryId ? buildBudgetRows(model, null, settings, reviewStatus).length : allRows.length),
    [focusCategoryId, model, settings, reviewStatus, allRows.length],
  );
  const hiddenByCollapse = Math.max(0, filteredRows.length - rows.length);
  const copyFilter = React.useMemo(() => ({
    filtered: Boolean(filter.trim()),
    totalRowCount: allRows.length,
    ...(hiddenByCollapse > 0 ? { hiddenByCollapse } : {}),
    ...(focusLabel ? { focusLabel, focusTotalRowCount } : {}),
  }), [filter, allRows.length, hiddenByCollapse, focusLabel, focusTotalRowCount]);
  const copyProps = {
    copyFilter,
    copyAllColumns: responsive.allColumns,
  };

  const onFilterCountsRef = React.useRef(onFilterCounts);
  onFilterCountsRef.current = onFilterCounts;
  React.useEffect(() => {
    onFilterCountsRef.current?.(filteredRows.length, allRows.length);
  }, [filteredRows.length, allRows.length]);

  const rowMeta = React.useMemo(() => new Map(rows.map((r, i) => [i, r])), [rows]);
  /** Roadmap 401 — a row hidden by a collapsed band maps to that visible
   *  heading (never a filtered-out sibling); used for peer hidden-activity
   *  hints and local selection reconciliation on collapse. */
  const collapsedRowAnchor = React.useMemo(
    () => collapsedRowAnchorLookup(filteredRows, collapsedCategoryIds(), collapsedAccountIds()),
    // viewRev/viewEpoch are the mutation signals for the module-level collapse sets.
    [filteredRows, viewRev, viewEpoch],
  );

  const rowsRef = React.useRef(rows);
  rowsRef.current = rows;
  /** RM-472: category + account headers stay pinned under the column header
   *  while scrolling their children; the next sibling replaces the previous
   *  pinned row (host-provided stable row indexes). */
  const stickyRowAncestors = React.useCallback(
    (topRow: number) => stickyBudgetRowAncestors(rowsRef.current as unknown as BudgetGridRow[], topRow),
    [],
  );
  /** RM-472 smooth push-out: the next category/account header pushes the
   *  previous pinned sibling out as it reaches the band. */
  const stickyRowPush = React.useCallback(
    (pinnedRow: number) => stickyBudgetRowPush(rowsRef.current as unknown as BudgetGridRow[], pinnedRow),
    [],
  );
  const hoveredRowKeyRef = React.useRef<string | null>(null);
  const viewStateRef = React.useRef<GlideViewState | null>(null);
  const [pendingDelete, setPendingDelete] = React.useState<{
    deletedKey: string;
    accountId: string;
    colKey: string;
    beforeRows: { key: string; kind: string; accId?: string }[];
  } | null>(null);
  const handleRowHover = React.useCallback((rowIndex: number | null) => {
    hoveredRowKeyRef.current = rowIndex != null ? rowsRef.current[rowIndex]?.key ?? null : null;
  }, []);
  const handleViewChange = React.useCallback((state: GlideViewState) => {
    viewStateRef.current = state;
    onViewChange?.(state);
  }, [onViewChange]);

  const commit = React.useCallback((edits: InlineGlideEdit[]) => {
    const commits: BudgetGridCommit[] = [];
    for (const edit of edits) {
      const row = rowMeta.get(edit.row);
      if (!row || row.kind === 'markup') continue;
      if (row.kind !== 'line' && edit.colKey !== 'item') continue;
      const commit: BudgetGridCommit = { kind: row.kind, id: row.id, rowKey: row.key, colKey: edit.colKey, value: edit.value };
      if (edit.formula !== undefined) commit.formula = edit.formula;
      if (edit.scheduleLink !== undefined) commit.scheduleLink = edit.scheduleLink;
      if (edit.reset) commit.reset = true;
      if (edit.valueKind) commit.valueKind = edit.valueKind;
      commits.push(commit);
    }
    if (commits.length > 0) onCommit(commits);
  }, [rowMeta, onCommit]);

  /** Alt+Shift+Enter (duplicate) / Alt+Delete (delete) row chords: LINE rows
   *  only; category/account/markup rows are never duplicated/deleted wholesale
   *  here (their explicit context actions still exist). Delete goes through
   *  BudgetView's existing confirmation flow. */
  const duplicateRow = React.useCallback((rowIndex: number) => {
    if (readOnly) return;
    const row = rowMeta.get(rowIndex);
    if (!row || row.kind !== 'line') return;
    onDuplicateLine(row.id);
  }, [readOnly, rowMeta, onDuplicateLine]);
  const deleteRow = React.useCallback(async (rowIndex: number) => {
    if (readOnly) return;
    const row = rowMeta.get(rowIndex);
    if (!row || row.kind !== 'line') return;
    const colKey = viewStateRef.current?.selection?.colKey || 'item';
    const beforeRows = rowsRef.current.map(r => ({ key: r.key, kind: r.kind, accId: r.accId }));
    const deleted = await onDeleteLine(row.id);
    if (!deleted) return;
    setPendingDelete({ deletedKey: row.key, accountId: row.accId, colKey, beforeRows });
  }, [readOnly, rowMeta, onDeleteLine]);

  /** After a confirmed line delete, move the selection to the next visible
   *  line in the same account (previous when it was the last line) in the
   *  same column. Cancel/locked never raises pendingDelete. */
  React.useEffect(() => {
    if (!pendingDelete) return;
    // Wait for the reducer's row update so we resolve against what is left.
    if (rows.some(row => row.key === pendingDelete.deletedKey)) return;
    const targetKey = pickBudgetRowAfterDelete({
      beforeRows: pendingDelete.beforeRows,
      afterRows: rows.map(row => ({ key: row.key, kind: row.kind, accId: row.accId })),
      deletedKey: pendingDelete.deletedKey,
      accountId: pendingDelete.accountId,
    });
    setPendingDelete(null);
    if (targetKey) onRestoreCell?.(targetKey, pendingDelete.colKey);
  }, [pendingDelete, rows, onRestoreCell]);

  const editors = React.useMemo(() => ({
    unit: { kind: 'enum' as const, options: units.map(u => u.name), placeholder: 'Unit' },
    cur: { kind: 'enum' as const, options: currencies.map(c => c.code), placeholder: 'Currency' },
    fringes: {
      kind: 'entity' as const,
      mode: 'multi' as const,
      displayMode: 'name' as const,
      allowFreeText: true,
      items: fringes.map(f => ({ id: f.id, name: f.name })),
      placeholder: 'Fringes',
    },
    groups: {
      kind: 'entity' as const,
      mode: 'multi' as const,
      displayMode: 'name' as const,
      allowFreeText: true,
      items: groups.map(g => ({ id: g.id, name: g.name })),
      placeholder: 'Groups',
    },
  }), [units, currencies, fringes, groups]);

  /** Per-line fringe editor (roadmap 338): every item's `detail` is the
   *  canonical computed contribution for THIS line (`computeBudget` →
   *  `computedLine.fringes[].cents`) plus the library definition. Never a
   *  re-derived fringe amount. */
  const computedByLineId = React.useMemo(() => {
    const map = new Map<string, ComputedBudgetLine>();
    for (const cat of model.categories) for (const acc of cat.accounts) for (const l of acc.lines) map.set(l.line.id, l);
    return map;
  }, [model]);
  const formulaEntries = React.useMemo(
    () => buildFormulaBook({
      globals: model.budget.globals,
      values: model.globals,
      errors: model.globalErrors,
      units: model.budget.units,
    }),
    [model.globals, model.globalErrors, model.budget.globals, model.budget.units],
  );
  /** Per-linked-line formula book with the shared LINK_QTY context (live
   *  count + source label). Valid in Qty/Rate/Mult; only offered when the
   *  line's schedule source is healthy. */
  const formulaEntriesByLinkedLine = React.useMemo(() => {
    const map = new Map<string, ReturnType<typeof buildFormulaBook>>();
    if (!project) return map;
    for (const line of model.version.lines) {
      const linkQty = lineLinkQtyContext(project, line, model.quantities);
      if (!linkQty.offer) continue;
      map.set(line.id, buildFormulaBook({
        globals: model.budget.globals,
        values: model.globals,
        errors: model.globalErrors,
        linkQty,
      }));
    }
    return map;
  }, [model.globals, model.globalErrors, model.budget.globals, model.version.lines, model.quantities, project]);
  /** Line-reference picker targets (ALL version lines, including filtered /
   *  hidden ones) with account context and current resolved property values
   *  (Qty / Rate in major units / Mult / Total) and field errors. */
  const lineRefTargets = React.useMemo(() => {
    const accountInfo = new Map<string, { number: string; name: string }>();
    for (const account of model.budget.accounts || []) {
      accountInfo.set(account.id, { number: account.number, name: account.name });
    }
    const propsFor = (line: { id: string }) => {
      const computed = computedByLineId.get(line.id);
      if (!computed) return undefined;
      const qtyError = formulaFieldErrorCode(computed.errors, 'qty');
      const rateError = formulaFieldErrorCode(computed.errors, 'rate');
      const multError = formulaFieldErrorCode(computed.errors, 'x');
      const totalOverflow = computed.errors.find(error => error.startsWith('Line total'));
      const totalError = qtyError || rateError || multError || totalOverflow || undefined;
      const errors = {
        ...(qtyError ? { qty: qtyError } : {}),
        ...(rateError ? { rate: rateError } : {}),
        ...(multError ? { mult: multError } : {}),
        ...(totalError ? { total: totalError } : {}),
      };
      return {
        ...(qtyError ? {} : { qty: computed.qty }),
        ...(rateError ? {} : { rate: computed.rateCents / 100 }),
        ...(multError ? {} : { mult: computed.multiplier }),
        ...(totalError ? {} : { total: computed.localBaseCents / 100 }),
        ...(Object.keys(errors).length > 0 ? { errors } : {}),
      };
    };
    return buildFormulaLineRefTargets(
      model.version.lines,
      accountId => accountInfo.get(accountId),
      propsFor,
    );
  }, [model.budget.accounts, model.version.lines, computedByLineId]);
  const lineRefLabels = React.useMemo(() => buildFormulaLineRefLabels(lineRefTargets), [lineRefTargets]);

  /** RM437: the currently visible sheet columns in the grid's own order
   *  (personal 402 layout included) — read from the same store key the grid
   *  writes so hover/glyph indexes and highlight ranges line up immediately. */
  const currentVisibleColumnKeys = React.useCallback((): string[] => {
    const gridKeys = new Set(responsive.columns.map(column => column.key));
    return resolveCurrentGlideVisibleKeys({ specs: responsive.specs, storageKey: columnStorageKey })
      .filter(key => gridKeys.has(key));
  }, [responsive.columns, responsive.specs, columnStorageKey]);

  /** RM437: the Σ cell under the pointer (row key + column key) and the live
   *  inline formula draft. Both are ephemeral view state — selection is never
   *  touched and nothing is written to the project. */
  const [hoveredFormulaCell, setHoveredFormulaCell] = React.useState<{ rowKey: string; colKey: string } | null>(null);
  const [selectedFormulaCell, setSelectedFormulaCell] = React.useState<{ rowKey: string; colKey: string } | null>(null);
  const [editingFormula, setEditingFormula] = React.useState<{ lineId: string; colKey: string; expression: string } | null>(null);

  /** The stored formula for a cell — the same derivation as `rowTooltip`. */
  const formulaForCell = React.useCallback((row: { kind?: string; id?: string }, key: string): string | null => {
    if (row.kind !== 'line' || !row.id || !isFormulaFieldKey(key)) return null;
    const computed = computedByLineId.get(row.id);
    if (computed?.fixedFee && (key === 'qty' || key === 'x')) return null;
    return computed?.line[FORMULA_FIELD_KEY[key]] || null;
  }, [computedByLineId]);

  const handleGlyphHover = React.useCallback((cell: { row: number; col: number } | null) => {
    const clear = () => setHoveredFormulaCell(prev => (prev === null ? prev : null));
    if (!cell) { clear(); return; }
    const row = rows[cell.row];
    const colKey = currentVisibleColumnKeys()[cell.col];
    // Only a formula cell shows a Σ; pin/link/lock glyph hovers highlight
    // nothing. Unresolved/stale row or column indexes clear the highlight.
    if (!row || !colKey || !formulaForCell(row, colKey)) { clear(); return; }
    setHoveredFormulaCell(prev => (
      prev && prev.rowKey === row.key && prev.colKey === colKey ? prev : { rowKey: row.key, colKey }
    ));
  }, [rows, currentVisibleColumnKeys, formulaForCell]);

  const hoveredFormula = React.useMemo(() => {
    if (!hoveredFormulaCell) return null;
    const row = rows.find(candidate => candidate.key === hoveredFormulaCell.rowKey);
    return row ? formulaForCell(row, hoveredFormulaCell.colKey) : null;
  }, [hoveredFormulaCell, rows, formulaForCell]);

  /** RM437: the keyboard-selected/active cell's stored formula highlights its
   *  referenced targets just like hovering the Σ glyph (no tooltip). */
  const handleCurrentCellChange = React.useCallback((cell: { row: number; colKey: string } | null) => {
    const clear = () => setSelectedFormulaCell(prev => (prev === null ? prev : null));
    if (!cell) { clear(); return; }
    const row = rows[cell.row];
    if (!row || !formulaForCell(row, cell.colKey)) { clear(); return; }
    setSelectedFormulaCell(prev => (
      prev && prev.rowKey === row.key && prev.colKey === cell.colKey ? prev : { rowKey: row.key, colKey: cell.colKey }
    ));
  }, [rows, formulaForCell]);

  const selectedFormula = React.useMemo(() => {
    if (!selectedFormulaCell) return null;
    const row = rows.find(candidate => candidate.key === selectedFormulaCell.rowKey);
    return row ? formulaForCell(row, selectedFormulaCell.colKey) : null;
  }, [selectedFormulaCell, rows, formulaForCell]);

  React.useEffect(() => {
    if (!readOnly) return;
    setEditingFormula(prev => (prev === null ? prev : null));
  }, [readOnly]);

  /** RM437: referenced target cells in matching per-reference colours. Live
   *  inline editing wins over Σ hover, which wins over the selected cell's
   *  formula; every target is mapped against the visible rows/columns and
   *  skipped when hidden or not honestly shown. */
  const highlightRegions = React.useMemo<NonNullable<DataEditorProps['highlightRegions']>>(() => {
    const expression = editingFormula?.expression || hoveredFormula || selectedFormula;
    if (!expression) return [];
    const highlights = formulaHighlights(expression, lineRefLabels);
    if (highlights.length === 0) return [];
    const colIndexByKey = new Map(currentVisibleColumnKeys().map((key, index) => [key, index]));
    const rowIndexByLineId = new Map<string, number>();
    rows.forEach((row, index) => { if (row.kind === 'line') rowIndexByLineId.set(row.id, index); });
    const out: NonNullable<DataEditorProps['highlightRegions']>[number][] = [];
    const seen = new Set<string>();
    for (const item of highlights) {
      const pairKey = `${item.lineId}\u0000${item.property}`;
      if (seen.has(pairKey)) continue;
      const colKey = FORMULA_HIGHLIGHT_COLUMN[item.property];
      if (!colKey) continue;
      const x = colIndexByKey.get(colKey);
      const y = rowIndexByLineId.get(item.lineId);
      if (x == null || y == null) continue;
      const computed = computedByLineId.get(item.lineId);
      if (!computed || !formulaHighlightTargetVisible(computed, item.property)) continue;
      seen.add(pairKey);
      out.push({
        // Same saturated palette hue as the editor token's background; the
        // opaque ring + tinted fill stay readable on white/light surfaces.
        color: formulaHighlightTint(item.backgroundColor),
        range: { x, y, width: 1, height: 1 },
        style: 'solid',
      });
    }
    return out;
  }, [editingFormula, hoveredFormula, selectedFormula, lineRefLabels, currentVisibleColumnKeys, rows, computedByLineId]);

  /** Canonical schedule-source catalog (Production days / Cast / Crew /
   *  Locations / Elements) with live counts for the Qty `@` overlay. */
  const scheduleLinkOptions = React.useMemo(
    () => (project ? buildScheduleLinkOptions(project, model.quantities) : []),
    [project, model.quantities],
  );

  const cellLabels = React.useCallback((rowIndex: number, key: string) => {
    if (key !== 'groups') return;
    const row = rowMeta.get(rowIndex);
    if (row?.kind !== 'line') return;
    return computedByLineId.get(row.id)?.line.groups?.flatMap(id => {
      const group = groups.find(g => g.id === id);
      return group?.name ? [{ name: group.name, color: groupDotColor(group.color) }] : [];
    });
  }, [rowMeta, computedByLineId, groups]);

  const clearCell = React.useCallback((rowIndex: number, key: string) => {
    if (readOnly) return false;
    const row = rowMeta.get(rowIndex);
    if (!row) return false;
    // Structural band headings keep their number/name and identifiers: a
    // single-cell clear on a category/account row is consumed as a no-op.
    if (row.kind === 'category' || row.kind === 'account') return key === 'item';
    if (row.kind !== 'line') return false;
    const computed = computedByLineId.get(row.id);
    if (!computed) return false;
    const line = computed.line;
    const notifyReset = () => notifyGlideLocalChange({
      exclude: [{ rowKey: row.key, colKey: key }],
    });
    if (key === 'qty') {
      const { mode, qty } = budgetQtyState(line, computed);
      // Layered single-cell Delete: formula → pin/live (handled by the formula
      // editor path) → pinned unpins → live linked unlinks keeping the current
      // charged qty as manual → manual resets to 0.
      if (mode === 'pinned') { notifyReset(); onUnpinLine(line.id); return true; }
      if (mode === 'linked') { notifyReset(); onUnlinkLine?.(line.id, qty); return true; }
      if (mode !== 'manual') return true;
      if (line.qty === 0 && line.qtyOverride == null) return true;
      notifyReset();
      commit([{ row: rowIndex, colKey: key, value: '0' }]);
      return true;
    }
    if (!isBudgetLineResetField(key)) return false;
    const resetPatch = planBudgetLineCellReset(line, key, { units });
    if (!resetPatch) return true;
    if (key === 'rate' || key === 'x') {
      // Preserve the existing validated numeric/formula replacement path
      // (rate override protection included); blank edits/pastes stay invalid.
      notifyReset();
      commit([{ row: rowIndex, colKey: key, value: key === 'x' ? '1' : '0' }]);
      return true;
    }
    notifyReset();
    onCommit([{ kind: 'line', id: row.id, rowKey: row.key, colKey: key, value: '', reset: true }]);
    return true;
  }, [readOnly, rowMeta, computedByLineId, units, onUnpinLine, onUnlinkLine, commit, onCommit]);

  /** Stored formula expression for range copy (works even on locked/read-only
   *  views): copying a formula cell yields `=expression` so pasting onto a
   *  formula-capable target keeps the formula instead of its computed number. */
  const getCellFormula = React.useCallback((rowIndex: number, colKey: string) => {
    if (!isFormulaFieldKey(colKey)) return undefined;
    const row = rowMeta.get(rowIndex);
    if (!row || row.kind !== 'line') return undefined;
    const computed = computedByLineId.get(row.id);
    const formula = computed?.line?.[FORMULA_FIELD_KEY[colKey]];
    return formula || undefined;
  }, [rowMeta, computedByLineId]);

  const getEditorCfg = React.useCallback((rowIndex: number, colKey: string, multiSelected = false) => {
    if (isFormulaFieldKey(colKey)) {
      // Locked/read-only sheets never expose the inline formula editor.
      if (readOnly) return undefined;
      const row = rowMeta.get(rowIndex);
      if (!row || row.kind !== 'line') return undefined;
      const computed = computedByLineId.get(row.id);
      const line = computed?.line;
      if (!line) return undefined;
      // Fixed-fee deals charge Rate once: Qty and Mult are inactive (= 1).
      if (computed?.fixedFee && (colKey === 'qty' || colKey === 'x')) return undefined;
      const field = colKey;
      // Preserve main's existing rate-override lock (no numeric or formula
      // editing from the sheet; the line dialog's Formulas tab still does it).
      // A stored rateFormula stays inspectable/editable even with an override.
      if (field === 'rate' && line.rateOverride != null && !line.rateFormula) return undefined;
      const formula = line[FORMULA_FIELD_KEY[field]];
      const linkQty = project ? lineLinkQtyContext(project, line, model.quantities) : undefined;
      // Line references work in Qty, Rate and Mult formulas; globals UI never
      // receives this picker context.
      const lineRefs: FormulaLineRefsContext = { field, targets: lineRefTargets, labels: lineRefLabels };
      const scheduleLink: ScheduleLinkEditorConfig | undefined = field === 'qty' && project
        ? {
            options: scheduleLinkOptions,
            ...(line.source ? {
              currentOptionId: scheduleSourceKey(line.source),
              currentLabel: scheduleSourceDisplayLabel(project, line.source),
              currentQty: computed?.qty ?? 0,
            } : { currentQty: computed?.qty ?? 0 }),
          }
        : undefined;
      const cellBaseValue = field === 'qty' ? (computed?.qty ?? line.qty)
        : field === 'rate' ? (computed?.rateCents ?? line.rateCents) / 100
          : (computed?.multiplier ?? line.multiplier);
      const cellBaseText = field === 'rate'
        ? formatMoney(Math.round(cellBaseValue * 100), { ...settings, decimals: 2, currencySymbol: computed?.currencySymbol || row.curSymbol || settings.currencySymbol })
        : String(field === 'qty' ? Math.round(cellBaseValue) : cellBaseValue);
      const baseEntries = (linkQty?.offer ? (formulaEntriesByLinkedLine.get(line.id) ?? formulaEntries) : formulaEntries)
        .filter(entry => entry.key.toUpperCase() !== 'CELL' && entry.key.toUpperCase() !== 'ME');
      const entriesWithCell = [
        { key: 'CELL', kind: 'context' as const, label: 'CELL', detail: `This cell — snapshot of ${cellBaseText}`, insert: 'CELL', value: cellBaseValue },
        { key: 'ME', kind: 'context' as const, label: 'ME', detail: `This cell — alias of CELL (${cellBaseText})`, insert: 'ME', value: cellBaseValue },
        ...baseEntries,
      ];
      return {
        kind: 'formula' as const,
        formula: formula || undefined,
        entries: entriesWithCell,
        ariaLabel: `${FORMULA_FIELD_LABEL[field]} formula`,
        placeholder: FORMULA_FIELD_PLACEHOLDER[field],
        lineRefs,
        units: model.budget.units,
        ...(scheduleLink ? { scheduleLink } : {}),
        // RM437: live formula references paint matching target cells while
        // the inline editor is open; null (invalid draft / closed) clears them.
        onFormulaPreviewChange: (expression: string | null) => {
          setEditingFormula(prev => {
            if (!expression || !expression.trim()) {
              return prev && prev.lineId === line.id && prev.colKey === field ? null : prev;
            }
            if (prev && prev.lineId === line.id && prev.colKey === field && prev.expression === expression) return prev;
            return { lineId: line.id, colKey: field, expression };
          });
        },
        relativeDirectTrigger: field !== 'x',
        absoluteMathBase: 0,
        relativeBase: !formula ? cellBaseValue : undefined,
        relativeBaseLabel: cellBaseText,
        preview: (draft: string) => {
          const absolute = parseAbsoluteDraft(draft);
          if (absolute) {
            if (!absolute.rhs) return null;
            const base = field === 'qty' ? (computed?.qty ?? line.qty)
              : field === 'rate' ? (computed?.rateCents ?? line.rateCents) / 100
                : (computed?.multiplier ?? line.multiplier);
            const result = evaluateFormula(absolute.rhs, { ...model.globals, CELL: base, ME: base }, {
              globalErrors: model.globalErrors,
              resolveLineRef: (id, prop) => {
                const dep = computedByLineId.get(id);
                if (!dep) return { error: '#REF!' };
                const p = String(prop).toLowerCase();
                const value = p === 'qty' ? dep.qty : p === 'rate' ? dep.rateCents / 100 : p === 'mult' ? dep.multiplier : dep.localBaseCents / 100;
                return Number.isFinite(value) ? { value } : { error: '#REF!' };
              },
            });
            if (result.error) return { result: result.error, detail: '', error: result.error };
            const next = field === 'rate' ? Math.max(0, result.value) : result.value;
            const moneySettings = { ...settings, currencySymbol: computed?.currencySymbol || row.curSymbol || settings.currencySymbol };
            if (!Number.isFinite(next) || next < 0) return { result: 'Invalid result', detail: '', error: 'Invalid result' };
            const shown = field === 'rate' ? formatMoney(Math.round(next * 100), { ...moneySettings, decimals: 2 })
              : String(field === 'qty' ? Math.round(next) : next);
            return { result: `Replace with ${shown}`, detail: '' };
          }
          const relative = parseRelativeDraft(draft);
          if (relative) {
            const base = field === 'qty' ? (computed?.qty ?? line.qty)
              : field === 'rate' ? (computed?.rateCents ?? line.rateCents) / 100
                : (computed?.multiplier ?? line.multiplier);
            const moneySettings = { ...settings, currencySymbol: computed?.currencySymbol || row.curSymbol || settings.currencySymbol };
            const baseShown = field === 'rate'
              ? formatMoney(Math.round(base * 100), { ...moneySettings, decimals: 2 })
              : String(field === 'qty' ? Math.round(base) : base);
            // No operand typed yet: stay calm, no red error while selecting an operator.
            if (!relative.rhs) {
              return { result: baseShown, detail: '', equation: { left: baseShown, right: '', result: baseShown } };
            }
            const rhs = evaluateFormula(relative.rhs, { ...model.globals, CELL: base, ME: base }, {
              globalErrors: model.globalErrors,
              resolveLineRef: (id, prop) => {
                const dep = computedByLineId.get(id);
                if (!dep) return { error: '#REF!' };
                const p = String(prop).toLowerCase();
                const value = p === 'qty' ? dep.qty : p === 'rate' ? dep.rateCents / 100 : p === 'mult' ? dep.multiplier : dep.localBaseCents / 100;
                return Number.isFinite(value) ? { value } : { error: '#REF!' };
              },
            });
            if (rhs.error) return { result: rhs.error, error: rhs.error, equation: { left: baseShown, right: '', result: baseShown } };
            const rawNext = applyRelativeOperator(base, relative.operator, rhs.value);
            const next = rawNext !== null && field === 'rate' ? Math.max(0, rawNext) : rawNext;
            if (next === null || next < 0) return { result: 'Invalid result', error: 'Invalid result', equation: { left: baseShown, right: '', result: baseShown } };
            const shownValue = field === 'rate'
              ? formatMoney(Math.round(next * 100), { ...moneySettings, decimals: 2 })
              : String(field === 'qty' ? Math.round(next) : next);
            return {
              result: shownValue,
              detail: '',
              equation: { left: baseShown, right: '', result: shownValue },
            };
          }
          return previewFormulaDraft(field, draft, {
          globals: { ...model.globals, CELL: cellBaseValue, ME: cellBaseValue },
          globalErrors: model.globalErrors,
          lines: model.version.lines,
          quantities: model.quantities,
          units: model.budget.units,
          project,
          line,
          lineId: line.id,
          lineRefLabels,
          linkQty,
          settings,
          currencySymbol: computed?.currencySymbol || row.curSymbol || settings.currencySymbol,
          });
        },
      };
    }
    if (colKey !== 'fringes' && colKey !== 'groups') return editors[colKey as keyof typeof editors];
    const row = rowMeta.get(rowIndex);
    if (!row || row.kind !== 'line') {
      return colKey === 'fringes' ? undefined : editors.groups;
    }
    const computedLine = computedByLineId.get(row.id);
    const line = computedLine?.line;
    // Picker-launched shared definition edit (roadmap 449): only id-keyed
    // pickers expose it; multi-cell ranges, locked surfaces, disabled rows and
    // rollup groups opt out.
    const definitionEditRecord = (kind: BudgetDefinitionKind): RecordEdit<EntityItem> | undefined => {
      if (!onEditDefinition || readOnly || multiSelected) return undefined;
      return (item: EntityItem) => {
        if (item.disabled) return undefined;
        if (kind === 'group' && budgetGroupRollup(item.id) !== null) return undefined;
        return {
          label: `Edit shared ${kind}: ${item.name}`,
          open: () => onEditDefinition(kind, item.id),
        };
      };
    };
    if (colKey === 'groups') {
      return {
        kind: 'entity' as const,
        mode: 'multi' as const,
        displayMode: 'name' as const,
        resolveBy: 'id' as const,
        seedValue: (line?.groups || []).join(', '),
        allowFreeText: true,
        placeholder: 'Groups',
        editRecord: definitionEditRecord('group'),
        items: groups.map(g => ({ id: g.id, name: g.name })),
      };
    }
    const centsById = new Map((computedLine?.fringes || []).map(f => [f.id, f.cents]));
    return {
      kind: 'entity' as const,
      mode: 'multi' as const,
      displayMode: 'name' as const,
      resolveBy: 'id' as const,
      seedValue: (computedLine?.fringes || []).map(f => f.id).join(', '),
      allowFreeText: true,
      placeholder: 'Fringes',
      panelWidth: 'min(400px, calc(100vw - 16px))',
      renderItem: (item: EntityItem) => (
        <>
          <span data-fringe-name className="min-w-0 whitespace-normal [overflow-wrap:anywhere]">{item.name}</span>
          <span className="order-last ml-auto max-w-[45%] shrink-0 whitespace-normal text-right text-[11px] tabular-nums [overflow-wrap:anywhere] text-[color:var(--ui-text-muted)]">{item.detail}</span>
        </>
      ),
      editRecord: definitionEditRecord('fringe'),
      items: fringes.map(f => {
        const cents = centsById.get(f.id);
        const def = f.calc === 'percent'
          ? `${f.percent || 0}%`
          : f.calc === 'fixedPerUnit' ? `${formatMoney(f.amountCents || 0, settings)}/unit` : formatMoney(f.amountCents || 0, settings);
        const assignment = line ? fringeAssignment(f, line) : null;
        return {
          id: f.id,
          name: f.name,
          // Group-derived fringes are shown selected/locked in the picker; the
          // group owns them, so toggling them happens by editing line Groups.
          ...(assignment && assignment.groupIds.length > 0 ? { disabled: true } : {}),
          detail: cents != null ? `+ ${formatMoney(cents, settings)} · ${def}` : def,
        };
      }),
    };
  }, [rowMeta, computedByLineId, fringes, groups, settings, editors, readOnly, onEditDefinition, formulaEntries, formulaEntriesByLinkedLine, lineRefTargets, lineRefLabels, scheduleLinkOptions, model.globals, model.globalErrors, model.version.lines, model.quantities, project]);

  /** The (i) action + the same actions as right-click items. */
  const actionsFor = React.useCallback((row: BudgetGridRow, rowIndex: number): { label: string; run: () => void; danger?: boolean }[] => {
    if (readOnly) return [];
    if (row.kind === 'category') {
      return [
        { label: 'Add line', run: () => { onQuickAddLine(row.id); } },
        { label: 'Add multiple lines…', run: () => { void onBulkAddLines('category', row.id); } },
        { label: 'Edit category', run: () => onOpenNode('category', row.id) },
        { label: 'Add account', run: () => onAddAccount(row.id) },
        { label: 'Delete category', run: () => onDeleteCategory(row.id), danger: true },
      ];
    }
    if (row.kind === 'account') {
      return [
        { label: 'Add line', run: () => { onQuickAddAccountLine(row.id); } },
        { label: 'Add multiple lines…', run: () => { void onBulkAddLines('account', row.id); } },
        { label: 'Edit account', run: () => onOpenNode('account', row.id) },
        { label: 'Delete account', run: () => onDeleteAccount(row.id), danger: true },
      ];
    }
    if (row.kind === 'line') {
      return [
        { label: 'Line details', run: () => {
          const line = computedByLineId.get(row.id)?.line;
          if (line) onOpenLine(line);
        } },
        { label: 'Add line below', run: () => { onQuickAddLineBelow(row.id); } },
        { label: 'Add multiple lines…', run: () => { void onBulkAddLines('account', row.accId); } },
        { label: 'Duplicate line', run: () => onDuplicateLine(row.id) },
        { label: 'Delete line', run: () => { void deleteRow(rowIndex); }, danger: true },
      ];
    }
    return [
      { label: 'Edit markup', run: () => onOpenMarkup(row.id) },
      { label: 'Delete markup', run: () => onDeleteMarkup(row.id), danger: true },
    ];
  }, [readOnly, computedByLineId, onOpenNode, onAddAccount, onQuickAddLine, onQuickAddAccountLine, onQuickAddLineBelow, deleteRow, onOpenLine, onDuplicateLine, onDeleteCategory, onDeleteAccount, onDeleteMarkup, onOpenMarkup, onBulkAddLines]);

  /** The in-cell info lane is INSPECT/EDIT only (roadmap 335/416): its target
   *  is explicit per row kind, never the first context-menu action.
   *  Category/account rows open their node editor, line rows open the line
   *  editor; markup rows open the shared markup editor (roadmap 410). It lives
   *  in the item/description cell's trailing lane — there is no info column.
   *  Viewing details stays available in read-only (the modal opens read-only). */
  const infoForRow = React.useCallback((rowIndex: number) => {
    const row = rowMeta.get(rowIndex);
    if (!row) return null;
    if (row.kind === 'category') return { title: 'Edit category', onClick: () => onOpenNode('category', row.id) };
    if (row.kind === 'account') return { title: 'Edit account', onClick: () => onOpenNode('account', row.id) };
    if (row.kind === 'markup') return { title: 'Edit markup', onClick: () => onOpenMarkup(row.id) };
    if (row.kind === 'line') {
      const line = computedByLineId.get(row.id)?.line;
      return line ? { title: 'Line details', onClick: () => onOpenLine(line) } : null;
    }
    return null;
  }, [rowMeta, computedByLineId, onOpenNode, onOpenLine, onOpenMarkup]);

  /** Shift+Enter (roadmap 337/436): on a focused line insert directly below
   *  it in its account; with no focused row, fall back to a hovered line only;
   *  category/account/no-target keep the existing quick-add fallbacks. Returns
   *  the new row key so the grid can move the selection onto it. */
  const addRowFrom = React.useCallback((rowIndex: number | null): string | null => {
    if (readOnly) return null;
    let row = rowIndex == null ? undefined : rowMeta.get(rowIndex);
    if (!row && rowIndex == null && hoveredRowKeyRef.current) {
      const hovered = rowsRef.current.find(r => r.key === hoveredRowKeyRef.current);
      if (hovered?.kind === 'line') row = hovered;
    }
    if (row?.kind === 'category') {
      const id = onQuickAddLine(row.id);
      return id ? `line:${id}` : null;
    }
    if (row?.kind === 'account') return `line:${onQuickAddAccountLine(row.id)}`;
    if (row?.kind === 'line') {
      const id = onQuickAddLineBelow(row.id);
      return id ? `line:${id}` : null;
    }
    const id = onQuickAddLastLine();
    return id ? `line:${id}` : null;
  }, [readOnly, rowMeta, onQuickAddLine, onQuickAddAccountLine, onQuickAddLineBelow, onQuickAddLastLine]);

  /** Glyph cells are keyboard-activatable through `InlineGlideTable`'s
   *  `onCellActivated` (Enter/Space on the disclosure) — no arrow-key shortcut. */

  const rowTheme = React.useCallback((rowIndex: number) => {
    const row = rowMeta.get(rowIndex);
    if (!row) return undefined;
    const base = budgetBandTheme(row.kind);
    if (row.excluded !== '1') return base;
    // Excluded scenario rows stay visible, muted and recoverable.
    return {
      ...(base || {}),
      bgCell: base ? base.bgCell : '#f4f4f5',
      textDark: '#52525b',
      textMedium: '#52525b',
      textLight: '#6b7280',
    };
  }, [rowMeta]);

  const rowMenuItems = React.useCallback((rowIndex: number, close: () => void) => {
    const row = rowMeta.get(rowIndex);
    if (!row) return null;
    const actions = actionsFor(row, rowIndex);
    if (actions.length === 0) return null;
    return (
      <>
        {actions.map(action => (
          <ContextMenuItem
            key={action.label}
            variant={action.danger ? 'danger' : 'default'}
            onClick={() => { close(); action.run(); }}
          >
            {action.label}
          </ContextMenuItem>
        ))}
      </>
    );
  }, [rowMeta, actionsFor]);

  const getCellContent = React.useCallback((col: InlineGlideColumn, row: BudgetGridRow, rowIndex: number): GridCell => {
    const kind = row.kind;
    const isHeader = kind === 'category' || kind === 'account';
    const editable = !readOnly && kind === 'line' && EDITABLE.has(col.key);
    const computedLine = kind === 'line' ? computedByLineId.get(row.id) : undefined;
    const lineState = computedLine?.line;
    const lineErrors = computedLine?.errors;
    const formulaQty = !!lineState?.qtyFormula;
    const formulaRate = !!lineState?.rateFormula;
    const formulaX = !!lineState?.multiplierFormula;
    const qtyError = formulaFieldErrorCode(lineErrors, 'qty');
    const rateError = formulaFieldErrorCode(lineErrors, 'rate');
    const xError = formulaFieldErrorCode(lineErrors, 'x');
    const info = infoForRow(rowIndex);
    const infoAction = info ? { icon: 'info' as const, label: info.title, onActivate: info.onClick } : undefined;
    // Item 355: a band label flows across the empty cells to its right. Every
    // cell in the merged span reports the SAME action-field cell/range, so a
    // click anywhere on the heading (including the info lane at the span's
    // right edge) resolves the action and selects the span's first column.
    if (isHeader && BUDGET_HEADER_MEMBER_SET.has(col.key)) {
      // 402 personal layouts can reorder or hide columns. Paint the merged
      // heading only while the member columns still form a contiguous run in
      // the resolved visible order; otherwise paint the heading + info lane in
      // the FIRST visible member cell and blank structural cells in the rest
      // (never duplicate headings/actions — R3 review).
      const heading = resolveCurrentBudgetHeaderLayout({
        gridKeys: responsiveKeys,
        specs: responsive.specs,
        storageKey: columnStorageKey,
      });
      if (heading.mode === 'merged' && heading.span) {
        return kitActionFieldCell({
          value: row.item,
          displayValue: row.excluded === '1' && row.exclusionDisplay ? `${row.item} — ${row.exclusionDisplay}` : undefined,
          readonly: true,
          allowOverlay: false,
          align: 'left',
          span: heading.span,
          role: 'structural',
          action: infoAction,
        });
      }
      if (heading.mode === 'single' && heading.headingKey === col.key) {
        return kitActionFieldCell({
          value: row.item,
          displayValue: row.excluded === '1' && row.exclusionDisplay ? `${row.item} — ${row.exclusionDisplay}` : undefined,
          readonly: true,
          allowOverlay: false,
          align: 'left',
          role: 'structural',
          action: infoAction,
        });
      }
      return textCell('', { readonly: true, allowOverlay: false, role: 'structural' });
    }
    switch (col.key) {
      case 'disclosure':
        // No children → no chevron (a plain blank lane, not a dead control).
        if (row.hasChildren !== '1') return textCell('', { readonly: true, allowOverlay: false });
        if (kind === 'category') {
          return disclosureGlyphCell({
            expanded: !isCategoryCollapsed(row.id),
            label: `${isCategoryCollapsed(row.id) ? 'Expand' : 'Collapse'} ${row.item}`,
            onActivate: () => toggleCategory(row.id),
          });
        }
        if (kind === 'account') {
          return disclosureGlyphCell({
            expanded: !isAccountCollapsed(row.id),
            label: `${isAccountCollapsed(row.id) ? 'Expand' : 'Collapse'} ${row.item}`,
            onActivate: () => toggleAccount(row.id),
          });
        }
        return textCell('', { readonly: true, allowOverlay: false });
      case 'item':
        return kitActionFieldCell({
          value: row.item,
          displayValue: row.excluded === '1' && row.exclusionDisplay
            ? (row.excludedStatus ? `${row.excludedStatus} · ${row.item}` : `${row.item} — ${row.exclusionDisplay}`)
            : undefined,
          readonly: !editable,
          allowOverlay: editable,
          align: 'left',
          action: infoAction,
          themeOverride: kind === 'markup' ? { textDark: '#71717a', textLight: '#71717a' } : undefined,
        });
      case 'qty':
      case 'rate':
      case 'x': {
        const field = col.key;
        const fixedInactive = !!computedLine?.fixedFee && (field === 'qty' || field === 'x');
        const formula = fixedInactive ? false : field === 'qty' ? formulaQty : field === 'rate' ? formulaRate : formulaX;
        const error = field === 'qty' ? qtyError : field === 'rate' ? rateError : xError;
        const value = error || row[field];
        const align = field === 'rate' ? 'right' : 'center';
        const displayValue = field === 'rate' && !error && row.rate
          ? formatMoney(Math.round(Number(row.rate) * 100), { ...settings, decimals: 2, currencySymbol: row.curSymbol || settings.currencySymbol })
          : value;
        const qty = field === 'qty' && lineState && computedLine ? budgetQtyState(lineState, computedLine) : null;
        const icon = formula ? 'formula' : qty?.mode === 'pinned' ? 'pin' : qty?.mode === 'linked' ? 'link' : null;
        if (!lineState || !icon) {
          if (lineState && field === 'rate' && lineState.rateOverride != null && !error) {
            // Protected override without a formula: read-only Rate with a
            // trailing lock cue; hover explains how to change it, click opens
            // Line details → General. The numeric editor is never offered.
            return kitActionFieldCell({
              value,
              displayValue,
              readonly: true,
              allowOverlay: false,
              align: 'right',
              action: {
                icon: 'lock',
                label: 'Rate override · Change or clear it in Line details → General',
                onActivate: () => onOpenLine(lineState, 'general'),
              },
            });
          }
          const fixedField = !!computedLine?.fixedFee && (field === 'qty' || field === 'x');
          const writable = editable && !fixedField && !(field === 'rate' && lineState?.rateOverride != null);
          return textCell(value, { align, displayData: displayValue, readonly: !writable, allowOverlay: writable });
        }
        const scheduleQty = computedLine?.scheduleQty;
        const unitName = (id: string | undefined) => units.find(u => u.id === id)?.name || '';
        const sourceUnitName = unitName(computedLine?.sourceUnitId) || 'Day';
        const sourceQtyText = scheduleQty == null ? '' : `${scheduleQty} ${sourceUnitName}`;
        const conversionText = computedLine?.conversion
          ? `${scheduleQty ?? 0} ${sourceUnitName} → ${computedLine.qty} ${unitName(computedLine.conversion.toUnit)}`
          : '';
        const sameSourceUnit = !computedLine?.sourceUnitId || computedLine.sourceUnitId === lineState?.unit;
        const status = formula
          ? `${FORMULA_FIELD_LABEL[field]} formula`
          : (computedLine?.fixedFee && (field === 'qty' || field === 'x'))
            ? `Fixed fee — ${field === 'qty' ? 'Qty' : 'Mult'} stays 1`
            : icon === 'pin'
              ? `Pinned at ${row.qty}${scheduleQty == null ? '' : `, schedule ${sameSourceUnit ? scheduleQty : sourceQtyText}`}`
              : conversionText
                ? `Following schedule: ${conversionText}`
                : sameSourceUnit
                  ? 'Following schedule'
                  : `Following schedule: ${sourceQtyText} charged as ${computedLine?.qty ?? row.qty} ${unitName(lineState?.unit)}`;
        const tab = formula ? 'formulas' : 'schedule';
        return multiActionFieldCell({
          value, displayValue, align,
          // All Budget row action glyphs (Σ formula, link, pin) sit in the
          // trailing/right lane; only the data value keeps its alignment.
          placement: 'trailing',
          readonly: !editable,
          allowOverlay: editable,
          role: formula ? 'calculated' : undefined,
          themeOverride: error ? FORMULA_ERROR_THEME : undefined,
          actions: [{
            icon,
            label: `${status} / Open ${tab} for ${lineState.description || 'line'}`,
            tone: error ? 'danger' : 'neutral',
            onActivate: () => onOpenLine(lineState, tab),
          }],
        });
      }
      case 'cur':
        return textCell(row.cur, {
          readonly: !editable,
          allowOverlay: editable,
          align: 'center',
          displayData: row.cur ? [row.curSymbol, row.cur].filter(Boolean).join(' ') : '',
        });
      case 'unit':
        return textCell(row.unit, { readonly: !editable, allowOverlay: editable, align: 'center' });
      case 'fringes':
      case 'groups':
        return textCell(row[col.key], {
          readonly: !editable,
          allowOverlay: editable,
          displayData: col.key === 'fringes' ? row.fringesDisplay : row[col.key],
          role: kind === 'category' || kind === 'account' ? 'calculated' : undefined,
        });
      case 'total':
        return textCell(row.total, {
          readonly: true,
          allowOverlay: false,
          displayData: row.excluded === '1' ? `⊘ ${row.totalDisplay}` : row.totalDisplay,
          align: 'right',
          role: 'calculated',
        });
      default:
        return textCell(row[col.key] ?? '', { readonly: true, allowOverlay: false });
    }
  }, [readOnly, settings, toggleCategory, toggleAccount, computedByLineId, infoForRow, onOpenLine, responsiveKeys, responsive.specs, columnStorageKey]);

  if (model.categories.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-10 text-center">
        <div>
          <p className="text-sm font-semibold text-[color:var(--ui-text-strong)]">No categories yet</p>
          <p className="text-xs text-[color:var(--ui-text-muted)] mt-1">Add a category to start the chart of accounts.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col" data-budget-grid data-columns-visible={responsive.columns.length}>
      <InlineGlideTable
        {...copyProps}
        columns={responsive.columns}
        columnSpecs={responsive.specs}
        configurableColumns
        viewMenuPortalTarget={viewMenuPortalTarget}
        selectionKeepSelector="[data-budget-inspector='side'], [data-presence-anchor='toolbar:budget:settings']"
        rows={rows}
        getCellContent={getCellContent}
        cellLabels={cellLabels}
        onCommit={commit}
        onClearCell={clearCell}
        onDuplicateRow={duplicateRow}
        onDeleteRow={deleteRow}
        onBeginRangeBatch={onBeginRangeBatch}
        onEndRangeBatch={onEndRangeBatch}
        tooltipActivation="glyph"
        highlightRegions={highlightRegions}
        onGlyphHover={handleGlyphHover}
        onCurrentCellChange={handleCurrentCellChange}
        onRegisterCellAnchor={onRegisterCellAnchor}
        stickyRowAncestors={stickyRowAncestors}
        stickyRowPush={stickyRowPush}
        rowTooltip={(row, _index, key) => {
          if (row.excluded === '1' && (key === 'total' || key === 'item') && row.exclusionDisplay) {
            return (
              <div className="max-w-xs break-words rounded bg-[var(--ui-tooltip-bg)] px-2 py-1.5 text-xs text-[var(--ui-tooltip-text)] shadow" data-budget-exclusion-tooltip>
                {row.excludedTotalNote && <div className="font-medium">{row.excludedTotalNote}</div>}
                {row.excludedReason && <div className={row.excludedTotalNote ? 'mt-0.5 text-[11px] leading-4 opacity-90' : undefined}>{row.excludedReason}</div>}
                {row.excludedSpend && (
                  <div className="mt-0.5 text-[11px] font-medium leading-4 text-amber-600" data-budget-exclusion-spend>
                    {row.excludedSpend}
                  </div>
                )}
              </div>
            );
          }
          if (row.excluded !== '1' && key === 'total' && row.dependencyDisplay) {
            return (
              <div className="max-w-xs break-words rounded bg-[var(--ui-tooltip-bg)] px-2 py-1.5 text-xs text-[var(--ui-tooltip-text)] shadow" data-budget-dependency-tooltip>
                <div className="font-medium">{row.dependencyDisplay}</div>
                <div className="mt-0.5 text-[11px] leading-4 opacity-90">These values stay effective while the line is excluded.</div>
              </div>
            );
          }
          if (row.kind !== 'line' || !isFormulaFieldKey(key)) return null;
          const computed = computedByLineId.get(row.id);
          if (!computed) return null;
          const formula = formulaForCell(row, key);
          if (formula) {
            const refs = formulaHighlights(formula, lineRefLabels);
            const inexactTotal = refs.some(ref => {
              if (ref.property !== 'Total') return false;
              const target = computedByLineId.get(ref.lineId);
              return !!target && target.localTotalCents !== target.localBaseCents;
            });
            return <FormulaTooltip expression={formula} labels={lineRefLabels} units={model.budget.units} inexactTotal={inexactTotal} />;
          }
          if (key === 'rate' && computed.line.rateOverride != null) {
            return (
              <div className="max-w-xs break-words rounded bg-[var(--ui-tooltip-bg)] px-2 py-1.5 text-xs text-[var(--ui-tooltip-text)] shadow" data-budget-glyph-tooltip="rate-override">
                <div className="font-medium" data-glyph-tooltip-title>Rate override</div>
                <div className="mt-0.5 text-[11px] leading-4 opacity-90" data-glyph-tooltip-detail>Change or clear it in Line details → General</div>
              </div>
            );
          }
          if (key !== 'qty') return null;
          const qty = budgetQtyState(computed.line, computed);
          if (qty.mode !== 'linked' && qty.mode !== 'pinned') return null;
          const source = computed.line.source;
          if (!source) return null;
          const sourceLabel = capitalizeSourceLabel(project ? scheduleSourceDescription(project, source) : 'Schedule source');
          const scheduleCount = computed.scheduleQty ?? qty.scheduleQty ?? 0;
          const pinned = qty.mode === 'pinned';
          // The cell already shows the charged quantity; only a pinned value
          // that differs needs the live schedule count for comparison.
          const detail = pinned && qty.qty !== scheduleCount
            ? `${sourceLabel} (schedule ${scheduleDayCount(scheduleCount)})`
            : sourceLabel;
          return (
            <div
              className="max-w-sm break-words rounded bg-[var(--ui-tooltip-bg)] px-2 py-1.5 text-xs text-[var(--ui-tooltip-text)] shadow"
              data-budget-glyph-tooltip={pinned ? 'pin' : 'link'}
            >
              <div className="font-medium" data-glyph-tooltip-title>{pinned ? 'Pinned quantity' : 'Following schedule'}</div>
              <div className="mt-0.5 text-[11px] leading-4 opacity-90" data-glyph-tooltip-detail>{detail}</div>
            </div>
          );
        }}
        editableKeys={EDITABLE}
        readOnly={readOnly}
        rowThemeOverride={rowTheme}
        heightMode="fill"
        columnSizing="fill"
        columnWidths={columnWidths}
        onColumnWidthsChange={setAllColumnWidths}
        onResetColumnWidths={resetColumnWidths}
        rowMenuItems={rowMenuItems}
        onRowHover={handleRowHover}
        headerMenuItems={hasSavedWidths ? close => (
          <ContextMenuItem onClick={() => { close(); resetColumnWidths(); }}>Fit columns to width</ContextMenuItem>
        ) : undefined}
        onAddRow={addRowFrom}
        editors={editors}
        getEditor={getEditorCfg}
        getFormula={getCellFormula}
        presenceScope={gridPresenceScope}
        presenceRowKey={(row) => row.key}
        knownColumnKeys={responsive.knownKeys}
        presenceCollapsedRowAnchor={collapsedRowAnchor}
        viewRestore={viewRestore}
        onViewChange={handleViewChange}
      />
    </div>
  );
}
