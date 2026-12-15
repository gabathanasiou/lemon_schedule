import React from 'react';
import { ChevronDown } from 'lucide-react';
import { type PickerItem } from '@gabriel/ui-kit';
import type { BudgetSettings, Project } from '../../types';
import type { BudgetModel } from '../../lib/budget/calc';
import { formatMoney } from '../../lib/budget/format';
import { resolveOvertimePolicy } from '../../lib/budget/overtime';
import { FRINGE_POSTING_OPTIONS } from '../../lib/budget/libraryCatalog';
import { systemGlobalInfo } from '../../lib/budget/formulaBook';
import { SYSTEM_GLOBAL_KEYS } from '../../lib/budget/scheduleSync';
import Button from '../Button';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import { SettingSelect } from './SettingSelect';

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

/** Project overtime policy cards (roadmap 358/410) — the cards summarise the
 *  resolved policy and open the shared editor (read-only still opens to view). */
export function BudgetLibraryOvertimeSection({
  project, readOnly, onEdit,
}: {
  project: Project;
  readOnly: boolean;
  onEdit: (kind: 'crew' | 'cast') => void;
}) {
  return (
    <section aria-labelledby="budget-library-overtime-heading">
      <h2 id="budget-library-overtime-heading" className="sr-only">Overtime</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {(['crew', 'cast'] as const).map(kind => {
          const policy = resolveOvertimePolicy(project, undefined, undefined, undefined, kind);
          return (
            <button
              key={kind}
              type="button"
              onClick={() => onEdit(kind)}
              title={readOnly ? `View ${kind} overtime policy` : `Edit ${kind} overtime policy`}
              className="text-left rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-3 py-2.5 hover:bg-[var(--ui-card-hover)]"
              data-overtime-policy={kind}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[color:var(--ui-text-strong)]">{kind === 'crew' ? 'Crew' : 'Cast'}</span>
                <span className="text-[10px] text-[color:var(--ui-text-faint)]">{policy.dailyHours}h day</span>
              </div>
              <div className="mt-0.5 text-[10px] text-[color:var(--ui-text-muted)]">
                {policy.tiers.map(t => `${t.afterHours}h ×${t.multiplier}`).join(' → ')} · 6th ×{policy.sixthDayMultiplier} · 7th ×{policy.seventhDayMultiplier}
              </div>
              {policy.notes && (
                <div className="mt-1 truncate text-[10px] text-[color:var(--ui-text-faint)]">{policy.notes}</div>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** System values (roadmap 410): readable labels + subdued calculated styling,
 *  with the formula identifier selectable/copyable and a text (not colour-only)
 *  "Calculated · read-only" cue. */
export function BudgetLibrarySystemValues({
  values, errors,
}: {
  values: Record<string, number>;
  errors: Record<string, string>;
}) {
  return (
    <section className="rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)]" aria-labelledby="budget-library-system-values-heading">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 border-b border-[color:var(--ui-border)]">
        <h3 id="budget-library-system-values-heading" className="text-xs font-semibold text-[color:var(--ui-text-muted)]">System values</h3>
        <span className="rounded-full border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-faint)]">
          Calculated · read-only
        </span>
        <span className="text-[10px] text-[color:var(--ui-text-faint)] sm:ml-auto">Live from the schedule and calendar</span>
      </header>
      <div className="grid grid-cols-1 gap-1.5 p-3 sm:grid-cols-2 xl:grid-cols-4">
        {SYSTEM_GLOBAL_KEYS.map(key => {
          const info = systemGlobalInfo(key);
          return (
            <div key={key} data-system-global={key} className="min-w-0 rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-2 py-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[11px] font-medium text-[color:var(--ui-text-muted)]">{info.label}</span>
                <span className="shrink-0 text-xs font-semibold tabular-nums text-[color:var(--ui-text-muted)]">{values[key] ?? 0}</span>
              </div>
              <code
                className="mt-0.5 block select-all cursor-text truncate font-mono text-[10px] text-[color:var(--ui-text-faint)]"
                title="Select to copy the formula identifier"
              >
                {key}
              </code>
              <p className="mt-0.5 text-[10px] leading-snug text-[color:var(--ui-text-faint)]">{info.detail}</p>
            </div>
          );
        })}
      </div>
      {Object.keys(errors).length > 0 && (
        <p role="alert" className="px-3 pb-3 text-[10px] text-amber-700">
          {Object.entries(errors).map(([k, v]) => `${k}: ${v}`).join(' · ')}
        </p>
      )}
    </section>
  );
}
