import React from 'react';
import { ArrowRight, ChevronDown } from 'lucide-react';
import type { BudgetLine } from '../../../types';
import type { BudgetModel, ComputedBudgetLine } from '../../../lib/budget/calc';
import type { BudgetQtyState } from '../../../lib/budget/lineQty';
import { commitBudgetLineQty } from '../../../lib/budget/lineQty';
import { commitBudgetLineMultiplier } from '../../../lib/budget/budgetNumber';
import Button from '../../Button';
import DropdownMenu from '../../DropdownMenu';
import DropdownItem from '../../DropdownItem';
import { BudgetInput, MoneyField, MultiplierField, NumberField } from '../fields';
import { LineField, QtyStateSummary } from './lineModalShared';

export function LineGeneralPanel({
  line, computed, model, editable, onUpdate, qtyState, currentLinkLabel,
  onPin, onUnpin, onOpenSchedule,
  rateError, multiplierError, onRateValidationChange, onMultiplierValidationChange,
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
  rateError?: string | null;
  multiplierError?: string | null;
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
  const rateOverrideNote = line.rateOverride != null && !line.rateFormula;

  return (
    <div className="space-y-4">
      <LineField label="Description">
        <BudgetInput value={line.description} onCommit={v => onUpdate({ description: v })} readOnly={!editable} />
      </LineField>

      <div className="grid grid-cols-3 gap-3">
        <LineField label="Qty" labelWidthClass="w-20">
          <NumberField
            value={effectiveQty}
            onCommit={v => {
              const patch = commitBudgetLineQty(line, v, { readOnly: !editable, locked: !!model.version.locked });
              if (patch) onUpdate(patch);
            }}
            readOnly={!editable || qtyFormulaNote}
            min={0}
            ariaLabel="Quantity"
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

      {(qtyFormulaNote || rateFormulaNote || multiplierFormulaNote || rateOverrideNote) && (
        <div className="space-y-1 text-[10px] leading-relaxed text-[color:var(--ui-text-faint)]">
          {qtyFormulaNote && <p>Qty is computed by the Qty formula — clear it on Formulas to edit it manually.</p>}
          {rateFormulaNote && <p>Rate is computed by the Rate formula — clear it on Formulas to edit it manually.</p>}
          {multiplierFormulaNote && <p>Multiplier is computed by the X formula — clear it on Formulas to edit it manually.</p>}
          {rateOverrideNote && <p>Rate is overridden — the effective rate is shown; the stored rate is not editable while the override is active.</p>}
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
        />
      </div>
    </div>
  );
}
