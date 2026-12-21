import React, { useEffect } from 'react';
import { clearVioletSelection, setVioletSelection } from '../../lib/violet/selection';
import { PanelRight, Plus } from 'lucide-react';
import type { RecordEditOutcome } from '@gabriel/ui-kit';
import type { BudgetFringe, BudgetGroup, BudgetLine, MoneyCents, Project, ReportDesign } from '../../types';
import { notifyGlideLocalChange } from '../../lib/glideFlash';
import { applyRelativeOperator, parseAbsoluteDraft, parseRelativeDraft, replaceCellToken } from '../../lib/relativeExpression';
import { evaluateFormula, normalizeFormulaExpression } from '../../lib/budget/formula';
import type { BudgetModel } from '../../lib/budget/calc';
import { flatBudgetLines } from '../../lib/budget/calc';
import { duplicateBudgetLine, isoToday, makeBudgetAccount, makeBudgetCategory, makeBudgetFringe, makeBudgetGroup, makeBudgetLine, makeDefaultBudgetMarkup } from '../../lib/budget/model';
import { commitBudgetGlobalEdits, isLibraryCommitError } from '../../lib/budget/libraryInputs';
import { planBudgetGlobalRename } from '../../lib/budget/libraryReferences';
import { formatPercent, isMoneyInputBatchError, parseMoneyInputs } from '../../lib/budget/format';
import { budgetFilename, downloadFile, exportBudgetCsv, exportBudgetJson, isBudgetJsonParseError, parseBudgetJsonResult } from '../../lib/budget/export';
import { computeCostReport } from '../../lib/budget/costReport';
import { PERIOD_LABELS, periodLabel, periodRange, type PeriodKey } from '../../lib/budget/period';
import { buildBudgetRows, collapseBudgetRows, filterBudgetRows, varianceLabel } from '../../lib/budget/gridRows';
import { nextBudgetLineSort, planBudgetLineInsertBelow } from '../../lib/budget/lineInsertion';
import { BUDGET_SHEET_WIDTH, COST_SHEET_WIDTH } from '../../lib/budget/columnLayout';
import { GLIDE_SCROLL_GUTTER, useGlideFill } from '../../lib/glideFill';
import type { GlideScrollAnchor, GlideViewRestore, GlideViewState } from '../../lib/glideViewState';
import { useProject } from '../../store';
import { useCurrentDocument } from '../../lib/popoutTarget';
import { useDialog } from '../Dialog';
import Button from '../Button';
import { budgetReportDesigns, costReportDesign } from '../../lib/budget/reportTemplates';
import { useSaveReportDesign } from '../reports/useSaveReportDesign';
import { buildScheduleDiffApply, computeScheduleBudgetDiff } from '../../lib/budget/diff';
import {
  addFilterTag, computeBudgetReviewStatus, hasFilterTag, RATE_REVIEW_FILTER_TAG, toggleFilterTag,
} from '../../lib/budget/priceReview';
import { commitBudgetLineQty, isBudgetQtyParseError, parseBudgetQtyInputResult } from '../../lib/budget/lineQty';
import { planBudgetLineCellReset } from '../../lib/budget/cellReset';
import { directFringeSelection } from '../../lib/budget/fringes';
import {
  commitBudgetLineMultiplier, isBudgetMultiplierBatchError, isBudgetMultiplierParseError,
  parseBudgetMultiplierInputResult, validateBudgetMultiplierEdits,
} from '../../lib/budget/budgetNumber';
import {
  commitFormulaToLine, FORMULA_FIELD_KEY, FORMULA_FIELD_LABEL, isFormulaFieldKey,
  replaceFormulaWithNumber, stripFormulaEntryPrefix, validateFormulaDraft, type FormulaValidationContext,
  type FormulaValidationResult,
} from '../../lib/budget/formulaEntry';
import { BudgetGrid, type BudgetGridCommit } from './BudgetGrid';
import { BudgetKpis } from './BudgetKpis';
import { BudgetScopeFooter } from './BudgetScopeFooter';
import { BudgetToolbar } from './BudgetToolbar';
import { SettingSelect } from './SettingSelect';
import type { BudgetLibrarySectionId } from '../../lib/budget/librarySections';
import { CategoryRail, type CategoryRailItem } from './CategoryRail';
import { CostReportView } from './CostReportView';
import { CostReportToolbar, type CostPeriodState } from './CostReportToolbar';
import { clearBudgetCollapse, collapsedAccountIds, collapsedCategoryIds } from './sheetCollapse';
import { BudgetLineModal } from './BudgetLineModal';
import { BudgetDefinitionEditor, type BudgetDefinitionKind, type BudgetDefinitionTarget } from './BudgetDefinitionEditor';
import type { LineDialogTab } from '../../lib/budget/lineDialog';
import { BudgetMarkupModal } from './BudgetMarkupModal';
import { BudgetInspector } from './BudgetInspector';
import { useInspectorPresence } from '../inspector/InspectorPresence';
import { BudgetCreateModal, type BudgetCreateRequest } from './BudgetEntityForms';
import { FixedFeeConversionModal } from './FixedFeeConversionModal';
import { planFixedFeeConversion, unitChangePatch } from '../../lib/budget/fixedFee';
import { BudgetNodeModal } from './BudgetNodeModal';
import { budgetFeedbackCellAnchor, useBudgetFeedback } from './BudgetFeedback';
import type { InlineGlideCellAnchor } from '../InlineGlideTable';
import { ScheduleReviewModal } from './ScheduleReviewModal';
import { ContextMenu, ContextMenuItem, ContextMenuDivider } from '../ContextMenu';

/** Budget surface (roadmap 334 + 349 + 406): one page with one rail, one KPI
 *  strip and two thin grids over the shared sheet contract. Budget and Cost
 *  Report are peer tabs in the tab's PageToolbar; the view stays mounted across
 *  the two places so filter, cost period and sheet state survive the switch.
 *  Authoring lives in Budget mode; the Cost Report only edits ETC/reason. */
const LINE_EDIT_FLASH_COLUMNS: Record<string, readonly string[]> = {
  description: ['item'], qty: ['qty'], qtyOverride: ['qty'], qtyFormula: ['qty'], source: ['qty'],
  rateCents: ['rate'], rateOverride: ['rate'], rateFormula: ['rate'],
  multiplier: ['x'], multiplierFormula: ['x'], unit: ['unit'], currency: ['cur'],
  fringes: ['fringes'], groups: ['fringes', 'groups'], capCents: ['rate'], fxRate: ['rate'],
};
const notifyLineEdit = (id: string, columns: readonly string[]) => notifyGlideLocalChange({
  exclude: [...new Set(columns)].map(colKey => ({ rowKey: `line:${id}`, colKey })),
});

function pureNumericFormulaValue(expr: string): number | null {
  const text = expr.trim();
  if (!text || !/^[0-9\s.()+\-*/]+$/.test(text) || !/\d/.test(text)) return null;
  const result = evaluateFormula(text, {}, {});
  return !result.error && Number.isFinite(result.value) ? result.value : null;
}

export function BudgetView({
  model, project, readOnly, onPrintDesign, mode, onOpenLibrary,
}: {
  model: BudgetModel;
  project: Project;
  readOnly: boolean;
  onPrintDesign?: (design: ReportDesign) => void;
  mode: 'budget' | 'cost';
  onOpenLibrary?: (section: BudgetLibrarySectionId) => void;
}) {
  const { dispatch } = useProject();
  const dialog = useDialog();
  const { saveReportDesign } = useSaveReportDesign();
  const currentDocument = useCurrentDocument();
  const { ref: workspaceRef, width: workspaceWidth = 0 } = useGlideFill<HTMLDivElement>();
  const [focusCategoryId, setFocusCategoryId] = React.useState<string | null>(null);
  const [editingLineId, setEditingLineId] = React.useState<string | null>(null);
  const [editingLineTab, setEditingLineTab] = React.useState<LineDialogTab>('general');
  const closeLineModal = React.useCallback(() => {
    setEditingLineId(null);
    setEditingLineTab('general');
  }, []);
  const openLineModal = React.useCallback((line: BudgetLine, tab: LineDialogTab = 'general') => {
    setEditingLineTab(tab);
    setEditingLineId(line.id);
  }, []);
  const [editingNode, setEditingNode] = React.useState<{ kind: 'category' | 'account'; id: string } | null>(null);
  const [editingMarkupId, setEditingMarkupId] = React.useState<string | null>(null);
  const [fixedFeeRequest, setFixedFeeRequest] = React.useState<{ lineId: string; targetUnitId: string } | null>(null);
  const [inspectorOpen, setInspectorOpen] = React.useState<boolean>(() => {
    try { return localStorage.getItem('lemon_schedule_budget_inspector') === '1'; } catch { return false; }
  });
  const setInspectorOpenPersisted = React.useCallback((open: boolean) => {
    setInspectorOpen(open);
    try { localStorage.setItem('lemon_schedule_budget_inspector', open ? '1' : '0'); } catch { /* ignore */ }
  }, []);
  const inspectorToggleWrapRef = React.useRef<HTMLSpanElement | null>(null);
  const closeInspector = React.useCallback(() => {
    setInspectorOpenPersisted(false);
    requestAnimationFrame(() => {
      inspectorToggleWrapRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    });
  }, [setInspectorOpenPersisted]);
  const [viewBarHost, setViewBarHost] = React.useState<HTMLDivElement | null>(null);
  const measuredWorkspace = workspaceWidth > 0
    ? workspaceWidth
    : (typeof window !== 'undefined' ? window.innerWidth : 1280);
  const inspectorNarrow = measuredWorkspace < 1024;
  const inspectorPresence = useInspectorPresence(inspectorOpen);
  const inspectorReserve = inspectorPresence.mounted && !inspectorNarrow ? 300 : 0;
  const availableSheetWidth = Math.max(0, measuredWorkspace - inspectorReserve);
  const narrowCategoryPicker = measuredWorkspace > 0 && availableSheetWidth < 860;

  const [selectedRowKey, setSelectedRowKey] = React.useState<string | null>(null);
  const [pendingCreate, setPendingCreate] = React.useState<{ commits: BudgetGridCommit[]; request: BudgetCreateRequest } | null>(null);
  /** Picker-launched shared definition editor (roadmap 449): owned outside the
   *  transient Glide cell overlay so opening/closing the editor never commits
   *  the cell edit or loses the picker's draft. */
  const [definitionEdit, setDefinitionEdit] = React.useState<{
    target: BudgetDefinitionTarget;
    resolve: (outcome: RecordEditOutcome) => void;
  } | null>(null);
  const definitionEditRef = React.useRef<{
    target: BudgetDefinitionTarget;
    resolve: (outcome: RecordEditOutcome) => void;
  } | null>(null);
  const fixedFeePlan = React.useMemo(
    () => (fixedFeeRequest ? planFixedFeeConversion(project, fixedFeeRequest.lineId, fixedFeeRequest.targetUnitId) : null),
    [fixedFeeRequest, project],
  );
  const [railMenu, setRailMenu] = React.useState<{ x: number; y: number; categoryId?: string } | null>(null);
  const [rowFilter, setRowFilter] = React.useState('');
  const [filterCounts, setFilterCounts] = React.useState({ shown: 0, total: 0 });
  const { show: showFeedback, clear: clearFeedback, region: feedbackRegion } = useBudgetFeedback();
  const feedbackActions = React.useMemo(
    () => ({ show: showFeedback, clear: clearFeedback }),
    [showFeedback, clearFeedback],
  );
  const budgetCellAnchorRef = React.useRef<InlineGlideCellAnchor | null>(null);
  const registerBudgetCellAnchor = React.useCallback((anchor: InlineGlideCellAnchor | null) => {
    budgetCellAnchorRef.current = anchor;
  }, []);
  // Rail picks unfold every band; the epoch forces a grid re-render even when
  // the focused category id does not change (e.g. "All categories" again).
  const [railEpoch, setRailEpoch] = React.useState(0);
  const unfoldAll = React.useCallback(() => {
    clearBudgetCollapse();
    setRailEpoch(e => e + 1);
  }, []);
  const updateFilterCounts = React.useCallback((shown: number, total: number) => {
    setFilterCounts(prev => (prev.shown === shown && prev.total === total ? prev : { shown, total }));
  }, []);
  const [reviewOpen, setReviewOpen] = React.useState(false);
  const [costPeriod, setCostPeriod] = React.useState<CostPeriodState>(() => ({
    asOf: isoToday(), period: 'all' as PeriodKey, customFrom: '', customTo: '',
  }));
  // Shared sheet anchor (roadmap 349): whichever grid is mounted reports its
  // top visible row + selected cell; the incoming grid restores both.
  const sheetViewRef = React.useRef<GlideViewState | null>(null);
  const restoreSeqRef = React.useRef(0);
  const [sheetRestore, setSheetRestore] = React.useState<GlideViewRestore | null>(null);
  const handleViewChange = React.useCallback((state: GlideViewState) => {
    sheetViewRef.current = state;
    const rowKey = state.selection?.rowKey ?? null;
    setSelectedRowKey(prev => (prev === rowKey ? prev : rowKey));
  }, []);
  /** Move the sheet selection to a row key + column key and return keyboard
   *  focus to the canvas (typing edits via editOnType). Row-adjacent actions
   *  (insert below / post-delete focus) keep the current scroll anchor so the
   *  surrounding rows stay put. */
  const focusGridCell = React.useCallback((
    rowKey: string,
    colKey = 'item',
    options: { preserveScroll?: boolean; scroll?: GlideScrollAnchor } = {},
  ) => {
    const currentScroll = sheetViewRef.current?.scroll;
    setSheetRestore({
      token: ++restoreSeqRef.current,
      scroll: options.scroll ?? (options.preserveScroll && currentScroll
        ? currentScroll
        : { rowKey, rowIndex: 0, offset: 0 }),
      selection: { rowKey, rowIndex: 0, colKey },
    });
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const canvas = currentDocument.querySelector<HTMLCanvasElement>(
          '[data-budget-grid] [data-testid="data-grid-canvas"]',
        );
        canvas?.focus({ preventScroll: true });
      });
    });
  }, [currentDocument]);
  const focusLineDescription = React.useCallback((lineId: string) => {
    focusGridCell(`line:${lineId}`, 'item');
  }, [focusGridCell]);
  const budget = model.budget;
  const versionLocked = !!model.version.locked;
  const printDesigns = React.useMemo(() => budgetReportDesigns(budget), [budget]);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const settings = model.settings;
  const closeDefinitionEditor = React.useCallback((outcome: RecordEditOutcome) => {
    const session = definitionEditRef.current;
    if (!session) return;
    definitionEditRef.current = null;
    setDefinitionEdit(null);
    session.resolve(outcome);
  }, []);
  const openDefinitionEditor = React.useCallback((
    kind: BudgetDefinitionKind,
    id: string,
  ): Promise<RecordEditOutcome> => {
    if (readOnly || versionLocked) return Promise.resolve('unavailable');
    const exists = kind === 'fringe'
      ? (budget.fringes || []).some(fringe => fringe.id === id)
      : (budget.groups || []).some(group => group.id === id);
    if (!exists || definitionEditRef.current) return Promise.resolve('unavailable');
    return new Promise<RecordEditOutcome>(resolve => {
      const session = { target: { kind, id }, resolve };
      definitionEditRef.current = session;
      setDefinitionEdit(session);
    });
  }, [budget.fringes, budget.groups, readOnly, versionLocked]);
  // Settle an open editor session on teardown (tab switch/popout close) so the
  // kit's record-edit suspension never hangs.
  React.useEffect(() => () => {
    const session = definitionEditRef.current;
    definitionEditRef.current = null;
    session?.resolve('cancelled');
  }, []);
  React.useEffect(() => {
    if (definitionEdit && (readOnly || versionLocked)) closeDefinitionEditor('unavailable');
  }, [definitionEdit, readOnly, versionLocked, closeDefinitionEditor]);
  const reviewDiff = React.useMemo(
    () => computeScheduleBudgetDiff(project, model.version.id, { model }),
    [project, model],
  );
  // Roadmap 411 — one shared read model feeds the toolbar, sheet filter and
  // review modal; viewing/counting it never writes to the budget.
  const reviewStatus = React.useMemo(
    () => computeBudgetReviewStatus(project, model.version.id, { model, diff: reviewDiff ?? undefined }),
    [project, model, reviewDiff],
  );
  /** Post-delete focus restore: keep the current scroll anchor unless the
   *  target line is above the viewport (deleting the top visible line when it
   *  was its account's last line falls back to the previous line), in which
   *  case bring just that target row into view at the top. */
  const restoreGridCell = React.useCallback((rowKey: string, colKey: string) => {
    const currentScroll = sheetViewRef.current?.scroll;
    if (!currentScroll) {
      focusGridCell(rowKey, colKey);
      return;
    }
    const allRows = buildBudgetRows(model, focusCategoryId, settings, reviewStatus);
    const visibleRows = collapseBudgetRows(
      filterBudgetRows(allRows, rowFilter),
      collapsedCategoryIds(),
      collapsedAccountIds(),
    );
    const targetIndex = visibleRows.findIndex(row => row.key === rowKey);
    const scroll = targetIndex >= 0 && targetIndex < currentScroll.rowIndex
      ? { rowKey, rowIndex: targetIndex, offset: 0 }
      : currentScroll;
    focusGridCell(rowKey, colKey, { scroll });
  }, [focusGridCell, model, focusCategoryId, settings, reviewStatus, rowFilter]);
  const rateReviewActive = hasFilterTag(rowFilter, RATE_REVIEW_FILTER_TAG);
  const toggleRateReviewFilter = React.useCallback(() => {
    setRowFilter(prev => toggleFilterTag(prev, RATE_REVIEW_FILTER_TAG));
  }, []);
  const showRateReviewLines = React.useCallback(() => {
    setRowFilter(prev => addFilterTag(prev, RATE_REVIEW_FILTER_TAG));
    setReviewOpen(false);
  }, []);

  // As-of/period stay mounted here so toggling views never resets them. The
  // cost read model is only built while the Cost Report view is showing.
  const costRange = costPeriod.period === 'custom'
    ? { from: costPeriod.customFrom || undefined, to: costPeriod.customTo || undefined }
    : periodRange(costPeriod.period, costPeriod.asOf);
  const costReport = React.useMemo(
    () => mode === 'cost'
      ? computeCostReport(project, { asOf: costPeriod.asOf, from: costRange.from, to: costRange.to, budget: model })
      : null,
    [mode, project, costPeriod.asOf, costRange.from, costRange.to, model],
  );
  const costSettings = costReport?.settings || settings;
  const costPeriodApplied = Boolean(costRange.from || costRange.to);
  const costPeriodText = costPeriodApplied
    ? periodLabel(costPeriod.period, costPeriod.customFrom, costPeriod.customTo)
    : PERIOD_LABELS.all;
  // Print/PDF matches the on-screen as-of/period: the transient design carries
  // costAsOf/costPeriod on its budget table block (print context derives the
  // same scope) and names the period in its header.
  const costPrintDesigns = React.useMemo(() => [costReportDesign({
    asOf: costPeriod.asOf,
    from: costRange.from,
    to: costRange.to,
    periodLabel: costPeriodText,
  })], [costPeriod.asOf, costRange.from, costRange.to, costPeriodText]);
  const addCategoryOptions = React.useMemo(
    () => budget.categories.map(c => ({ id: c.id, label: `${c.number} ${c.name}`.trim() || c.name })),
    [budget.categories],
  );

  // Budget ↔ Cost Report are peer places (roadmap 406); the view stays mounted
  // so its filter/cost period survive. Capture the outgoing grid's anchor and
  // restore it in the incoming grid, exactly as the old inner switch did.
  const prevModeRef = React.useRef(mode);
  React.useLayoutEffect(() => {
    if (prevModeRef.current === mode) return;
    prevModeRef.current = mode;
    setRailMenu(null);
    // Budget ↔ Cost share ONE feedback card: drop any stale message (including
    // a modal formula rejection) before the outgoing grid unmounts so it can
    // never float anchored to a gone cell or coexist with a Cost message.
    clearFeedback();
    if (mode === 'budget' && focusCategoryId && !model.categories.some(c => c.category.id === focusCategoryId)) {
      setFocusCategoryId(null);
    }
    const source = sheetViewRef.current;
    if (source) setSheetRestore({ ...source, token: ++restoreSeqRef.current });
  }, [mode, focusCategoryId, model.categories, clearFeedback]);

  /** Roadmap 348 — apply the reviewed selection as ONE undo entry. Only the
   *  linked quantity snapshots, requested adds and explicitly chosen removals
   *  are written; the diff builder refuses locked/non-active versions. */
  const applyReview = React.useCallback((selectedIds: string[]) => {
    if (readOnly || !reviewDiff) return;
    const apply = buildScheduleDiffApply(project, reviewDiff, selectedIds);
    if (!apply) return;
    if (apply.updates.length === 0 && apply.adds.length === 0 && apply.deletes.length === 0) {
      setReviewOpen(false);
      return;
    }
    dispatch({ type: 'BATCH_START' });
    try {
      if (apply.updates.length > 0) {
        dispatch({ type: 'BULK_UPDATE_BUDGET_LINES', payload: { updates: apply.updates } });
      }
      for (const line of apply.adds) dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
      for (const id of apply.deletes) dispatch({ type: 'DELETE_BUDGET_LINE', payload: id });
    } finally {
      dispatch({ type: 'BATCH_COMMIT' });
    }
    setReviewOpen(false);
  }, [dispatch, project, readOnly, reviewDiff]);

  const linesById = React.useMemo(() => {
    const map = new Map<string, ReturnType<typeof flatBudgetLines>[number]>();
    for (const line of flatBudgetLines(model)) map.set(line.line.id, line);
    return map;
  }, [model]);
  const selectedLine = selectedRowKey?.startsWith('line:') ? linesById.get(selectedRowKey.slice(5)) ?? null : null;
  useEffect(() => {
    const lineId = selectedLine?.line.id;
    if (lineId) setVioletSelection({ budgetLineIds: [lineId] }, 'budget');
    else setVioletSelection(null, 'budget');
    return () => clearVioletSelection('budget');
  }, [selectedLine?.line.id]);
  const editingLine = editingLineId ? linesById.get(editingLineId)?.line : undefined;
  const editingCategory = editingNode?.kind === 'category' ? budget.categories.find(c => c.id === editingNode.id) : undefined;
  const editingAccount = editingNode?.kind === 'account' ? budget.accounts.find(a => a.id === editingNode.id) : undefined;
  const editingMarkup = editingMarkupId ? (budget.markups || []).find(m => m.id === editingMarkupId) : undefined;

  /** Item 357 — the (i) modal's rollup: live budget total + cost-report figures. */
  const editingRollup = React.useMemo(() => {
    if (!editingNode) return undefined;
    if (editingNode.kind === 'category') {
      const cat = model.categories.find(c => c.category.id === editingNode.id);
      const cost = costReport?.categories.find(c => c.categoryId === editingNode.id)?.row;
      return cat ? {
        budgetCents: cat.totalCents,
        actualCents: cost?.actualCents,
        committedCents: cost?.committedCents,
        efcCents: cost?.efcCents,
      } : undefined;
    }
    const acc = model.categories.flatMap(c => c.accounts).find(a => a.account.id === editingNode.id);
    const costAcc = costReport?.categories.flatMap(c => c.accounts).find(a => a.accountId === editingNode.id)?.row;
    return acc ? {
      budgetCents: acc.totalCents,
      actualCents: costAcc?.actualCents,
      committedCents: costAcc?.committedCents,
      efcCents: costAcc?.efcCents,
    } : undefined;
  }, [editingNode, model, costReport]);

  const addCategory = React.useCallback(() => {
    const category = makeBudgetCategory({ name: 'New Category', sort: budget.categories.length });
    dispatch({ type: 'ADD_BUDGET_CATEGORY', payload: category });
    unfoldAll();
    setFocusCategoryId(category.id);
  }, [dispatch, budget.categories.length, unfoldAll]);

  const addAccount = React.useCallback((categoryId: string) => {
    const category = budget.categories.find(c => c.id === categoryId);
    if (!category) return;
    dispatch({ type: 'ADD_BUDGET_ACCOUNT', payload: makeBudgetAccount({ categoryId, name: 'New Account' }) });
  }, [dispatch, budget.categories]);

  const addLine = React.useCallback((accountId: string) => {
    const line = makeBudgetLine({
      accountId,
      description: 'New Line',
      qty: 1,
      rateCents: 0,
      unit: 'unit-day',
      sort: nextBudgetLineSort(model.version.lines, accountId),
    });
    dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
    setEditingLineTab('general');
    setEditingLineId(line.id);
  }, [dispatch, model.version.lines]);

  /** Category "+" (and Shift+Enter): create the line in the category's first
   *  account (or a General account when the category has none) without opening
   *  the modal. Returns the new line id so the grid can focus its row. */
  const quickAddLine = React.useCallback((categoryId: string): string | null => {
    if (readOnly || versionLocked) return null;
    const category = budget.categories.find(c => c.id === categoryId);
    if (!category) return null;
    const accounts = budget.accounts
      .filter(a => a.categoryId === categoryId)
      .sort((a, b) => a.sort - b.sort || a.number.localeCompare(b.number));
    const line = makeBudgetLine({ accountId: '', description: 'New Line', qty: 1, rateCents: 0, unit: 'unit-day' });
    dispatch({ type: 'BATCH_START' });
    try {
      let accountId = accounts[0]?.id;
      if (!accountId) {
        const account = makeBudgetAccount({ categoryId, name: 'General' });
        dispatch({ type: 'ADD_BUDGET_ACCOUNT', payload: account });
        accountId = account.id;
      }
      dispatch({
        type: 'ADD_BUDGET_LINE',
        payload: { ...line, accountId, sort: nextBudgetLineSort(model.version.lines, accountId) },
      });
    } finally {
      dispatch({ type: 'BATCH_COMMIT' });
    }
    return line.id;
  }, [dispatch, budget.categories, budget.accounts, model.version.lines, readOnly, versionLocked]);

  /** Account context "Add line" — same quick add, no modal. */
  const quickAddAccountLine = React.useCallback((accountId: string): string => {
    const line = makeBudgetLine({
      accountId,
      description: 'New Line',
      qty: 1,
      rateCents: 0,
      unit: 'unit-day',
      sort: nextBudgetLineSort(model.version.lines, accountId),
    });
    dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
    return line.id;
  }, [dispatch, model.version.lines]);

  /** Line context "Add line below" / Shift+Enter on a line (roadmap 436):
   *  insert immediately below the anchor in its account as one undo entry,
   *  moving focus onto the new line. */
  const quickAddLineBelow = React.useCallback((anchorLineId: string): string | null => {
    if (readOnly || versionLocked) return null;
    const anchor = linesById.get(anchorLineId)?.line;
    if (!anchor || !budget.accounts.some(a => a.id === anchor.accountId)) return null;
    const plan = planBudgetLineInsertBelow(model.version.lines, anchor.accountId, anchorLineId, {
      locked: readOnly || versionLocked,
    });
    if (!plan) return null;
    const line = makeBudgetLine({
      accountId: anchor.accountId,
      description: 'New Line',
      qty: 1,
      rateCents: 0,
      unit: 'unit-day',
      sort: plan.sort,
    });
    dispatch({ type: 'BATCH_START' });
    try {
      if (plan.sortUpdates.length > 0) {
        dispatch({
          type: 'BULK_UPDATE_BUDGET_LINES',
          payload: { updates: plan.sortUpdates.map(update => ({ id: update.id, updates: { sort: update.sort } })) },
        });
      }
      dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
    } finally {
      dispatch({ type: 'BATCH_COMMIT' });
    }
    focusGridCell(`line:${line.id}`, 'item', { preserveScroll: true });
    return line.id;
  }, [dispatch, linesById, budget.accounts, model.version.lines, readOnly, versionLocked, focusGridCell]);

  /** Nothing focused: append to the last category's first account. */
  const quickAddLastLine = React.useCallback((): string | null => {
    const last = budget.categories[budget.categories.length - 1];
    return last ? quickAddLine(last.id) : null;
  }, [budget.categories, quickAddLine]);

  /** Blank chart first line (roadmap 406): one batch creates the first
   *  category + General account + line so the primary Add line action works
   *  from an empty budget template too. */
  const quickAddFirstLine = React.useCallback((): string => {
    const category = makeBudgetCategory({ name: 'New Category', sort: 0 });
    const account = makeBudgetAccount({ categoryId: category.id, name: 'General' });
    const line = makeBudgetLine({ accountId: account.id, description: 'New Line', qty: 1, rateCents: 0, unit: 'unit-day' });
    dispatch({ type: 'BATCH_START' });
    try {
      dispatch({ type: 'ADD_BUDGET_CATEGORY', payload: category });
      dispatch({ type: 'ADD_BUDGET_ACCOUNT', payload: account });
      dispatch({ type: 'ADD_BUDGET_LINE', payload: line });
    } finally {
      dispatch({ type: 'BATCH_COMMIT' });
    }
    return line.id;
  }, [dispatch]);

  /** Context of the sheet's current selection/focused rail category — the
   *  Add menu and primary Add line act here instead of guessing. */
  const resolveSheetTarget = React.useCallback((): { kind: 'category' | 'account'; id: string } | null => {
    const rowKey = sheetViewRef.current?.selection?.rowKey;
    if (rowKey) {
      if (rowKey.startsWith('line:')) {
        const line = linesById.get(rowKey.slice('line:'.length))?.line;
        if (line && budget.accounts.some(a => a.id === line.accountId)) return { kind: 'account', id: line.accountId };
      }
      if (rowKey.startsWith('acc:')) {
        const id = rowKey.slice('acc:'.length);
        if (budget.accounts.some(a => a.id === id)) return { kind: 'account', id };
      }
      if (rowKey.startsWith('cat:')) {
        const id = rowKey.slice('cat:'.length);
        if (budget.categories.some(c => c.id === id)) return { kind: 'category', id };
      }
    }
    if (focusCategoryId) return { kind: 'category', id: focusCategoryId };
    return null;
  }, [budget.accounts, budget.categories, focusCategoryId, linesById]);

  const addLinePrimary = React.useCallback(() => {
    if (readOnly) return;
    if (budget.categories.length === 0) {
      unfoldAll();
      focusLineDescription(quickAddFirstLine());
      return;
    }
    const target = resolveSheetTarget();
    let lineId: string | null = null;
    if (target?.kind === 'account') lineId = quickAddAccountLine(target.id);
    else if (target?.kind === 'category') lineId = quickAddLine(target.id);
    else lineId = quickAddLastLine();
    if (lineId) {
      // A folded band would hide the new row before we can focus it.
      unfoldAll();
      focusLineDescription(lineId);
    }
  }, [budget.categories.length, focusLineDescription, quickAddAccountLine, quickAddFirstLine, quickAddLastLine, quickAddLine, readOnly, resolveSheetTarget, unfoldAll]);

  /** Context-menu bulk entry (roadmap 337): ask a count and create N blank
   *  lines in the row's account (a category uses its first account / General)
   *  as ONE undo entry. */
  const promptAddLines = React.useCallback(async (kind: 'category' | 'account', id: string) => {
    const raw = await dialog.prompt({
      title: kind === 'category' ? 'Add lines to this category' : 'Add lines to this account',
      message: 'How many blank lines? (1–100)',
      defaultValue: '1',
      placeholder: '1',
    });
    if (raw == null) return;
    const n = Math.floor(Number(raw));
    if (!Number.isFinite(n) || n < 1) return;
    const count = Math.min(100, n);
    const accounts = kind === 'category'
      ? budget.accounts.filter(a => a.categoryId === id).sort((a, b) => a.sort - b.sort || a.number.localeCompare(b.number))
      : budget.accounts.filter(a => a.id === id);
    dispatch({ type: 'BATCH_START' });
    try {
      let accountId = accounts[0]?.id;
      if (!accountId && kind === 'category') {
        const account = makeBudgetAccount({ categoryId: id, name: 'General' });
        dispatch({ type: 'ADD_BUDGET_ACCOUNT', payload: account });
        accountId = account.id;
      }
      if (!accountId) return;
      let sort = nextBudgetLineSort(model.version.lines, accountId);
      for (let i = 0; i < count; i++) {
        dispatch({
          type: 'ADD_BUDGET_LINE',
          payload: makeBudgetLine({ accountId, description: 'New Line', qty: 1, rateCents: 0, unit: 'unit-day', sort: sort++ }),
        });
      }
    } finally {
      dispatch({ type: 'BATCH_COMMIT' });
    }
  }, [dispatch, dialog, budget.accounts, model.version.lines]);

  const addMultipleLines = React.useCallback(() => {
    const target = resolveSheetTarget();
    if (target) {
      void promptAddLines(target.kind, target.id);
      return;
    }
    const last = budget.categories[budget.categories.length - 1];
    if (last) void promptAddLines('category', last.id);
  }, [budget.categories, promptAddLines, resolveSheetTarget]);

  const duplicateLine = React.useCallback((lineId: string) => {
    const source = linesById.get(lineId)?.line;
    if (!source) return;
    const copy = duplicateBudgetLine(source, {
      description: `${source.description} (copy)`,
      sort: source.sort + 0.5,
    });
    dispatch({ type: 'ADD_BUDGET_LINE', payload: copy });
  }, [dispatch, linesById]);

  const confirmDeleteCategory = React.useCallback(async (id: string) => {
    const category = budget.categories.find(c => c.id === id);
    if (!category) return;
    const accountIds = new Set(budget.accounts.filter(a => a.categoryId === id).map(a => a.id));
    const lineCount = model.version.lines.filter(l => accountIds.has(l.accountId)).length;
    const ok = await dialog.confirm({
      title: `Delete ${category.number} ${category.name}?`,
      message: lineCount > 0
        ? `${accountIds.size} account${accountIds.size === 1 ? '' : 's'} and ${lineCount} line${lineCount === 1 ? '' : 's'} will be deleted. Undo is available.`
        : 'This category has no accounts yet.',
      danger: true,
      suppressKey: 'lemon_schedule_budget_delete_category',
    });
    if (ok) {
      if (focusCategoryId === id) setFocusCategoryId(null);
      notifyGlideLocalChange();
      dispatch({ type: 'DELETE_BUDGET_CATEGORY', payload: id });
    }
  }, [budget, model, dialog, dispatch, focusCategoryId]);

  const confirmDeleteAccount = React.useCallback(async (id: string) => {
    const account = budget.accounts.find(a => a.id === id);
    if (!account) return;
    const lineCount = model.version.lines.filter(l => l.accountId === id).length;
    const ok = await dialog.confirm({
      title: `Delete ${account.number} ${account.name}?`,
      message: lineCount > 0
        ? `${lineCount} line${lineCount === 1 ? '' : 's'} in this account will be deleted. Undo is available.`
        : 'This account has no lines yet.',
      danger: true,
      suppressKey: 'lemon_schedule_budget_delete_account',
    });
    if (ok) { notifyGlideLocalChange(); dispatch({ type: 'DELETE_BUDGET_ACCOUNT', payload: { id } }); }
  }, [budget.accounts, model, dialog, dispatch]);

  const confirmDeleteLine = React.useCallback(async (id: string): Promise<boolean> => {
    const line = linesById.get(id)?.line;
    if (!line || readOnly || versionLocked) return false;
    const ok = await dialog.confirm({ title: 'Delete line?', suppressKey: 'lemon_schedule_budget_delete_line', message: `“${line.description}” will be removed. Undo is available.`, danger: true });
    if (!ok || readOnly || versionLocked) return false;
    notifyGlideLocalChange();
    dispatch({ type: 'DELETE_BUDGET_LINE', payload: id });
    return true;
  }, [linesById, dialog, dispatch, readOnly, versionLocked]);

  const confirmDeleteMarkup = React.useCallback(async (id: string) => {
    const markup = (budget.markups || []).find(m => m.id === id);
    if (!markup) return;
    const ok = await dialog.confirm({ title: `Delete ${markup.name}?`, message: 'The markup will be removed from the budget totals in every version. Undo is available.', danger: true, suppressKey: 'lemon_schedule_budget_delete_markup' });
    if (ok) {
      notifyGlideLocalChange();
      dispatch({
        type: 'SET_BUDGET_LIBRARY',
        payload: { key: 'markups', value: (budget.markups || []).filter(m => m.id !== id) },
      });
    }
  }, [budget.markups, dialog, dispatch]);

  const addMarkup = React.useCallback(() => {
    const markup = makeDefaultBudgetMarkup((budget.markups || []).length);
    dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'markups', value: [...(budget.markups || []), markup] } });
    setEditingMarkupId(markup.id);
  }, [dispatch, budget.markups]);

  const unpinLine = React.useCallback((id: string) => {
    clearFeedback();
    dispatch({ type: 'UNPIN_BUDGET_LINE', payload: id });
  }, [dispatch, clearFeedback]);

  /** Layered Delete on a live schedule-linked Qty: canonical unlink keeping
   *  the currently charged quantity as a manual value (one undo). */
  const unlinkLineKeepQty = React.useCallback((id: string, keepQty: number) => {
    clearFeedback();
    dispatch({ type: 'UNLINK_BUDGET_LINE', payload: { lineId: id, keepQty } });
  }, [dispatch, clearFeedback]);

  const commitEdits = React.useCallback((commits: BudgetGridCommit[], createdLibrary?: {
    groups?: BudgetGroup[];
    fringes?: BudgetFringe[];
    /** Original pasted names → created ids (a creation modal rename must not
     *  break the replayed paste attachment). */
    groupAliases?: Record<string, string>;
    fringeAliases?: Record<string, string>;
  }) => {
    // Roadmap 396/397: validate every money and quantity cell in the operation
    // before starting the batch. One bad cell rejects the whole commit (no
    // partial paste) and leaves the grid showing its prior model values.
    const lineCommits = commits
      .map((commit, index) => ({ commit, index }))
      .filter(({ commit }) => commit.kind === 'line');
    // Inline arithmetic typed directly into numeric cells (e.g. 500/2+500)
    // resolves to one numeric result; range fill/paste applies this per cell.
    for (const { commit } of lineCommits) {
      if (commit.reset || commit.formula !== undefined || commit.scheduleLink !== undefined) continue;
      if (!['qty', 'rate', 'x'].includes(commit.colKey)) continue;
      const raw = commit.value.trim();
      const body = raw.replace(/^[+-]/, '').trim();
      if (!/^[0-9\s.()+\-*/]+$/.test(raw) || !/[+\-*/]/.test(body)) continue;
      const evalResult = evaluateFormula(raw, {}, {});
      if (evalResult.error || !Number.isFinite(evalResult.value)) continue;
      const v = evalResult.value;
      commit.value = commit.colKey === 'rate' ? String(Math.max(0, v))
        : commit.colKey === 'qty' ? String(Math.max(0, Math.round(v)))
          : String(v);
    }
    // Inline formula commits are separate from numeric text/paste/fill
    // validation: they only write the formula field and never overwrite the
    // backing number/override/source (roadmap 419). Structured schedule-link
    // commits from the Qty `@` overlay are also never parsed as numbers.
    const numericCommits = lineCommits.filter(({ commit }) =>
      !commit.reset && commit.formula === undefined && commit.scheduleLink === undefined);
    const rateCommits = numericCommits.filter(({ commit }) => commit.colKey === 'rate');
    const rateResult = parseMoneyInputs(rateCommits.map(({ commit }) => commit.value), 'error');
    if (isMoneyInputBatchError(rateResult)) {
      const first = rateResult.failures[0];
      const failed = rateCommits[first.index].commit;
      const line = linesById.get(failed.id)?.line;
      const where = line?.description ? ` for “${line.description}”` : '';
      const single = rateResult.failures.length === 1;
      const more = !single
        ? ` (${rateResult.failures.length} rate cells rejected — nothing was changed)`
        : ' The previous rate was kept.';
      showFeedback(`Rate “${first.input}” rejected${where}: ${first.error}${more}`, {
        anchor: budgetFeedbackCellAnchor(
          () => budgetCellAnchorRef.current,
          single ? failed.rowKey : undefined,
          single ? failed.colKey : undefined,
        ),
      });
      return;
    }
    const qtyCommits = numericCommits.filter(({ commit }) => commit.colKey === 'qty');
    const qtyResults = qtyCommits.map(({ commit }) => parseBudgetQtyInputResult(commit.value));
    const qtyFailures = qtyCommits.flatMap(({ commit }, i) => {
      const result = qtyResults[i];
      return isBudgetQtyParseError(result)
        ? [{ commit, input: commit.value, error: result.error }]
        : [];
    });
    if (qtyFailures.length > 0) {
      const first = qtyFailures[0];
      const line = linesById.get(first.commit.id)?.line;
      const where = line?.description ? ` for “${line.description}”` : '';
      const single = qtyFailures.length === 1;
      const more = !single
        ? ` (${qtyFailures.length} quantity cells rejected — nothing was changed)`
        : ' The previous quantity was kept.';
      showFeedback(`Qty “${first.input}” rejected${where}: ${first.error}${more}`, {
        anchor: budgetFeedbackCellAnchor(
          () => budgetCellAnchorRef.current,
          single ? first.commit.rowKey : undefined,
          single ? first.commit.colKey : undefined,
        ),
      });
      return;
    }
    const xCommits = numericCommits.filter(({ commit }) => commit.colKey === 'x');
    const xValidation = validateBudgetMultiplierEdits(xCommits.map(({ commit }) => ({
      lineId: commit.id,
      input: commit.value,
      description: linesById.get(commit.id)?.line?.description,
    })));
    if (isBudgetMultiplierBatchError(xValidation)) {
      const xFailures = xCommits.filter(({ commit }) =>
        isBudgetMultiplierParseError(parseBudgetMultiplierInputResult(commit.value)));
      const single = xFailures.length === 1;
      showFeedback(xValidation.error, {
        anchor: budgetFeedbackCellAnchor(
          () => budgetCellAnchorRef.current,
          single ? xFailures[0]?.commit.rowKey : undefined,
          single ? xFailures[0]?.commit.colKey : undefined,
        ),
      });
      return;
    }
    const rateCentsByCommit = new Map<number, MoneyCents>();
    rateCommits.forEach(({ index }, i) => {
      const cents = rateResult.cents[i];
      if (cents != null) rateCentsByCommit.set(index, cents);
    });
    const qtyByCommit = new Map<number, number>();
    qtyCommits.forEach(({ index }, i) => {
      const result = qtyResults[i];
      if (result.ok) qtyByCommit.set(index, result.qty);
    });
    const xByCommit = new Map<number, number>();
    xCommits.forEach(({ index }, i) => {
      const result = xValidation.results[i];
      if (result.ok) xByCommit.set(index, result.multiplier);
    });
    // Formula drafts validate against the line, version lines, globals,
    // schedule quantities and project source health BEFORE any dispatch; an
    // invalid draft rejects the operation and keeps the previous expression.
    const formulaContext = (line: BudgetLine): FormulaValidationContext => ({
      globals: model.globals,
      globalErrors: model.globalErrors,
      lines: model.version.lines,
      quantities: model.quantities,
      units: budget.units,
      project,
      line,
      lineId: line.id,
    });
    const numericDraftFormula = (formula: string): boolean => {
      const draft = stripFormulaEntryPrefix(formula);
      return !!parseRelativeDraft(draft)
        || !!parseAbsoluteDraft(draft)
        || /^\d+(\.\d+)?$/.test(draft)
        || pureNumericFormulaValue(draft) !== null;
    };
    const canEditFormulaCell = (line: BudgetLine, colKey: string): boolean => (
      isFormulaFieldKey(colKey) && !(line.fixedFee === true && (colKey === 'qty' || colKey === 'x'))
    );
    // Simulate the WHOLE batch's formula effects first, then validate every
    // formula commit against that post-batch line graph. This catches same-
    // batch reference cycles (two cells promising formulas that point at each
    // other) and avoids false cycles when another pasted cell breaks one by
    // replacing a formula with a number — both fail atomically with the
    // floating warning instead of storing a #CYCLE! cell.
    const virtualLinesById = new Map(model.version.lines.map(line => [line.id, { ...line } as BudgetLine]));
    for (const { commit, index } of lineCommits) {
      if (commit.scheduleLink !== undefined) continue;
      const target = virtualLinesById.get(commit.id);
      if (!target) continue;
      if (commit.reset) continue;
      if (commit.formula !== undefined && isFormulaFieldKey(commit.colKey)) {
        if (!canEditFormulaCell(target, commit.colKey)) continue;
        const key = FORMULA_FIELD_KEY[commit.colKey];
        const draft = stripFormulaEntryPrefix(commit.formula);
        if (numericDraftFormula(commit.formula)) {
          (target as unknown as Record<string, unknown>)[key] = undefined;
        } else {
          const currentComputed = linesById.get(commit.id);
          const baseForCell = commit.colKey === 'qty' ? (currentComputed?.qty ?? target.qty)
            : commit.colKey === 'rate' ? (currentComputed?.rateCents ?? target.rateCents) / 100
              : (currentComputed?.multiplier ?? target.multiplier);
          (target as unknown as Record<string, unknown>)[key] = normalizeFormulaExpression(replaceCellToken(draft, baseForCell));
        }
        continue;
      }
      if (commit.formula === undefined && ['qty', 'rate', 'x'].includes(commit.colKey)) {
        const value = commit.colKey === 'qty' ? qtyByCommit.get(index)
          : commit.colKey === 'rate' ? rateCentsByCommit.get(index)
            : xByCommit.get(index);
        if (value != null && isFormulaFieldKey(commit.colKey)) {
          const patch = replaceFormulaWithNumber(target as BudgetLine, commit.colKey, value, { readOnly: false, locked: false });
          if (patch) Object.assign(target, patch);
        }
      }
    }
    const normalizedFormulaByIndex = new Map<number, string>();
    const virtualLines = [...virtualLinesById.values()];
    for (const { commit, index } of lineCommits) {
      if (commit.formula === undefined || !isFormulaFieldKey(commit.colKey)) continue;
      if (numericDraftFormula(commit.formula)) continue;
      const currentComputed = linesById.get(commit.id);
      const current = currentComputed?.line;
      if (!current) continue;
      if (!canEditFormulaCell(current, commit.colKey)) {
        showFeedback('Fixed fee: Qty and Multiplier stay 1. Change the Rate instead.', {
          anchor: budgetFeedbackCellAnchor(() => budgetCellAnchorRef.current, commit.rowKey, commit.colKey),
        });
        return;
      }
      const baseForCell = commit.colKey === 'qty' ? currentComputed.qty
        : commit.colKey === 'rate' ? currentComputed.rateCents / 100
          : currentComputed.multiplier;
      const resolvedFormula = replaceCellToken(stripFormulaEntryPrefix(commit.formula), baseForCell);
      const virtual = virtualLinesById.get(commit.id) ?? current;
      const validation = validateFormulaDraft(commit.colKey, resolvedFormula, {
        ...formulaContext(virtual),
        line: virtual,
        lines: virtualLines,
      });
      if (isFormulaValidationFailure(validation)) {
        const where = current.description ? ` for “${current.description}”` : '';
        const single = commits.length === 1;
        showFeedback(`${FORMULA_FIELD_LABEL[commit.colKey]} formula rejected${where}: ${validation.error} ${single ? 'The previous value was kept.' : 'No cells were changed.'}`, {
          anchor: budgetFeedbackCellAnchor(
            () => budgetCellAnchorRef.current,
            commit.rowKey,
            commit.colKey,
          ),
        });
        return;
      }
      normalizedFormulaByIndex.set(index, validation.normalized);
    }
    // Enum cells are validated for the WHOLE paste before any dispatch: an
    // unknown unit/currency rejects the batch atomically instead of silently
    // applying neighbouring rates under the misspelled label.
    for (const { commit } of lineCommits) {
      if (commit.reset || commit.formula !== undefined || commit.scheduleLink !== undefined) continue;
      if (!linesById.has(commit.id)) continue;
      if (commit.colKey === 'unit') {
        const value = commit.value.trim();
        if (!value) continue;
        const unit = (budget.units || []).find(u => u.name.trim().toLowerCase() === value.toLowerCase());
        if (!unit) {
          const line = linesById.get(commit.id)?.line;
          showFeedback(`Unit “${value}” rejected${line?.description ? ` for “${line.description}”` : ''}: choose a unit from Library → Units. Nothing was changed.`, {
            anchor: budgetFeedbackCellAnchor(() => budgetCellAnchorRef.current, commit.rowKey, commit.colKey),
          });
          return;
        }
      } else if (commit.colKey === 'cur') {
        const value = commit.value.trim();
        if (!value) continue;
        const code = (budget.currencies || []).find(x => x.code.toUpperCase() === value.toUpperCase())?.code;
        if (!code) {
          const line = linesById.get(commit.id)?.line;
          showFeedback(`Currency “${value}” rejected${line?.description ? ` for “${line.description}”` : ''}: use a code from Library → Currencies. Nothing was changed.`, {
            anchor: budgetFeedbackCellAnchor(() => budgetCellAnchorRef.current, commit.rowKey, commit.colKey),
          });
          return;
        }
      }
    }
    // Switching a line to a fixed fee needs its own before/after confirmation.
    // A paste that includes such a conversion (plus any other cell) is refused
    // atomically rather than applying the other cells before the modal.
    const flatTargets = lineCommits.filter(({ commit }) => {
      if (commit.reset || commit.colKey !== 'unit') return false;
      const current = linesById.get(commit.id)?.line;
      if (!current || current.fixedFee === true) return false;
      const unit = (budget.units || []).find(u => u.name.trim().toLowerCase() === commit.value.trim().toLowerCase());
      return !!unit && unit.type === 'flat' && unit.id !== current.unit;
    });
    if (flatTargets.length > 1 || (flatTargets.length === 1 && commits.length > 1)) {
      const first = flatTargets[0].commit;
      showFeedback('Switching lines to a fixed fee needs its own confirmation — paste or change that unit one line at a time. Nothing was changed.', {
        anchor: budgetFeedbackCellAnchor(() => budgetCellAnchorRef.current, first.rowKey, first.colKey),
      });
      return;
    }

    // RM-446: unknown group/fringe names typed or pasted into pickers never
    // auto-create a silent 0% fringe. Collect every unknown in this batch,
    // review them together, and create + attach in ONE batch/undo only after
    // explicit confirmation (Cancel writes nothing). Confirmed creations are
    // added to the scan maps so the replayed commit attaches them immediately.
    const createdFringes = createdLibrary?.fringes || [];
    const createdGroups = createdLibrary?.groups || [];
    const existingFringeNames = new Map([...(budget.fringes || []), ...createdFringes].map(f => [f.name.trim().toLowerCase(), f.id]));
    const existingGroupNames = new Map([...(budget.groups || []), ...createdGroups].map(g => [g.name.trim().toLowerCase(), g.id]));
    const existingFringeIds = new Set([...(budget.fringes || []), ...createdFringes].map(f => f.id));
    const existingGroupIds = new Set([...(budget.groups || []), ...createdGroups].map(g => g.id));
    for (const [original, id] of Object.entries(createdLibrary?.fringeAliases || {})) {
      if (original.trim() && id) existingFringeNames.set(original.trim().toLowerCase(), id);
    }
    for (const [original, id] of Object.entries(createdLibrary?.groupAliases || {})) {
      if (original.trim() && id) existingGroupNames.set(original.trim().toLowerCase(), id);
    }
    const unknownFringeNames: string[] = [];
    const unknownGroupNames: string[] = [];
    for (const c of commits) {
      if (c.kind !== 'line' || c.reset || (c.colKey !== 'groups' && c.colKey !== 'fringes')) continue;
      const names = c.value.split(',').map(name => name.trim()).filter(Boolean);
      const known = c.colKey === 'fringes' ? existingFringeNames : existingGroupNames;
      const knownIds = c.colKey === 'fringes' ? existingFringeIds : existingGroupIds;
      for (const name of names) {
        // Id-space picker commits carry known stable ids for matched rows and
        // raw typed text for unknowns (create flow).
        if (c.valueKind === 'id' && knownIds.has(name)) continue;
        const key = name.toLowerCase();
        if (known.has(key)) continue;
        if (c.colKey === 'fringes') {
          if (!unknownFringeNames.some(item => item.toLowerCase() === key)) unknownFringeNames.push(name);
        } else if (!unknownGroupNames.some(item => item.toLowerCase() === key)) {
          unknownGroupNames.push(name);
        }
      }
    }
    if (unknownFringeNames.length > 0 || unknownGroupNames.length > 0) {
      setPendingCreate({
        commits,
        request: { groupNames: unknownGroupNames, fringeNames: unknownFringeNames },
      });
      return;
    }

    clearFeedback();

    const lineUpdates = new Map<string, Partial<BudgetLine>>();
    const newFringes: BudgetFringe[] = [...createdFringes];
    const newGroups: BudgetGroup[] = [...createdGroups];
    const fringeIdByName = existingFringeNames;
    const groupIdByName = existingGroupNames;
    const resolveNamed = (raw: string, existing: Map<string, string>): string[] => [...new Set(raw
      .split(',')
      .map(x => x.trim())
      .filter(Boolean)
      .flatMap(name => {
        const hit = existing.get(name.toLowerCase());
        return hit ? [hit] : [];
      }))];
    /** Id-space picker commits resolve known ids directly (stable across a
     * rename) and map raw create text through the name/alias map. */
    const resolveDefinitionIds = (
      raw: string,
      valueKind: 'id' | undefined,
      knownIds: ReadonlySet<string>,
      namesById: Map<string, string>,
    ): string[] => {
      const tokens = raw.split(',').map(x => x.trim()).filter(Boolean);
      if (valueKind !== 'id') return resolveNamed(raw, namesById);
      const out: string[] = [];
      for (const token of tokens) {
        if (knownIds.has(token)) out.push(token);
        else {
          const hit = namesById.get(token.toLowerCase());
          if (hit) out.push(hit);
        }
      }
      return [...new Set(out)];
    };

    dispatch({ type: 'BATCH_START' });
    try {
      for (let index = 0; index < commits.length; index++) {
        const c = commits[index];
        if (c.kind === 'line') {
          const current = linesById.get(c.id)?.line;
          if (!current) continue;
          if (c.scheduleLink !== undefined) {
            // Structured Qty `@` overlay commit: canonical LINK/UNLINK actions
            // inside this BATCH (one undo). Linking clears a pin (existing
            // LINK semantics); unlink keeps the currently charged effective
            // quantity as manual and clears source + pin.
            if (readOnly || versionLocked) continue;
            if (c.scheduleLink === 'unlink') {
              const keepQty = linesById.get(c.id)?.qty ?? current.qtyOverride ?? current.qty;
              dispatch({ type: 'UNLINK_BUDGET_LINE', payload: { lineId: c.id, keepQty } });
            } else {
              // Direct @ on a formula Qty cell replaces that formula with the
              // chosen live schedule link (same undo entry).
              if (current.qtyFormula) {
                dispatch({ type: 'UPDATE_BUDGET_LINE', payload: { id: c.id, updates: { qtyFormula: undefined } } });
              }
              dispatch({ type: 'LINK_BUDGET_LINE', payload: { lineId: c.id, source: c.scheduleLink } });
            }
            continue;
          }
          const patch = lineUpdates.get(c.id) || {};
          if (c.reset) {
            if (!readOnly && !versionLocked) {
              const resetPatch = planBudgetLineCellReset(current, c.colKey, {
                units: budget.units,
                locked: readOnly || versionLocked,
              });
              if (resetPatch) Object.assign(patch, resetPatch);
              if (c.colKey === 'qty') {
                const qtyPatch = commitBudgetLineQty(current, 0, {
                  readOnly,
                  locked: versionLocked,
                });
                if (qtyPatch) Object.assign(patch, qtyPatch);
              }
            }
          } else if (c.formula !== undefined && parseAbsoluteDraft(c.formula)) {
            const absolute = parseAbsoluteDraft(c.formula)!;
            if (!readOnly && !versionLocked && isFormulaFieldKey(c.colKey)) {
              const currentCell = linesById.get(c.id);
              const cellBase = c.colKey === 'qty' ? (currentCell?.qty ?? current.qty)
                : c.colKey === 'rate' ? (currentCell?.rateCents ?? current.rateCents) / 100
                  : (currentCell?.multiplier ?? current.multiplier);
              const result = evaluateFormula(absolute.rhs, { ...model.globals, CELL: cellBase, ME: cellBase }, {
                globalErrors: model.globalErrors,
                resolveLineRef: (id, prop) => {
                  const dep = linesById.get(id);
                  if (!dep) return { error: '#REF!' };
                  const p = String(prop).toLowerCase();
                  const value = p === 'qty' ? dep.qty : p === 'rate' ? dep.rateCents / 100 : p === 'mult' ? dep.multiplier : dep.localBaseCents / 100;
                  return Number.isFinite(value) ? { value } : { error: '#REF!' };
                },
              });
              if (!result.error) {
                const raw = result.value;
                const next = c.colKey === 'rate' ? Math.max(0, raw) : raw;
                if (Number.isFinite(next) && next >= 0) {
                  const stored = c.colKey === 'rate' ? Math.round(next * 100) : c.colKey === 'qty' ? Math.round(next) : next;
                  const numberPatch = replaceFormulaWithNumber(current, c.colKey, stored, { readOnly, locked: versionLocked });
                  if (numberPatch) Object.assign(patch, numberPatch);
                }
              }
            }
          } else if (c.formula !== undefined && (pureNumericFormulaValue(c.formula) !== null || /^\d+(\.\d+)?$/.test(c.formula.trim()))) {
            // Pure literal math (e.g. `=10` or `=23+32+3209`) stores its number.
            if (!readOnly && !versionLocked && isFormulaFieldKey(c.colKey)) {
              const numeric = pureNumericFormulaValue(c.formula) ?? Number(c.formula.trim());
              const safeValue = c.colKey === 'rate' ? Math.max(0, numeric)
                : c.colKey === 'qty' ? Math.max(0, Math.round(numeric)) : numeric;
              const stored = c.colKey === 'rate' ? Math.round(safeValue * 100) : safeValue;
              const numberPatch = replaceFormulaWithNumber(current, c.colKey, stored, {
                readOnly,
                locked: versionLocked,
              });
              if (numberPatch) Object.assign(patch, numberPatch);
            }
          } else if (c.formula !== undefined && parseRelativeDraft(c.formula)) {
            const relative = parseRelativeDraft(c.formula)!;
            if (!readOnly && !versionLocked && isFormulaFieldKey(c.colKey)) {
              const computed = linesById.get(c.id);
              const relCell = linesById.get(c.id);
              const relBase = c.colKey === 'qty' ? (relCell?.qty ?? current.qty)
                : c.colKey === 'rate' ? (relCell?.rateCents ?? current.rateCents) / 100
                  : (relCell?.multiplier ?? current.multiplier);
              const rhs = evaluateFormula(relative.rhs, { ...model.globals, CELL: relBase, ME: relBase }, {
                globalErrors: model.globalErrors,
                resolveLineRef: (id, prop) => {
                  const dep = linesById.get(id);
                  if (!dep) return { error: '#REF!' };
                  const p = String(prop).toLowerCase();
                  const value = p === 'qty' ? dep.qty : p === 'rate' ? dep.rateCents / 100 : p === 'mult' ? dep.multiplier : dep.localBaseCents / 100;
                  return Number.isFinite(value) ? { value } : { error: '#REF!' };
                },
              });
              if (!rhs.error) {
                if (computed) {
                  const base = c.colKey === 'qty' ? computed.qty
                    : c.colKey === 'rate' ? computed.rateCents / 100
                      : computed.multiplier;
                  const rawNext = applyRelativeOperator(base, relative.operator, rhs.value);
                  const next = rawNext !== null && c.colKey === 'rate' ? Math.max(0, rawNext) : rawNext;
                  if (next !== null && next >= 0) {
                    if (c.colKey === 'qty') {
                      const qtyPatch = commitBudgetLineQty(current, Math.round(next), { readOnly, locked: versionLocked });
                      if (qtyPatch) Object.assign(patch, qtyPatch);
                      if (current.qtyFormula) patch.qtyFormula = undefined;
                    } else if (c.colKey === 'rate') {
                      if (current.rateOverride == null) {
                        patch.rateCents = Math.round(next * 100);
                        if (current.rateFormula) patch.rateFormula = undefined;
                      }
                    } else {
                      const multPatch = commitBudgetLineMultiplier(current, next, { readOnly, locked: versionLocked });
                      if (multPatch) Object.assign(patch, multPatch);
                      if (current.multiplierFormula) patch.multiplierFormula = undefined;
                    }
                  }
                }
              }
            }
          } else if (c.formula !== undefined) {
            if (isFormulaFieldKey(c.colKey)) {
              const currentComputed = linesById.get(c.id);
              const formulaBase = c.colKey === 'qty' ? (currentComputed?.qty ?? current.qty)
                : c.colKey === 'rate' ? (currentComputed?.rateCents ?? current.rateCents) / 100
                  : (currentComputed?.multiplier ?? current.multiplier);
              const resolvedFormula = replaceCellToken(c.formula, formulaBase);
              // If resolving CELL/ME leaves only literal math, store the number.
              const literalValue = pureNumericFormulaValue(resolvedFormula);
              if (literalValue !== null) {
                const safeValue = c.colKey === 'rate' ? Math.max(0, literalValue)
                  : c.colKey === 'qty' ? Math.max(0, Math.round(literalValue)) : literalValue;
                const stored = c.colKey === 'rate' ? Math.round(safeValue * 100) : safeValue;
                const numberPatch = replaceFormulaWithNumber(current, c.colKey, stored, {
                  readOnly,
                  locked: versionLocked,
                });
                if (numberPatch) Object.assign(patch, numberPatch);
              } else if (!(current.fixedFee === true && (c.colKey === 'qty' || c.colKey === 'x'))) {
                const normalized = normalizedFormulaByIndex.get(index);
                const key = FORMULA_FIELD_KEY[c.colKey];
                if (normalized !== undefined) {
                  // Already validated against the whole post-batch graph; applying
                  // the precomputed normalized store avoids stale single-cell
                  // validation rejecting a valid multi-cell formula rewrite.
                  if (readOnly || versionLocked) {
                    // locked/read-only: no write
                  } else if (normalized) {
                    patch[key] = normalized;
                  } else if (current[key]) {
                    patch[key] = undefined;
                  }
                } else {
                  const formulaPatch = commitFormulaToLine(current, c.colKey, resolvedFormula, {
                    ...formulaContext(current),
                    readOnly,
                    locked: versionLocked,
                  });
                  if (formulaPatch) Object.assign(patch, formulaPatch);
                }
              }
            }
          } else if (isFormulaFieldKey(c.colKey) && current[FORMULA_FIELD_KEY[c.colKey]]) {
            // Typing a number over a formula replaces it atomically: clear the
            // formula and apply the field's normal numeric/pin semantics.
            const value = c.colKey === 'qty'
              ? qtyByCommit.get(index)
              : c.colKey === 'rate'
                ? rateCentsByCommit.get(index)
                : xByCommit.get(index);
            const replacement = replaceFormulaWithNumber(current, c.colKey, value ?? null, {
              ...formulaContext(current),
              readOnly,
              locked: versionLocked,
            });
            if (replacement) Object.assign(patch, replacement);
            else if (c.colKey === 'rate' && current.rateOverride != null) {
              showFeedback('Rate override is set in Line details → General. Clear it there to edit Rate here.', {
                anchor: budgetFeedbackCellAnchor(() => budgetCellAnchorRef.current, c.rowKey, c.colKey),
              });
            }
          } else if (c.colKey === 'item') patch.description = c.value.trim() || current.description;
          else if (c.colKey === 'qty') {
            const parsedQty = qtyByCommit.get(index);
            if (parsedQty != null) {
              const qtyPatch = commitBudgetLineQty(current, parsedQty, {
                readOnly,
                locked: versionLocked,
              });
              if (qtyPatch) Object.assign(patch, qtyPatch);
            }
          } else if (c.colKey === 'rate') {
            const cents = rateCentsByCommit.get(index);
            if (cents != null) patch.rateCents = cents;
          } else if (c.colKey === 'x') {
            const parsedX = xByCommit.get(index);
            if (parsedX != null) {
              const xPatch = commitBudgetLineMultiplier(current, parsedX, {
                readOnly,
                locked: versionLocked,
              });
              if (xPatch) Object.assign(patch, xPatch);
            }
          } else if (c.colKey === 'unit') {
            const unit = (budget.units || []).find(u => u.name.trim().toLowerCase() === c.value.trim().toLowerCase());
            if (unit && !readOnly && !versionLocked && unit.id !== current.unit) {
              if (unit.type === 'flat' && current.fixedFee !== true) {
                // Never silently turn an existing line into a fixed deal: open
                // the before/after confirmation instead of mutating now.
                setFixedFeeRequest({ lineId: current.id, targetUnitId: unit.id });
              } else {
                Object.assign(patch, unitChangePatch(current, unit.id, budget.units));
              }
            }
          } else if (c.colKey === 'cur') {
            const code = (budget.currencies || []).find(x => x.code.toUpperCase() === c.value.trim().toUpperCase())?.code;
            if (code) patch.currency = code;
          } else if (c.colKey === 'fringes') {
            // The picker shows applied (incl. group-derived) fringes; only
            // direct assignments are stored, so group-derived rows stay implicit.
            patch.fringes = directFringeSelection(
              current,
              budget.fringes || [],
              resolveDefinitionIds(c.value, c.valueKind, existingFringeIds, fringeIdByName),
            );
          } else if (c.colKey === 'groups') {
            patch.groups = resolveDefinitionIds(c.value, c.valueKind, existingGroupIds, groupIdByName);
          }
          if (Object.keys(patch).length > 0) lineUpdates.set(c.id, patch);
        } else if (c.kind === 'category' && c.colKey === 'item') {
          const parsed = parseRowTitle(c.value);
          if (parsed) dispatch({ type: 'UPDATE_BUDGET_CATEGORY', payload: { id: c.id, updates: parsed } });
        } else if (c.kind === 'account' && c.colKey === 'item') {
          const parsed = parseRowTitle(c.value);
          if (parsed) dispatch({ type: 'UPDATE_BUDGET_ACCOUNT', payload: { id: c.id, updates: parsed } });
        }
      }
      // Typed-but-unknown fringe/group names create their library entries in
      // the SAME batch (the EntityDropdown "add new" contract).
      if (newFringes.length > 0) {
        dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'fringes', value: [...(budget.fringes || []), ...newFringes] } });
      }
      if (newGroups.length > 0) {
        dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'groups', value: [...(budget.groups || []), ...newGroups] } });
      }
      if (lineUpdates.size > 0) {
        dispatch({
          type: 'BULK_UPDATE_BUDGET_LINES',
          payload: { updates: [...lineUpdates.entries()].map(([id, updates]) => ({ id, updates })) },
        });
      }
    } finally {
      dispatch({ type: 'BATCH_COMMIT' });
    }
  }, [dispatch, linesById, budget.fringes, budget.groups, budget.units, budget.currencies, readOnly, versionLocked, showFeedback, clearFeedback, model.globals, model.globalErrors, model.version.lines, model.quantities, project]);

  const updateLine = React.useCallback((id: string, updates: Partial<BudgetLine>) => {
    const current = linesById.get(id)?.line;
    if (!current) return;
    const next: Partial<BudgetLine> = { ...updates };
    let invalid = false;
    for (const field of ['qty', 'rate', 'x'] as const) {
      const key = FORMULA_FIELD_KEY[field];
      if (!(key in updates)) continue;
      const raw = updates[key];
      const validation = validateFormulaDraft(field, raw ?? '', {
        globals: model.globals,
        globalErrors: model.globalErrors,
        lines: model.version.lines,
        quantities: model.quantities,
        units: budget.units,
        project,
        line: current,
        lineId: current.id,
      });
      if (isFormulaValidationFailure(validation)) {
        delete next[key];
        invalid = true;
        showFeedback(`${FORMULA_FIELD_LABEL[field]} formula: ${validation.error}`);
      } else {
        (next as Record<string, unknown>)[key] = validation.normalized || undefined;
      }
    }
    if (!invalid) clearFeedback();
    if (Object.keys(next).length > 0) {
      notifyLineEdit(id, Object.keys(updates).flatMap(key => LINE_EDIT_FLASH_COLUMNS[key] || []));
      dispatch({ type: 'UPDATE_BUDGET_LINE', payload: { id, updates: next } });
    }
  }, [dispatch, linesById, budget.units, model.globals, model.globalErrors, model.version.lines, model.quantities, project, showFeedback, clearFeedback]);

  /** Cost Report inline edits: one bulk action, one undo entry. */
  const updateCostLines = React.useCallback((updates: { id: string; updates: Partial<BudgetLine> }[]) => {
    if (updates.length === 0) return;
    dispatch({ type: 'BULK_UPDATE_BUDGET_LINES', payload: { updates } });
  }, [dispatch]);

  const exportCsv = () => downloadFile(exportBudgetCsv(project), budgetFilename(project, 'csv'), 'text/csv');
  const exportJson = () => downloadFile(exportBudgetJson(project), budgetFilename(project, 'json'), 'application/json');

  const importJson = async (file: File) => {
    const text = await file.text();
    const result = parseBudgetJsonResult(text);
    if (isBudgetJsonParseError(result)) {
      await dialog.alert({ title: 'Could not read this budget', message: result.error });
      return;
    }
    const ok = await dialog.confirm({
      title: 'Replace the current budget?',
      message: 'The imported budget replaces the chart, library and all versions. Undo is available.',
      danger: true,
      suppressKey: 'lemon_schedule_budget_import_replace',
    });
    if (ok) dispatch({ type: 'IMPORT_BUDGET', payload: { budget: result.budget } });
  };

  const categoryTotal = focusCategoryId ? model.categories.find(c => c.category.id === focusCategoryId) : undefined;
  const filterScope = React.useMemo(
    () => ({ active: !!rowFilter.trim(), counts: filterCounts }),
    [rowFilter, filterCounts],
  );
  const costCategoryTotal = mode === 'cost' && focusCategoryId
    ? costReport?.categories.find(c => c.categoryId === focusCategoryId)
    : undefined;
  const railItems: CategoryRailItem[] = mode === 'cost' && costReport
    ? costReport.categories.map(cat => ({
        id: cat.categoryId,
        number: cat.number,
        name: cat.name,
        meta: formatPercent(cat.row.percentUsed, 1),
        amountCents: cat.row.efcCents,
        detail: cat.row.varianceCents === 0 ? undefined : varianceLabel(cat.row.varianceCents, costSettings),
        detailTone: cat.row.varianceCents > 0 ? 'good' : cat.row.varianceCents < 0 ? 'bad' : undefined,
        notInBudget: !cat.inBudget,
      }))
    : model.categories.map(cat => ({
        id: cat.category.id,
        number: cat.category.number,
        name: cat.category.name,
        // Share of included pre-adjustment costs (never gross vs net-after-incentives).
        meta: model.totals.subtotalCents > 0
          ? formatPercent((cat.totalCents / model.totals.subtotalCents) * 100, 1)
          : '',
        amountCents: cat.totalCents,
      }));

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[var(--ui-modal-header-base)]">
      {feedbackRegion}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-[color:var(--ui-border)] shrink-0 flex-wrap">
        {mode === 'budget' ? (
          <>
            <BudgetToolbar
              readOnly={readOnly}
              reviewStatus={reviewStatus}
              rowFilter={rowFilter}
              onRowFilterChange={setRowFilter}
              filterCounts={filterCounts}
              onAddLine={addLinePrimary}
              onAddCategory={addCategory}
              onAddAccount={addAccount}
              onAddMarkup={addMarkup}
              onAddMultipleLines={addMultipleLines}
              categories={addCategoryOptions}
              onOpenReview={() => setReviewOpen(true)}
              rateReviewActive={rateReviewActive}
              onToggleRateReview={toggleRateReviewFilter}
              printDesigns={printDesigns}
              onPrintDesign={onPrintDesign}
              onSaveDesign={(design) => { void saveReportDesign(design); }}
              onExportCsv={exportCsv}
              onExportJson={exportJson}
              onImport={() => fileRef.current?.click()}
              viewMenuHostRef={setViewBarHost}
            />
            <span ref={inspectorToggleWrapRef} className="contents">
              <Button
                theme="light"
                variant={inspectorOpen ? 'outline' : 'subtle'}
                onClick={() => setInspectorOpenPersisted(!inspectorOpen)}
                aria-pressed={inspectorOpen}
                aria-controls={inspectorNarrow ? undefined : 'budget-inspector'}
                title="Line, version and Library inspector"
                data-budget-inspector-toggle
              >
                <PanelRight className="w-3.5 h-3.5" aria-hidden="true" /> Inspector
              </Button>
            </span>
          </>
        ) : (
          <CostReportToolbar
            report={costReport}
            project={project}
            state={costPeriod}
            onChange={patch => setCostPeriod(prev => ({ ...prev, ...patch }))}
            rowFilter={rowFilter}
            onRowFilterChange={setRowFilter}
            filterCounts={filterCounts}
            printDesigns={costPrintDesigns}
            onPrintDesign={onPrintDesign}
            onSaveDesign={(design) => { void saveReportDesign(design); }}
          />
        )}
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void importJson(file);
            if (fileRef.current) fileRef.current.value = '';
          }}
        />
      </div>

      <BudgetKpis
        mode={mode}
        model={model}
        report={costReport}
        costPeriod={costPeriod}
        versionName={model.version.name}
        focusCategory={categoryTotal}
        focusCostCategory={costCategoryTotal}
        filter={filterScope}
      />

      <div ref={workspaceRef} className="flex-1 flex min-h-0">
        {!narrowCategoryPicker && (
          <CategoryRail
            items={railItems}
            settings={mode === 'cost' ? costSettings : settings}
            focusCategoryId={focusCategoryId}
            onFocus={(id) => { unfoldAll(); setFocusCategoryId(id); }}
            mode={mode}
            readOnly={readOnly}
            onAddCategory={mode === 'budget' ? addCategory : undefined}
            onMenu={mode === 'budget' ? (e, categoryId) => setRailMenu({ x: e.clientX, y: e.clientY, categoryId }) : undefined}
            workspaceWidth={availableSheetWidth}
            sheetFullWidth={(mode === 'cost' ? COST_SHEET_WIDTH : BUDGET_SHEET_WIDTH) + GLIDE_SCROLL_GUTTER}
            inspectorOpen={inspectorPresence.mounted && !inspectorNarrow}
          />
        )}

        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          {narrowCategoryPicker && (
            <div className="flex shrink-0 items-center gap-2 border-b border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-2 py-1.5" data-budget-category-picker>
              <span className="shrink-0 text-[10px] font-medium text-[color:var(--ui-text-muted)]">Category</span>
              <div className="min-w-0 w-56 max-w-full">
                <SettingSelect
                  value={focusCategoryId ?? ''}
                  options={[
                    { v: '', l: 'All categories' },
                    ...railItems.map(item => ({
                      v: item.id,
                      l: [item.number, item.name].filter(Boolean).join(' '),
                    })),
                  ]}
                  onChange={value => { unfoldAll(); setFocusCategoryId(value || null); }}
                  ariaLabel="Filter by category"
                />
              </div>
            </div>
          )}
          {mode === 'cost' ? (
            costReport ? (
              <CostReportView
                project={project}
                report={costReport}
                readOnly={readOnly}
                focusCategoryId={focusCategoryId}
                filter={rowFilter}
                viewEpoch={railEpoch}
                onFilterCounts={updateFilterCounts}
                onLineUpdates={updateCostLines}
                feedback={feedbackActions}
                viewRestore={sheetRestore}
                onViewChange={handleViewChange}
              />
            ) : (
              <div className="flex-1 flex items-center justify-center p-10 text-center text-xs text-[color:var(--ui-text-muted)]">
                No cost report — the active budget version is unavailable.
              </div>
            )
          ) : (
            <BudgetGrid
              model={model}
              project={project}
              projectId={project.id}
              readOnly={readOnly}
              focusCategoryId={focusCategoryId}
              filter={rowFilter}
              reviewStatus={reviewStatus}
              viewEpoch={railEpoch}
              onFilterCounts={updateFilterCounts}
              onCommit={commitEdits}
              onOpenLine={openLineModal}
              onUnpinLine={unpinLine}
              onUnlinkLine={unlinkLineKeepQty}
              onOpenNode={(kind, id) => setEditingNode({ kind, id })}
              onAddAccount={addAccount}
              onQuickAddLine={quickAddLine}
              onQuickAddAccountLine={quickAddAccountLine}
              onQuickAddLineBelow={quickAddLineBelow}
              onQuickAddLastLine={quickAddLastLine}
              onBulkAddLines={promptAddLines}
              onDuplicateLine={duplicateLine}
              onDeleteCategory={confirmDeleteCategory}
              onDeleteAccount={confirmDeleteAccount}
              onDeleteLine={confirmDeleteLine}
              onDeleteMarkup={confirmDeleteMarkup}
              onOpenMarkup={(id) => setEditingMarkupId(id)}
              onEditDefinition={openDefinitionEditor}
              viewRestore={sheetRestore}
              onViewChange={handleViewChange}
              onRestoreCell={restoreGridCell}
              onRegisterCellAnchor={registerBudgetCellAnchor}
              onBeginRangeBatch={() => dispatch({ type: 'BATCH_START' })}
              onEndRangeBatch={() => dispatch({ type: 'BATCH_COMMIT' })}
              viewMenuPortalTarget={viewBarHost}
            />
          )}
          <BudgetScopeFooter
            mode={mode}
            settings={mode === 'cost' ? costSettings : settings}
            costReport={costReport}
            categoryTotal={categoryTotal}
            costCategoryTotal={costCategoryTotal}
            rowFilter={rowFilter}
            filterCounts={filterCounts}
            lineCount={linesById.size}
          />
        </div>
        {mode === 'budget' && (
          <BudgetInspector
            open={inspectorOpen}
            narrow={inspectorNarrow}
            project={project}
            model={model}
            readOnly={readOnly}
            selectedLine={selectedLine}
            onClose={closeInspector}
            onOpenLibrary={(section) => onOpenLibrary?.(section)}
            onSetGroupExcluded={(groupId, excluded) => {
              if (readOnly) return;
              notifyGlideLocalChange();
              dispatch({ type: 'SET_BUDGET_VERSION_EXCLUSION', payload: { groupId, excluded } });
            }}
            onSetLibraryGroups={(groups) => {
              if (readOnly) return;
              notifyGlideLocalChange();
              dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'groups', value: groups } });
            }}
            onSetLibraryFringes={(fringes) => {
              if (readOnly) return;
              notifyGlideLocalChange();
              dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'fringes', value: fringes } });
            }}
            onAssignLineGroups={(lineId, groups) => {
              if (readOnly) return;
              notifyLineEdit(lineId, ['groups']);
              dispatch({ type: 'UPDATE_BUDGET_LINE', payload: { id: lineId, updates: { groups } } });
            }}
            onAssignLineFringes={(lineId, fringes) => {
              if (readOnly) return;
              notifyLineEdit(lineId, ['fringes']);
              dispatch({ type: 'UPDATE_BUDGET_LINE', payload: { id: lineId, updates: { fringes } } });
            }}
            onCreateGlobal={(global) => {
              if (readOnly) return;
              notifyGlideLocalChange();
              dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'globals', value: [...(budget.globals || []), global] } });
            }}
            onCommitGlobalEdit={(globalId, edit) => {
              if (readOnly) return 'This budget is read-only.';
              if (edit.colKey === 'symbol') {
                const plan = planBudgetGlobalRename(budget, globalId, edit.value);
                if (!plan.ok) return plan.reason || 'Rename blocked.';
                if (plan.changedGlobalCount > 0 || plan.changedLineCount > 0) {
                  notifyGlideLocalChange();
                  dispatch({ type: 'RENAME_BUDGET_GLOBAL', payload: { id: globalId, symbol: plan.to } });
                }
                return null;
              }
              const globals = budget.globals || [];
              const row = globals.findIndex(global => global.id === globalId);
              if (row < 0) return 'Global not found.';
              const result = commitBudgetGlobalEdits(
                globals,
                [{ row, colKey: edit.colKey, value: edit.value }],
                { units: budget.units || [] },
              );
              if (isLibraryCommitError(result)) return result.error;
              notifyGlideLocalChange();
              dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'globals', value: result.value } });
              return null;
            }}
          />
        )}
      </div>

      <ContextMenu open={!!railMenu} x={railMenu?.x ?? 0} y={railMenu?.y ?? 0} onClose={() => setRailMenu(null)}>
        {railMenu?.categoryId && (
          <>
            <ContextMenuItem onClick={() => { const id = railMenu.categoryId!; setRailMenu(null); setEditingNode({ kind: 'category', id }); }}>Edit category</ContextMenuItem>
            <ContextMenuItem onClick={() => { const id = railMenu.categoryId!; setRailMenu(null); addAccount(id); }}>Add account</ContextMenuItem>
            <ContextMenuItem onClick={() => { const id = railMenu.categoryId!; setRailMenu(null); void confirmDeleteCategory(id); }}>Delete category</ContextMenuItem>
            <ContextMenuDivider />
          </>
        )}
        <ContextMenuItem icon={<Plus className="w-3.5 h-3.5" />} onClick={() => { setRailMenu(null); addCategory(); }}>New category</ContextMenuItem>
      </ContextMenu>

      {editingNode && (editingCategory || editingAccount) && (
        <BudgetNodeModal
          open
          kind={editingNode.kind}
          category={editingCategory}
          account={editingAccount}
          readOnly={readOnly}
          onClose={() => setEditingNode(null)}
          onUpdateCategory={(updates) => { if (editingCategory) { notifyGlideLocalChange(); dispatch({ type: 'UPDATE_BUDGET_CATEGORY', payload: { id: editingCategory.id, updates } }); } }}
          onUpdateAccount={(updates) => { if (editingAccount) { notifyGlideLocalChange(); dispatch({ type: 'UPDATE_BUDGET_ACCOUNT', payload: { id: editingAccount.id, updates } }); } }}
          onDelete={() => {
            if (editingCategory) void confirmDeleteCategory(editingCategory.id);
            if (editingAccount) void confirmDeleteAccount(editingAccount.id);
            setEditingNode(null);
          }}
          onAdd={() => {
            if (editingNode.kind === 'category' && editingCategory) addAccount(editingCategory.id);
            if (editingNode.kind === 'account' && editingAccount) addLine(editingAccount.id);
            setEditingNode(null);
          }}
          rollup={editingRollup}
          settings={mode === 'cost' ? costSettings : settings}
        />
      )}

      {editingMarkup && (
        <BudgetMarkupModal
          open
          markup={editingMarkup}
          settings={settings}
          model={model}
          readOnly={readOnly}
          onClose={() => setEditingMarkupId(null)}
          onUpdate={(updates) => {
            notifyGlideLocalChange();
            dispatch({
              type: 'SET_BUDGET_LIBRARY',
              payload: { key: 'markups', value: (budget.markups || []).map(m => m.id === editingMarkup.id ? { ...m, ...updates } : m) },
            });
          }}
          onDelete={() => { void confirmDeleteMarkup(editingMarkup.id); setEditingMarkupId(null); }}
        />
      )}

      {editingLine && (
        <BudgetLineModal
          open
          onClose={closeLineModal}
          line={editingLine}
          model={model}
          project={project}
          readOnly={readOnly}
          initialTab={editingLineTab}
          onUpdate={(updates) => updateLine(editingLine.id, updates)}
          onDelete={() => { void confirmDeleteLine(editingLine.id); closeLineModal(); }}
          onDuplicate={() => { duplicateLine(editingLine.id); closeLineModal(); }}
          onLink={(source) => { notifyLineEdit(editingLine.id, ['qty']); dispatch({ type: 'LINK_BUDGET_LINE', payload: { lineId: editingLine.id, source } }); }}
          onUnlink={() => { notifyLineEdit(editingLine.id, ['qty']); dispatch({ type: 'UNLINK_BUDGET_LINE', payload: { lineId: editingLine.id, keepQty: linesById.get(editingLine.id)?.qty } }); }}
          onPin={(qty) => { notifyLineEdit(editingLine.id, ['qty']); dispatch({ type: 'PIN_BUDGET_LINE', payload: { lineId: editingLine.id, qty } }); }}
          onUnpin={() => unpinLine(editingLine.id)}
        />
      )}

      {definitionEdit && (
        <BudgetDefinitionEditor
          target={definitionEdit.target}
          fringes={budget.fringes || []}
          groups={budget.groups || []}
          units={budget.units || []}
          settingsPosting={settings.fringePosting}
          readOnly={readOnly || versionLocked}
          onClose={outcome => closeDefinitionEditor(outcome)}
          onSaveFringe={(id, patch) => {
            if (readOnly || versionLocked) { closeDefinitionEditor('unavailable'); return; }
            notifyGlideLocalChange();
            dispatch({
              type: 'SET_BUDGET_LIBRARY',
              payload: {
                key: 'fringes',
                value: (budget.fringes || []).map(fringe => (
                  fringe.id === id ? { ...fringe, ...patch, id: fringe.id } : fringe
                )),
              },
            });
            closeDefinitionEditor('saved');
          }}
          onSaveGroup={(id, patch) => {
            if (readOnly || versionLocked) { closeDefinitionEditor('unavailable'); return; }
            notifyGlideLocalChange();
            dispatch({
              type: 'SET_BUDGET_LIBRARY',
              payload: {
                key: 'groups',
                value: (budget.groups || []).map(group => (
                  group.id === id ? { ...group, ...patch } : group
                )),
              },
            });
            closeDefinitionEditor('saved');
          }}
        />
      )}

      <BudgetCreateModal
        open={!!pendingCreate}
        request={pendingCreate?.request ?? null}
        groups={budget.groups || []}
        fringes={budget.fringes || []}
        units={budget.units || []}
        settingsPosting={settings.fringePosting}
        readOnly={readOnly}
        onCancel={() => {
          const first = pendingCreate?.commits[0];
          setPendingCreate(null);
          if (first) focusGridCell(first.rowKey, first.colKey, { preserveScroll: true });
        }}
        onConfirm={({ groups: createdGroups, fringes: createdFringes }) => {
          const pending = pendingCreate;
          setPendingCreate(null);
          if (!pending) return;
          // Drafts keep request order; map the original pasted spelling to the
          // created id so a rename inside the modal still resolves on replay.
          const groupAliases: Record<string, string> = {};
          (pending.request.groupNames || []).forEach((name, index) => {
            const created = createdGroups[index];
            if (name.trim() && created) groupAliases[name.trim().toLowerCase()] = created.id;
          });
          const fringeAliases: Record<string, string> = {};
          (pending.request.fringeNames || []).forEach((name, index) => {
            const created = createdFringes[index];
            if (name.trim() && created) fringeAliases[name.trim().toLowerCase()] = created.id;
          });
          commitEdits(pending.commits, {
            groups: createdGroups,
            fringes: createdFringes,
            groupAliases,
            fringeAliases,
          });
          const first = pending.commits[0];
          if (first) focusGridCell(first.rowKey, first.colKey, { preserveScroll: true });
        }}
      />

      <FixedFeeConversionModal
        open={!!fixedFeeRequest && !!fixedFeePlan}
        plan={fixedFeePlan}
        settings={model.settings}
        onCancel={() => setFixedFeeRequest(null)}
        onConfirm={plan => {
          setFixedFeeRequest(null);
          notifyGlideLocalChange();
          dispatch({ type: 'UPDATE_BUDGET_LINE', payload: { id: plan.lineId, updates: plan.patch } });
        }}
      />

      {reviewOpen && reviewDiff && (
        <ScheduleReviewModal
          open
          onClose={() => setReviewOpen(false)}
          project={project}
          diff={reviewDiff}
          reviewStatus={reviewStatus}
          settings={settings}
          readOnly={readOnly}
          onApply={applyReview}
          onShowRateReview={showRateReviewLines}
        />
      )}
    </div>
  );
}

/** Type guard (the repo compiles without strictNullChecks, where truthiness
 *  on a boolean discriminant does not narrow the union). */
function isFormulaValidationFailure(
  result: FormulaValidationResult,
): result is Extract<FormulaValidationResult, { ok: false }> {
  return result.ok === false;
}

/** "1200  Producers" → { number, name }; a bare name keeps the number. */
function parseRowTitle(value: string): { number?: string; name: string } | null {
  const text = value.trim();
  if (!text) return null;
  const match = /^(\d+)\s+(.*)$/.exec(text);
  if (match) {
    const name = match[2].trim();
    return name ? { number: match[1], name } : null;
  }
  return { name: text };
}
