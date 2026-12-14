import React from 'react';
import { ChevronRight, Plus, RefreshCw } from 'lucide-react';
import type { GridCell } from '@glideapps/glide-data-grid';
import { type PickerItem } from '@gabriel/ui-kit';
import { ChevronDown } from 'lucide-react';
import type {
  BudgetCurrency, BudgetFringe, BudgetGlobal, BudgetGroup, BudgetMarkup,
  BudgetUnit, Project,
} from '../../types';
import type { BudgetModel } from '../../lib/budget/calc';
import { activeBudgetVersion, currencySymbolFor } from '../../lib/budget/model';
import { SettingSelect } from './SettingSelect';
import {
  makeBudgetFringe, makeBudgetGlobal, makeBudgetGroup, makeBudgetMarkup,
  makeBudgetUnit,
} from '../../lib/budget/model';
import { formatMoney, isMoneyParseError, parseMoneyInput } from '../../lib/budget/format';
import { applyRatesToCurrencies, fetchDailyRates, formatRatesSyncedAt } from '../../lib/budget/rates';
import { BudgetErrorBanner } from './fields';
import { SYSTEM_GLOBAL_KEYS } from '../../lib/budget/scheduleSync';
import { useProject } from '../../store';
import { useDialog } from '../Dialog';
import { ContextMenuItem } from '../ContextMenu';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import { BudgetGroupModal } from './BudgetGroupModal';
import { BudgetGlobalModal } from './BudgetGlobalModal';
import { OvertimePolicyModal } from './OvertimePolicyModal';
import { resolveOvertimePolicy } from '../../lib/budget/overtime';
import Button from '../Button';
import { InlineGlideTable, type InlineGlideColumn, type InlineGlideEdit, type InlineGlideRowAction } from '../InlineGlideTable';
import { textCell, colorSwatchCell } from '../../lib/glideCells';
import type { GlideColumnEditor } from '../../lib/glideEditor';

type LibraryKey = 'fringes' | 'groups' | 'globals' | 'units' | 'currencies' | 'markups';

interface LibraryRow extends Record<string, string> {
  key: string;
  id: string;
}

function LibraryTable({
  title, scopeKey, hint, columns, rows, readOnly, onCommit, onAdd, onDelete, addLabel, editors, onEdit,
  headerActions, footerNote, collapsed, onToggleCollapsed, closedSummary, gridHeightClass,
  error, onDismissError,
}: {
  title: string;
  /** Stable presence scope for this library table (`budget:library:<key>`). */
  scopeKey: LibraryKey;
  hint?: string;
  columns: (InlineGlideColumn & { editable?: boolean; swatch?: boolean })[];
  rows: LibraryRow[];
  readOnly: boolean;
  onCommit: (edits: InlineGlideEdit[]) => void;
  onAdd: () => void;
  onDelete: (id: string) => void;
  addLabel: string;
  editors?: Record<string, GlideColumnEditor>;
  onEdit?: (id: string) => void;
  /** Extra header actions before the shared Add button (e.g. Sync rates). */
  headerActions?: React.ReactNode;
  /** Inline status line under the header (the rate-sync error/stamp). */
  footerNote?: React.ReactNode;
  /** Collapsible body (the long currency catalogue): the header keeps its
   *  actions, the closed body shows `closedSummary`, and the expanded table
   *  gets a FIXED height so its own scroller pins the column header. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  closedSummary?: React.ReactNode;
  gridHeightClass?: string;
  /** Inline rejection message for an invalid money edit in this table. */
  error?: string | null;
  onDismissError?: () => void;
}) {
  const editable = React.useMemo(() => new Set(columns.filter(c => c.editable).map(c => c.key)), [columns]);
  const getCellContent = React.useCallback((col: InlineGlideColumn & { swatch?: boolean }, row: LibraryRow): GridCell => {
    if (col.swatch) {
      return colorSwatchCell({
        color: row[col.key] || '#d4d4d8',
        label: row[col.key] || 'No colour',
        onActivate: onEdit ? () => onEdit(row.id) : undefined,
      });
    }
    const canEdit = !readOnly && editable.has(col.key);
    return textCell(row[col.key] ?? '', {
      readonly: !canEdit,
      align: col.align === 'right' ? 'right' : col.align === 'center' ? 'center' : 'left',
    });
  }, [editable, readOnly, onEdit]);
  const rowInfo = React.useCallback((rowIndex: number) => {
    if (!onEdit) return null;
    const row = rows[rowIndex];
    if (!row) return null;
    return { title: `Edit ${row[columns[0].key] || 'row'}`, onClick: () => onEdit(row.id) };
  }, [rows, columns, onEdit]);
  const rowActions = React.useCallback((rowIndex: number): InlineGlideRowAction[] => {
    if (readOnly) return [];
    const row = rows[rowIndex];
    if (!row) return [];
    return [{ key: 'delete', title: `Delete ${row[columns[0].key] || 'row'}`, icon: 'trash', onClick: () => onDelete(row.id) }];
  }, [readOnly, rows, columns, onDelete]);

  return (
    <section className="rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)]">
      <header className="flex items-center gap-2 px-3 py-2 border-b border-[color:var(--ui-border)]">
        {onToggleCollapsed && (
          <button
            type="button"
            onClick={onToggleCollapsed}
            className="p-1 -ml-1 rounded text-[color:var(--ui-text-faint)] hover:text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-item-hover-bg)]"
            title={collapsed ? `Show ${title.toLowerCase()}` : `Hide ${title.toLowerCase()}`}
            aria-label={collapsed ? `Show ${title.toLowerCase()}` : `Hide ${title.toLowerCase()}`}
            aria-expanded={!collapsed}
          >
            {collapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        )}
        <div className="min-w-0">
          <h2 className="text-xs font-semibold text-[color:var(--ui-text-strong)]">{title}</h2>
          {hint && <p className="text-[10px] text-[color:var(--ui-text-faint)]">{hint}</p>}
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          {headerActions}
          <Button theme="light" onClick={onAdd} disabled={readOnly}>
            <Plus className="w-3.5 h-3.5" /> {addLabel}
          </Button>
        </div>
      </header>
      <BudgetErrorBanner message={error} onDismiss={onDismissError} />
      {onToggleCollapsed && collapsed ? (
        <div className="px-3 py-2 text-[11px] text-[color:var(--ui-text-muted)]" data-library-collapsed-summary>
          {closedSummary}
        </div>
      ) : (
        <div className={gridHeightClass ? `${gridHeightClass} flex flex-col` : undefined}>
          <InlineGlideTable
            columns={columns}
            rows={rows}
            getCellContent={getCellContent}
            onCommit={onCommit}
            editableKeys={editable}
            readOnly={readOnly}
            rowActions={rowActions}
            rowInfo={onEdit ? rowInfo : undefined}
            editors={editors}
            heightMode={gridHeightClass ? 'fill' : 'content'}
            presenceScope={`budget:library:${scopeKey}`}
            rowMenuItems={(rowIndex, close) => {
              if (readOnly) return null;
              const row = rows[rowIndex];
              if (!row) return null;
              return (
                <>
                  {onEdit && (
                    <ContextMenuItem onClick={() => { close(); onEdit(row.id); }}>
                      Edit {row[columns[0].key] || 'row'}
                    </ContextMenuItem>
                  )}
                  <ContextMenuItem onClick={() => { close(); onDelete(row.id); }}>
                    Delete {row[columns[0].key] || 'row'}
                  </ContextMenuItem>
                </>
              );
            }}
            baseRowHeight={26}
            baseHeaderHeight={28}
            emptyLabel={`No ${title.toLowerCase()} yet`}
          />
        </div>
      )}
      {footerNote && <div className="px-3 py-1.5 border-t border-[color:var(--ui-border)]">{footerNote}</div>}
    </section>
  );
}

const CALC_OPTIONS = [
  { v: 'percent', l: 'Percent' },
  { v: 'fixedPerUnit', l: 'Fixed per unit' },
  { v: 'flat', l: 'Flat' },
];
const POSTING_OPTIONS = [
  { v: 'topsheet', l: 'Top sheet' },
  { v: 'category', l: 'Category' },
  { v: 'account', l: 'Account' },
];
const UNIT_TYPES = [
  { v: 'time', l: 'Time' },
  { v: 'quantity', l: 'Quantity' },
  { v: 'flat', l: 'Flat' },
  { v: 'percent', l: 'Percent' },
];
const MARKUP_KINDS = [
  { v: 'markup', l: 'Markup' },
  { v: 'discount', l: 'Discount' },
  { v: 'charge', l: 'Charge' },
  { v: 'credit', l: 'Credit' },
];

/** Budget library + settings (`docs/BUDGETING-SURFACES.md` §5). The chart of
 *  accounts and library are SHARED across every version. */
export function BudgetLibraryView({ model, project, readOnly }: { model: BudgetModel; project: Project; readOnly: boolean }) {
  const { dispatch } = useProject();
  const dialog = useDialog();
  const budget = model.budget;
  const settings = model.settings;
  const version = activeBudgetVersion(budget);
  const lines = version?.lines || [];
  const [editingGroupId, setEditingGroupId] = React.useState<string | null>(null);
  const [editingGlobalId, setEditingGlobalId] = React.useState<string | null>(null);
  const [currencyMenuOpen, setCurrencyMenuOpen] = React.useState(false);
  const [rateSyncing, setRateSyncing] = React.useState(false);
  const [rateError, setRateError] = React.useState<string | null>(null);
  const [currenciesOpen, setCurrenciesOpen] = React.useState(false);
  const [overtimeKind, setOvertimeKind] = React.useState<'crew' | 'cast' | null>(null);
  const [libraryErrors, setLibraryErrors] = React.useState<Partial<Record<LibraryKey, string>>>({});
  const setLibraryError = React.useCallback((key: LibraryKey, message: string) => {
    setLibraryErrors(prev => ({ ...prev, [key]: message }));
  }, []);
  const clearLibraryError = React.useCallback((key: LibraryKey) => {
    setLibraryErrors(prev => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);
  const editingGroup = editingGroupId ? (budget.groups || []).find(g => g.id === editingGroupId) : undefined;
  const editingGlobal = editingGlobalId ? (budget.globals || []).find(g => g.id === editingGlobalId) : undefined;

  const setLibrary = React.useCallback((key: LibraryKey, value: BudgetFringe[] | BudgetGroup[] | BudgetGlobal[] | BudgetUnit[] | BudgetCurrency[] | BudgetMarkup[]) => {
    switch (key) {
      case 'fringes': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetFringe[] } });
      case 'groups': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetGroup[] } });
      case 'globals': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetGlobal[] } });
      case 'units': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetUnit[] } });
      case 'currencies': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetCurrency[] } });
      case 'markups': return dispatch({ type: 'SET_BUDGET_LIBRARY', payload: { key, value: value as BudgetMarkup[] } });
    }
  }, [dispatch]);

  // ---- settings ------------------------------------------------------------
  const currencyItems: PickerItem[] = (budget.currencies || []).map(c => ({ id: c.code, label: c.symbol ? `${c.symbol} ${c.code}` : c.code }));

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
    calc: CALC_OPTIONS.find(o => o.v === f.calc)?.l || "Percent",
    percent: String(f.percent ?? 0),
    amount: (Number(f.amountCents || 0) / 100).toFixed(2),
    cutoff: f.cutoffCents != null ? (f.cutoffCents / 100).toFixed(2) : '',
    posting: POSTING_OPTIONS.find(o => o.v === (f.posting || settings.fringePosting))?.l || 'Top sheet',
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
        case 'calc': f.calc = (CALC_OPTIONS.find(o => o.l === e.value)?.v || f.calc) as BudgetFringe['calc']; break;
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
        case 'posting': f.posting = (POSTING_OPTIONS.find(o => o.l === e.value)?.v || f.posting) as BudgetFringe['posting']; break;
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
    key: `unit:${u.id}`, id: u.id, name: u.name, plural: u.plural, type: UNIT_TYPES.find(t => t.v === u.type)?.l || 'Quantity', hours: u.hours != null ? String(u.hours) : '',
  }));
  const commitUnits = (edits: InlineGlideEdit[]) => {
    const next = (budget.units || []).map(u => {
      const idx = unitRows.findIndex(r => r.id === u.id);
      const e = edits.find(x => x.row === idx);
      if (!e) return u;
      if (e.colKey === 'name') return { ...u, name: e.value };
      if (e.colKey === 'plural') return { ...u, plural: e.value };
      if (e.colKey === 'type') return { ...u, type: (UNIT_TYPES.find(t => t.l === e.value)?.v || u.type) as BudgetUnit['type'] };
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
        {preview ? <span> · {preview}{rated.length > 5 ? ' · …' : ''}</span> : <span> · Sync rates or edit any row to add them</span>}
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
    kind: MARKUP_KINDS.find(k => k.v === m.kind)?.l || 'Markup',
    calc: m.calc === 'percent' ? 'Percent' : 'Flat',
    percent: String(m.percent ?? 0),
    amount: (Number(m.amountCents || 0) / 100).toFixed(2),
    compound: m.compound ? 'Yes' : 'No',
  }));
  const commitMarkups = (edits: InlineGlideEdit[]) => {
    const next = (budget.markups || []).map(m => ({ ...m }));
    const byId = new Map(next.map(m => [m.id, m]));
    const failures: string[] = [];
    for (const e of edits) {
      const row = markupRows[e.row];
      const m = row ? byId.get(row.id) : undefined;
      if (!m) continue;
      if (e.colKey === 'name') m.name = e.value;
      else if (e.colKey === 'kind') m.kind = (MARKUP_KINDS.find(k => k.l === e.value)?.v || m.kind) as BudgetMarkup['kind'];
      else if (e.colKey === 'calc') m.calc = e.value.toLowerCase() === 'flat' ? 'flat' as const : 'percent' as const;
      else if (e.colKey === 'percent') m.percent = Number(e.value.replace(/[^0-9.\-]/g, '')) || 0;
      else if (e.colKey === 'amount') {
        const parsed = parseMoneyInput(e.value);
        if (isMoneyParseError(parsed)) failures.push(`Amount “${e.value}” rejected for “${m.name}”: ${parsed.error}`);
        else if (parsed.blank) failures.push(`Amount “${e.value}” rejected for “${m.name}”: Enter an amount — use 0 for zero.`);
        else m.amountCents = parsed.cents;
      } else if (e.colKey === 'compound') m.compound = e.value.trim().toLowerCase() === 'yes';
    }
    if (failures.length > 0) {
      setLibraryError('markups', failures.length === 1
        ? `${failures[0]} Nothing was changed.`
        : `${failures[0]} (${failures.length} cells rejected — nothing was changed.)`);
      return;
    }
    clearLibraryError('markups');
    setLibrary('markups', next);
  };

  // ---- deletes -------------------------------------------------------------
  const confirmDelete = React.useCallback(async (key: LibraryKey, id: string, name: string) => {
    const uses = key === 'fringes' ? lines.filter(l => (l.fringes || []).includes(id)).length
      : key === 'groups' ? lines.filter(l => (l.groups || []).includes(id)).length
        : key === 'units' ? lines.filter(l => l.unit === id).length
          : key === 'currencies' ? lines.filter(l => l.currency === id).length
            : 0;
    const ok = await dialog.confirm({
      title: `Delete ${name}?`,
      message: uses > 0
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

  const section = (key: LibraryKey) => (id: string) => {
    const name = key === 'fringes' ? (budget.fringes || []).find(f => f.id === id)?.name
      : key === 'groups' ? (budget.groups || []).find(g => g.id === id)?.name
        : key === 'globals' ? (budget.globals || []).find(g => g.id === id)?.symbol
          : key === 'units' ? (budget.units || []).find(u => u.id === id)?.name
            : key === 'currencies' ? id
              : (budget.markups || []).find(m => m.id === id)?.name;
    void confirmDelete(key, id, name || 'item');
  };

  return (
    <div className="flex-1 overflow-y-auto scrollbar-custom bg-[var(--ui-modal-header-base)]">
      <div className="mx-auto w-full max-w-5xl px-4 py-4 space-y-3">
        <section className="rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] p-3">
          <h2 className="text-xs font-semibold text-[color:var(--ui-text-strong)] mb-2">Budget settings</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Base currency</span>
              <DropdownMenu
                open={currencyMenuOpen}
                onOpenChange={setCurrencyMenuOpen}
                width="w-44"
                theme="light"
                trigger={
                  <Button variant="outline" theme="light" className="w-full justify-between" disabled={readOnly}>
                    <span className="truncate">{currencyItems.find(c => c.id === settings.currency)?.label || settings.currency}</span>
                    <ChevronDown className="w-3 h-3 shrink-0" />
                  </Button>
                }
              >
                {currencyItems.map(item => (
                  <DropdownItem
                    key={item.id}
                    onClick={() => {
                      setCurrencyMenuOpen(false);
                      // Base currency + derived symbol in ONE write (roadmap 341).
                      dispatch({
                        type: 'UPDATE_BUDGET_SETTINGS',
                        payload: { currency: item.id, currencySymbol: currencySymbolFor(item.id, budget.currencies) },
                      });
                    }}
                    icon={item.id === settings.currency ? <span className="text-[10px]">✓</span> : undefined}
                  >
                    {item.label}
                  </DropdownItem>
                ))}
              </DropdownMenu>
            </label>
            <div className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Decimals</span>
              <SettingSelect
                value={String(settings.decimals)}
                options={[{ v: '0', l: 'Whole' }, { v: '2', l: '2 dp' }]}
                onChange={v => dispatch({ type: 'UPDATE_BUDGET_SETTINGS', payload: { decimals: v === '2' ? 2 : 0 } })}
                disabled={readOnly}
                ariaLabel="Decimals"
              />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Negatives</span>
              <SettingSelect
                value={settings.negativeStyle || 'minus'}
                options={[{ v: 'minus', l: '-100' }, { v: 'parentheses', l: '(100)' }]}
                onChange={v => dispatch({ type: 'UPDATE_BUDGET_SETTINGS', payload: { negativeStyle: v === 'parentheses' ? 'parentheses' : 'minus' } })}
                disabled={readOnly}
                ariaLabel="Negatives"
              />
            </div>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <span className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Fringe posting</span>
              <SettingSelect
                value={settings.fringePosting || 'topsheet'}
                options={POSTING_OPTIONS.map(o => ({ v: o.v, l: o.l }))}
                onChange={v => dispatch({ type: 'UPDATE_BUDGET_SETTINGS', payload: { fringePosting: v as 'topsheet' | 'category' | 'account' } })}
                disabled={readOnly}
                ariaLabel="Fringe posting"
              />
              <p className="text-[10px] text-[color:var(--ui-text-faint)]">
                Where fringes land on the sheet: Top sheet = one combined row per fringe; Category / Account = posted into each band.
              </p>
            </div>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <span className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Cost context</span>
              <span className="text-xs text-[color:var(--ui-text-muted)]">
                {model.lineCount} {model.lineCount === 1 ? 'line' : 'lines'} · {model.linkedLineCount} linked · {formatMoney(model.totals.grandTotalCents, settings)} total
              </span>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] p-3">
          <h2 className="text-xs font-semibold text-[color:var(--ui-text-strong)] mb-1">Overtime</h2>
          <p className="text-[10px] text-[color:var(--ui-text-faint)] mb-2">
            Project policy for crew and cast. The Day Manager records actual call/wrap; the Cost Report shows the resulting overtime.
          </p>
          <div className="grid grid-cols-2 gap-3">
            {(['crew', 'cast'] as const).map(kind => {
              const policy = resolveOvertimePolicy(project, undefined, undefined, undefined, kind);
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setOvertimeKind(kind)}
                  disabled={readOnly}
                  className="text-left rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-3 py-2 hover:bg-[var(--ui-card-hover)] disabled:opacity-50"
                  data-overtime-policy={kind}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[color:var(--ui-text-strong)]">{kind === 'crew' ? 'Crew' : 'Cast'}</span>
                    <span className="text-[10px] text-[color:var(--ui-text-faint)]">{policy.dailyHours}h day</span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-[color:var(--ui-text-muted)]">
                    {policy.tiers.map(t => `${t.afterHours}h ×${t.multiplier}`).join(' → ')} · 6th ×{policy.sixthDayMultiplier} · 7th ×{policy.seventhDayMultiplier}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] p-3">
          <h2 className="text-xs font-semibold text-[color:var(--ui-text-strong)] mb-1">System values</h2>
          <p className="text-[10px] text-[color:var(--ui-text-faint)] mb-2">Recomputed from the active schedule and calendar every time; never stored.</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {SYSTEM_GLOBAL_KEYS.map(key => (
              <div key={key} className="rounded border border-[color:var(--ui-border)] px-2 py-1">
                <div className="text-[9px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">{key}</div>
                <div className="text-xs font-semibold text-[color:var(--ui-text-strong)]">{model.globals[key] ?? 0}</div>
              </div>
            ))}
          </div>
          {Object.keys(model.globalErrors).length > 0 && (
            <p className="text-[10px] text-amber-700 mt-2">
              {Object.entries(model.globalErrors).map(([k, v]) => `${k}: ${v}`).join(' · ')}
            </p>
          )}
        </section>

        <LibraryTable
          title="Fringes"
          scopeKey="fringes"
          hint="Percent / fixed per unit / flat, with an optional cutoff per line or range."
          addLabel="Fringe"
          rows={fringeRows}
          readOnly={readOnly}
          error={libraryErrors.fringes}
          onDismissError={() => clearLibraryError('fringes')}
          onCommit={commitFringes}
          onAdd={() => setLibrary('fringes', [...(budget.fringes || []), makeBudgetFringe({ name: 'New Fringe', calc: 'percent', percent: 10 })])}
          onDelete={section('fringes')}
          editors={{
            calc: { kind: 'enum', options: CALC_OPTIONS.map(o => o.l) },
            posting: { kind: 'enum', options: POSTING_OPTIONS.map(o => o.l) },
            groups: { kind: 'entity', mode: 'multi', displayMode: 'name', allowFreeText: false, items: (budget.groups || []).map(g => ({ id: g.id, name: g.name })), placeholder: 'Groups' },
          }}
          columns={[
            { key: 'name', label: 'Name', width: 200, editable: true },
            { key: 'calc', label: 'Calc', width: 110, editable: true },
            { key: 'percent', label: 'Percent', width: 70, align: 'right', editable: true },
            { key: 'amount', label: 'Amount', width: 80, align: 'right', editable: true },
            { key: 'cutoff', label: 'Cutoff', width: 80, align: 'right', editable: true },
            { key: 'posting', label: 'Posting', width: 90, editable: true },
            { key: 'groups', label: 'Groups', width: 120, editable: true },
          ]}
        />

        <LibraryTable
          title="Groups"
          scopeKey="groups"
          hint="Tags shared by lines and fringes (one fringe can apply to a whole group)."
          addLabel="Group"
          rows={groupRows}
          readOnly={readOnly}
          onCommit={commitGroups}
          onAdd={() => setLibrary('groups', [...(budget.groups || []), makeBudgetGroup({ name: 'New Group' })])}
          onDelete={section('groups')}
          onEdit={(id) => setEditingGroupId(id)}
          editors={{ inBudget: { kind: 'enum', options: ['Yes', 'No'] } }}
          columns={[
            { key: 'name', label: 'Name', width: 220, editable: true },
            { key: 'color', label: 'Colour', width: 130, swatch: true, editable: true },
            { key: 'inBudget', label: 'In budget', width: 80, align: 'center', editable: true },
          ]}
        />

        <LibraryTable
          title="Globals"
          scopeKey="globals"
          hint="Named numbers for formulas; a global can reference another global. Open a global (i) to edit its formula with autocomplete."
          addLabel="Global"
          rows={globalRows}
          readOnly={readOnly}
          onCommit={commitGlobals}
          onEdit={(id) => setEditingGlobalId(id)}
          onAdd={() => setLibrary('globals', [...(budget.globals || []), makeBudgetGlobal({ symbol: `G${(budget.globals || []).length + 1}`, value: 0 })])}
          onDelete={section('globals')}
          columns={[
            { key: 'symbol', label: 'Symbol', width: 110, editable: true },
            { key: 'description', label: 'Description', width: 220, editable: true },
            { key: 'value', label: 'Value', width: 80, align: 'right', editable: true },
            { key: 'formula', label: 'Formula', width: 160 },
          ]}
        />

        <LibraryTable
          title="Units"
          scopeKey="units"
          hint="How a line's quantity is counted; hours feed the day-rate maths."
          addLabel="Unit"
          rows={unitRows}
          readOnly={readOnly}
          onCommit={commitUnits}
          onAdd={() => setLibrary('units', [...(budget.units || []), makeBudgetUnit({ name: 'New Unit', plural: 'New Units', type: 'quantity' })])}
          onDelete={section('units')}
          editors={{ type: { kind: 'enum', options: UNIT_TYPES.map(o => o.l) } }}
          columns={[
            { key: 'name', label: 'Name', width: 140, editable: true },
            { key: 'plural', label: 'Plural', width: 140, editable: true },
            { key: 'type', label: 'Type', width: 100, editable: true },
            { key: 'hours', label: 'Hours', width: 70, align: 'right', editable: true },
          ]}
        />

        <LibraryTable
          title="Currencies"
          scopeKey="currencies"
          hint="A line in another currency converts with its rate; a missing rate is a warning, never 1:1."
          addLabel="Currency"
          collapsed={!currenciesOpen}
          onToggleCollapsed={() => setCurrenciesOpen(open => !open)}
          closedSummary={currencySummary}
          gridHeightClass="h-80"
          rows={currencyRows}
          readOnly={readOnly}
          onCommit={commitCurrencies}
          onAdd={() => setLibrary('currencies', [...(budget.currencies || []), { code: `CUR${(budget.currencies || []).length + 1}`, symbol: '', rateToBase: undefined }])}
          onDelete={section('currencies')}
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
          ) : (
            <p className="text-[10px] text-[color:var(--ui-text-muted)]">Sync fills the rates the provider publishes; other currencies keep their hand-entered rate.</p>
          )}
          columns={[
            { key: 'code', label: 'Code', width: 90 },
            { key: 'symbol', label: 'Symbol', width: 80, editable: true },
            { key: 'rate', label: 'Rate to base', width: 110, align: 'right', editable: true },
          ]}
        />

        <LibraryTable
          title="Markups"
          scopeKey="markups"
          hint="Contingency, charges and discounts applied after category totals."
          addLabel="Markup"
          rows={markupRows}
          readOnly={readOnly}
          error={libraryErrors.markups}
          onDismissError={() => clearLibraryError('markups')}
          onCommit={commitMarkups}
          onAdd={() => setLibrary('markups', [...(budget.markups || []), makeBudgetMarkup({ name: 'New Markup', sort: (budget.markups || []).length })])}
          onDelete={section('markups')}
          editors={{
            kind: { kind: 'enum', options: MARKUP_KINDS.map(o => o.l) },
            calc: { kind: 'enum', options: ['Percent', 'Flat'] },
            compound: { kind: 'enum', options: ['Yes', 'No'] },
          }}
          columns={[
            { key: 'name', label: 'Name', width: 180, editable: true },
            { key: 'kind', label: 'Kind', width: 100, editable: true },
            { key: 'calc', label: 'Calc', width: 90, editable: true },
            { key: 'percent', label: 'Percent', width: 70, align: 'right', editable: true },
            { key: 'amount', label: 'Amount', width: 80, align: 'right', editable: true },
            { key: 'compound', label: 'Compound', width: 80, align: 'center', editable: true },
          ]}
        />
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
    </div>
  );
}
