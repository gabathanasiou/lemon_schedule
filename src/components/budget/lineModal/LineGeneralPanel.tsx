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
import { LineField, QtyStateSummary, lineCurrencySettings } from './lineModalShared';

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

  return (
    <div className="space-y-4">
      <LineField label="Description">
        <BudgetInput value={line.description} onCommit={v => onUpdate({ description: v })} readOnly={!editable} />
      </LineField>

      <div className="grid grid-cols-3 gap-3">
        <LineField label="Qty" labelWidthClass="w-20">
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
        <LineField label="Rate" labelWidthClass="w-20">
          <MoneyField
            cents={effectiveRateCents}
            onCommit={v => onUpdate({ rateCents: v })}
            readOnly={!editable || rateLocked}
            symbol={computed?.currencySymbol}
            ariaLabel="Rate"
            validationError={rateError}
            onValidationChange={onRateValidationChange}
          />
        </LineField>
        <LineField label="Multiplier" labelWidthClass="w-20">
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

      {qtyState?.mode === 'linked' && !qtyFormulaNote && (
        <p className="text-[10px] leading-relaxed text-amber-700" data-budget-qty-pin-warning>
          Following the schedule. Editing Qty will pin it at your value, so it stops following {currentLinkLabel || 'the schedule'}.
        </p>
      )}

      {rateOverrideActive && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2 text-[11px] text-[color:var(--ui-text-muted)]"
          data-budget-rate-override
        >
          <span className="min-w-0 flex-1 leading-relaxed">
            {rateFormulaNote
              ? <>Rate formula wins over the stored override ({formatMoney(line.rateOverride!, rateMoney)}). Stored rate {formatMoney(line.rateCents, rateMoney)}.</>
              : <>Rate override active — effective <strong className="text-[color:var(--ui-text-strong)]">{formatMoney(effectiveRateCents, rateMoney)}</strong>; stored rate {formatMoney(line.rateCents, rateMoney)}.</>}
          </span>
          <Button
            variant="subtle"
            onClick={() => onUpdate({ rateOverride: undefined })}
            disabled={!editable}
            title="Clear the rate override and use the stored rate"
          >
            <RotateCcw className="w-3 h-3" /> Reset to stored rate
          </Button>
        </div>
      )}

      {(capActive || fxOverrideActive || needsFx) && (
        <div
          className="space-y-1 rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2 text-[10px] leading-relaxed text-[color:var(--ui-text-muted)]"
          data-budget-line-effective-notes
        >
          <span className="block text-[10px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-faint)]">Effective adjustments</span>
          {capActive && (
            <p data-budget-line-cap>
              Cap active at <strong className="text-[color:var(--ui-text-strong)]">{formatMoney(line.capCents!, lineSettings)}</strong> — the line base is capped there before fringes and FX.
            </p>
          )}
          {fxOverrideActive ? (
            <p data-budget-line-fx>
              FX override active: 1 {lineCurrency} = {line.fxRate} {baseCurrency}. Converted base total {formatMoney(computed?.totalCents ?? 0, model.settings)}.
            </p>
          ) : needsFx ? (
            fxLibraryRate != null ? (
              <p data-budget-line-fx>
                Converted using the library rate: 1 {lineCurrency} = {fxLibraryRate} {baseCurrency}.
              </p>
            ) : (
              <p data-budget-line-fx className="text-amber-700">
                No FX rate for {lineCurrency} — add a library rate or line override; the base value is 0.
              </p>
            )
          ) : null}
        </div>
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
        <LineField label="Currency">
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

      {(qtyFormulaNote || rateFormulaNote || multiplierFormulaNote) && (
        <div className="space-y-1 text-[10px] leading-relaxed text-[color:var(--ui-text-faint)]">
          {qtyFormulaNote && <p>Qty is computed by the Qty formula — clear it on Formulas to edit it manually.</p>}
          {rateFormulaNote && <p>Rate is computed by the Rate formula — clear it on Formulas to edit it manually.</p>}
          {multiplierFormulaNote && <p>Multiplier is computed by the X formula — clear it on Formulas to edit it manually.</p>}
        </div>
      )}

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
