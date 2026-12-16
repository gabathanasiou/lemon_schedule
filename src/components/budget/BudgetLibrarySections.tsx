import React from 'react';
import { ChevronDown } from 'lucide-react';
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

/** General settings (roadmap 356/410): base currency, number format, fringe
 *  posting and a read-only cost context. Commits on pick. */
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
  return (
    <section className="rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] p-3" aria-labelledby="budget-library-general-heading">
      <h2 id="budget-library-general-heading" className="text-xs font-semibold text-[color:var(--ui-text-strong)] mb-2">Budget settings</h2>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Base currency</span>
          <DropdownMenu
            open={currencyMenuOpen}
            onOpenChange={onCurrencyMenuOpenChange}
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
                onClick={() => { onCurrencyMenuOpenChange(false); onPickCurrency(item.id); }}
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
            onChange={v => onUpdateSettings({ decimals: v === '2' ? 2 : 0 })}
            disabled={readOnly}
            ariaLabel="Decimals"
          />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Negatives</span>
          <SettingSelect
            value={settings.negativeStyle || 'minus'}
            options={[{ v: 'minus', l: '-100' }, { v: 'parentheses', l: '(100)' }]}
            onChange={v => onUpdateSettings({ negativeStyle: v === 'parentheses' ? 'parentheses' : 'minus' })}
            disabled={readOnly}
            ariaLabel="Negatives"
          />
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <span className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Fringe posting</span>
          <SettingSelect
            value={settings.fringePosting || 'topsheet'}
            options={FRINGE_POSTING_OPTIONS.map(o => ({ v: o.v, l: o.l }))}
            onChange={v => onUpdateSettings({ fringePosting: v as BudgetSettings['fringePosting'] })}
            disabled={readOnly}
            ariaLabel="Fringe posting"
          />
          <p className="text-[10px] text-[color:var(--ui-text-faint)]">
            Top sheet = one combined row per fringe; Category / Account = posted inside bands.
          </p>
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <span className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Cost context</span>
          <span className="text-xs text-[color:var(--ui-text-muted)]">
            {model.lineCount} {model.lineCount === 1 ? 'line' : 'lines'} · {model.linkedLineCount} linked · {formatMoney(model.totals.grandTotalCents, settings)} total
          </span>
        </div>
      </div>
      <p className="mt-3 text-[10px] text-[color:var(--ui-text-faint)]">
        Chart and library are shared across every budget version.
      </p>
    </section>
  );
}

/** Project overtime profile cards (roadmap 358/410/361) — the cards summarise
 *  the crew/cast default profiles and open the shared overtime-profile manager
 *  (read-only still opens to view). */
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
    <section aria-labelledby="budget-library-overtime-heading">
      <h2 id="budget-library-overtime-heading" className="sr-only">Overtime</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {(['crew', 'cast'] as const).map(kind => {
          const profile = profiles.find(p => p.id === kind);
          return (
            <button
              key={kind}
              type="button"
              onClick={() => onEdit(kind)}
              title={readOnly ? `View ${kind} overtime profiles` : `Edit ${kind} overtime profiles`}
              className="text-left rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-3 py-2.5 hover:bg-[var(--ui-card-hover)]"
              data-overtime-policy={kind}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[color:var(--ui-text-strong)]">{kind === 'crew' ? 'Crew' : 'Cast'}</span>
                <span className="text-[10px] text-[color:var(--ui-text-faint)]">
                  {profile ? `${hours(profile.dayMinutes)}h day` : 'No profile'}
                </span>
              </div>
              {profile ? (
                <>
                  <div className="mt-0.5 text-[10px] text-[color:var(--ui-text-muted)]">
                    {profile.tiers.map(t => `${hours(t.afterMinutes)}h ×${t.multiplier}`).join(' → ')}
                    {' '}· round {profile.roundMinutes}m · starts at {profile.startStage}
                  </div>
                  <div className="mt-1 text-[10px] text-[color:var(--ui-text-faint)]">
                    {profile.retired ? 'Retired' : profile.paidBreaks ? 'Paid breaks' : 'Unpaid breaks'}
                    {profile.guaranteeMinutes != null ? ` · guarantee ${hours(profile.guaranteeMinutes)}h` : ''}
                  </div>
                </>
              ) : (
                <div className="mt-0.5 text-[10px] text-[color:var(--ui-text-muted)]">Open Overtime profiles to configure.</div>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Schedule values (roadmap 410): read-only schedule globals advertised by the
 *  ONE system registry (hidden WRAP placeholders never appear), with measured
 *  values or a missing-date cue (never a fake zero), a text read-only cue and
 *  the formula identifier selectable/copyable. */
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
  const systemErrors = ADVERTISED_SYSTEM_GLOBAL_KEYS.filter(key => !!errors[key]);
  return (
    <section className="rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)]" aria-labelledby="budget-library-system-values-heading">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 border-b border-[color:var(--ui-border)]">
        <h2 id="budget-library-system-values-heading" className="text-xs font-semibold text-[color:var(--ui-text-muted)]">Schedule values</h2>
        <span className="rounded-full border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-faint)]">
          Calculated · read-only
        </span>
        <span className="text-[10px] text-[color:var(--ui-text-faint)] sm:ml-auto">Live from the schedule and calendar</span>
      </header>
      <div className="grid grid-cols-1 gap-1.5 p-3 sm:grid-cols-2 xl:grid-cols-3">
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
              className="min-w-0 rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-2 py-1.5"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[11px] font-medium text-[color:var(--ui-text-muted)]">{info.label}</span>
                <span
                  data-system-global-value
                  className={`shrink-0 text-xs font-semibold tabular-nums ${error || missingDatesFlag ? 'text-amber-700' : 'text-[color:var(--ui-text-muted)]'}`}
                >
                  {shown}
                </span>
              </div>
              <code
                className="mt-0.5 block select-all cursor-text truncate font-sans text-[10px] text-[color:var(--ui-text-faint)]"
                title="Select to copy the formula identifier"
              >
                {key}
              </code>
              <p className="mt-0.5 text-[10px] leading-snug text-[color:var(--ui-text-faint)]">{info.detail}</p>
              {missingDatesFlag && (
                <p className="mt-0.5 text-[10px] leading-snug text-amber-700">Set the calendar dates to measure this value.</p>
              )}
            </div>
          );
        })}
      </div>
      {systemErrors.length > 0 && (
        <p role="alert" className="px-3 pb-3 text-[10px] text-amber-700">
          {systemErrors.map(key => `${key}: ${errors[key]}`).join(' · ')}
        </p>
      )}
    </section>
  );
}
