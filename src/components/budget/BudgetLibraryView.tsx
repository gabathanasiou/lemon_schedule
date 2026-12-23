import { useBudgetGlobalGrid } from './useBudgetGlobalGrid';
import React from 'react';
import { BookOpen, Plus, RefreshCw, Sparkles } from 'lucide-react';
import { inputCls, type PickerItem } from '@gabriel/ui-kit';
import type {
  BudgetCurrency, BudgetFringe, BudgetGlobal, BudgetGroup, BudgetMarkup,
  BudgetUnit, Project
} from '../../types';
import { useBudgetLibraryRows } from './useBudgetLibraryRows';
import type { BudgetModel } from '../../lib/budget/calc';
import {
  activeBudgetVersion, budgetGroupRollup,
  makeDefaultBudgetMarkup, makeBudgetUnit,
} from '../../lib/budget/model';
import { formatMoney } from '../../lib/budget/format';
import { isEstimatedIncentiveMarkup, markupMarksUpLabel, isWholeBudgetMarkup } from '../../lib/budget/markupScope';
import { describeBaseCurrencySwitch, planBaseCurrencySwitch } from '../../lib/budget/currencySwitch';
import {
  commitBudgetCurrencyEdits, commitBudgetFringeEdits, commitBudgetMarkupEdits, markupBases, incentiveLabel,
  commitBudgetGroupEdits, commitBudgetUnitEdits, isLibraryCommitError, nextGeneratedIdentifier, uniqueGeneratedName, type LibraryCommitResult
} from '../../lib/budget/libraryInputs';
import { applyRatesToCurrencies, fetchDailyRates, formatRatesSyncedAt } from '../../lib/budget/rates';
import { unitHoursDependencies } from '../../lib/budget/units';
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
import { BudgetLibraryNav } from './BudgetLibraryNav';
import { BudgetLibraryTable, BudgetLibrarySectionHeader, type LibraryRow, type LibraryTableKey } from './BudgetLibraryTable';
import {
  BudgetLibraryGeneralSection, BudgetLibraryOvertimeSection, BudgetLibrarySystemValues,
} from './BudgetLibrarySections';
import { BudgetDefinitionEditor, type BudgetDefinitionTarget } from './BudgetDefinitionEditor';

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
  { key: 'name', label: 'Name', width: 190, editable: true },
  { key: 'calc', label: 'Calculation', width: 120, editable: true },
  { key: 'percent', label: 'Rate %', width: 76, align: 'right', editable: true },
  { key: 'amount', label: 'Amount', width: 90, align: 'right', editable: true },
  { key: 'basisUnit', label: 'Per', width: 100, editable: true },
  { key: 'cutoff', label: 'Cutoff', width: 80, align: 'right', editable: true },
  { key: 'posting', label: 'Posting', width: 100, editable: true },
  { key: 'groups', label: 'Groups', width: 140, editable: true },
];
const GROUPS_COLUMNS: LibraryColumn[] = [
  { key: 'name', label: 'Name', width: 210, editable: true },
  { key: 'type', label: 'Type', width: 84 },
  { key: 'color', label: 'Colour', width: 120, swatch: true, editable: true },
  { key: 'lines', label: 'Lines', width: 64, align: 'right' },
  { key: 'subtotal', label: 'Included', width: 110, align: 'right' },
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
  { key: 'hours', label: 'Hours per unit', width: 110, align: 'right', editable: true },
  { key: 'lines', label: 'Lines', width: 64, align: 'right' },
];
const MARKUPS_COLUMNS: LibraryColumn[] = [
  { key: 'name', label: 'Adjustment', editable: true, width: 180 },
  { key: 'treatment', label: 'Treatment', editable: true, width: 130 },
  { key: 'calc', label: 'Calculation', width: 104, editable: true },
  { key: 'rate', label: 'Rate', editable: true, width: 100, align: 'right' },
  { key: 'appliesTo', label: 'Applies to', width: 170 },
  { key: 'basis', label: 'Basis', editable: true, width: 130 },
  { key: 'effect', label: 'Effect', width: 110, align: 'right' },
];

function signedMoney(cents: number, settings: Parameters<typeof formatMoney>[1]): string {
  const abs = formatMoney(Math.abs(cents), settings);
  return cents > 0 ? `+${abs}` : cents < 0 ? `−${abs}` : formatMoney(0, settings);
}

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

/** Budget Library + settings (roadmap 410; `docs/BUDGETING-SURFACES.md` §4).
 *  One section at a time: General, Overtime, Fringes, Groups, Globals, Units,
 *  Currencies and Markups. The chart/library are SHARED across every version. */
export function BudgetLibraryView({ model, project, readOnly, initialSection }: {
  model: BudgetModel; project: Project; readOnly: boolean; initialSection?: BudgetLibrarySectionId;
}) {
  const { dispatch } = useProject();
  const dialog = useDialog();
  const budget = model.budget;
  const activeLocked = !!activeBudgetVersion(budget)?.locked;
  const settings = model.settings;
  const [section, setSection] = React.useState<BudgetLibrarySectionId>(() => initialSection ?? readStoredSection());
  React.useEffect(() => {
    try { localStorage.setItem(BUDGET_LIBRARY_SECTION_STORAGE_KEY, section); } catch { /* optional preference */ }
  }, [section]);
  const [editingDefinition, setEditingDefinition] = React.useState<BudgetDefinitionTarget | null>(null);
  const [editingMarkupId, setEditingMarkupId] = React.useState<string | null>(null);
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

  const editingMarkup = editingMarkupId ? (budget.markups || []).find(m => m.id === editingMarkupId) : undefined;

  const { globalRows, projectGlobals, systemGlobals, formulaBookEntries, getGlobalEditor, getGlobalFormula, globalRowTooltip, applyGlobalLibraryEdits } = useBudgetGlobalGrid(project, model, readOnly);
  const [addingCurrency, setAddingCurrency] = React.useState(false);
  const settingsRef = React.useRef<HTMLDivElement>(null);
  const currencyRef = React.useRef<HTMLInputElement>(null);
  // Radix listens on document capture. Give the active field or validation
  // message first refusal while leaving nested dialogs to handle their own key.
  React.useEffect(() => {
    const root = settingsRef.current;
    const win = root?.ownerDocument.defaultView;
    if (!root || !win) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (currencyRef.current && event.target === currencyRef.current) {
        event.preventDefault();
        event.stopPropagation();
        currencyRef.current.value = '';
        currencyRef.current.blur();
      } else if (isTableSection(section) && libraryErrors[section]
        && root.ownerDocument.querySelectorAll('[role="dialog"]').length === 1) {
        event.preventDefault();
        event.stopPropagation();
        clearLibraryError(section);
      }
    };
    win.addEventListener('keydown', onEscape, true);
    return () => win.removeEventListener('keydown', onEscape, true);
  }, [libraryErrors, section]);
  const { setLibrary, addRow, confirmDelete, deleteItemFor } = useBudgetLibraryRows(budget, readOnly);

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
    setSection(next);
  }, [section]);

  const focusAdded = (rowKey: string, rowIndex: number, colKey = 'name') => {
    const token = ++restoreSeqRef.current;
    setViewRestore({ token, scroll: { rowKey, rowIndex, offset: 0 }, selection: { rowKey, rowIndex, colKey } });
    setGridFocusRequest({ token, rowKey });
  };

  // ---- settings ------------------------------------------------------------
  const currencyItems: PickerItem[] = (budget.currencies || []).map(c => ({ id: c.code, label: c.symbol ? `${c.symbol} ${c.code}` : c.code }));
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
  const groupIdByName = new Map((budget.groups || []).map(g => [g.name.trim().toLowerCase(), g.id]));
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
  const commitFringes = (edits: InlineGlideEdit[]) => {
    finishLibraryCommit('fringes', commitBudgetFringeEdits(budget.fringes || [], edits, groupIdByName, budget.units || []));
  };
  const addFringe = () => {
    const id = addRow('fringes');
    if (id) focusAdded(`fringe:${id}`, fringeRows.length);
  };

  // ---- groups --------------------------------------------------------------
  const groupSummaryById = new Map(model.groupSummaries.map(summary => [summary.id, summary]));
  const groupRows: LibraryRow[] = (budget.groups || []).map(g => {
    const summary = groupSummaryById.get(g.id);
    return {
      key: `group:${g.id}`, id: g.id,
      name: g.name,
      type: budgetGroupRollup(g.id) ? 'Section' : 'Group',
      color: g.color || '',
      lines: String(summary?.lineCount ?? 0),
      subtotal: formatMoney(summary?.subtotalCents ?? 0, settings),
    };
  });
  const commitGroups = (edits: InlineGlideEdit[]) => {
    finishLibraryCommit('groups', commitBudgetGroupEdits(budget.groups || [], edits));
  };
  const addGroup = () => {
    const id = addRow('groups');
    if (id) focusAdded(`group:${id}`, groupRows.length);
  };

  const commitGlobals = (edits: InlineGlideEdit[]) => {
    const error = applyGlobalLibraryEdits(edits);
    if (error) setLibraryError('globals', error);
    else clearLibraryError('globals');
  };

  const addGlobal = () => {
    const id = addRow('globals');
    if (id) focusAdded(`global:${id}`, globalRows.length, 'symbol');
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
  const unitLineCounts = new Map<string, number>();
  for (const line of model.version.lines || []) {
    unitLineCounts.set(line.unit, (unitLineCounts.get(line.unit) || 0) + 1);
  }
  const unitRows: LibraryRow[] = (budget.units || []).map(u => ({
    key: `unit:${u.id}`, id: u.id, name: u.name, plural: u.plural,
    type: UNIT_TYPE_OPTIONS.find(t => t.v === u.type)?.l || 'Quantity',
    hours: u.type === 'time' ? (u.hours != null ? String(u.hours) : '') : '—',
    lines: String(unitLineCounts.get(u.id) || 0),
  }));
  const addUnit = () => {
    const name = nextGeneratedIdentifier('UNIT', [...unitRows.map(row => row.name), ...globalRows.map(row => row.symbol)]);
    const unit = makeBudgetUnit({ name, plural: `${name}s` });
    setLibrary('units', [...budget.units, unit]);
    focusAdded(`unit:${unit.id}`, unitRows.length);
  };
  const commitUnits = async (realEdits: InlineGlideEdit[]) => {
    if (realEdits.length === 0) return;
    const priorUnits = budget.units || [];
    const versions = [
      ...(budget.versions || []),
      ...((budget.versionTrash || []).map(item => item.version)),
    ];
    const result = commitBudgetUnitEdits(priorUnits, realEdits, { globals: budget.globals || [], versions });
    if (isLibraryCommitError(result)) {
      setLibraryError('units', result.error);
      return;
    }
    // Package A: changing hours affects conversions, per-unit fringe bases
    // and HOURS()/CONVERT() formulas across shared Library versions. Show
    // exactly which estimates depend on it before applying.
    const dependencyLines: string[] = [];
    for (const edit of realEdits) {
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
  const currencyColumns = React.useMemo<LibraryColumn[]>(() => [
    { key: 'code', label: 'Code', width: 90, editable: true },
    { key: 'symbol', label: 'Symbol', width: 80, editable: true },
    { key: 'rate', label: `${settings.currency} per unit`, width: 140, align: 'right', editable: true },
  ], [settings.currency]);
  const addCurrency = (raw: string) => {
    setAddingCurrency(false);
    const code = raw.trim().toUpperCase();
    if (readOnly || !code) return;
    if (!/^[A-Z]{3}$/.test(code)) return setLibraryError('currencies', 'Enter a three-letter currency code.');
    if (currencyRows.some(row => row.code.toUpperCase() === code)) return setLibraryError('currencies', `${code} already exists.`);
    setLibrary('currencies', [...budget.currencies, { code }]);
    focusAdded(`cur:${code}`, currencyRows.length, 'symbol');
  };
  const currencySummary = React.useMemo(() => {
    const all = budget.currencies || [];
    const rated = all.filter(c => c.rateToBase != null);
    const foreign = rated.find(c => c.code !== settings.currency);
    const direction = foreign
      ? `1 ${foreign.code} = ${foreign.rateToBase} ${settings.currency}`
      : `${settings.currency} is the base currency`;
    return (
      <>
        <span className="font-medium text-[color:var(--ui-text-strong)]">{direction}</span>
        <span> · {rated.length} of {all.length} rates set</span>
        {settings.ratesSyncedAt && <span> · Last sync {formatRatesSyncedAt(settings.ratesSyncedAt)}</span>}
      </>
    );
  }, [budget.currencies, settings.currency, settings.ratesSyncedAt]);
  const commitCurrencies = (edits: InlineGlideEdit[]) => {
    finishLibraryCommit('currencies', commitBudgetCurrencyEdits(budget.currencies || [], edits));
  };

  // ---- markups -------------------------------------------------------------
  const computedMarkupById = new Map(model.markups.map(row => [row.markup.id, row]));
  const sortedMarkups = [...(budget.markups || [])].sort((a, b) => a.sort - b.sort);
  const markupTargetLabels = (markup: BudgetMarkup, includeMissingIds = true): { parts: string[]; except: string[] } => {
    const groupName = (id: string) => (budget.groups || []).find(item => item.id === id)?.name;
    const categoryName = (id: string) => {
      const category = (budget.categories || []).find(item => item.id === id);
      return category ? (category.number ? `${category.number} ${category.name}` : category.name) : undefined;
    };
    const accountName = (id: string) => (budget.accounts || []).find(item => item.id === id)?.name;
    const parts: string[] = [];
    for (const id of markup.appliesTo?.groups || []) {
      if (id === 'atl' || id === 'btl' || id === 'post' || id === 'other') {
        const group = (budget.groups || []).find(item => budgetGroupRollup(item.id) === id);
        parts.push(`● ${group?.name || id}`);
      } else {
        const name = groupName(id);
        parts.push(name ? `● ${name}` : (includeMissingIds ? `Missing group ${id}` : id));
      }
    }
    for (const id of markup.appliesTo?.categories || []) {
      const name = categoryName(id);
      parts.push(name || (includeMissingIds ? `Missing category ${id}` : id));
    }
    for (const id of markup.appliesTo?.accounts || []) {
      const name = accountName(id);
      parts.push(name || (includeMissingIds ? `Missing account ${id}` : id));
    }
    const except: string[] = [];
    for (const id of markup.except?.groups || []) {
      const name = groupName(id);
      except.push(name || `group ${id}`);
    }
    for (const id of markup.except?.categories || []) {
      const name = categoryName(id);
      except.push(name || `category ${id}`);
    }
    for (const id of markup.except?.accounts || []) {
      const name = accountName(id);
      except.push(name || `account ${id}`);
    }
    return { parts, except };
  };
  const markupScopeLabel = (markup: BudgetMarkup): string => {
    const { parts, except } = markupTargetLabels(markup);
    if (isWholeBudgetMarkup(markup)) {
      return except.length > 0 ? `Whole budget · except ${except.join(', ')}` : 'Whole budget';
    }
    const scopeText = parts.length > 0 ? parts.join(', ') : 'No groups selected';
    return except.length > 0 ? `${scopeText} · except ${except.join(', ')}` : scopeText;
  };
  const markupRowTooltip = (row: Record<string, string>, rowIndex: number, colKey: string): React.ReactNode => {
    if (colKey !== 'effect') return null;
    const markup = sortedMarkups[rowIndex];
    if (!markup) return null;
    const computed = computedMarkupById.get(markup.id);
    const { except } = markupTargetLabels(markup);
    if (!computed?.explanation && except.length === 0) return null;
    return (
      <div data-markup-hover-info className="max-w-xs space-y-0.5 text-[11px] leading-snug">
        {computed?.explanation && <p>{computed.explanation}</p>}
        {except.length > 0 && <p>Excluded from scope: {except.join(', ')}</p>}
      </div>
    );
  };
  const markupRows: LibraryRow[] = sortedMarkups.map(m => {
    const computed = computedMarkupById.get(m.id);
    const treatment = isEstimatedIncentiveMarkup(m)
      ? incentiveLabel
      : (MARKUP_KIND_OPTIONS.find(k => k.v === m.kind)?.l || 'Markup');
    return {
      key: `markup:${m.id}`, id: m.id, name: m.name,
      treatment,
      calc: m.calc === 'percent' ? 'Percent' : 'Flat',
      rate: m.calc === 'percent' ? String(m.percent ?? 0) : ((m.amountCents ?? 0) / 100).toFixed(2),
      appliesTo: markupScopeLabel(m),
      basis: markupMarksUpLabel(m),
      effect: computed ? signedMoney(computed.sign * computed.cents, settings) : '—',
    };
  });
  const markupSummary = (
    <div className="flex flex-wrap items-baseline justify-end gap-x-6 gap-y-1.5 pt-1 text-right" data-budget-markup-summary>
      <div className="flex flex-col items-end">
        <span className="text-[10px] text-[color:var(--ui-text-faint)]">Line cost</span>
        <span className="text-[12px] font-semibold tabular-nums text-[color:var(--ui-text-strong)]">{formatMoney(model.totals.subtotalCents, settings)}</span>
      </div>
      <div className="flex flex-col items-end">
        <span className="text-[10px] text-[color:var(--ui-text-faint)]">Gross</span>
        <span className="text-[12px] font-semibold tabular-nums text-[color:var(--ui-text-strong)]">{formatMoney(model.totals.grossTotalCents, settings)}</span>
      </div>
      <div className="flex flex-col items-end">
        <span className="text-[10px] text-[color:var(--ui-text-faint)]">Estimated incentives</span>
        <span className="text-[12px] font-semibold tabular-nums text-[color:var(--ui-text-strong)]">{signedMoney(model.totals.estimatedIncentiveCents, settings)}</span>
      </div>
      <div className="flex flex-col items-end">
        <span className="text-[10px] text-[color:var(--ui-text-faint)]">Net estimate</span>
        <span className="text-[12px] font-semibold tabular-nums text-[color:var(--ui-text-strong)]">{formatMoney(model.totals.grandTotalCents, settings)}</span>
      </div>
    </div>
  );

  const addMarkup = () => {
    const markup = makeDefaultBudgetMarkup(Math.max(-1, ...sortedMarkups.map(item => item.sort)) + 1);
    markup.percent = 0;
    markup.name = uniqueGeneratedName(markup.name, markupRows.map(row => row.name));
    setLibrary('markups', [...sortedMarkups, markup]);
    focusAdded(`markup:${markup.id}`, markupRows.length);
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
            addLabel="Fringe"
            rows={fringeRows}
            readOnly={readOnly}
            error={libraryErrors.fringes}
            errorNonce={libraryErrorNonce}
            onDismissError={() => clearLibraryError('fringes')}
            onCommit={commitFringes}
            onAdd={addFringe}
            onDelete={deleteItemFor('fringes')}
            onEdit={(id) => setEditingDefinition({ kind: 'fringe', id })}
            editors={{
              calc: { kind: 'enum', options: FRINGE_CALC_OPTIONS.map(o => o.l) },
              basisUnit: { kind: 'enum', options: ['Line unit', ...(budget.units || []).filter(u => u.type === 'time').map(u => u.name)] },
              posting: { kind: 'enum', options: FRINGE_POSTING_OPTIONS.map(o => o.l) },
              groups: { kind: 'entity', mode: 'multi', displayMode: 'name', allowFreeText: false, items: (budget.groups || []).map(g => ({ id: g.id, name: g.name })), placeholder: 'Groups' },
            }}
            columns={FRINGES_COLUMNS}
            viewRestore={viewRestore}
            onViewChange={handleLibraryViewChange}
            focusRequest={gridFocusRequest}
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
            onAdd={addGroup}
            onDelete={deleteItemFor('groups')}
            onEdit={(id) => setEditingDefinition({ kind: 'group', id })}
            columns={GROUPS_COLUMNS}
            viewRestore={viewRestore}
            onViewChange={handleLibraryViewChange}
            focusRequest={gridFocusRequest}
          />
        );
      case 'globals':
        return (
          <div className="space-y-4" data-budget-globals>
            <BudgetLibrarySectionHeader title="Globals">
              <Button variant="outline" onClick={() => setFormulaBookOpen(true)}>
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" /> Formula book
              </Button>
              <Button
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
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> Starter globals…
              </Button>
              <Button variant="outline" onClick={addGlobal} disabled={readOnly || activeLocked} data-budget-add-global>
                <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Global
              </Button>
            </BudgetLibrarySectionHeader>
            <div className="space-y-1.5">
              <h3 className="text-xs font-semibold text-[color:var(--ui-text-strong)]">Project globals</h3>
              {(readOnly || activeLocked) && (
                <p className="text-[11px] text-[color:var(--ui-text-muted)]">
                  {readOnly ? 'View only — shared globals cannot be edited.' : 'The active budget version is locked — unlock it to edit shared globals.'}
                </p>
              )}
              <BudgetLibraryTable
                title="Project globals"
                scopeKey="globals"
                hideHeader
                addLabel="Global"
                rows={globalRows}
                readOnly={readOnly}
                error={libraryErrors.globals}
                errorNonce={libraryErrorNonce}
                onDismissError={() => clearLibraryError('globals')}
                getEditor={getGlobalEditor}
                getFormula={getGlobalFormula}
                cellError={(row, colKey) => colKey === 'value' && row.error === '1'}
                rowTooltip={globalRowTooltip}
                onCommit={commitGlobals}
                onAdd={addGlobal}
                onDelete={deleteItemFor('globals')}
                columns={GLOBALS_COLUMNS}
                viewRestore={viewRestore}
                onViewChange={handleLibraryViewChange}
                focusRequest={gridFocusRequest}
              />
            </div>
            <BudgetLibrarySystemValues
              values={systemGlobals.values}
              errors={model.globalErrors}
              missingDates={systemGlobals.missingDates}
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
            onAdd={addUnit}
            onDelete={deleteItemFor('units')}
            cellReadOnly={(row, colKey) => colKey === 'hours' && row.type !== 'Time'}
            editors={{ type: { kind: 'enum', options: UNIT_TYPE_OPTIONS.map(o => o.l) } }}
            columns={UNITS_COLUMNS}
            viewRestore={viewRestore}
            onViewChange={handleLibraryViewChange}
            focusRequest={gridFocusRequest}
          />
        );
      case 'currencies':
        return (
          <BudgetLibraryTable
            title="Currencies"
            scopeKey="currencies"
            summary={currencySummary}
            addLabel="Currency"
            gridHeightClass="h-80"
            rows={currencyRows}
            readOnly={readOnly}
            error={libraryErrors.currencies}
            errorNonce={libraryErrorNonce}
            onDismissError={() => clearLibraryError('currencies')}
            cellReadOnly={(row, colKey) => {
              if (colKey === 'code') return true;
              return colKey === 'rate' && row.code.toUpperCase() === settings.currency.toUpperCase() && row.rate === '1';
            }}
            cellDisplayData={(row, colKey) => (
              colKey === 'rate' && row.code.toUpperCase() !== settings.currency.toUpperCase() && !row.rate
                ? { text: 'Missing rate', tone: 'warning' }
                : undefined
            )}
            onCommit={commitCurrencies}
            onAdd={() => setAddingCurrency(true)}
            onDelete={deleteItemFor('currencies')}
            headerActions={<>
              {addingCurrency && !readOnly && (
                <input ref={currencyRef} autoFocus aria-label="Currency code" placeholder="EUR" maxLength={3} className={inputCls('md') + ' w-16 uppercase'}
                  onBlur={event => addCurrency(event.currentTarget.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                  }} />
              )}
              <Button variant="outline" onClick={() => void syncRates()} disabled={readOnly || rateSyncing}>
                <RefreshCw className={`w-3.5 h-3.5 ${rateSyncing ? 'animate-spin' : ''}`} /> Sync rates
              </Button>
            </>}
            footerNote={rateError ? (
              <p role="alert" className="text-[10px] text-rose-600">{rateError}</p>
            ) : undefined}
            columns={currencyColumns}
            viewRestore={viewRestore}
            onViewChange={handleLibraryViewChange}
            focusRequest={gridFocusRequest}
          />
        );
      case 'markups':
        return (
          <BudgetLibraryTable
            title="Markups"
            scopeKey="markups"
            addLabel="Adjustment"
            rows={markupRows}
            readOnly={readOnly}
            error={libraryErrors.markups}
            errorNonce={libraryErrorNonce}
            onDismissError={() => clearLibraryError('markups')}
            onCommit={edits => finishLibraryCommit('markups', commitBudgetMarkupEdits(budget.markups, edits))}
            editors={{
              treatment: { kind: 'enum', options: [...MARKUP_KIND_OPTIONS.map(opt => opt.l), incentiveLabel] },
              calc: { kind: 'enum', options: ['Percent', 'Flat'] },
              basis: { kind: 'enum', options: markupBases.map(opt => opt.label) },
            }}
            cellDisplayData={(row, key) => key === 'rate' && row.calc === 'Percent' ? { text: `${row.rate}%` } : undefined}
            focusRequest={gridFocusRequest}
            onAdd={addMarkup}
            onDelete={deleteItemFor('markups')}
            onEdit={(id) => setEditingMarkupId(id)}
            rowTooltip={markupRowTooltip}
            footerNote={markupSummary}
            columns={MARKUPS_COLUMNS}
            viewRestore={viewRestore}
            onViewChange={handleLibraryViewChange}
          />
        );
    }
  };

  return (
    <div ref={settingsRef} className="flex-1 min-w-0 min-h-0 flex flex-col" data-budget-library>
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <BudgetLibraryNav active={section} onChange={changeSection} counts={sectionCounts} />
        <div
          role="tabpanel"
          id={`budget-library-panel-${section}`}
          aria-labelledby={`budget-library-tab-${section}`}
          className="flex-1 min-w-0 min-h-0 overflow-y-auto scrollbar-custom"
        >
          <div className="w-full px-4 py-4 space-y-4">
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

      <BudgetDefinitionEditor
        target={editingDefinition}
        fringes={budget.fringes || []}
        groups={budget.groups || []}
        units={budget.units || []}
        settingsPosting={settings.fringePosting}
        readOnly={readOnly}
        onClose={() => setEditingDefinition(null)}
        onSaveFringe={(id, patch) => {
          setLibrary('fringes', (budget.fringes || []).map(fringe => (fringe.id === id ? { ...fringe, ...patch, id: fringe.id } : fringe)));
          setEditingDefinition(null);
        }}
        onSaveGroup={(id, patch) => {
          setLibrary('groups', (budget.groups || []).map(g => (g.id === id ? { ...g, ...patch } : g)));
          setEditingDefinition(null);
        }}
        onDeleteGroup={(id) => {
          const groupName = (budget.groups || []).find(g => g.id === id)?.name;
          void confirmDelete('groups', id, groupName || 'group');
          setEditingDefinition(null);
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
