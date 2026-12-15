import React from 'react';
import { BookOpen, RefreshCw } from 'lucide-react';
import { type PickerItem } from '@gabriel/ui-kit';
import type {
  BudgetCurrency, BudgetFringe, BudgetGlobal, BudgetGroup, BudgetMarkup,
  BudgetUnit, Project,
} from '../../types';
import type { BudgetModel } from '../../lib/budget/calc';
import {
  activeBudgetVersion, currencySymbolFor, makeBudgetFringe, makeBudgetGlobal, makeBudgetGroup,
  makeDefaultBudgetMarkup, makeBudgetUnit,
} from '../../lib/budget/model';
import { isMoneyParseError, parseMoneyInput } from '../../lib/budget/format';
import { applyRatesToCurrencies, fetchDailyRates, formatRatesSyncedAt } from '../../lib/budget/rates';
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
import { buildFormulaBook } from '../../lib/budget/formulaBook';
import { BudgetLibraryNav } from './BudgetLibraryNav';
import { BudgetLibraryTable, type LibraryRow, type LibraryTableKey } from './BudgetLibraryTable';
import {
  BudgetLibraryGeneralSection, BudgetLibraryOvertimeSection, BudgetLibrarySystemValues,
} from './BudgetLibrarySections';
import { BudgetGroupModal } from './BudgetGroupModal';
import { BudgetGlobalModal } from './BudgetGlobalModal';
import { BudgetMarkupModal } from './BudgetMarkupModal';
import { FormulaBookModal } from './FormulaBookModal';
import { OvertimePolicyModal } from './OvertimePolicyModal';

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
  { key: 'cutoff', label: 'Cutoff', width: 80, align: 'right', editable: true },
  { key: 'posting', label: 'Posting', width: 90, editable: true },
  { key: 'groups', label: 'Groups', width: 120, editable: true },
];
const GROUPS_COLUMNS: LibraryColumn[] = [
  { key: 'name', label: 'Name', width: 220, editable: true },
  { key: 'color', label: 'Colour', width: 130, swatch: true, editable: true },
  { key: 'inBudget', label: 'In budget', width: 80, align: 'center', editable: true },
];
const GLOBALS_COLUMNS: LibraryColumn[] = [
  { key: 'symbol', label: 'Symbol', width: 110, editable: true },
  { key: 'description', label: 'Description', width: 220, editable: true },
  { key: 'value', label: 'Value', width: 80, align: 'right', editable: true },
  { key: 'formula', label: 'Formula', width: 160 },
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

/** Budget Library + settings (roadmap 410; `docs/BUDGETING-SURFACES.md` §4).
 *  One section at a time: General, Overtime, Fringes, Groups, Globals, Units,
 *  Currencies and Markups. The chart/library are SHARED across every version. */
export function BudgetLibraryView({ model, project, readOnly }: { model: BudgetModel; project: Project; readOnly: boolean }) {
  const { dispatch } = useProject();
  const dialog = useDialog();
  const budget = model.budget;
  const settings = model.settings;
  const version = activeBudgetVersion(budget);
  const lines = version?.lines || [];
  const [section, setSection] = React.useState<BudgetLibrarySectionId>(readStoredSection);
  const [editingGroupId, setEditingGroupId] = React.useState<string | null>(null);
  const [editingGlobalId, setEditingGlobalId] = React.useState<string | null>(null);
  const [editingMarkupId, setEditingMarkupId] = React.useState<string | null>(null);
  const [formulaBookOpen, setFormulaBookOpen] = React.useState(false);
  const [currencyMenuOpen, setCurrencyMenuOpen] = React.useState(false);
  const [rateSyncing, setRateSyncing] = React.useState(false);
  const [rateError, setRateError] = React.useState<string | null>(null);
  const [overtimeKind, setOvertimeKind] = React.useState<'crew' | 'cast' | null>(null);
  const [libraryErrors, setLibraryErrors] = React.useState<Partial<Record<LibraryTableKey, string>>>({});
  const [viewRestore, setViewRestore] = React.useState<GlideViewRestore | null>(null);
  const savedViewsRef = React.useRef<Partial<Record<LibraryTableKey, GlideViewState>>>({});
  const restoreSeqRef = React.useRef(0);
  const activeSectionRef = React.useRef(section);

  const setLibraryError = React.useCallback((key: LibraryTableKey, message: string) => {
    setLibraryErrors(prev => ({ ...prev, [key]: message }));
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
  const editingGlobal = editingGlobalId ? (budget.globals || []).find(g => g.id === editingGlobalId) : undefined;
  const editingMarkup = editingMarkupId ? (budget.markups || []).find(m => m.id === editingMarkupId) : undefined;

  const setLibrary = React.useCallback((key: LibraryTableKey, value: BudgetFringe[] | BudgetGroup[] | BudgetGlobal[] | BudgetUnit[] | BudgetCurrency[] | BudgetMarkup[]) => {
    switch (key) {
      case 'fringes': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetFringe[] } });
      case 'groups': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetGroup[] } });
      case 'globals': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetGlobal[] } });
      case 'units': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetUnit[] } });
      case 'currencies': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetCurrency[] } });
      case 'markups': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetMarkup[] } });
    }
  }, [dispatch]);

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
    () => buildFormulaBook(model.globals, budget.globals || []),
    [model.globals, budget.globals],
  );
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
    cutoff: f.cutoffCents != null ? (f.cutoffCents / 100).toFixed(2) : '',
    posting: FRINGE_POSTING_OPTIONS.find(o => o.v === (f.posting || settings.fringePosting))?.l || 'Top sheet',
    groups: (f.groups || []).map(id => (budget.groups || []).find(g => g.id === id)?.name || '').filter(Boolean).join(', '),
  }));
  const groupIdByName = new Map((budget.groups || []).map(g => [g.name.trim().toLowerCase(), g.id]));
  const commitFringes = (edits: InlineGlideEdit[]) => {
    const next = (budget.fringes || []).map(f => ({ ...f }));
    const byId = new Map(next.map(f => [f.id, f]));
    const failures: string[] = [];
    for (const e of edits) {
      const row = fringeRows[e.row];
      const f = row ? byId.get(row.id) : undefined;
      if (!f) continue;
      switch (e.colKey) {
        case 'name': f.name = e.value; break;
        case 'calc': f.calc = (FRINGE_CALC_OPTIONS.find(o => o.l === e.value)?.v || f.calc) as BudgetFringe['calc']; break;
        case 'percent': f.percent = Number(e.value.replace(/[^0-9.\-]/g, '')) || 0; break;
        case 'amount': {
          const parsed = parseMoneyInput(e.value);
          if (isMoneyParseError(parsed)) failures.push(`Amount “${e.value}” rejected for “${f.name}”: ${parsed.error}`);
          else if (parsed.blank) failures.push(`Amount “${e.value}” rejected for “${f.name}”: Enter an amount — use 0 for zero.`);
          else f.amountCents = parsed.cents;
          break;
        }
        case 'cutoff': {
          if (e.value.trim() === '') { f.cutoffCents = undefined; break; }
          const parsed = parseMoneyInput(e.value);
          if (isMoneyParseError(parsed)) failures.push(`Cutoff “${e.value}” rejected for “${f.name}”: ${parsed.error}`);
          else if (parsed.blank) f.cutoffCents = undefined;
          else f.cutoffCents = parsed.cents;
          break;
        }
        case 'posting': f.posting = (FRINGE_POSTING_OPTIONS.find(o => o.l === e.value)?.v || f.posting) as BudgetFringe['posting']; break;
        case 'groups': f.groups = e.value.split(',').map(x => x.trim()).filter(Boolean)
          .map(name => groupIdByName.get(name.toLowerCase())).filter(Boolean) as string[]; break;
        default: break;
      }
    }
    if (failures.length > 0) {
      setLibraryError('fringes', failures.length === 1
        ? `${failures[0]} Nothing was changed.`
        : `${failures[0]} (${failures.length} cells rejected — nothing was changed.)`);
      return;
    }
    clearLibraryError('fringes');
    setLibrary('fringes', next);
  };

  // ---- groups --------------------------------------------------------------
  const groupRows: LibraryRow[] = (budget.groups || []).map(g => ({
    key: `group:${g.id}`, id: g.id, name: g.name, color: g.color || '', inBudget: g.inBudget === false ? 'No' : 'Yes',
  }));
  const commitGroups = (edits: InlineGlideEdit[]) => {
    const next = (budget.groups || []).map(g => {
      const idx = groupRows.findIndex(r => r.id === g.id);
      const e = edits.find(x => x.row === idx);
      if (!e) return g;
      if (e.colKey === 'name') return { ...g, name: e.value };
      if (e.colKey === 'color') return { ...g, color: e.value.trim() || undefined };
      if (e.colKey === 'inBudget') return { ...g, inBudget: e.value.trim().toLowerCase() !== 'no' };
      return g;
    });
    setLibrary('groups', next);
  };

  // ---- globals -------------------------------------------------------------
  const globalRows: LibraryRow[] = (budget.globals || []).map(g => ({
    key: `global:${g.id}`, id: g.id, symbol: g.symbol, description: g.description || '', value: String(g.value ?? 0), formula: g.formula || '',
  }));
  const commitGlobals = (edits: InlineGlideEdit[]) => {
    const next = (budget.globals || []).map(g => {
      const idx = globalRows.findIndex(r => r.id === g.id);
      const e = edits.find(x => x.row === idx);
      if (!e) return g;
      if (e.colKey === 'symbol') return { ...g, symbol: e.value.trim().toUpperCase() };
      if (e.colKey === 'description') return { ...g, description: e.value };
      if (e.colKey === 'value') return { ...g, value: Number(e.value.replace(/[^0-9.\-]/g, '')) || 0 };
      if (e.colKey === 'formula') return { ...g, formula: e.value.trim() || undefined };
      return g;
    });
    setLibrary('globals', next);
  };

  // ---- units ---------------------------------------------------------------
  const unitRows: LibraryRow[] = (budget.units || []).map(u => ({
    key: `unit:${u.id}`, id: u.id, name: u.name, plural: u.plural, type: UNIT_TYPE_OPTIONS.find(t => t.v === u.type)?.l || 'Quantity', hours: u.hours != null ? String(u.hours) : '',
  }));
  const commitUnits = (edits: InlineGlideEdit[]) => {
    const next = (budget.units || []).map(u => {
      const idx = unitRows.findIndex(r => r.id === u.id);
      const e = edits.find(x => x.row === idx);
      if (!e) return u;
      if (e.colKey === 'name') return { ...u, name: e.value };
      if (e.colKey === 'plural') return { ...u, plural: e.value };
      if (e.colKey === 'type') return { ...u, type: (UNIT_TYPE_OPTIONS.find(t => t.l === e.value)?.v || u.type) as BudgetUnit['type'] };
      if (e.colKey === 'hours') return { ...u, hours: e.value.trim() ? Number(e.value) : undefined };
      return u;
    });
    setLibrary('units', next);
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
    const next = (budget.currencies || []).map(c => {
      const idx = currencyRows.findIndex(r => r.id === c.code);
      const e = edits.find(x => x.row === idx);
      if (!e) return c;
      if (e.colKey === 'symbol') return { ...c, symbol: e.value.trim() || undefined };
      if (e.colKey === 'rate') return { ...c, rateToBase: e.value.trim() ? Number(e.value) : undefined };
      return c;
    });
    setLibrary('currencies', next);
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
  const confirmDelete = React.useCallback(async (key: LibraryTableKey, id: string, name: string) => {
    const uses = key === 'fringes' ? lines.filter(l => (l.fringes || []).includes(id)).length
      : key === 'groups' ? lines.filter(l => (l.groups || []).includes(id)).length
        : key === 'units' ? lines.filter(l => l.unit === id).length
          : key === 'currencies' ? lines.filter(l => l.currency === id).length
            : 0;
    const ok = await dialog.confirm({
      title: `Delete ${name}?`,
      message: key === 'markups'
        ? 'The markup will be removed from the budget totals in every version. Undo is available.'
        : uses > 0
          ? `Used by ${uses} line${uses === 1 ? '' : 's'} — those references will be cleared. Undo is available.`
          : 'Undo is available.',
      danger: true,
      suppressKey: 'lemon_schedule_budget_delete_library',
    });
    if (!ok) return;
    dispatch({ type: 'BATCH_START' });
    try {
      if (key === 'fringes') {
        setLibrary('fringes', (budget.fringes || []).filter(f => f.id !== id));
        dispatch({ type: 'BULK_UPDATE_BUDGET_LINES', payload: { updates: lines.filter(l => (l.fringes || []).includes(id)).map(l => ({ id: l.id, updates: { fringes: (l.fringes || []).filter(x => x !== id) } })) } });
      } else if (key === 'groups') {
        setLibrary('groups', (budget.groups || []).filter(g => g.id !== id));
        dispatch({ type: 'BULK_UPDATE_BUDGET_LINES', payload: { updates: lines.filter(l => (l.groups || []).includes(id)).map(l => ({ id: l.id, updates: { groups: (l.groups || []).filter(x => x !== id) } })) } });
      } else if (key === 'units') {
        setLibrary('units', (budget.units || []).filter(u => u.id !== id));
        dispatch({ type: 'BULK_UPDATE_BUDGET_LINES', payload: { updates: lines.filter(l => l.unit === id).map(l => ({ id: l.id, updates: { unit: 'unit-flat' } })) } });
      } else if (key === 'currencies') {
        setLibrary('currencies', (budget.currencies || []).filter(c => c.code !== id));
        dispatch({ type: 'BULK_UPDATE_BUDGET_LINES', payload: { updates: lines.filter(l => l.currency === id).map(l => ({ id: l.id, updates: { currency: undefined } })) } });
      } else if (key === 'globals') {
        // Simple v1 rule: formulas that referenced it surface #REF! — the
        // convert-to-last-value flow is a later phase (docs/BUDGETING.md §4).
        setLibrary('globals', (budget.globals || []).filter(g => g.id !== id));
      } else if (key === 'markups') {
        setLibrary('markups', (budget.markups || []).filter(m => m.id !== id));
      }
    } finally {
      dispatch({ type: 'BATCH_COMMIT' });
    }
  }, [lines, budget, dialog, dispatch, setLibrary]);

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
            onPickCurrency={(code) => {
              // Base currency + derived symbol in ONE write (roadmap 341).
              dispatch({
                type: 'UPDATE_BUDGET_SETTINGS',
                payload: { currency: code, currencySymbol: currencySymbolFor(code, budget.currencies) },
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
            hint="Percent, fixed per unit or flat; optional cutoff."
            addLabel="Fringe"
            rows={fringeRows}
            readOnly={readOnly}
            error={libraryErrors.fringes}
            onDismissError={() => clearLibraryError('fringes')}
            onCommit={commitFringes}
            onAdd={() => setLibrary('fringes', [...(budget.fringes || []), makeBudgetFringe({ name: 'New Fringe', calc: 'percent', percent: 10 })])}
            onDelete={deleteItemFor('fringes')}
            editors={{
              calc: { kind: 'enum', options: FRINGE_CALC_OPTIONS.map(o => o.l) },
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
            onCommit={commitGroups}
            onAdd={() => setLibrary('groups', [...(budget.groups || []), makeBudgetGroup({ name: 'New Group' })])}
            onDelete={deleteItemFor('groups')}
            onEdit={(id) => setEditingGroupId(id)}
            editors={{ inBudget: { kind: 'enum', options: ['Yes', 'No'] } }}
            columns={GROUPS_COLUMNS}
            viewRestore={viewRestore}
            onViewChange={handleLibraryViewChange}
          />
        );
      case 'globals':
        return (
          <>
            <BudgetLibrarySystemValues values={model.globals} errors={model.globalErrors} />
            <BudgetLibraryTable
              title="Globals"
              scopeKey="globals"
              hint="Named numbers for formulas; open (i) to edit with autocomplete."
              addLabel="Global"
              rows={globalRows}
              readOnly={readOnly}
              onCommit={commitGlobals}
              onEdit={(id) => setEditingGlobalId(id)}
              onAdd={() => setLibrary('globals', [...(budget.globals || []), makeBudgetGlobal({ symbol: `G${(budget.globals || []).length + 1}`, value: 0 })])}
              onDelete={deleteItemFor('globals')}
              headerActions={(
                <Button theme="light" variant="outline" onClick={() => setFormulaBookOpen(true)}>
                  <BookOpen className="w-3.5 h-3.5" /> Formula book
                </Button>
              )}
              columns={GLOBALS_COLUMNS}
              viewRestore={viewRestore}
              onViewChange={handleLibraryViewChange}
            />
          </>
        );
      case 'units':
        return (
          <BudgetLibraryTable
            title="Units"
            scopeKey="units"
            addLabel="Unit"
            rows={unitRows}
            readOnly={readOnly}
            onCommit={commitUnits}
            onAdd={() => setLibrary('units', [...(budget.units || []), makeBudgetUnit({ name: 'New Unit', plural: 'New Units', type: 'quantity' })])}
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
            onCommit={commitCurrencies}
            onAdd={() => setLibrary('currencies', [...(budget.currencies || []), { code: `CUR${(budget.currencies || []).length + 1}`, symbol: '', rateToBase: undefined }])}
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

      {editingGlobal && (
        <BudgetGlobalModal
          open
          global={editingGlobal}
          globals={budget.globals || []}
          systemValues={model.globals}
          readOnly={readOnly}
          onClose={() => setEditingGlobalId(null)}
          onUpdate={(updates) => setLibrary('globals', (budget.globals || []).map(g => g.id === editingGlobal.id ? { ...g, ...updates } : g))}
          onDelete={() => { void confirmDelete('globals', editingGlobal.id, editingGlobal.symbol); setEditingGlobalId(null); }}
        />
      )}

      {editingMarkup && (
        <BudgetMarkupModal
          open
          markup={editingMarkup}
          settings={settings}
          readOnly={readOnly}
          onClose={() => setEditingMarkupId(null)}
          onUpdate={(updates) => setLibrary('markups', (budget.markups || []).map(m => m.id === editingMarkup.id ? { ...m, ...updates } : m))}
          onDelete={() => { void confirmDelete('markups', editingMarkup.id, editingMarkup.name); setEditingMarkupId(null); }}
        />
      )}

      {overtimeKind && (
        <OvertimePolicyModal
          open
          kind={overtimeKind}
          project={project}
          readOnly={readOnly}
          onClose={() => setOvertimeKind(null)}
          onSave={(policy) => {
            dispatch({
              type: 'SET_PRODUCTION_INFO',
              payload: overtimeKind === 'crew' ? { overtime: policy } : { castOvertime: policy },
            });
            setOvertimeKind(null);
          }}
        />
      )}

      {editingGroup && (
        <BudgetGroupModal
          open
          group={editingGroup}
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
    </div>
  );
}
