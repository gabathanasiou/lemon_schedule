import React from 'react';
import { ArrowRight, ChevronDown, RotateCcw } from 'lucide-react';
import type { BudgetLine } from '../../../types';
import type { BudgetModel, ComputedBudgetLine } from '../../../lib/budget/calc';
import type { BudgetQtyState } from '../../../lib/budget/lineQty';
import { commitBudgetLineQty } from '../../../lib/budget/lineQty';
import { formatMoney } from '../../../lib/budget/format';
import { commitBudgetLineMultiplier } from '../../../lib/budget/budgetNumber';
import Button from '../../Button';
import DropdownMenu from '../../DropdownMenu';
import DropdownItem from '../../DropdownItem';
import { BudgetInput, MoneyField, MultiplierField, QtyField } from '../fields';
import { LineField, LineInfoHint, QtyStateSummary, lineCurrencySettings } from './lineModalShared';

export function LineGeneralPanel({
  line, computed, model, editable, onUpdate, qtyState, currentLinkLabel,
  onPin, onUnpin, onOpenSchedule, sourceIssue,
  qtyError, rateError, multiplierError, onQtyValidationChange, onRateValidationChange, onMultiplierValidationChange,
}: {
  line: BudgetLine;
  computed?: ComputedBudgetLine;
  model: BudgetModel;
  editable: boolean;
  onUpdate: (updates: Partial<BudgetLine>) => void;
  qtyState: BudgetQtyState | null;
  currentLinkLabel: string;
  onPin: (qty: number) => void;
  onUnpin: () => void;
  onOpenSchedule: () => void;
  sourceIssue?: string | null;
  qtyError?: string | null;
  rateError?: string | null;
  multiplierError?: string | null;
  onQtyValidationChange?: (error: string | null) => void;
  onRateValidationChange?: (error: string | null) => void;
  onMultiplierValidationChange?: (error: string | null) => void;
}) {
  const units = model.budget.units || [];
  const currencies = model.budget.currencies || [];
  const [unitOpen, setUnitOpen] = React.useState(false);
  const [currencyOpen, setCurrencyOpen] = React.useState(false);

  const currentUnit = units.find(u => u.id === line.unit);
  const currentCurrency = line.currency || model.settings.currency;
  const currentCurrencyLabel = (() => {
    const item = currencies.find(c => c.code === currentCurrency);
    return item ? (item.symbol ? `${item.symbol} ${item.code}` : item.code) : 'Currency';
  })();

  const effectiveQty = computed?.qty ?? line.qty;
  const effectiveRateCents = computed?.rateCents ?? line.rateCents;
  const effectiveMultiplier = computed?.multiplier ?? line.multiplier;
  const rateLocked = !!line.rateFormula || line.rateOverride != null;
  const qtyFormulaNote = !!line.qtyFormula;
  const rateFormulaNote = !!line.rateFormula;
  const multiplierFormulaNote = !!line.multiplierFormula;
  const rateOverrideActive = line.rateOverride != null;
  const lineSettings = lineCurrencySettings(model, computed);
  const rateMoney = { ...lineSettings, decimals: 2 as const };
  const baseCurrency = model.settings.currency || 'USD';
  const lineCurrency = line.currency || baseCurrency;
  const currencyInfo = currencies.find(c => c.code === lineCurrency);
  const fxOverrideActive = line.fxRate != null && line.fxRate > 0;
  const fxLibraryRate = currencyInfo?.rateToBase && currencyInfo.rateToBase > 0 ? currencyInfo.rateToBase : null;
  const needsFx = lineCurrency !== baseCurrency;
  const capActive = line.capCents != null;
  const missingFx = needsFx && !fxOverrideActive && fxLibraryRate == null;
  const qtyHint = qtyFormulaNote
    ? 'Qty comes from the Qty formula.\n• Clear it on Formulas to edit manually.'
    : qtyState?.mode === 'linked'
      ? `Following the schedule.\n• Editing Qty pins it and stops following ${currentLinkLabel || 'the schedule'}.`
      : undefined;
  const rateHint = rateOverrideActive
    ? [
      `Override effective ${formatMoney(effectiveRateCents, rateMoney)} · stored ${formatMoney(line.rateCents, rateMoney)}`,
      ...(rateFormulaNote ? [`Rate formula wins over the stored override (${formatMoney(line.rateOverride!, rateMoney)})`] : []),
      'Reset returns to the stored rate.',
    ].join('\n• ')
    : rateFormulaNote
      ? 'Rate comes from the Rate formula.\n• Clear it on Formulas to edit manually.'
      : undefined;
  const multHint = multiplierFormulaNote
    ? 'Multiplier comes from the X formula.\n• Clear it on Formulas to edit manually.'
    : undefined;
  const currencyHint = [
    capActive ? `Cap active at ${formatMoney(line.capCents!, lineSettings)} — line base is capped before fringes and FX.` : '',
    fxOverrideActive
      ? `FX override: 1 ${lineCurrency} = ${line.fxRate} ${baseCurrency}`
      : needsFx && fxLibraryRate != null
        ? `Library rate: 1 ${lineCurrency} = ${fxLibraryRate} ${baseCurrency}`
        : '',
    fxOverrideActive || (needsFx && fxLibraryRate != null)
      ? `Base total ${formatMoney(computed?.totalCents ?? 0, model.settings)}`
      : '',
  ].filter(Boolean).join('\n• ');

  return (
    <div className="space-y-4">
      <LineField label="Description">
        <BudgetInput value={line.description} onCommit={v => onUpdate({ description: v })} readOnly={!editable} />
      </LineField>

      <div className="grid grid-cols-3 gap-3">
        <LineField
          label={qtyHint ? <span className="inline-flex items-center gap-1">Qty <LineInfoHint label="About Qty" content={qtyHint} /></span> : 'Qty'}
          labelWidthClass="w-20"
        >
          <QtyField
            value={effectiveQty}
            onCommit={v => {
              const patch = commitBudgetLineQty(line, v, { readOnly: !editable, locked: !!model.version.locked });
              if (patch) onUpdate(patch);
            }}
            readOnly={!editable || qtyFormulaNote}
            ariaLabel="Quantity"
            validationError={qtyError}
            onValidationChange={onQtyValidationChange}
          />
        </LineField>
        <LineField
          label={rateHint ? <span className="inline-flex items-center gap-1">Rate <LineInfoHint label="About Rate" content={rateHint} /></span> : 'Rate'}
          labelWidthClass="w-20"
        >
          <div className="flex items-center gap-1 min-w-0">
            <MoneyField
              cents={effectiveRateCents}
              onCommit={v => onUpdate({ rateCents: v })}
              readOnly={!editable || rateLocked}
              symbol={computed?.currencySymbol}
              ariaLabel="Rate"
              validationError={rateError}
              onValidationChange={onRateValidationChange}
            />
            {rateOverrideActive && (
              <button
                type="button"
                data-budget-rate-override
                onClick={() => onUpdate({ rateOverride: undefined })}
                disabled={!editable}
                title="Reset to stored rate"
                aria-label="Reset rate to stored rate"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-[color:var(--ui-text-faint)] transition-colors hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-text-strong)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-accent-focus)]"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </LineField>
        <LineField
          label={multHint ? <span className="inline-flex items-center gap-1">Multiplier <LineInfoHint label="About Multiplier" content={multHint} /></span> : 'Multiplier'}
          labelWidthClass="w-20"
        >
          <MultiplierField
            value={effectiveMultiplier}
            onCommit={v => {
              const patch = commitBudgetLineMultiplier(line, v, { readOnly: !editable, locked: !!model.version.locked });
              if (patch) onUpdate(patch);
            }}
            readOnly={!editable || multiplierFormulaNote}
            ariaLabel="Multiplier"
            validationError={multiplierError}
            onValidationChange={onMultiplierValidationChange}
          />
        </LineField>
      </div>

      {missingFx && (
        <p className="text-[10px] leading-relaxed text-amber-700" data-budget-line-fx>
          No FX rate for {lineCurrency} — base value is 0. Add a library rate or line override.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3">
        <LineField label="Unit">
          <DropdownMenu
            open={unitOpen}
            onOpenChange={setUnitOpen}
            width="w-48"
            theme="light"
            trigger={
              <Button variant="outline" className="w-full justify-between" disabled={!editable}>
                <span className="truncate">{currentUnit?.name || 'Unit'}</span>
                <ChevronDown className="w-3 h-3 shrink-0" />
              </Button>
            }
          >
            {units.map(unit => {
              const label = `${unit.name}${unit.hours ? ` (${unit.hours}h)` : ''}`;
              return (
                <DropdownItem
                  key={unit.id}
                  onClick={() => { setUnitOpen(false); onUpdate({ unit: unit.id }); }}
                  icon={unit.id === line.unit ? <span className="text-[10px]">✓</span> : undefined}
                >
                  {label}
                </DropdownItem>
              );
            })}
          </DropdownMenu>
        </LineField>
        <LineField
          label={currencyHint ? <span className="inline-flex items-center gap-1">Currency <LineInfoHint label="About currency and adjustments" content={currencyHint} /></span> : 'Currency'}
        >
          <DropdownMenu
            open={currencyOpen}
            onOpenChange={setCurrencyOpen}
            width="w-44"
            theme="light"
            trigger={
              <Button variant="outline" className="w-full justify-between" disabled={!editable}>
                <span className="truncate">{currentCurrencyLabel}</span>
                <ChevronDown className="w-3 h-3 shrink-0" />
              </Button>
            }
          >
            {currencies.map(currency => {
              const label = currency.symbol ? `${currency.symbol} ${currency.code}` : currency.code;
              return (
                <DropdownItem
                  key={currency.code}
                  onClick={() => { setCurrencyOpen(false); onUpdate({ currency: currency.code }); }}
                  icon={currency.code === currentCurrency ? <span className="text-[10px]">✓</span> : undefined}
                >
                  {label}
                </DropdownItem>
              );
            })}
          </DropdownMenu>
        </LineField>
      </div>

      <LineField label="Notes">
        <BudgetInput value={line.notes || ''} onCommit={v => onUpdate({ notes: v })} readOnly={!editable} placeholder="Notes" />
      </LineField>

      <div className="rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2 space-y-1.5" data-budget-general-source>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-faint)]">Source</span>
          <button
            type="button"
            onClick={onOpenSchedule}
            className="inline-flex items-center gap-1 rounded text-[10px] font-medium text-[color:var(--ui-text-muted)] hover:text-[color:var(--ui-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-accent-focus)]"
          >
            Schedule details <ArrowRight className="w-3 h-3" />
          </button>
        </div>
        <QtyStateSummary
          line={line}
          computed={computed}
          qtyState={qtyState}
          currentLinkLabel={currentLinkLabel}
          editable={editable}
          onPin={onPin}
          onUnpin={onUnpin}
          sourceIssue={sourceIssue}
        />
      </div>
    </div>
  );
}
