import React from 'react';
import { BookOpen, RefreshCw, Sparkles } from 'lucide-react';
import { type PickerItem } from '@gabriel/ui-kit';
import type {
  Budget, BudgetCurrency, BudgetFringe, BudgetGlobal, BudgetGroup, BudgetMarkup,
  BudgetUnit, BudgetVersion, Project,
} from '../../types';
import { notifyGlideLocalChange } from '../../lib/glideFlash';
import type { BudgetModel } from '../../lib/budget/calc';
import {
  activeBudgetVersion,
  makeBudgetGlobal, makeDefaultBudgetMarkup, makeBudgetUnit,
} from '../../lib/budget/model';
import { describeBaseCurrencySwitch, planBaseCurrencySwitch } from '../../lib/budget/currencySwitch';
import {
  commitBudgetCurrencyEdits, commitBudgetFringeEdits, commitBudgetGlobalEdits,
  commitBudgetGroupEdits, commitBudgetUnitEdits, isLibraryCommitError, isSystemBudgetGlobal,
  nextGeneratedIdentifier, uniqueGeneratedName, type LibraryCellEdit, type LibraryCommitResult,
} from '../../lib/budget/libraryInputs';
import {
  analyzeBudgetGlobalUsage, analyzeBudgetLibraryDelete, planBudgetGlobalRename,
  planBudgetLibraryDelete, type BudgetGlobalRenamePlan,
} from '../../lib/budget/libraryReferences';
import { applyRatesToCurrencies, fetchDailyRates, formatRatesSyncedAt } from '../../lib/budget/rates';
import { unitHoursDependencies } from '../../lib/budget/units';
import { computeSystemGlobalsDetailed } from '../../lib/budget/scheduleSync';
import { useProject } from '../../store';
import { useDialog } from '../Dialog';
import Button from '../Button';
import type { InlineGlideColumn, InlineGlideEdit } from '../InlineGlideTable';
import type { GlideViewRestore, GlideViewState } from '../../lib/glideViewState';
import {
  FRINGE_CALC_OPTIONS, FRINGE_POSTING_OPTIONS, MARKUP_KIND_OPTIONS, UNIT_TYPE_OPTIONS,
} from '../../lib/budget/libraryCatalog';
import {
  BUDGET_LIBRARY_SECTION_STORAGE_KEY, resolveBudgetLibrarySection,
  type BudgetLibrarySectionId,
} from '../../lib/budget/librarySections';
import { buildFormulaBook, type FormulaBookEntry } from '../../lib/budget/formulaBook';
import { formulaErrorMessage } from '../../lib/budget/formula';
import { BudgetLibraryNav } from './BudgetLibraryNav';
import { BudgetLibraryTable, type LibraryRow, type LibraryTableKey } from './BudgetLibraryTable';
import {
  BudgetLibraryGeneralSection, BudgetLibraryOvertimeSection, BudgetLibrarySystemValues,
  describeGlobalUsage, globalDisplayValue, previewGlobalFormulaDraft,
} from './BudgetLibrarySections';
import { confirmBudgetLibraryDelete } from './libraryDeleteDialog';
import { BudgetGroupModal } from './BudgetGroupModal';
import { BudgetCreateModal, type BudgetCreateRequest } from './BudgetEntityForms';
import { BudgetMarkupModal } from './BudgetMarkupModal';
import { FormulaBookModal } from './FormulaBookModal';
import StarterGlobalsModal from './StarterGlobalsModal';
import { starterPayProfiles } from '../../lib/payProfiles';
import { PayProfilesModal } from '../production/day/pay/PayProfilesModal';

const TABLE_SECTIONS: readonly BudgetLibrarySectionId[] = ['fringes', 'groups', 'globals', 'units', 'currencies', 'markups'];

/* Stable column arrays (module constants): building a fresh literal in render
 * would re-resolve the personal column view and schedule a full-grid repaint
 * on every parent render (R3 #3). */
type LibraryColumn = InlineGlideColumn & { editable?: boolean; swatch?: boolean };
const FRINGES_COLUMNS: LibraryColumn[] = [
  { key: 'name', label: 'Name', width: 200, editable: true },
  { key: 'calc', label: 'Calc', width: 110, editable: true },
  { key: 'percent', label: 'Percent', width: 70, align: 'right', editable: true },
  { key: 'amount', label: 'Amount', width: 80, align: 'right', editable: true },
  { key: 'basisUnit', label: 'Per-unit basis', width: 110, editable: true },
  { key: 'cutoff', label: 'Cutoff', width: 80, align: 'right', editable: true },
  { key: 'posting', label: 'Posting', width: 90, editable: true },
  { key: 'groups', label: 'Groups', width: 120, editable: true },
];
const GROUPS_COLUMNS: LibraryColumn[] = [
  { key: 'name', label: 'Name', width: 220, editable: true },
  { key: 'color', label: 'Colour', width: 130, swatch: true, editable: true },
  // Inclusion is per budget version (Budget sheet → Groups), never a shared
  // Library toggle; definitions and colours are what the Library owns.
  { key: 'inBudget', label: 'Included', width: 110, align: 'center' },
];
const GLOBALS_COLUMNS: LibraryColumn[] = [
  { key: 'symbol', label: 'Symbol', width: 130, editable: true },
  { key: 'description', label: 'Description', width: 260, editable: true },
  { key: 'value', label: 'Value', width: 170, align: 'right', editable: true },
];
const UNITS_COLUMNS: LibraryColumn[] = [
  { key: 'name', label: 'Name', width: 140, editable: true },
  { key: 'plural', label: 'Plural', width: 140, editable: true },
  { key: 'type', label: 'Type', width: 100, editable: true },
  { key: 'hours', label: 'Hours', width: 70, align: 'right', editable: true },
];
const CURRENCIES_COLUMNS: LibraryColumn[] = [
  { key: 'code', label: 'Code', width: 90 },
  { key: 'symbol', label: 'Symbol', width: 80, editable: true },
  { key: 'rate', label: 'Rate to base', width: 110, align: 'right', editable: true },
];
const MARKUPS_COLUMNS: LibraryColumn[] = [
  { key: 'name', label: 'Name', width: 180 },
  { key: 'kind', label: 'Kind', width: 100 },
  { key: 'calc', label: 'Calc', width: 90 },
  { key: 'percent', label: 'Percent', width: 70, align: 'right' },
  { key: 'amount', label: 'Amount', width: 80, align: 'right' },
  { key: 'compound', label: 'Compound', width: 80, align: 'center' },
];

function isTableSection(id: BudgetLibrarySectionId): id is LibraryTableKey {
  return TABLE_SECTIONS.includes(id);
}

function readStoredSection(): BudgetLibrarySectionId {
  try {
    return resolveBudgetLibrarySection(localStorage.getItem(BUDGET_LIBRARY_SECTION_STORAGE_KEY));
  } catch {
    return resolveBudgetLibrarySection(null);
  }
}

/** Apply a validated global-rename plan to a working budget (mirrors the
 *  reducer's exact-token cascade) so the rest of a multi-cell batch validates
 *  against the renamed globals before anything is dispatched. */
function applyGlobalRenamePlan(budget: Budget, plan: BudgetGlobalRenamePlan): Budget {
  if (!plan.ok) return budget;
  const updatesById = new Map(plan.versionUpdates.map(update => [update.versionId, update]));
  const applyVersion = (version: BudgetVersion): BudgetVersion => {
    const update = updatesById.get(version.id);
    if (!update || update.updates.length === 0) return version;
    const byLine = new Map(update.updates.map(item => [item.id, item.updates]));
    return {
      ...version,
      lines: (version.lines || []).map(line => (
        byLine.has(line.id) ? { ...line, ...byLine.get(line.id)!, id: line.id } : line
      )),
    };
  };
  return {
    ...budget,
    globals: plan.globals,
    versions: (budget.versions || []).map(applyVersion),
    versionTrash: (budget.versionTrash || []).map(item => {
      const update = updatesById.get(item.version.id);
      if (!update || update.updates.length === 0) return item;
      return { ...item, version: applyVersion(item.version) };
    }),
  };
}

/** Budget Library + settings (roadmap 410; `docs/BUDGETING-SURFACES.md` §4).
 *  One section at a time: General, Overtime, Fringes, Groups, Globals, Units,
 *  Currencies and Markups. The chart/library are SHARED across every version. */
export function BudgetLibraryView({ model, project, readOnly }: { model: BudgetModel; project: Project; readOnly: boolean }) {
  const { dispatch } = useProject();
  const dialog = useDialog();
  const budget = model.budget;
  const activeLocked = !!activeBudgetVersion(budget)?.locked;
  const settings = model.settings;
  const [section, setSection] = React.useState<BudgetLibrarySectionId>(readStoredSection);
  const [editingGroupId, setEditingGroupId] = React.useState<string | null>(null);
  const [editingMarkupId, setEditingMarkupId] = React.useState<string | null>(null);
  const [pendingCreate, setPendingCreate] = React.useState<BudgetCreateRequest | null>(null);
  const [formulaBookOpen, setFormulaBookOpen] = React.useState(false);
  const [starterGlobalsOpen, setStarterGlobalsOpen] = React.useState(false);
  const [currencyMenuOpen, setCurrencyMenuOpen] = React.useState(false);
  const [rateSyncing, setRateSyncing] = React.useState(false);
  const [rateError, setRateError] = React.useState<string | null>(null);
  const [overtimeKind, setOvertimeKind] = React.useState<'crew' | 'cast' | null>(null);
  const [libraryErrors, setLibraryErrors] = React.useState<Partial<Record<LibraryTableKey, string>>>({});
  const [libraryErrorNonce, setLibraryErrorNonce] = React.useState(0);
  const [gridFocusRequest, setGridFocusRequest] = React.useState<{ token: number; rowKey: string } | null>(null);
  const [viewRestore, setViewRestore] = React.useState<GlideViewRestore | null>(null);
  const savedViewsRef = React.useRef<Partial<Record<LibraryTableKey, GlideViewState>>>({});
  const restoreSeqRef = React.useRef(0);
  const activeSectionRef = React.useRef(section);

  const setLibraryError = React.useCallback((key: LibraryTableKey, message: string) => {
    setLibraryErrors(prev => ({ ...prev, [key]: message }));
    setLibraryErrorNonce(nonce => nonce + 1);
  }, []);
  const clearLibraryError = React.useCallback((key: LibraryTableKey) => {
    setLibraryErrors(prev => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const editingGroup = editingGroupId ? (budget.groups || []).find(g => g.id === editingGroupId) : undefined;
  const editingMarkup = editingMarkupId ? (budget.markups || []).find(m => m.id === editingMarkupId) : undefined;

  /** Measured schedule globals + missing-date metadata (never fake zeros). */
  const systemGlobals = React.useMemo(
    () => computeSystemGlobalsDetailed(project, model.quantities),
    [project, model.quantities],
  );
  /** Project globals shown in the editable table (system rows live in the
   *  read-only Schedule section, classified by the one system registry). */
  const projectGlobals = React.useMemo(
    () => (budget.globals || [])
      .map((global, index) => ({ global, index }))
      .filter(entry => !isSystemBudgetGlobal(entry.global)),
    [budget.globals],
  );
  const formulaBookOptions = React.useMemo(() => ({
    system: systemGlobals.values,
    globals: budget.globals || [],
    values: model.globals,
    errors: model.globalErrors,
    systemMissingDates: systemGlobals.missingDates,
    units: budget.units || [],
  }), [
    systemGlobals.values, systemGlobals.missingDates,
    budget.globals, model.globals, model.globalErrors, budget.units,
  ]);

  const setLibrary = React.useCallback((key: LibraryTableKey, value: BudgetFringe[] | BudgetGroup[] | BudgetGlobal[] | BudgetUnit[] | BudgetCurrency[] | BudgetMarkup[]) => {
    notifyGlideLocalChange();
    switch (key) {
      case 'fringes': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetFringe[] } });
      case 'groups': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetGroup[] } });
      case 'globals': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetGlobal[] } });
      case 'units': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetUnit[] } });
      case 'currencies': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetCurrency[] } });
      case 'markups': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetMarkup[] } });
    }
  }, [dispatch]);

  const finishLibraryCommit = React.useCallback((
    key: LibraryTableKey,
    result: LibraryCommitResult<BudgetFringe[] | BudgetGroup[] | BudgetGlobal[] | BudgetUnit[] | BudgetCurrency[] | BudgetMarkup[]>,
  ) => {
    if (isLibraryCommitError(result)) {
      setLibraryError(key, result.error);
      return;
    }
    clearLibraryError(key);
    setLibrary(key, result.value);
  }, [clearLibraryError, setLibrary, setLibraryError]);

  const handleLibraryViewChange = React.useCallback((state: GlideViewState) => {
    const key = activeSectionRef.current;
    if (isTableSection(key)) savedViewsRef.current[key] = state;
  }, []);

  /** Commit the focused field (blur → commit), persist the section pref and
   *  restore the next table's spell/selection. */
  const changeSection = React.useCallback((next: BudgetLibrarySectionId) => {
    if (next === section) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable)) {
      active.blur();
    }
    setCurrencyMenuOpen(false);
    activeSectionRef.current = next;
    const saved = isTableSection(next) ? savedViewsRef.current[next] : undefined;
    setViewRestore(saved ? { ...saved, token: ++restoreSeqRef.current } : null);
    try { localStorage.setItem(BUDGET_LIBRARY_SECTION_STORAGE_KEY, next); } catch { /* ignore */ }
    setSection(next);
  }, [section]);

  // ---- settings ------------------------------------------------------------
  const currencyItems: PickerItem[] = (budget.currencies || []).map(c => ({ id: c.code, label: c.symbol ? `${c.symbol} ${c.code}` : c.code }));
  const formulaBookEntries = React.useMemo(
    () => buildFormulaBook(formulaBookOptions),
    [formulaBookOptions],
  );
  const globalEntriesById = React.useMemo(() => {
    const map = new Map<string, FormulaBookEntry[]>();
    for (const { global } of projectGlobals) {
      map.set(global.id, buildFormulaBook({ ...formulaBookOptions, excludeSymbol: global.symbol }));
    }
    return map;
  }, [formulaBookOptions, projectGlobals]);
  const sectionCounts: Partial<Record<BudgetLibrarySectionId, number>> = {
    fringes: (budget.fringes || []).length,
    groups: (budget.groups || []).length,
    globals: (budget.globals || []).length,
    units: (budget.units || []).length,
    currencies: (budget.currencies || []).length,
    markups: (budget.markups || []).length,
  };

  /** Manual FX sync (roadmap 341): one batch = one undo entry; a failure leaves
   *  every rate untouched and surfaces inline. */
  const syncRates = React.useCallback(async () => {
    if (readOnly || rateSyncing) return;
    setRateSyncing(true);
    setRateError(null);
    try {
      const result = await fetchDailyRates(settings.currency);
      const next = applyRatesToCurrencies(budget.currencies || [], settings.currency, result.rates);
      dispatch({ type: 'BATCH_START' });
      try {
        dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key: 'currencies', value: next } });
        dispatch({ type: 'UPDATE_BUDGET_SETTINGS', payload: { ratesSyncedAt: new Date().toISOString() } });
      } finally {
        dispatch({ type: 'BATCH_COMMIT' });
      }
    } catch (err) {
      setRateError(err instanceof Error ? err.message : 'Rates could not be synced.');
    } finally {
      setRateSyncing(false);
    }
  }, [budget.currencies, dispatch, rateSyncing, readOnly, settings.currency]);

  // ---- fringes -------------------------------------------------------------
  const fringeRows: LibraryRow[] = (budget.fringes || []).map(f => ({
    key: `fringe:${f.id}`, id: f.id,
    name: f.name,
    calc: FRINGE_CALC_OPTIONS.find(o => o.v === f.calc)?.l || 'Percent',
    percent: String(f.percent ?? 0),
    amount: (Number(f.amountCents || 0) / 100).toFixed(2),
    basisUnit: f.calc === 'fixedPerUnit'
      ? ((budget.units || []).find(u => u.id === f.basisUnit)?.name || 'Line unit')
      : '—',
    cutoff: f.cutoffCents != null ? (f.cutoffCents / 100).toFixed(2) : '',
    posting: FRINGE_POSTING_OPTIONS.find(o => o.v === (f.posting || settings.fringePosting))?.l || 'Top sheet',
    groups: (f.groups || []).map(id => (budget.groups || []).find(g => g.id === id)?.name || '').filter(Boolean).join(', '),
  }));
  const groupIdByName = new Map((budget.groups || []).map(g => [g.name.trim().toLowerCase(), g.id]));
  const commitFringes = (edits: InlineGlideEdit[]) => {
    finishLibraryCommit('fringes', commitBudgetFringeEdits(budget.fringes || [], edits, groupIdByName, budget.units || []));
  };

  // ---- groups --------------------------------------------------------------
  const groupRows: LibraryRow[] = (budget.groups || []).map(g => ({
    key: `group:${g.id}`, id: g.id, name: g.name, color: g.color || '',
    inBudget: 'Per version',
  }));
  const commitGroups = (edits: InlineGlideEdit[]) => {
    finishLibraryCommit('groups', commitBudgetGroupEdits(budget.groups || [], edits));
  };

  // ---- globals -------------------------------------------------------------
  const globalRows: LibraryRow[] = projectGlobals.map(({ global }) => {
    const display = globalDisplayValue(global, model.globals, model.globalErrors, systemGlobals.missingDates);
    return {
      key: `global:${global.id}`,
      id: global.id,
      symbol: global.symbol,
      description: global.description || '',
      value: display.text,
      error: display.error ? '1' : '',
    };
  });

  /** Validate + apply a global edit batch. Symbol changes take the safe
   *  rename cascade (`planBudgetGlobalRename` → `RENAME_BUDGET_GLOBAL`);
   *  description/value/formula edits go through `commitBudgetGlobalEdits`
   *  on the renamed working set. Returns the rejection reason or null. */
  const applyGlobalLibraryEdits = React.useCallback((edits: InlineGlideEdit[]): string | null => {
    if (readOnly) return 'This budget is read-only.';
    const active = activeBudgetVersion(budget);
    if (active?.locked) return 'The active budget version is locked — unlock it before editing shared globals.';
    const mapped: LibraryCellEdit[] = [];
    for (const edit of edits) {
      const entry = projectGlobals[edit.row];
      if (!entry) continue;
      if (edit.colKey === 'value' && edit.formula !== undefined) {
        // Inline formula overlay commit: an empty expression is a deliberate
        // clear of the stored formula (the backing number is restored).
        if (!edit.formula.trim()) mapped.push({ row: entry.index, colKey: 'formula', value: '' });
        else mapped.push({ row: entry.index, colKey: 'value', value: `=${edit.formula}` });
      } else {
        mapped.push({ row: entry.index, colKey: edit.colKey, value: edit.value });
      }
    }
    if (mapped.length === 0) return null;
    const symbolEdits = mapped.filter(edit => edit.colKey === 'symbol');
    const otherEdits = mapped.filter(edit => edit.colKey !== 'symbol');

    let workingBudget = budget;
    const renameSteps: Array<{ id: string; symbol: string }> = [];
    for (const edit of symbolEdits) {
      const target = workingBudget.globals?.[edit.row];
      if (!target) continue;
      const requestedKey = edit.value.trim().toUpperCase();
      const unitCollision = (budget.units || []).find(unit => unit.name.trim().toUpperCase() === requestedKey);
      if (unitCollision) return `Symbol “${edit.value}” rejected for “${target.symbol}”: A unit already uses “${unitCollision.name}”. Choose another name so formulas stay unambiguous.`;
      const plan = planBudgetGlobalRename(workingBudget, target.id, edit.value);
      if (!plan.ok) return plan.reason || 'Rename blocked.';
      if (plan.changedGlobalCount === 0 && plan.changedLineCount === 0) continue;
      renameSteps.push({ id: plan.globalId, symbol: plan.to });
      workingBudget = applyGlobalRenamePlan(workingBudget, plan);
    }

    let finalGlobals: BudgetGlobal[] | null = null;
    if (otherEdits.length > 0) {
      const result = commitBudgetGlobalEdits(workingBudget.globals || [], otherEdits, { units: budget.units || [] });
      if (isLibraryCommitError(result)) return result.error;
      finalGlobals = result.value;
    }
    if (renameSteps.length === 0 && !finalGlobals) return null;
    dispatch({ type: 'BATCH_START' });
    try {
      for (const step of renameSteps) {
        dispatch({ type: 'RENAME_BUDGET_GLOBAL', payload: { id: step.id, symbol: step.symbol } });
      }
      if (finalGlobals) setLibrary('globals', finalGlobals);
    } finally {
      dispatch({ type: 'BATCH_COMMIT' });
    }
    return null;
  }, [budget, dispatch, projectGlobals, readOnly, setLibrary]);

  const commitGlobals = (edits: InlineGlideEdit[]) => {
    const error = applyGlobalLibraryEdits(edits);
    if (error) setLibraryError('globals', error);
    else clearLibraryError('globals');
  };

  /** Where-used scope per project global (versions, counts, examples). */
  const globalUsageText = React.useMemo(() => {
    const map = new Map<string, string | null>();
    for (const { global } of projectGlobals) {
      map.set(global.id, describeGlobalUsage(analyzeBudgetGlobalUsage(budget, global.id)));
    }
    return map;
  }, [budget, projectGlobals]);

  /** Minimal hover info on the actual Symbol/Description cells — no extra
   *  info column or per-row view button. */
  const globalRowTooltip = React.useCallback((_row: Record<string, string>, rowIndex: number, colKey: string) => {
    if (colKey !== 'symbol' && colKey !== 'description') return null;
    const entry = projectGlobals[rowIndex];
    if (!entry) return null;
    const { global } = entry;
    const display = globalDisplayValue(global, model.globals, model.globalErrors, systemGlobals.missingDates);
    const formula = global.formula?.trim();
    const usage = globalUsageText.get(global.id);
    return (
      <div data-global-hover-info className="max-w-xs space-y-0.5 text-[11px] leading-snug">
        <p className="font-semibold">{global.symbol}</p>
        {global.description ? <p>{global.description}</p> : null}
        {display.error ? (
          <p className="text-rose-600">Error {display.error}: {formulaErrorMessage(display.error)}</p>
        ) : formula ? (
          <p className="font-sans">={formula} → {display.text}</p>
        ) : null}
        {usage ? <p className="text-[color:var(--ui-text-faint)]">{usage}</p> : null}
      </div>
    );
  }, [projectGlobals, model.globals, model.globalErrors, systemGlobals.missingDates, globalUsageText]);

  const getGlobalEditor = React.useCallback((rowIndex: number, colKey: string) => {
    if (readOnly) return null;
    // Text editor wrapper keeps the edit-on-type seed in the editor (the
    // Symbol cell of a freshly added global accepts naming immediately).
    if (colKey === 'symbol' || colKey === 'description') return { kind: 'text' as const };
    if (colKey !== 'value') return null;
    const entry = projectGlobals[rowIndex];
    if (!entry) return null;
    const global = entry.global;
    const entries = globalEntriesById.get(global.id) ?? formulaBookEntries;
    return {
      kind: 'formula' as const,
      formula: global.formula?.trim() || undefined,
      entries,
      ariaLabel: `Value for ${global.symbol}`,
      placeholder: 'SHOOT_DAYS + 2',
      units: budget.units || [],
      preview: (draft: string) => previewGlobalFormulaDraft(draft, {
        global,
        globals: budget.globals || [],
        systemValues: systemGlobals.values,
        systemMissingDates: systemGlobals.missingDates,
        units: budget.units || [],
      }),
    };
  }, [readOnly, projectGlobals, globalEntriesById, formulaBookEntries, budget.globals, systemGlobals, budget.units]);

  const addGlobal = () => {
    if (readOnly) return;
    const globals = budget.globals || [];
    const created = makeBudgetGlobal({
      symbol: nextGeneratedIdentifier('G', [
        ...projectGlobals.map(entry => entry.global.symbol),
        ...(budget.units || []).map(unit => unit.name),
      ]),
      value: 0,
    });
    setLibrary('globals', [...globals, created]);
    const rowIndex = projectGlobals.length;
    const rowKey = `global:${created.id}`;
    const token = ++restoreSeqRef.current;
    setViewRestore({
      token,
      scroll: { rowKey, rowIndex, offset: 0 },
      selection: { rowKey, rowIndex, colKey: 'symbol' },
    });
    setGridFocusRequest({ token, rowKey });
    clearLibraryError('globals');
  };

  const addStarterGlobals = React.useCallback((additions: BudgetGlobal[]) => {
    if (readOnly || additions.length === 0) return;
    if (activeBudgetVersion(budget)?.locked) {
      setStarterGlobalsOpen(false);
      setLibraryError('globals', 'The active budget version is locked — unlock it before editing shared globals.');
      return;
    }
    setLibrary('globals', [...(budget.globals || []), ...additions]);
    setStarterGlobalsOpen(false);
    clearLibraryError('globals');
    // Keep the new rows discoverable (same grid focus/scroll contract as Add Global).
    const first = additions[0];
    if (first) {
      const rowIndex = projectGlobals.length;
      const rowKey = `global:${first.id}`;
      const token = ++restoreSeqRef.current;
      setViewRestore({
        token,
        scroll: { rowKey, rowIndex, offset: 0 },
        selection: { rowKey, rowIndex, colKey: 'symbol' },
      });
      setGridFocusRequest({ token, rowKey });
    }
  }, [budget, clearLibraryError, projectGlobals.length, readOnly, setLibrary, setLibraryError]);

  // ---- units ---------------------------------------------------------------
  const unitRows: LibraryRow[] = (budget.units || []).map(u => ({
    key: `unit:${u.id}`, id: u.id, name: u.name, plural: u.plural, type: UNIT_TYPE_OPTIONS.find(t => t.v === u.type)?.l || 'Quantity', hours: u.hours != null ? String(u.hours) : '',
  }));
  const commitUnits = async (edits: InlineGlideEdit[]) => {
    const priorUnits = budget.units || [];
    const versions = [
      ...(budget.versions || []),
      ...((budget.versionTrash || []).map(item => item.version)),
    ];
    const result = commitBudgetUnitEdits(priorUnits, edits, { globals: budget.globals || [], versions });
    if (isLibraryCommitError(result)) {
      setLibraryError('units', result.error);
      return;
    }
    // Package A: changing hours affects conversions, per-unit fringe bases
    // and HOURS()/CONVERT() formulas across shared Library versions. Show
    // exactly which estimates depend on it before applying.
    const dependencyLines: string[] = [];
    for (const edit of edits) {
      if (edit.colKey !== 'hours') continue;
      const before = priorUnits[edit.row];
      const after = result.value.find(unit => unit.id === before?.id);
      if (!before || !after || before.hours === after.hours) continue;
      const summary = unitHoursDependencies(budget, before.id);
      if (summary.count === 0) continue;
      const label = `${before.name} hours ${before.hours ?? '—'} → ${after.hours ?? '—'}`;
      const examples = summary.items.slice(0, 4).map(item => item.description);
      const more = summary.items.length > examples.length ? ` and ${summary.items.length - examples.length} more` : '';
      dependencyLines.push(`${label}: ${examples.join('; ')}${more}.`);
    }
    if (dependencyLines.length > 0) {
      const ok = await dialog.confirm({
        title: 'Change hours across the Library?',
        message: `These estimates depend on the unit hours and will recalculate: ${dependencyLines.join(' ')}`,
      });
      if (!ok) return;
    }
    finishLibraryCommit('units', result);
  };

  // ---- currencies ----------------------------------------------------------
  const currencyRows: LibraryRow[] = (budget.currencies || []).map(c => ({
    key: `cur:${c.code}`, id: c.code, code: c.code, symbol: c.symbol || '', rate: c.rateToBase != null ? String(c.rateToBase) : '',
  }));
  const currencySummary = React.useMemo(() => {
    const all = budget.currencies || [];
    const rated = all.filter(c => c.rateToBase != null);
    const preview = rated
      .filter(c => c.code !== settings.currency)
      .slice(0, 4)
      .map(c => `${c.code} ${c.rateToBase}`)
      .join(' · ');
    return (
      <>
        <span className="font-medium text-[color:var(--ui-text-strong)]">Base {settings.currency} = 1</span>
        <span> · {rated.length} of {all.length} rates set</span>
        {preview ? <span> · {preview}{rated.length > 5 ? ' · …' : ''}</span> : null}
      </>
    );
  }, [budget.currencies, settings.currency]);

  const commitCurrencies = (edits: InlineGlideEdit[]) => {
    finishLibraryCommit('currencies', commitBudgetCurrencyEdits(budget.currencies || [], edits));
  };

  // ---- markups -------------------------------------------------------------
  const markupRows: LibraryRow[] = (budget.markups || []).map(m => ({
    key: `markup:${m.id}`, id: m.id, name: m.name,
    kind: MARKUP_KIND_OPTIONS.find(k => k.v === m.kind)?.l || 'Markup',
    calc: m.calc === 'percent' ? 'Percent' : 'Flat',
    percent: String(m.percent ?? 0),
    amount: (Number(m.amountCents || 0) / 100).toFixed(2),
    compound: m.compound ? 'Yes' : 'No',
  }));
  const noopCommit = React.useCallback((_edits: InlineGlideEdit[]) => {}, []);

  // ---- deletes -------------------------------------------------------------
  const confirmDelete = React.useCallback(async (key: LibraryTableKey, id: string, name: string): Promise<boolean> => {
    if (key === 'globals') {
      const analysis = analyzeBudgetLibraryDelete(budget, 'globals', id);
      const usage = analysis.globalUsage ?? analyzeBudgetGlobalUsage(budget, id);
      const scope = describeGlobalUsage(usage);
      if (analysis.blocked) {
        await dialog.alert({
          title: `Cannot delete ${name}`,
          message: scope ? `${analysis.message} ${scope}.` : analysis.message,
        });
        return false;
      }
      const ok = await dialog.confirm({
        title: `Delete ${name}?`,
        message: scope ? `${analysis.message} ${scope}.` : analysis.message,
        danger: true,
        suppressKey: 'lemon_schedule_budget_delete_library',
      });
      if (!ok) return false;
    } else if (!(await confirmBudgetLibraryDelete(dialog, budget, key, id, name))) {
      return false;
    }
    const plan = planBudgetLibraryDelete(budget, key, id);
    if (plan.analysis.blocked) return false;
    dispatch({ type: 'BATCH_START' });
    try {
      // Clean active-version references first so the reducer's dangling guard
      // accepts the library removal in this same undo entry (roadmap 425).
      if (plan.lineUpdates.length > 0) {
        dispatch({ type: 'BULK_UPDATE_BUDGET_LINES', payload: { updates: plan.lineUpdates } });
      }
      if (key === 'fringes') {
        setLibrary('fringes', (budget.fringes || []).filter(f => f.id !== id));
      } else if (key === 'groups') {
        setLibrary('groups', (budget.groups || []).filter(g => g.id !== id));
      } else if (key === 'units') {
        setLibrary('units', (budget.units || []).filter(u => u.id !== id));
      } else if (key === 'currencies') {
        setLibrary('currencies', (budget.currencies || []).filter(c => c.code !== id));
      } else if (key === 'globals') {
        // The analysis above blocks deletion while referenced in any version
        // (including inactive/trashed) or by another project global formula.
        setLibrary('globals', (budget.globals || []).filter(g => g.id !== id));
      } else if (key === 'markups') {
        setLibrary('markups', (budget.markups || []).filter(m => m.id !== id));
      }
    } finally {
      dispatch({ type: 'BATCH_COMMIT' });
    }
    return true;
  }, [budget, dialog, dispatch, setLibrary]);

  const deleteItemFor = (key: LibraryTableKey) => (id: string) => {
    const name = key === 'fringes' ? (budget.fringes || []).find(f => f.id === id)?.name
      : key === 'groups' ? (budget.groups || []).find(g => g.id === id)?.name
        : key === 'globals' ? (budget.globals || []).find(g => g.id === id)?.symbol
          : key === 'units' ? (budget.units || []).find(u => u.id === id)?.name
            : key === 'currencies' ? id
              : (budget.markups || []).find(m => m.id === id)?.name;
    void confirmDelete(key, id, name || 'item');
  };

  const addMarkup = () => {
    const markup = makeDefaultBudgetMarkup((budget.markups || []).length);
    setLibrary('markups', [...(budget.markups || []), markup]);
    setEditingMarkupId(markup.id);
  };

  const renderSection = () => {
    switch (section) {
      case 'general':
        return (
          <BudgetLibraryGeneralSection
            model={model}
            currencyItems={currencyItems}
            currencyMenuOpen={currencyMenuOpen}
            onCurrencyMenuOpenChange={setCurrencyMenuOpen}
            onPickCurrency={async (code) => {
              if (readOnly || code.toUpperCase() === (settings.currency || 'USD').toUpperCase()) return;
              const allLines = (budget.versions || []).flatMap(v => v.lines || []);
              const plan = planBaseCurrencySwitch(budget.currencies, allLines, settings.currency, code);
              const ok = await dialog.confirm({
                title: `Change base currency to ${plan.to}?`,
                message: describeBaseCurrencySwitch(plan),
              });
              if (!ok) return;
              // The reducer rebases (or clears) FX with the base change in ONE write/undo entry.
              dispatch({
                type: 'UPDATE_BUDGET_SETTINGS',
                payload: { currency: plan.to, currencySymbol: plan.toSymbol },
              });
            }}
            onUpdateSettings={(updates) => dispatch({ type: 'UPDATE_BUDGET_SETTINGS', payload: updates })}
            readOnly={readOnly}
          />
        );
      case 'overtime':
        return <BudgetLibraryOvertimeSection project={project} readOnly={readOnly} onEdit={setOvertimeKind} />;
      case 'fringes':
        return (
          <BudgetLibraryTable
            title="Fringes"
            scopeKey="fringes"
            hint="Percent, fixed per unit or flat; optional cutoff. Fixed per unit uses the line unit unless a time basis is set."
            addLabel="Fringe"
            rows={fringeRows}
            readOnly={readOnly}
            error={libraryErrors.fringes}
            errorNonce={libraryErrorNonce}
            onDismissError={() => clearLibraryError('fringes')}
            onCommit={commitFringes}
            onAdd={() => setPendingCreate({
              groupNames: [],
              fringeNames: [uniqueGeneratedName('New Fringe', (budget.fringes || []).map(f => f.name))],
            })}
            onDelete={deleteItemFor('fringes')}
            editors={{
              calc: { kind: 'enum', options: FRINGE_CALC_OPTIONS.map(o => o.l) },
              basisUnit: { kind: 'enum', options: ['Line unit', ...(budget.units || []).filter(u => u.type === 'time').map(u => u.name)] },
              posting: { kind: 'enum', options: FRINGE_POSTING_OPTIONS.map(o => o.l) },
              groups: { kind: 'entity', mode: 'multi', displayMode: 'name', allowFreeText: false, items: (budget.groups || []).map(g => ({ id: g.id, name: g.name })), placeholder: 'Groups' },
            }}
            columns={FRINGES_COLUMNS}
            viewRestore={viewRestore}
            onViewChange={handleLibraryViewChange}
          />
        );
      case 'groups':
        return (
          <BudgetLibraryTable
            title="Groups"
            scopeKey="groups"
            addLabel="Group"
            rows={groupRows}
            readOnly={readOnly}
            error={libraryErrors.groups}
            errorNonce={libraryErrorNonce}
            onDismissError={() => clearLibraryError('groups')}
            onCommit={commitGroups}
            onAdd={() => setPendingCreate({
              groupNames: [uniqueGeneratedName('New Group', (budget.groups || []).map(g => g.name))],
              fringeNames: [],
            })}
            onDelete={deleteItemFor('groups')}
            onEdit={(id) => setEditingGroupId(id)}
            cellReadOnly={(_row, colKey) => colKey === 'inBudget'}
            columns={GROUPS_COLUMNS}
            viewRestore={viewRestore}
            onViewChange={handleLibraryViewChange}
          />
        );
      case 'globals':
        return (
          <div className="space-y-3" data-budget-globals>
            <p className="text-[11px] text-[color:var(--ui-text-muted)]" data-globals-scope>
              Schedule values are calculated from the active schedule; project globals are shared by every budget version.
            </p>
            <BudgetLibrarySystemValues
              values={systemGlobals.values}
              errors={model.globalErrors}
              missingDates={systemGlobals.missingDates}
            />
            <BudgetLibraryTable
              title="Project globals"
              scopeKey="globals"
              hint={
                readOnly
                  ? 'View only — shared globals cannot be edited.'
                  : activeLocked
                    ? 'The active budget version is locked — unlock it to edit shared globals.'
                    : 'Value accepts a number or =formula; broken formulas show their error in the cell.'
              }
              addLabel="Global"
              rows={globalRows}
              readOnly={readOnly}
              error={libraryErrors.globals}
              errorNonce={libraryErrorNonce}
              onDismissError={() => clearLibraryError('globals')}
              getEditor={getGlobalEditor}
              cellError={(row, colKey) => colKey === 'value' && row.error === '1'}
              rowTooltip={globalRowTooltip}
              onCommit={commitGlobals}
              onAdd={addGlobal}
              onDelete={deleteItemFor('globals')}
              headerActions={(
                <>
                  <Button
                    theme="light"
                    variant="outline"
                    onClick={() => setStarterGlobalsOpen(true)}
                    disabled={readOnly || activeLocked}
                    title={
                      readOnly
                        ? 'View only'
                        : activeLocked
                          ? 'Unlock the active budget version to add shared globals'
                          : 'Choose optional estimating assumptions to add'
                    }
                    data-budget-add-starter-globals
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> Add starter globals
                  </Button>
                  <Button theme="light" variant="outline" onClick={() => setFormulaBookOpen(true)}>
                    <BookOpen className="w-3.5 h-3.5" /> Formula book
                  </Button>
                </>
              )}
              columns={GLOBALS_COLUMNS}
              viewRestore={viewRestore}
              onViewChange={handleLibraryViewChange}
              focusRequest={gridFocusRequest}
            />
          </div>
        );
      case 'units':
        return (
          <BudgetLibraryTable
            title="Units"
            scopeKey="units"
            addLabel="Unit"
            rows={unitRows}
            readOnly={readOnly}
            error={libraryErrors.units}
            errorNonce={libraryErrorNonce}
            onDismissError={() => clearLibraryError('units')}
            onCommit={commitUnits}
            onAdd={() => {
              const units = budget.units || [];
              setLibrary('units', [...units, makeBudgetUnit({
                name: uniqueGeneratedName('New Unit', units.map(u => u.name)),
                plural: uniqueGeneratedName('New Units', units.map(u => u.plural)),
                type: 'quantity',
              })]);
            }}
            onDelete={deleteItemFor('units')}
            editors={{ type: { kind: 'enum', options: UNIT_TYPE_OPTIONS.map(o => o.l) } }}
            columns={UNITS_COLUMNS}
            viewRestore={viewRestore}
            onViewChange={handleLibraryViewChange}
          />
        );
      case 'currencies':
        return (
          <BudgetLibraryTable
            title="Currencies"
            scopeKey="currencies"
            hint="Missing rate warns, never 1:1."
            summary={currencySummary}
            addLabel="Currency"
            gridHeightClass="h-80"
            rows={currencyRows}
            readOnly={readOnly}
            error={libraryErrors.currencies}
            errorNonce={libraryErrorNonce}
            onDismissError={() => clearLibraryError('currencies')}
            cellReadOnly={(row, colKey) => colKey === 'rate' && row.code.toUpperCase() === settings.currency.toUpperCase() && row.rate === '1'}
            onCommit={commitCurrencies}
            onAdd={() => setLibrary('currencies', [...(budget.currencies || []), {
              code: nextGeneratedIdentifier('CUR', (budget.currencies || []).map(c => c.code)),
              symbol: '',
              rateToBase: undefined,
            }])}
            onDelete={deleteItemFor('currencies')}
            headerActions={(
              <Button theme="light" variant="outline" onClick={() => void syncRates()} disabled={readOnly || rateSyncing}>
                <RefreshCw className={`w-3.5 h-3.5 ${rateSyncing ? 'animate-spin' : ''}`} /> Sync rates
              </Button>
            )}
            footerNote={rateError ? (
              <p role="alert" className="text-[10px] text-rose-600">{rateError}</p>
            ) : settings.ratesSyncedAt ? (
              <p className="text-[10px] text-[color:var(--ui-text-muted)]">
                Rates synced {formatRatesSyncedAt(settings.ratesSyncedAt)} · base {settings.currency} = 1 · ECB daily rates
              </p>
            ) : undefined}
            columns={CURRENCIES_COLUMNS}
            viewRestore={viewRestore}
            onViewChange={handleLibraryViewChange}
          />
        );
      case 'markups':
        return (
          <BudgetLibraryTable
            title="Markups"
            scopeKey="markups"
            hint="Applied after category totals; open a row to edit."
            addLabel="Markup"
            rows={markupRows}
            readOnly={readOnly}
            onCommit={noopCommit}
            onAdd={addMarkup}
            onDelete={deleteItemFor('markups')}
            onEdit={(id) => setEditingMarkupId(id)}
            columns={MARKUPS_COLUMNS}
            viewRestore={viewRestore}
            onViewChange={handleLibraryViewChange}
          />
        );
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--ui-modal-header-base)]" data-budget-library>
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <BudgetLibraryNav active={section} onChange={changeSection} counts={sectionCounts} />
        <div
          role="tabpanel"
          id={`budget-library-panel-${section}`}
          aria-labelledby={`budget-library-tab-${section}`}
          className="flex-1 min-h-0 overflow-y-auto scrollbar-custom"
        >
          <div className="mx-auto w-full max-w-5xl px-3 sm:px-4 py-3 space-y-3">
            {renderSection()}
          </div>
        </div>
      </div>

      {editingMarkup && (
        <BudgetMarkupModal
          open
          markup={editingMarkup}
          settings={settings}
          model={model}
          readOnly={readOnly}
          onClose={() => setEditingMarkupId(null)}
          onUpdate={(updates) => setLibrary('markups', (budget.markups || []).map(m => m.id === editingMarkup.id ? { ...m, ...updates } : m))}
          onDelete={() => { void confirmDelete('markups', editingMarkup.id, editingMarkup.name); setEditingMarkupId(null); }}
        />
      )}

      {overtimeKind && (
        <PayProfilesModal
          settings={project.productionInfo?.paySettings ?? { profiles: starterPayProfiles() }}
          locked={readOnly}
          initialProfileId={overtimeKind}
          onClose={() => setOvertimeKind(null)}
          onChange={(paySettings) => dispatch({ type: 'SET_PAY_SETTINGS', payload: paySettings })}
        />
      )}

      {editingGroup && (
        <BudgetGroupModal
          open
          group={editingGroup}
          groups={budget.groups || []}
          readOnly={readOnly}
          onClose={() => setEditingGroupId(null)}
          onUpdate={(updates) => setLibrary('groups', (budget.groups || []).map(g => (g.id === editingGroup.id ? { ...g, ...updates } : g)))}
          onDelete={() => { void confirmDelete('groups', editingGroup.id, editingGroup.name); setEditingGroupId(null); }}
        />
      )}

      <BudgetCreateModal
        open={!!pendingCreate}
        request={pendingCreate}
        groups={budget.groups || []}
        fringes={budget.fringes || []}
        units={budget.units || []}
        settingsPosting={settings.fringePosting}
        readOnly={readOnly}
        onCancel={() => setPendingCreate(null)}
        onConfirm={({ groups: createdGroups, fringes: createdFringes }) => {
          setPendingCreate(null);
          if (createdGroups.length > 0) setLibrary('groups', [...(budget.groups || []), ...createdGroups]);
          if (createdFringes.length > 0) setLibrary('fringes', [...(budget.fringes || []), ...createdFringes]);
        }}
      />

      {formulaBookOpen && (
        <FormulaBookModal
          open
          entries={formulaBookEntries}
          readOnly={readOnly}
          showInsert={false}
          onInsert={() => {}}
          onClose={() => setFormulaBookOpen(false)}
        />
      )}

      {starterGlobalsOpen && (
        <StarterGlobalsModal
          existing={budget.globals || []}
          readOnly={readOnly}
          locked={activeLocked}
          onClose={() => setStarterGlobalsOpen(false)}
          onAdd={addStarterGlobals}
        />
      )}
    </div>
  );
}
