import React from 'react';
import { ChevronDown, Pencil } from 'lucide-react';
import { type PickerItem } from '@gabriel/ui-kit';
import type { BudgetGlobal, BudgetSettings, BudgetUnit, Project } from '../../types';
import type { BudgetModel } from '../../lib/budget/calc';
import { formatMoney } from '../../lib/budget/format';
import { starterPayProfiles } from '../../lib/payProfiles';
import { FRINGE_POSTING_OPTIONS } from '../../lib/budget/libraryCatalog';
import { systemGlobalInfo } from '../../lib/budget/formulaBook';
import {
  evaluateGlobals, formulaErrorMessage, formulaSymbols, formulaUnitRefIds, normalizeFormulaExpression,
} from '../../lib/budget/formula';
import { findBudgetUnit, unitHoursError } from '../../lib/budget/unitConversion';
import { formatFormulaNumber, type FormulaPreview } from '../../lib/budget/formulaEntry';
import { isSystemBudgetGlobal } from '../../lib/budget/libraryInputs';
import { ADVERTISED_SYSTEM_GLOBAL_KEYS } from '../../lib/budget/scheduleSync';
import type { BudgetGlobalUsageSummary } from '../../lib/budget/libraryReferences';
import Button from '../Button';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import { SettingSelect } from './SettingSelect';
import { BudgetLibrarySectionHeader } from './BudgetLibraryTable';

/** Placeholder for the Library/modal Value field: plain number or `=formula`. */
export const GLOBAL_VALUE_PLACEHOLDER = '500 or =SHOOT_DAYS + 2';

export interface GlobalValueDisplay {
  /** At-rest text: evaluated result for formulas, error code or number. */
  text: string;
  /** Evaluation error code when the symbol exists but cannot resolve. */
  error?: string;
  /** True when a schedule global is absent because calendar dates are missing. */
  missingDates?: boolean;
}

/** One display rule for a global's evaluated value (grid, modal, picker):
 *  formula-driven rows never expose the stale raw backing number. */
export function globalDisplayValue(
  global: Pick<BudgetGlobal, 'symbol' | 'value' | 'formula' | 'system'>,
  values: Record<string, number>,
  errors: Record<string, string> = {},
  missingDates?: Record<string, boolean>,
): GlobalValueDisplay {
  const symbol = String(global.symbol ?? '').trim().toUpperCase();
  const error = symbol ? errors[symbol] : undefined;
  if (error) return { text: error, error };
  const isSystem = isSystemBudgetGlobal(global);
  const formula = String(global.formula ?? '').trim();
  if (isSystem || formula) {
    if (missingDates?.[symbol]) return { text: 'Dates not set', missingDates: true };
    const evaluated = values[symbol];
    if (typeof evaluated === 'number' && Number.isFinite(evaluated)) {
      return { text: formatFormulaNumber(evaluated) };
    }
    return { text: '—' };
  }
  if (global.value == null) return { text: '0' };
  const raw = Number(global.value);
  return { text: Number.isFinite(raw) ? formatFormulaNumber(raw) : '0' };
}

/** Live compact preview for a project-global formula draft. Uses the same
 *  `evaluateGlobals` dry-run as commit validation (self excluded from stale
 *  values, dependency errors propagated, LINK_QTY rejected). */
export function previewGlobalFormulaDraft(
  draft: string,
  options: {
    global: Pick<BudgetGlobal, 'id' | 'symbol'>;
    globals: readonly BudgetGlobal[];
    systemValues: Record<string, number>;
    systemMissingDates?: Record<string, boolean>;
    units?: readonly BudgetUnit[];
  },
): FormulaPreview | null {
  const expression = normalizeFormulaExpression(String(draft ?? '').trim().replace(/^=/, '').trim());
  if (!expression) return null;
  const symbols = formulaSymbols(expression);
  if (symbols.some(symbol => symbol.toUpperCase() === 'LINK_QTY')) {
    return {
      result: '#REF!',
      error: formulaErrorMessage('#REF!'),
      detail: 'LINK_QTY is only available in line formulas.',
    };
  }
  const target = options.globals.find(g => g.id === options.global.id)
    ?? { id: options.global.id, symbol: options.global.symbol, value: 0 };
  const projectGlobals = options.globals
    .filter(g => !isSystemBudgetGlobal(g))
    .map(g => (g.id === target.id ? { ...g, formula: expression } : g));
  if (!projectGlobals.some(g => g.id === target.id)) {
    projectGlobals.push({ ...target, formula: expression });
  }
  const { values, errors, messages } = evaluateGlobals(projectGlobals, options.systemValues, options.units);
  const key = String(target.symbol ?? '').trim().toUpperCase();
  const missingSymbols = symbols
    .map(symbol => symbol.toUpperCase())
    .filter(symbol => options.systemMissingDates?.[symbol] === true);
  const missingDetail = missingSymbols.length > 0
    ? `Calendar dates are not set for ${missingSymbols.join(', ')}.`
    : '';
  const error = errors[key];
  if (error) {
    const message = messages[key] || formulaErrorMessage(error);
    return {
      result: error,
      error: message,
      detail: missingDetail || message,
    };
  }
  const result = values[key];
  if (typeof result !== 'number' || !Number.isFinite(result)) {
    return { result: '#VALUE!', error: formulaErrorMessage('#VALUE!') };
  }
  const detailParts: string[] = [];
  const seen = new Set<string>();
  for (const symbol of symbols) {
    const upper = symbol.toUpperCase();
    if (upper === key || seen.has(upper)) continue;
    const value = values[upper];
    if (typeof value === 'number' && Number.isFinite(value)) {
      seen.add(upper);
      detailParts.push(`${upper} = ${formatFormulaNumber(value)}`);
    }
  }
  for (const unitId of formulaUnitRefIds(expression)) {
    const unit = findBudgetUnit(options.units, unitId);
    if (!unit) continue;
    const problem = unitHoursError(unit);
    if (problem) detailParts.push(problem);
    else if (unit.type === 'time' && unit.hours != null) detailParts.push(`${unit.name} = ${formatFormulaNumber(unit.hours)} h`);
  }
  if (missingDetail) detailParts.push(missingDetail);
  return {
    result: formatFormulaNumber(result),
    ...(detailParts.length > 0 ? { detail: detailParts.join(' · ') } : {}),
  };
}

/** Plain-language where-used scope for a project global (versions, counts,
 *  dependent global formulas and examples). Shared by the modal and delete
 *  confirmation. */
export function describeGlobalUsage(usage: BudgetGlobalUsageSummary | null | undefined): string | null {
  if (!usage) return null;
  const parts: string[] = [];
  if (usage.versions.length > 0) {
    const versions = usage.versions.map(version => {
      const label = version.trashed
        ? `${version.name} (in trash${version.locked ? ', locked' : ''})`
        : version.active
          ? `${version.name} (active${version.locked ? ', locked' : ''})`
          : version.locked
            ? `${version.name} (locked)`
            : `${version.name} (inactive)`;
      return `${version.formulaCount} ${version.formulaCount === 1 ? 'formula' : 'formulas'} in ${label}`;
    });
    parts.push(`Line formulas: ${versions.join('; ')}`);
  }
  if (usage.dependentGlobals.length > 0) {
    parts.push(`Project global formulas: ${usage.dependentGlobals.map(global => `${global.symbol} (${global.formula})`).join(', ')}`);
  }
  if (usage.examples.length > 0) {
    parts.push(`Examples: ${usage.examples.join('; ')}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** General settings (roadmap 356/410): compact labelled rows for base
 *  currency, number format and fringe posting plus an amount preview. Commits
 *  on pick. */
export function BudgetLibraryGeneralSection({
  model, currencyItems, currencyMenuOpen, onCurrencyMenuOpenChange, onPickCurrency, onUpdateSettings, readOnly,
}: {
  model: BudgetModel;
  currencyItems: PickerItem[];
  currencyMenuOpen: boolean;
  onCurrencyMenuOpenChange: (open: boolean) => void;
  onPickCurrency: (code: string) => void;
  onUpdateSettings: (updates: Partial<BudgetSettings>) => void;
  readOnly: boolean;
}) {
  const settings = model.settings;
  const sample = 125000;
  const positivePreview = formatMoney(sample, settings);
  const negativePreview = formatMoney(-sample, settings);
  const minusPreview = formatMoney(-sample, { ...settings, negativeStyle: 'minus' });
  const parenPreview = formatMoney(-sample, { ...settings, negativeStyle: 'parentheses' });
  const rowCls = 'flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2.5';
  const labelCls = 'text-xs font-medium text-[color:var(--ui-text-strong)]';
  const controlCls = 'w-[176px] max-w-full shrink-0';
  return (
    <section aria-labelledby="budget-library-general-heading" data-budget-library-general>
      <BudgetLibrarySectionHeader title="General" headingId="budget-library-general-heading" />
      <div className="max-w-[620px] space-y-5">
        <div>
          <h3 className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ui-text-faint)]">Money</h3>
          <div className="divide-y divide-[var(--ui-border)] border-y border-[var(--ui-border)]">
            <div className={rowCls}>
              <span className={labelCls}>Base currency</span>
              <div className={controlCls}>
                <DropdownMenu
                  open={currencyMenuOpen}
                  onOpenChange={onCurrencyMenuOpenChange}
                  width="w-44"
                  theme="light"
                  trigger={
                    <Button variant="outline" theme="light" className="w-full justify-between" disabled={readOnly} aria-label="Base currency">
                      <span className="truncate">{currencyItems.find(c => c.id === settings.currency)?.label || settings.currency}</span>
                      <ChevronDown className="w-3 h-3 shrink-0" />
                    </Button>
                  }
                >
                  {currencyItems.map(item => (
                    <DropdownItem
                      key={item.id}
                      onClick={() => { onCurrencyMenuOpenChange(false); onPickCurrency(item.id); }}
                      icon={item.id === settings.currency ? <span className="text-[10px]">✓</span> : undefined}
                    >
                      {item.label}
                    </DropdownItem>
                  ))}
                </DropdownMenu>
              </div>
            </div>
            <div className={rowCls}>
              <span className={labelCls}>Decimal places</span>
              <div className={controlCls}>
                <SettingSelect
                  value={String(settings.decimals)}
                  options={[{ v: '0', l: '0' }, { v: '2', l: '2' }]}
                  onChange={v => onUpdateSettings({ decimals: v === '2' ? 2 : 0 })}
                  disabled={readOnly}
                  ariaLabel="Decimal places"
                />
              </div>
            </div>
            <div className={rowCls}>
              <span className={labelCls}>Negative amounts</span>
              <div className={controlCls}>
                <SettingSelect
                  value={settings.negativeStyle || 'minus'}
                  options={[{ v: 'minus', l: minusPreview }, { v: 'parentheses', l: parenPreview }]}
                  onChange={v => onUpdateSettings({ negativeStyle: v === 'parentheses' ? 'parentheses' : 'minus' })}
                  disabled={readOnly}
                  ariaLabel="Negative amounts"
                />
              </div>
            </div>
          </div>
        </div>
        <div>
          <h3 className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ui-text-faint)]">Posting</h3>
          <div className="divide-y divide-[var(--ui-border)] border-y border-[var(--ui-border)]">
            <div className={rowCls}>
              <span className={labelCls}>Fringes</span>
              <div className={controlCls}>
                <SettingSelect
                  value={settings.fringePosting || 'topsheet'}
                  options={FRINGE_POSTING_OPTIONS.map(o => ({ v: o.v, l: o.l }))}
                  onChange={v => onUpdateSettings({ fringePosting: v as BudgetSettings['fringePosting'] })}
                  disabled={readOnly}
                  ariaLabel="Fringe posting"
                />
              </div>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border border-[var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2" data-budget-amount-preview>
          <span className="text-[11.5px] text-[color:var(--ui-text-muted)]">Amount preview</span>
          <span className="flex items-center gap-3 text-[12px] font-medium tabular-nums text-[color:var(--ui-text-strong)]">
            <span>{positivePreview}</span>
            <span>{negativePreview}</span>
          </span>
        </div>
      </div>
    </section>
  );
}

/** Project overtime profiles (roadmap 358/410/361) — a two-row summary table
 *  opening the shared overtime-profile manager. */
export function BudgetLibraryOvertimeSection({
  project, readOnly, onEdit,
}: {
  project: Project;
  readOnly: boolean;
  onEdit: (kind: 'crew' | 'cast') => void;
}) {
  const profiles = project.productionInfo?.paySettings?.profiles ?? starterPayProfiles();
  const hours = (minutes: number) => String(Number((minutes / 60).toFixed(2)));
  return (
    <section aria-labelledby="budget-library-overtime-heading" data-budget-library-overtime>
      <BudgetLibrarySectionHeader title="Overtime" headingId="budget-library-overtime-heading">
        <Button theme="light" variant="outline" onClick={() => onEdit('crew')} data-overtime-manage>
          <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Manage profiles…
        </Button>
      </BudgetLibrarySectionHeader>
      <div className="overflow-hidden rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)]">
        <div className="grid grid-cols-[minmax(110px,1.1fr)_minmax(64px,0.6fr)_minmax(140px,1.5fr)_minmax(80px,0.8fr)_minmax(74px,0.7fr)_minmax(74px,0.7fr)] gap-x-3 border-b border-[color:var(--ui-border)] bg-[var(--ui-card-band)] px-3 py-1.5 text-[9.5px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)] max-md:hidden">
          <span>Default profile</span>
          <span>Day</span>
          <span>Overtime tiers</span>
          <span>Breaks</span>
          <span>Rounding</span>
          <span>Start</span>
        </div>
        <div className="divide-y divide-[var(--ui-border)]">
          {(['crew', 'cast'] as const).map(kind => {
            const profile = profiles.find(p => p.id === kind);
            const startLabel = profile
              ? ({ call: 'Call', arrival: 'Arrival', first_shot: 'First shot', wrap: 'Wrap' } as Record<string, string>)[profile.startStage] || profile.startStage
              : '—';
            return (
              <button
                key={kind}
                type="button"
                onClick={() => onEdit(kind)}
                title={readOnly ? `View ${kind} overtime profiles` : `Edit ${kind} overtime profiles`}
                className="grid w-full grid-cols-[minmax(110px,1.1fr)_minmax(64px,0.6fr)_minmax(140px,1.5fr)_minmax(80px,0.8fr)_minmax(74px,0.7fr)_minmax(74px,0.7fr)] items-center gap-x-3 px-3 py-2 text-left text-xs hover:bg-[var(--ui-card-hover)] max-md:grid-cols-2 max-md:gap-y-0.5"
                data-overtime-policy={kind}
              >
                <span className="font-medium text-[color:var(--ui-text-strong)]">{kind === 'crew' ? 'Crew' : 'Cast'}</span>
                <span className="tabular-nums text-[color:var(--ui-text-muted)] max-md:col-start-2 max-md:text-right">{profile ? `${hours(profile.dayMinutes)}h` : '—'}</span>
                <span className="truncate text-[color:var(--ui-text-muted)] max-md:col-span-2">
                  {profile ? profile.tiers.map(t => `${hours(t.afterMinutes)}h ×${t.multiplier}`).join(' → ') : 'No profile'}
                </span>
                <span className="text-[color:var(--ui-text-muted)] max-md:col-start-1">{profile ? (profile.retired ? 'Retired' : profile.paidBreaks ? 'Paid' : 'Unpaid') : '—'}</span>
                <span className="tabular-nums text-[color:var(--ui-text-muted)] max-md:col-start-2 max-md:text-right">{profile ? `${profile.roundMinutes} min` : '—'}</span>
                <span className="text-[color:var(--ui-text-muted)] max-md:col-span-2">{profile ? startLabel : '—'}</span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="pt-2 text-[11px] text-[color:var(--ui-text-faint)]">
        Profile changes apply to future captures. Confirmed reports keep their saved terms.
      </p>
    </section>
  );
}

/** Schedule values (roadmap 410): a collapsible read-only reference table of
 *  the schedule globals advertised by the ONE system registry (hidden WRAP
 *  placeholders never appear), with measured values or a missing-date cue. */
export function BudgetLibrarySystemValues({
  values, errors, missingDates,
}: {
  /** Measured schedule values only (missing-date globals are absent). */
  values: Record<string, number>;
  /** Evaluated project errors (kept for the per-key error fallback). */
  errors: Record<string, string>;
  /** Explicit missing-date metadata keyed by system symbol. */
  missingDates?: Record<string, boolean>;
}) {
  const [open, setOpen] = React.useState(true);
  const systemErrors = ADVERTISED_SYSTEM_GLOBAL_KEYS.filter(key => !!errors[key]);
  const rowsId = React.useId();
  return (
    <section aria-labelledby="budget-library-system-values-heading" data-budget-system-values>
      <button
        type="button"
        onClick={() => setOpen(prev => !prev)}
        aria-expanded={open}
        aria-controls={rowsId}
        className="mb-1.5 flex w-full items-center gap-1.5 rounded-md py-1 text-left hover:bg-[var(--ui-item-hover-bg)]"
      >
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[color:var(--ui-text-faint)] transition-transform ${open ? '' : '-rotate-90'}`}
          aria-hidden="true"
        />
        <h2 id="budget-library-system-values-heading" className="text-xs font-semibold text-[color:var(--ui-text-strong)]">Schedule values</h2>
        <span className="text-[10.5px] text-[color:var(--ui-text-faint)]">Read only</span>
      </button>
      {open && (
        <div id={rowsId} className="overflow-hidden rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)]">
          <div className="grid grid-cols-[150px_minmax(0,1fr)_130px] gap-x-3 border-b border-[color:var(--ui-border)] bg-[var(--ui-card-band)] px-3 py-1.5 text-[9.5px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)] max-sm:grid-cols-[minmax(0,1fr)_100px]">
            <span>Symbol</span>
            <span className="max-sm:hidden">Source</span>
            <span className="text-right">Value</span>
          </div>
          <div className="divide-y divide-[var(--ui-border)]" role="list">
            {ADVERTISED_SYSTEM_GLOBAL_KEYS.map(key => {
              const info = systemGlobalInfo(key);
              const error = errors[key];
              const missing = missingDates?.[key] === true;
              const value = values[key];
              const shown = error
                ? error
                : missing
                  ? 'Dates not set'
                  : typeof value === 'number' && Number.isFinite(value)
                    ? formatFormulaNumber(value)
                    : '—';
              const missingDatesFlag = !error && missing;
              return (
                <div
                  key={key}
                  data-system-global={key}
                  data-system-global-missing={missingDatesFlag ? 'true' : undefined}
                  role="listitem"
                  className="grid grid-cols-[150px_minmax(0,1fr)_130px] items-baseline gap-x-3 px-3 py-1.5 text-[11.5px] max-sm:grid-cols-[minmax(0,1fr)_100px]"
                >
                  <code
                    className="select-all cursor-text truncate font-mono text-[11.5px] font-medium text-[color:var(--ui-text-strong)]"
                    title={`${info.detail} — select to copy the identifier`}
                  >
                    {key}
                  </code>
                  <span className="min-w-0 truncate text-[color:var(--ui-text-muted)] max-sm:hidden" title={info.detail}>
                    {info.detail}
                  </span>
                  <span
                    data-system-global-value
                    title={missingDatesFlag ? `${info.detail} Set the calendar dates to measure this value.` : undefined}
                    className={`truncate text-right tabular-nums ${error || missingDatesFlag ? 'text-amber-700' : 'font-medium text-[color:var(--ui-text-strong)]'}`}
                  >
                    {shown}
                  </span>
                </div>
              );
            })}
          </div>
          {systemErrors.length > 0 && (
            <p role="alert" className="border-t border-[color:var(--ui-border)] px-3 py-1.5 text-[10px] text-amber-700">
              {systemErrors.map(key => `${key}: ${errors[key]}`).join(' · ')}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
