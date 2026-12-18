import React from 'react';
import { BookOpen, Plus, RefreshCw, Sparkles } from 'lucide-react';
import { type PickerItem } from '@gabriel/ui-kit';
import type {
  Budget, BudgetCurrency, BudgetFringe, BudgetGlobal, BudgetGroup, BudgetMarkup,
  BudgetUnit, BudgetVersion, Project,
} from '../../types';
import { notifyGlideLocalChange } from '../../lib/glideFlash';
import { registerInFlightEdits } from '../../lib/inFlightEdits';
import type { BudgetModel } from '../../lib/budget/calc';
import {
  activeBudgetVersion, budgetGroupRollup,
  makeBudgetFringe, makeBudgetGlobal, makeBudgetGroup, makeDefaultBudgetMarkup, makeBudgetUnit,
} from '../../lib/budget/model';
import { formatMoney, parseMoneyInput, isMoneyParseError } from '../../lib/budget/format';
import { isEstimatedIncentiveMarkup, markupMarksUpLabel, isWholeBudgetMarkup } from '../../lib/budget/markupScope';
import { describeBaseCurrencySwitch, planBaseCurrencySwitch } from '../../lib/budget/currencySwitch';
import {
  commitBudgetCurrencyEdits, commitBudgetFringeEdits, commitBudgetGlobalEdits,
  commitBudgetGroupEdits, commitBudgetUnitEdits, isLibraryCommitError, isSystemBudgetGlobal,
  nextGeneratedIdentifier, uniqueGeneratedName, parseLibraryDecimal, isLibraryDecimalError,
  type LibraryCellEdit, type LibraryCommitResult,
} from '../../lib/budget/libraryInputs';
import {
  analyzeBudgetGlobalUsage, analyzeBudgetLibraryDelete, planBudgetGlobalRename,
  planBudgetLibraryDelete, type BudgetGlobalRenamePlan,
} from '../../lib/budget/libraryReferences';
import { applyRatesToCurrencies, fetchDailyRates, formatRatesSyncedAt } from '../../lib/budget/rates';
import { unitHoursDependencies, unitNameCollision } from '../../lib/budget/units';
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
import { BudgetLibraryTable, BudgetLibrarySectionHeader, type LibraryRow, type LibraryTableKey } from './BudgetLibraryTable';
import {
  BudgetLibraryGeneralSection, BudgetLibraryOvertimeSection, BudgetLibrarySystemValues,
  describeGlobalUsage, globalDisplayValue, previewGlobalFormulaDraft,
} from './BudgetLibrarySections';
import { confirmBudgetLibraryDelete } from './libraryDeleteDialog';
import { BudgetGroupModal } from './BudgetGroupModal';
import { BudgetFringeFormModal } from './BudgetEntityForms';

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
  { key: 'name', label: 'Adjustment', width: 180 },
  { key: 'treatment', label: 'Treatment', width: 130 },
  { key: 'rate', label: 'Rate', width: 84, align: 'right' },
  { key: 'appliesTo', label: 'Applies to', width: 170 },
  { key: 'basis', label: 'Basis', width: 130 },
  { key: 'effect', label: 'Effect', width: 110, align: 'right' },
];

function signedMoney(cents: number, settings: Parameters<typeof formatMoney>[1]): string {
  const abs = formatMoney(Math.abs(cents), settings);
  return cents > 0 ? `+${abs}` : cents < 0 ? `−${abs}` : formatMoney(0, settings);
}

type DraftSection = 'fringes' | 'groups' | 'units' | 'currencies';
interface LibraryDraft {
  section: DraftSection;
  row: LibraryRow;
}

interface DraftIssue {
  error: string;
  incomplete?: boolean;
}

function draftFringe(row: LibraryRow, existing: readonly BudgetFringe[], units: readonly BudgetUnit[], groupIdByName: ReadonlyMap<string, string>): { fringe: BudgetFringe } | DraftIssue {
  const name = String(row.name ?? '').trim();
  if (!name) return { error: 'Enter a name.', incomplete: true };
  if (existing.some(fringe => fringe.name.trim().toLowerCase() === name.toLowerCase())) {
    return { error: `Another fringe already uses “${name}”.` };
  }
  const calcOption = FRINGE_CALC_OPTIONS.find(option => option.l === row.calc);
  if (!calcOption) return { error: 'Choose a calculation and enter a rate.', incomplete: true };
  const calc = calcOption.v as BudgetFringe['calc'];
  let percent = 0;
  let amountCents = 0;
  if (calc === 'percent') {
    const raw = String(row.percent ?? '').trim();
    if (!raw) return { error: 'Enter a rate percentage.', incomplete: true };
    const parsed = parseLibraryDecimal(raw, { min: 'nonNegative' });
    if (isLibraryDecimalError(parsed) || parsed.value == null) return { error: `Rate “${raw}” rejected: ${isLibraryDecimalError(parsed) ? parsed.error : 'Enter a number.'}` };
    percent = parsed.value;
  } else {
    const raw = String(row.amount ?? '').trim();
    if (!raw) return { error: calc === 'flat' ? 'Enter a flat amount.' : 'Enter an amount per unit.', incomplete: true };
    const parsed = parseMoneyInput(raw);
    if (isMoneyParseError(parsed)) return { error: `Amount “${raw}” rejected: ${parsed.error}` };
    if (parsed.blank || parsed.cents == null) return { error: 'Enter an amount.', incomplete: true };
    amountCents = parsed.cents;
  }
  let cutoffCents: number | undefined;
  const cutoffRaw = String(row.cutoff ?? '').trim();
  if (cutoffRaw) {
    const parsed = parseMoneyInput(cutoffRaw);
    if (isMoneyParseError(parsed)) return { error: `Cutoff “${cutoffRaw}” rejected: ${parsed.error}` };
    if (!parsed.blank && parsed.cents != null) cutoffCents = parsed.cents;
  }
  let basisUnit: string | undefined;
  if (calc === 'fixedPerUnit') {
    const raw = String(row.basisUnit ?? '').trim();
    if (raw && !/^(line unit|—|-)$/i.test(raw)) {
      const unit = units.find(item => item.id === raw || item.name.trim().toLowerCase() === raw.toLowerCase());
      if (!unit) return { error: `Basis “${raw}” rejected: Unknown unit — use an existing unit or Line unit.` };
      if (unit.type !== 'time') return { error: `Basis “${raw}” rejected: only time units can be a per-unit fringe basis.` };
      basisUnit = unit.id;
    }
  }
  const groupsRaw = String(row.groups ?? '').trim();
  let groups: string[] | undefined;
  if (groupsRaw && groupsRaw !== '—') {
    const names = groupsRaw.split(',').map(namePart => namePart.trim()).filter(Boolean);
    const unknown: string[] = [];
    const ids: string[] = [];
    for (const groupName of names) {
      const id = groupIdByName.get(groupName.toLowerCase());
      if (!id) unknown.push(groupName);
      else if (!ids.includes(id)) ids.push(id);
    }
    if (unknown.length > 0) {
      return { error: `Groups “${groupsRaw}” rejected: Unknown group${unknown.length === 1 ? '' : 's'} ${unknown.map(value => `“${value}”`).join(', ')} — use existing groups.` };
    }
    groups = ids.length > 0 ? ids : undefined;
  }
  const postingOption = FRINGE_POSTING_OPTIONS.find(option => option.l === row.posting);
  return {
    fringe: makeBudgetFringe({
      name,
      calc,
      percent,
      amountCents,
      cutoffCents,
      basisUnit,
      groups,
      posting: postingOption?.v as BudgetFringe['posting'],
    }),
  };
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
  const [editingFringeId, setEditingFringeId] = React.useState<string | null>(null);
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
  const [draft, setDraft] = React.useState<LibraryDraft | null>(null);
  const draftRef = React.useRef<LibraryDraft | null>(null);
  draftRef.current = draft;
  React.useEffect(() => registerInFlightEdits(() => draftRef.current !== null), []);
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
  const editingFringe = editingFringeId ? (budget.fringes || []).find(f => f.id === editingFringeId) : undefined;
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

  const draftRowIndex = (sectionKey: DraftSection): number => {
    switch (sectionKey) {
      case 'fringes': return (budget.fringes || []).length;
      case 'groups': return (budget.groups || []).length;
      case 'units': return (budget.units || []).length;
      case 'currencies': return (budget.currencies || []).length;
    }
  };

  const startDraft = React.useCallback((sectionKey: DraftSection, row: LibraryRow, firstCol: string) => {
    const rowIndex = draftRowIndex(sectionKey);
    const token = ++restoreSeqRef.current;
    setDraft({ section: sectionKey, row });
    setViewRestore({
      token,
      scroll: { rowKey: row.key, rowIndex, offset: 0 },
      selection: { rowKey: row.key, rowIndex, colKey: firstCol },
    });
    setGridFocusRequest({ token, rowKey: row.key });
    clearLibraryError(sectionKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [budget.fringes, budget.groups, budget.units, budget.currencies, clearLibraryError]);

  const discardDraft = React.useCallback(() => {
    setDraft(prev => {
      if (prev) clearLibraryError(prev.section);
      return null;
    });
  }, [clearLibraryError]);

  const updateDraftEdits = (sectionKey: DraftSection, edits: InlineGlideEdit[], draftIndex: number) => {
    if (!edits.some(edit => edit.row === draftIndex)) return;
    setDraft(prev => {
      if (!prev || prev.section !== sectionKey) return prev;
      let row = prev.row;
      for (const edit of edits) {
        if (edit.row !== draftIndex || edit.colKey === 'color') continue;
        row = { ...row, [edit.colKey]: edit.value };
      }
      return { ...prev, row };
    });
    clearLibraryError(sectionKey);
  };

  React.useEffect(() => {
    if (!draft) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (section !== draft.section) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (document.querySelector('[role="dialog"]')) return;
      setDraft(null);
      clearLibraryError(draft.section);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [draft, section, clearLibraryError]);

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
  const fringeDraftRow = draft?.section === 'fringes' ? draft.row : null;
  const fringeDraftIndex = fringeRows.length;
  const fringeTableRows = fringeDraftRow ? [...fringeRows, fringeDraftRow] : fringeRows;
  const fringeDraftResult = fringeDraftRow
    ? draftFringe(fringeDraftRow, budget.fringes || [], budget.units || [], groupIdByName)
    : null;
  const commitFringes = (edits: InlineGlideEdit[]) => {
    const draftEdits = draft?.section === 'fringes' ? edits.filter(edit => edit.row === fringeDraftIndex) : [];
    const realEdits = draft?.section === 'fringes' ? edits.filter(edit => edit.row !== fringeDraftIndex) : edits;
    if (draftEdits.length > 0) updateDraftEdits('fringes', draftEdits, fringeDraftIndex);
    if (realEdits.length > 0) finishLibraryCommit('fringes', commitBudgetFringeEdits(budget.fringes || [], realEdits, groupIdByName, budget.units || []));
  };
  const startFringeDraft = () => {
    if (readOnly || draft) return;
    const fringes = budget.fringes || [];
    startDraft('fringes', {
      key: 'draft:fringes', id: '', __draft: '1',
      name: uniqueGeneratedName('New Fringe', fringes.map(f => f.name)),
      calc: '', percent: '', amount: '', basisUnit: '', cutoff: '',
      posting: FRINGE_POSTING_OPTIONS.find(o => o.v === settings.fringePosting)?.l || 'Top sheet',
      groups: '',
    }, 'name');
  };
  const addFringeDraft = () => {
    if (readOnly || !fringeDraftResult || !('fringe' in fringeDraftResult)) return;
    setLibrary('fringes', [...(budget.fringes || []), fringeDraftResult.fringe]);
    setDraft(null);
    clearLibraryError('fringes');
  };
  const fringeDraftPlaceholders = (row: LibraryRow): Record<string, string> => {
    const calc = row.calc;
    return {
      calc: 'Choose…',
      percent: calc === 'Percent' ? 'Required' : (calc ? '—' : ''),
      amount: calc === 'Flat' || calc === 'Fixed per unit' ? 'Required' : (calc ? '—' : ''),
      basisUnit: calc === 'Fixed per unit' ? 'Line unit' : '—',
      cutoff: calc ? '' : '—',
      groups: calc ? '' : '—',
    };
  };
  const fringeDraftBar = fringeDraftRow && fringeDraftResult ? (
    <>
      <div className="min-w-0 flex-1">
        <span
          className={(('incomplete' in fringeDraftResult && fringeDraftResult.incomplete) ? 'text-[color:var(--ui-text-muted)]' : 'text-rose-600')}
          data-budget-draft-hint
        >
          <span className="font-medium text-[color:var(--ui-text-strong)]">{fringeDraftRow.name || 'New Fringe'}</span>
          {' · '}{'error' in fringeDraftResult ? fringeDraftResult.error : 'Ready to add'}
        </span>
      </div>
      <span className="hidden shrink-0 text-[10.5px] text-[color:var(--ui-text-faint)] sm:inline">Draft · Esc to discard</span>
      <Button theme="light" variant="outline" onClick={discardDraft} data-budget-draft-discard>Discard</Button>
      <Button theme="light" variant="primary" disabled={readOnly || !('fringe' in fringeDraftResult)} onClick={addFringeDraft} data-budget-draft-add>
        Add fringe
      </Button>
    </>
  ) : null;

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
  const groupDraftRow = draft?.section === 'groups' ? draft.row : null;
  const groupDraftIndex = groupRows.length;
  const groupTableRows = groupDraftRow ? [...groupRows, groupDraftRow] : groupRows;
  const groupDraftIssue: DraftIssue | null = groupDraftRow
    ? (!groupDraftRow.name.trim()
      ? { error: 'Enter a name.', incomplete: true }
      : (budget.groups || []).some(g => g.name.trim().toLowerCase() === groupDraftRow.name.trim().toLowerCase())
        ? { error: `Another group already uses “${groupDraftRow.name.trim()}”.` }
        : null)
    : null;
  const commitGroups = (edits: InlineGlideEdit[]) => {
    const draftEdits = draft?.section === 'groups' ? edits.filter(edit => edit.row === groupDraftIndex) : [];
    const realEdits = draft?.section === 'groups' ? edits.filter(edit => edit.row !== groupDraftIndex) : edits;
    if (draftEdits.length > 0) updateDraftEdits('groups', draftEdits, groupDraftIndex);
    if (realEdits.length > 0) finishLibraryCommit('groups', commitBudgetGroupEdits(budget.groups || [], realEdits));
  };
  const startGroupDraft = () => {
    if (readOnly || draft) return;
    const groups = budget.groups || [];
    startDraft('groups', {
      key: 'draft:groups', id: '', __draft: '1',
      name: uniqueGeneratedName('New Group', groups.map(g => g.name)),
      type: '', color: '', lines: '', subtotal: '',
    }, 'name');
  };
  const addGroupDraft = () => {
    if (readOnly || !groupDraftRow || groupDraftIssue) return;
    setLibrary('groups', [...(budget.groups || []), makeBudgetGroup({ name: groupDraftRow.name.trim() })]);
    setDraft(null);
    clearLibraryError('groups');
  };
  const groupDraftBar = groupDraftRow ? (
    <>
      <div className="min-w-0 flex-1">
        {groupDraftIssue
          ? <span className={groupDraftIssue.incomplete ? 'text-[color:var(--ui-text-muted)]' : 'text-rose-600'} data-budget-draft-hint>{groupDraftIssue.error}</span>
          : <span className="text-[color:var(--ui-text-muted)]" data-budget-draft-hint><span className="font-medium text-[color:var(--ui-text-strong)]">{groupDraftRow.name}</span> · Ready to add</span>}
      </div>
      <span className="hidden shrink-0 text-[10.5px] text-[color:var(--ui-text-faint)] sm:inline">Draft · Esc to discard</span>
      <Button theme="light" variant="outline" onClick={discardDraft} data-budget-draft-discard>Discard</Button>
      <Button theme="light" variant="primary" disabled={readOnly || !!groupDraftIssue} onClick={addGroupDraft} data-budget-draft-add>Add group</Button>
    </>
  ) : null;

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

  /** Stored formula for range copy on Value cells (works even in read-only). */
  const getGlobalFormula = React.useCallback((rowIndex: number, colKey: string) => {
    if (colKey !== 'value') return undefined;
    return projectGlobals[rowIndex]?.global.formula?.trim() || undefined;
  }, [projectGlobals]);

  const addGlobal = () => {
    if (readOnly || draft) return;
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
  const unitDraftRow = draft?.section === 'units' ? draft.row : null;
  const unitDraftIndex = unitRows.length;
  const unitTableRows = unitDraftRow ? [...unitRows, unitDraftRow] : unitRows;
  const unitDraftResult: { unit: BudgetUnit } | DraftIssue | null = (() => {
    if (!unitDraftRow) return null;
    const name = String(unitDraftRow.name ?? '').trim();
    if (!name) return { error: 'Enter a name.', incomplete: true };
    const collision = unitNameCollision(budget.units || [], budget.globals || [], name, undefined);
    if (collision) return { error: collision };
    const typeOption = UNIT_TYPE_OPTIONS.find(option => option.l === unitDraftRow.type) || UNIT_TYPE_OPTIONS.find(option => option.v === 'quantity')!;
    const type = typeOption.v as BudgetUnit['type'];
    let hours: number | undefined;
    if (type === 'time') {
      const raw = String(unitDraftRow.hours ?? '').trim();
      if (raw) {
        const parsed = parseLibraryDecimal(raw, { min: 'nonNegative' });
        if (isLibraryDecimalError(parsed) || parsed.value == null) return { error: `Hours “${raw}” rejected: ${isLibraryDecimalError(parsed) ? parsed.error : 'Enter a number.'}` };
        hours = parsed.value;
      }
    }
    return {
      unit: makeBudgetUnit({
        name,
        plural: String(unitDraftRow.plural ?? '').trim() || name,
        type,
        hours,
      }),
    };
  })();
  const commitUnits = async (edits: InlineGlideEdit[]) => {
    const draftEdits = draft?.section === 'units' ? edits.filter(edit => edit.row === unitDraftIndex) : [];
    const realEdits = draft?.section === 'units' ? edits.filter(edit => edit.row !== unitDraftIndex) : edits;
    if (draftEdits.length > 0) updateDraftEdits('units', draftEdits, unitDraftIndex);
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
  const startUnitDraft = () => {
    if (readOnly || draft) return;
    const units = budget.units || [];
    startDraft('units', {
      key: 'draft:units', id: '', __draft: '1',
      name: uniqueGeneratedName('New Unit', units.map(u => u.name)),
      plural: uniqueGeneratedName('New Units', units.map(u => u.plural)),
      type: 'Quantity', hours: '', lines: '',
    }, 'name');
  };
  const addUnitDraft = () => {
    if (readOnly || !unitDraftResult || !('unit' in unitDraftResult)) return;
    setLibrary('units', [...(budget.units || []), unitDraftResult.unit]);
    setDraft(null);
    clearLibraryError('units');
  };
  const unitDraftBar = unitDraftRow && unitDraftResult ? (
    <>
      <div className="min-w-0 flex-1">
        <span
          className={('incomplete' in unitDraftResult && unitDraftResult.incomplete) ? 'text-[color:var(--ui-text-muted)]' : 'text-rose-600'}
          data-budget-draft-hint
        >
          <span className="font-medium text-[color:var(--ui-text-strong)]">{unitDraftRow.name || 'New Unit'}</span>
          {' · '}{'unit' in unitDraftResult ? 'Ready to add' : unitDraftResult.error}
        </span>
      </div>
      <span className="hidden shrink-0 text-[10.5px] text-[color:var(--ui-text-faint)] sm:inline">Draft · Esc to discard</span>
      <Button theme="light" variant="outline" onClick={discardDraft} data-budget-draft-discard>Discard</Button>
      <Button theme="light" variant="primary" disabled={readOnly || !('unit' in unitDraftResult)} onClick={addUnitDraft} data-budget-draft-add>Add unit</Button>
    </>
  ) : null;

  // ---- currencies ----------------------------------------------------------
  const currencyRows: LibraryRow[] = (budget.currencies || []).map(c => ({
    key: `cur:${c.code}`, id: c.code, code: c.code, symbol: c.symbol || '', rate: c.rateToBase != null ? String(c.rateToBase) : '',
  }));
  const currencyColumns = React.useMemo<LibraryColumn[]>(() => [
    { key: 'code', label: 'Code', width: 90, editable: true },
    { key: 'symbol', label: 'Symbol', width: 80, editable: true },
    { key: 'rate', label: `${settings.currency} per unit`, width: 140, align: 'right', editable: true },
  ], [settings.currency]);
  const currencyDraftRow = draft?.section === 'currencies' ? draft.row : null;
  const currencyDraftIndex = currencyRows.length;
  const currencyTableRows = currencyDraftRow ? [...currencyRows, currencyDraftRow] : currencyRows;
  const currencyDraftResult: { currency: BudgetCurrency } | DraftIssue | null = (() => {
    if (!currencyDraftRow) return null;
    const code = String(currencyDraftRow.code ?? '').trim().toUpperCase();
    if (!code) return { error: 'Enter a 3-letter currency code.', incomplete: true };
    if (!/^[A-Z]{3}$/.test(code)) return { error: 'Use a 3-letter currency code (for example EUR).' };
    if ((budget.currencies || []).some(currency => currency.code.toUpperCase() === code)) {
      return { error: `A currency with code “${code}” already exists.` };
    }
    const rateRaw = String(currencyDraftRow.rate ?? '').trim();
    let rateToBase: number | undefined;
    if (rateRaw) {
      const parsed = parseLibraryDecimal(rateRaw, { min: 'positive' });
      if (isLibraryDecimalError(parsed) || parsed.value == null) return { error: `Rate “${rateRaw}” rejected: ${isLibraryDecimalError(parsed) ? parsed.error : 'Enter a number.'}` };
      rateToBase = parsed.value;
    }
    const symbol = String(currencyDraftRow.symbol ?? '').trim();
    return { currency: { code, symbol: symbol || undefined, rateToBase } };
  })();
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
    const draftEdits = draft?.section === 'currencies' ? edits.filter(edit => edit.row === currencyDraftIndex) : [];
    const realEdits = draft?.section === 'currencies' ? edits.filter(edit => edit.row !== currencyDraftIndex) : edits;
    if (draftEdits.length > 0) updateDraftEdits('currencies', draftEdits, currencyDraftIndex);
    if (realEdits.length > 0) finishLibraryCommit('currencies', commitBudgetCurrencyEdits(budget.currencies || [], realEdits));
  };
  const startCurrencyDraft = () => {
    if (readOnly || draft) return;
    startDraft('currencies', {
      key: 'draft:currencies', id: '', __draft: '1', code: '', symbol: '', rate: '',
    }, 'code');
  };
  const addCurrencyDraft = () => {
    if (readOnly || !currencyDraftResult || !('currency' in currencyDraftResult)) return;
    setLibrary('currencies', [...(budget.currencies || []), currencyDraftResult.currency]);
    setDraft(null);
    clearLibraryError('currencies');
  };
  const currencyDraftBar = currencyDraftRow && currencyDraftResult ? (
    <>
      <div className="min-w-0 flex-1">
        <span
          className={('incomplete' in currencyDraftResult && currencyDraftResult.incomplete) ? 'text-[color:var(--ui-text-muted)]' : 'text-rose-600'}
          data-budget-draft-hint
        >
          <span className="font-medium text-[color:var(--ui-text-strong)]">{currencyDraftRow.code.trim().toUpperCase() || 'New currency'}</span>
          {' · '}{'currency' in currencyDraftResult ? 'Ready to add' : currencyDraftResult.error}
        </span>
      </div>
      <span className="hidden shrink-0 text-[10.5px] text-[color:var(--ui-text-faint)] sm:inline">Draft · Esc to discard</span>
      <Button theme="light" variant="outline" onClick={discardDraft} data-budget-draft-discard>Discard</Button>
      <Button theme="light" variant="primary" disabled={readOnly || !('currency' in currencyDraftResult)} onClick={addCurrencyDraft} data-budget-draft-add>Add currency</Button>
    </>
  ) : null;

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
    if (colKey !== 'appliesTo' && colKey !== 'effect' && colKey !== 'treatment') return null;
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
      ? 'Estimated incentive'
      : (MARKUP_KIND_OPTIONS.find(k => k.v === m.kind)?.l || 'Markup');
    return {
      key: `markup:${m.id}`, id: m.id, name: m.name,
      treatment,
      rate: m.calc === 'percent' ? `${m.percent ?? 0}%` : formatMoney(m.amountCents ?? 0, settings),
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
    if (draft) return;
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
            addLabel="Fringe"
            rows={fringeTableRows}
            readOnly={readOnly}
            error={libraryErrors.fringes}
            errorNonce={libraryErrorNonce}
            onDismissError={() => clearLibraryError('fringes')}
            onCommit={commitFringes}
            onAdd={startFringeDraft}
            onDelete={deleteItemFor('fringes')}
            onEdit={(id) => setEditingFringeId(id)}
            addDisabled={draft !== null}
            draftPlaceholders={fringeDraftPlaceholders}
            draftBar={fringeDraftBar}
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
            rows={groupTableRows}
            readOnly={readOnly}
            error={libraryErrors.groups}
            errorNonce={libraryErrorNonce}
            onDismissError={() => clearLibraryError('groups')}
            onCommit={commitGroups}
            onAdd={startGroupDraft}
            onDelete={deleteItemFor('groups')}
            onEdit={(id) => setEditingGroupId(id)}
            addDisabled={draft !== null}
            draftPlaceholders={{ type: 'Group', lines: '—', subtotal: '—' }}
            draftBar={groupDraftBar}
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
              <Button theme="light" variant="outline" onClick={() => setFormulaBookOpen(true)}>
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" /> Formula book
              </Button>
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
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> Starter globals…
              </Button>
              <Button theme="light" variant="primary" onClick={addGlobal} disabled={readOnly || activeLocked || draft !== null} title={draft ? 'Finish or discard the open draft first' : undefined} data-budget-add-global>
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
            rows={unitTableRows}
            readOnly={readOnly}
            error={libraryErrors.units}
            errorNonce={libraryErrorNonce}
            onDismissError={() => clearLibraryError('units')}
            onCommit={commitUnits}
            onAdd={startUnitDraft}
            onDelete={deleteItemFor('units')}
            cellReadOnly={(row, colKey) => row.__draft !== '1' && colKey === 'hours' && row.type !== 'Time'}
            addDisabled={draft !== null}
            draftPlaceholders={row => ({ lines: '—', hours: row.type === 'Time' ? '' : '—' })}
            draftBar={unitDraftBar}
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
            rows={currencyTableRows}
            readOnly={readOnly}
            error={libraryErrors.currencies}
            errorNonce={libraryErrorNonce}
            onDismissError={() => clearLibraryError('currencies')}
            cellReadOnly={(row, colKey) => {
              if (row.__draft === '1') return false;
              if (colKey === 'code') return true;
              return colKey === 'rate' && row.code.toUpperCase() === settings.currency.toUpperCase() && row.rate === '1';
            }}
            addDisabled={draft !== null}
            draftPlaceholders={{ code: 'Code', symbol: 'Symbol', rate: 'Rate' }}
            cellDisplayData={(row, colKey) => (
              colKey === 'rate' && row.__draft !== '1' && row.code.toUpperCase() !== settings.currency.toUpperCase() && !row.rate
                ? { text: 'Missing rate', tone: 'warning' }
                : undefined
            )}
            draftBar={currencyDraftBar}
            onCommit={commitCurrencies}
            onAdd={startCurrencyDraft}
            onDelete={deleteItemFor('currencies')}
            headerActions={(
              <Button theme="light" variant="outline" onClick={() => void syncRates()} disabled={readOnly || rateSyncing}>
                <RefreshCw className={`w-3.5 h-3.5 ${rateSyncing ? 'animate-spin' : ''}`} /> Sync rates
              </Button>
            )}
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
            onCommit={noopCommit}
            onAdd={addMarkup}
            onDelete={deleteItemFor('markups')}
            onEdit={(id) => setEditingMarkupId(id)}
            addDisabled={draft !== null}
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
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--ui-panel-bg)]" data-budget-library>
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <BudgetLibraryNav active={section} onChange={changeSection} counts={sectionCounts} />
        <div
          role="tabpanel"
          id={`budget-library-panel-${section}`}
          aria-labelledby={`budget-library-tab-${section}`}
          className="flex-1 min-h-0 overflow-y-auto scrollbar-custom"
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

      {editingFringe && (
        <BudgetFringeFormModal
          open
          fringe={editingFringe}
          fringes={budget.fringes || []}
          units={budget.units || []}
          settingsPosting={settings.fringePosting}
          readOnly={readOnly}
          onClose={() => setEditingFringeId(null)}
          onSave={patch => {
            setLibrary('fringes', (budget.fringes || []).map(fringe => (fringe.id === editingFringe.id ? { ...fringe, ...patch, id: fringe.id } : fringe)));
            setEditingFringeId(null);
          }}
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
