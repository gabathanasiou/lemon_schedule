import React from 'react';
import type { GridCell } from '@glideapps/glide-data-grid';
import { kitActionFieldCell } from '@gabriel/ui-kit/glide-controls';
import { glideColumnStoreKey } from '@gabriel/ui-kit';
import { InlineGlideTable, type InlineGlideColumn, type InlineGlideEdit } from '../InlineGlideTable';
import { textCell, disclosureGlyphCell, multiActionFieldCell } from '../../lib/glideCells';
import { useGlideColumnWidths } from '../../lib/glideColumns';
import { ContextMenuItem } from '../ContextMenu';
import { buildBudgetRows, budgetGridPresenceScope, collapseBudgetRows, collapsedRowAnchorLookup, filterBudgetRows, type BudgetGridRow } from '../../lib/budget/gridRows';
import { formatMoney } from '../../lib/budget/format';
import type { BudgetModel, ComputedBudgetLine } from '../../lib/budget/calc';
import type { BudgetReviewStatus } from '../../lib/budget/priceReview';
import type { BudgetLine, BudgetSettings } from '../../types';
import type { LineDialogTab } from '../../lib/budget/lineDialog';
import { budgetQtyState } from '../../lib/budget/lineQty';
import { budgetBandTheme } from './budgetBandTheme';
import { buildFormulaBook } from '../../lib/budget/formulaBook';
import { groupDotColor } from './GroupColorDot';
import {
  FORMULA_FIELD_LABEL, FORMULA_FIELD_PLACEHOLDER, formulaFieldErrorCode, previewFormulaDraft,
  type FormulaFieldKey,
} from '../../lib/budget/formulaEntry';
import { BUDGET_COLUMN_LAYOUT } from '../../lib/budget/columnLayout';
import {
  BUDGET_HEADER_MEMBER_SET, resolveCurrentBudgetHeaderLayout,
} from '../../lib/budget/headerSpan';
import { useSupabaseAuth } from '../../lib/supabase/auth';
import { ResponsiveColumnsNotice } from './ResponsiveColumnsNotice';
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
  colKey: string;
  value: string;
  /** Inline formula overlay commit (expression without the entry prefix);
   *  present even when clearing. Kept separate from numeric parsing. */
  formula?: string;
}

const EDITABLE = new Set(['item', 'qty', 'unit', 'rate', 'x', 'cur', 'fringes', 'groups']);
const FORMULA_COLS = new Set(['qty', 'rate', 'x']);
/** Formula error cells show the canonical error code instead of a plausible 0. */
const FORMULA_ERROR_THEME = { textDark: '#b91c1c', textMedium: '#b91c1c', textLight: '#b91c1c' };

/**
 * The editable budget detail sheet — the shared `InlineGlideTable` recipe with
 * category/account headers expanded in place (`docs/BUDGETING-SURFACES.md` §2).
 * Cells use the shared painted pickers/entity dropdowns (unit, currency,
 * fringes, groups); there is no second grid engine.
 */
export function BudgetGrid({
  model, readOnly, focusCategoryId, filter, reviewStatus, onFilterCounts, viewEpoch = 0, projectId,
  onCommit, onOpenLine, onOpenNode, onAddAccount, onQuickAddLine, onQuickAddAccountLine, onQuickAddLastLine,
  onBulkAddLines, onDuplicateLine,
  onDeleteCategory, onDeleteAccount, onDeleteLine, onDeleteMarkup, onOpenMarkup,
  viewRestore, onViewChange,
}: {
  model: BudgetModel;
  /** Scope for the user's saved column widths (per project, per sheet). */
  projectId: string;
  readOnly: boolean;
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
  onOpenLine: (line: BudgetLine, tab?: LineDialogTab) => void;
  onOpenNode: (kind: 'category' | 'account', id: string) => void;
  onAddAccount: (categoryId: string) => void;
  /** Category row "+": add a line directly (no modal). Returns the line id. */
  onQuickAddLine: (categoryId: string) => string | null;
  /** Account row context "Add line": add directly (no modal). Returns the line id. */
  onQuickAddAccountLine: (accountId: string) => string;
  /** Shift+Enter with nothing focused: append to the sheet's last account. */
  onQuickAddLastLine: () => string | null;
  /** Context-menu "Add line…": ask a count, create N lines in one batch. */
  onBulkAddLines: (kind: 'category' | 'account', id: string) => void;
  onDuplicateLine: (lineId: string) => void;
  onDeleteCategory: (id: string) => void;
  onDeleteAccount: (id: string) => void;
  onDeleteLine: (id: string) => void;
  onDeleteMarkup: (id: string) => void;
  /** Opens the shared markup editor (roadmap 410). */
  onOpenMarkup: (id: string) => void;
  viewRestore?: GlideViewRestore | null;
  onViewChange?: (state: GlideViewState) => void;
}) {
  const units = model.budget.units || [];
  const currencies = model.budget.currencies || [];
  const fringes = model.budget.fringes || [];
  const groups = model.budget.groups || [];
  const settings = model.settings;
  /** Item 362 — the user's column widths win over the fill sizing. */
  const [columnWidths, , resetColumnWidths, setAllColumnWidths] = useGlideColumnWidths(`lemon_schedule_glide_cols_budget_${projectId}`);
  const hasSavedWidths = Object.keys(columnWidths).length > 0;
  const responsive = useResponsiveBudgetColumns({
    layout: BUDGET_COLUMN_LAYOUT, mode: 'budget', projectId, widths: columnWidths,
  });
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

  /** line id → its account id (Shift+Enter on a line row adds beside it). */
  const accountByLineId = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const cat of model.categories) for (const acc of cat.accounts) for (const line of acc.lines) map.set(line.line.id, acc.account.id);
    return map;
  }, [model]);

  const commit = React.useCallback((edits: InlineGlideEdit[]) => {
    const commits: BudgetGridCommit[] = [];
    for (const edit of edits) {
      const row = rowMeta.get(edit.row);
      if (!row || row.kind === 'markup') continue;
      if (row.kind !== 'line' && edit.colKey !== 'item') continue;
      const commit: BudgetGridCommit = { kind: row.kind, id: row.id, colKey: edit.colKey, value: edit.value };
      if (edit.formula !== undefined) commit.formula = edit.formula;
      commits.push(commit);
    }
    if (commits.length > 0) onCommit(commits);
  }, [rowMeta, onCommit]);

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
    () => buildFormulaBook(model.globals, model.budget.globals),
    [model.globals, model.budget.globals],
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

  const getEditorCfg = React.useCallback((rowIndex: number, colKey: string) => {
    if (FORMULA_COLS.has(colKey)) {
      // Locked/read-only sheets never expose the inline formula editor.
      if (readOnly) return undefined;
      const row = rowMeta.get(rowIndex);
      if (!row || row.kind !== 'line') return undefined;
      const computed = computedByLineId.get(row.id);
      const line = computed?.line;
      if (!line) return undefined;
      const field = colKey as FormulaFieldKey;
      // Preserve main's existing rate-override lock (no numeric or formula
      // editing from the sheet; the line dialog's Formulas tab still does it).
      // A stored rateFormula stays inspectable/editable even with an override.
      if (field === 'rate' && line.rateOverride != null && !line.rateFormula) return undefined;
      const formula = field === 'qty' ? line.qtyFormula : field === 'rate' ? line.rateFormula : line.multiplierFormula;
      return {
        kind: 'formula' as const,
        formula: formula || undefined,
        entries: formulaEntries,
        ariaLabel: `${FORMULA_FIELD_LABEL[field]} formula`,
        placeholder: FORMULA_FIELD_PLACEHOLDER[field],
        align: field === 'rate' ? 'right' as const : 'center' as const,
        preview: (draft: string) => previewFormulaDraft(field, draft, {
          globals: model.globals,
          settings,
          currencySymbol: computed?.currencySymbol || row.curSymbol || settings.currencySymbol,
        }),
      };
    }
    // The per-row hook exists for the fringe contribution detail. Everything
    // else must fall back to the shared column editors (unit/currency/groups) —
    // returning undefined here would make Glide open its stock text editor.
    if (colKey !== 'fringes') return editors[colKey as keyof typeof editors];
    const row = rowMeta.get(rowIndex);
    if (!row || row.kind !== 'line') return undefined;
    const centsById = new Map((computedByLineId.get(row.id)?.fringes || []).map(f => [f.id, f.cents]));
    return {
      kind: 'entity' as const,
      mode: 'multi' as const,
      displayMode: 'name' as const,
      allowFreeText: true,
      placeholder: 'Fringes',
      items: fringes.map(f => {
        const cents = centsById.get(f.id);
        const def = f.calc === 'percent'
          ? `${f.percent || 0}%`
          : f.calc === 'fixedPerUnit' ? `${formatMoney(f.amountCents || 0, settings)}/unit` : formatMoney(f.amountCents || 0, settings);
        return { id: f.id, name: f.name, detail: `${cents != null ? `+ ${formatMoney(cents, settings)}` : '—'} · ${def}` };
      }),
    };
  }, [rowMeta, computedByLineId, fringes, settings, editors, readOnly, formulaEntries, model.globals]);

  /** The (i) action + the same actions as right-click items. */
  const actionsFor = React.useCallback((row: BudgetGridRow): { label: string; run: () => void; danger?: boolean }[] => {
    if (readOnly) return [];
    if (row.kind === 'category') {
      return [
        { label: 'Add line…', run: () => onBulkAddLines('category', row.id) },
        { label: 'Edit category', run: () => onOpenNode('category', row.id) },
        { label: 'Add account', run: () => onAddAccount(row.id) },
        { label: 'Delete category', run: () => onDeleteCategory(row.id), danger: true },
      ];
    }
    if (row.kind === 'account') {
      return [
        { label: 'Add line…', run: () => onBulkAddLines('account', row.id) },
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
        { label: 'Duplicate line', run: () => onDuplicateLine(row.id) },
        { label: 'Delete line', run: () => onDeleteLine(row.id), danger: true },
      ];
    }
    return [
      { label: 'Edit markup', run: () => onOpenMarkup(row.id) },
      { label: 'Delete markup', run: () => onDeleteMarkup(row.id), danger: true },
    ];
  }, [readOnly, computedByLineId, onOpenNode, onAddAccount, onQuickAddLine, onQuickAddAccountLine, onOpenLine, onDuplicateLine, onDeleteCategory, onDeleteAccount, onDeleteLine, onDeleteMarkup, onOpenMarkup, onBulkAddLines]);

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

  /** Shift+Enter (roadmap 337): add a line in the focused row's context (its
   *  account), or append to the sheet when nothing is focused. Returns the new
   *  row key so the grid can move the selection onto it. */
  const addRowFrom = React.useCallback((rowIndex: number | null): string | null => {
    if (readOnly) return null;
    const row = rowIndex == null ? undefined : rowMeta.get(rowIndex);
    if (row?.kind === 'category') {
      const id = onQuickAddLine(row.id);
      return id ? `line:${id}` : null;
    }
    if (row?.kind === 'account') return `line:${onQuickAddAccountLine(row.id)}`;
    if (row?.kind === 'line') {
      const accountId = accountByLineId.get(row.id);
      return accountId ? `line:${onQuickAddAccountLine(accountId)}` : null;
    }
    const id = onQuickAddLastLine();
    return id ? `line:${id}` : null;
  }, [rowMeta, accountByLineId, onQuickAddLine, onQuickAddAccountLine, onQuickAddLastLine]);

  /** Glyph cells are keyboard-activatable through `InlineGlideTable`'s
   *  `onCellActivated` (Enter/Space on the disclosure) — no arrow-key shortcut. */

  const rowTheme = React.useCallback((rowIndex: number) => {
    const row = rowMeta.get(rowIndex);
    return row ? budgetBandTheme(row.kind) : undefined;
  }, [rowMeta]);

  const rowMenuItems = React.useCallback((rowIndex: number, close: () => void) => {
    const row = rowMeta.get(rowIndex);
    if (!row) return null;
    const actions = actionsFor(row);
    if (actions.length === 0) return null;
    return (
      <>
        {actions.map(action => (
          <button
            key={action.label}
            type="button"
            onClick={() => { close(); action.run(); }}
            className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-[var(--ui-item-hover-bg)] ${action.danger ? 'text-red-600' : 'text-[color:var(--ui-text-strong)]'}`}
          >
            {action.label}
          </button>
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
    // R1 #4: formula/override lines render their effective value; the raw
    // stored Rate/X is inert, so the grid cell is read-only exactly like the
    // line modal (LineGeneralPanel rateLocked / multiplierFormulaNote).
    const rateLocked = formulaRate || lineState?.rateOverride != null;
    const xLocked = formulaX;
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
          readonly: !editable,
          allowOverlay: editable,
          align: 'left',
          action: infoAction,
          themeOverride: kind === 'markup' ? { textDark: '#71717a', textLight: '#71717a' } : undefined,
        });
      case 'qty': {
        const shown = formulaQty ? (qtyError || row.qty) : row.qty;
        const qtyState = lineState && computedLine ? budgetQtyState(lineState, computedLine) : null;
        const scheduleQty = computedLine?.scheduleQty;
        const state = formulaQty
          ? { icon: 'formula' as const, label: 'Qty formula', tone: qtyError ? 'danger' as const : 'neutral' as const }
          : qtyState?.mode === 'pinned'
            ? {
                icon: 'pin' as const,
                label: scheduleQty != null ? `Pinned at ${row.qty}, schedule ${scheduleQty}` : `Pinned at ${row.qty}`,
                tone: 'neutral' as const,
              }
            : qtyState?.mode === 'linked'
              ? { icon: 'link' as const, label: 'Following schedule', tone: 'neutral' as const }
              : { label: 'Manual quantity', tone: 'neutral' as const };
        const actions = lineState && onOpenLine
          ? [{
              icon: 'open' as const,
              label: `Open schedule for ${lineState.description || 'line'}`,
              tone: 'neutral' as const,
              onActivate: () => onOpenLine(lineState, 'schedule'),
            }]
          : [];
        // Multi-action editable field (roadmap 421): body edits normally (or
        // opens the inline formula editor when `qtyFormula` owns the cell —
        // roadmap 419), while the state mark + trailing open-schedule lane
        // keep the link/pin/formula state visible in text and ARIA. Formula
        // cells stay `calculated` for paste/fill/clear protection.
        return multiActionFieldCell({
          value: shown,
          displayValue: shown,
          align: 'center',
          readonly: !editable,
          allowOverlay: editable,
          role: formulaQty ? 'calculated' : undefined,
          themeOverride: qtyError ? FORMULA_ERROR_THEME : undefined,
          state: lineState && state.icon ? {
            ...state,
            inspect: {
              label: `Open ${formulaQty ? 'Formulas' : 'General'} (Alt+Shift+Enter)`,
              run: () => onOpenLine(lineState, formulaQty ? 'formulas' : 'general'),
            },
          } : state,
          actions,
        });
      }
      case 'rate': {
        const rateDisplay = rateError || (row.rate
          ? formatMoney(Math.round(Number(row.rate) * 100), { ...settings, decimals: 2, currencySymbol: row.curSymbol || settings.currencySymbol })
          : '');
        if (formulaRate) {
          return textCell(rateError || row.rate, {
            readonly: !editable,
            allowOverlay: editable,
            align: 'right',
            displayData: rateDisplay,
            role: 'calculated',
            themeOverride: rateError ? FORMULA_ERROR_THEME : undefined,
          });
        }
        return textCell(row.rate, {
          readonly: !editable || rateLocked,
          allowOverlay: editable && !rateLocked,
          align: 'right',
          displayData: rateDisplay,
          themeOverride: rateError ? FORMULA_ERROR_THEME : undefined,
        });
      }
      case 'x':
        if (formulaX) {
          const shown = xError || row.x;
          return textCell(shown, {
            readonly: !editable,
            allowOverlay: editable,
            align: 'center',
            displayData: shown,
            role: 'calculated',
            themeOverride: xError ? FORMULA_ERROR_THEME : undefined,
          });
        }
        return textCell(row.x, { readonly: !editable || xLocked, allowOverlay: editable && !xLocked, align: 'center' });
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
        return textCell(row.total, { readonly: true, allowOverlay: false, displayData: row.totalDisplay, align: 'right', role: 'calculated' });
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
    <div ref={responsive.ref} className="flex-1 min-h-0 flex flex-col" data-budget-grid data-columns-visible={responsive.columns.length}>
      <ResponsiveColumnsNotice
        hiddenLabels={responsive.hiddenColumns.map(column => column.label || column.key)}
        forced={responsive.forced}
        overflowing={responsive.overflowing}
        onShowAll={() => responsive.setShowAll(true)}
        onFitToWidth={() => responsive.setShowAll(false)}
      />
      <InlineGlideTable
        {...copyProps}
        columns={responsive.columns}
        columnSpecs={responsive.specs}
        rows={rows}
        getCellContent={getCellContent}
        cellLabels={cellLabels}
        onCommit={commit}
        editableKeys={EDITABLE}
        readOnly={readOnly}
        rowThemeOverride={rowTheme}
        heightMode="fill"
        columnSizing="fill"
        columnWidths={columnWidths}
        onColumnWidthsChange={setAllColumnWidths}
        onResetColumnWidths={resetColumnWidths}
        rowMenuItems={rowMenuItems}
        headerMenuItems={hasSavedWidths ? close => (
          <ContextMenuItem onClick={() => { close(); resetColumnWidths(); }}>Fit columns to width</ContextMenuItem>
        ) : undefined}
        onAddRow={addRowFrom}
        editors={editors}
        getEditor={getEditorCfg}
        baseRowHeight={26}
        baseHeaderHeight={30}
        presenceScope={gridPresenceScope}
        presenceRowKey={(row) => row.key}
        knownColumnKeys={responsive.knownKeys}
        presenceCollapsedRowAnchor={collapsedRowAnchor}
        viewRestore={viewRestore}
        onViewChange={onViewChange}
      />
    </div>
  );
}
