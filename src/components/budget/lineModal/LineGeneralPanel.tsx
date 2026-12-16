import React from 'react';
import { ChevronDown, RotateCcw } from 'lucide-react';
import type { BudgetLine, BudgetLineSource, Project } from '../../../types';
import type { BudgetModel, ComputedBudgetLine } from '../../../lib/budget/calc';
import type { BudgetQtyState } from '../../../lib/budget/lineQty';
import { commitBudgetLineQty } from '../../../lib/budget/lineQty';
import type { FormulaLinkQtyState } from '../../../lib/budget/formula';
import type { FormulaBookEntry } from '../../../lib/budget/formulaBook';
import { formulaFieldErrorCode, type FormulaFieldKey } from '../../../lib/budget/formulaEntry';
import type { FormulaLineRefsContext } from '../../../lib/budget/formulaLinePicker';
import { formatMoney } from '../../../lib/budget/format';
import { commitBudgetLineMultiplier } from '../../../lib/budget/budgetNumber';
import {
  planFixedFeeConversion, planScheduleUnitConversion, removeScheduleConversionPatch, unitChangePatch,
} from '../../../lib/budget/fixedFee';
import { findBudgetUnit, isFixedFeeUnit } from '../../../lib/budget/units';
import { FixedFeeConversionModal } from '../FixedFeeConversionModal';
import Button from '../../Button';
import DropdownMenu from '../../DropdownMenu';
import DropdownItem from '../../DropdownItem';
import { BudgetInput, MoneyField, MultiplierField, QtyField } from '../fields';
import { LineField, LineInfoHint, lineCurrencySettings } from './lineModalShared';
import { LineSchedulePanel } from './LineSchedulePanel';
import { LineFormulaValueField } from './LineFormulaValueField';
import { useLineFormulaPreviews } from './LineFormulasPanel';

export function LineGeneralPanel({
  line, computed, model, project, editable, onUpdate, qtyState,
  currentLinkId, currentLinkLabel, onLink, onUnlink, onPin, onUnpin,
  sourceIssue, linkQty, lineRefsByField, formulaEntries, initialFocus = null,
  qtyError, rateError, multiplierError, onQtyValidationChange, onRateValidationChange, onMultiplierValidationChange,
}: {
  line: BudgetLine;
  computed?: ComputedBudgetLine;
  model: BudgetModel;
  project: Project;
  editable: boolean;
  onUpdate: (updates: Partial<BudgetLine>) => void;
  qtyState: BudgetQtyState | null;
  currentLinkId: string;
  currentLinkLabel: string;
  onLink: (source: BudgetLineSource) => void;
  onUnlink: () => void;
  onPin: (qty: number) => void;
  onUnpin: () => void;
  sourceIssue?: string | null;
  linkQty: FormulaLinkQtyState;
  lineRefsByField: Record<FormulaFieldKey, FormulaLineRefsContext>;
  formulaEntries: FormulaBookEntry[];
  initialFocus?: 'schedule' | 'formulas' | null;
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
  const [fixedFeeTarget, setFixedFeeTarget] = React.useState<string | null>(null);
  const fixedFeePlan = React.useMemo(
    () => (fixedFeeTarget ? planFixedFeeConversion(project, line.id, fixedFeeTarget) : null),
    [fixedFeeTarget, project, line.id],
  );
  const sourceRef = React.useRef<HTMLDivElement>(null);
  const formulaRowRef = React.useRef<HTMLDivElement>(null);
  const { qtyPreview, ratePreview, xPreview } = useLineFormulaPreviews({
    line, computed, model, project, linkQty, lineRefsByField,
  });

  React.useEffect(() => {
    if (!initialFocus) return;
    const target = initialFocus === 'schedule'
      ? sourceRef.current
      : (formulaRowRef.current?.querySelector('[data-budget-formula-active="true"]') ?? formulaRowRef.current);
    if (!target) return;
    requestAnimationFrame(() => {
      target.scrollIntoView?.({ block: 'nearest' });
    });
  }, [initialFocus]);

  const currentUnit = units.find(u => u.id === line.unit);
  const currentCurrency = line.currency || model.settings.currency;
  const currentCurrencyLabel = (() => {
    const item = currencies.find(c => c.code === currentCurrency);
    return item ? (item.symbol ? `${item.symbol} ${item.code}` : item.code) : 'Currency';
  })();

  const fixedFee = computed?.fixedFee ?? false;
  const effectiveQty = computed?.qty ?? line.qty;
  const effectiveRateCents = computed?.rateCents ?? line.rateCents;
  const effectiveMultiplier = computed?.multiplier ?? line.multiplier;
  const qtyFormulaNote = !fixedFee && !!line.qtyFormula;
  const rateFormulaNote = !!line.rateFormula;
  const multiplierFormulaNote = !fixedFee && !!line.multiplierFormula;
  const sourceUnitId = computed?.sourceUnitId;
  const sourceUnit = findBudgetUnit(units, sourceUnitId);
  const currentUnitName = currentUnit?.name || 'unit';
  const sourceUnitName = sourceUnit?.name || 'Day';
  const scheduleQty = computed?.scheduleQty;
  const scheduleConversion = React.useMemo(() => {
    if (!editable || !line.source || !currentUnit || !computed?.linked) return null;
    if (!sourceUnitId || sourceUnitId === currentUnit.id) return null;
    return planScheduleUnitConversion(project, line.id);
  }, [editable, line.source, line.id, currentUnit, computed?.linked, sourceUnitId, project]);
  const scheduleConversionError = scheduleConversion && 'error' in scheduleConversion ? scheduleConversion.error : null;
  const scheduleConversionPlan = scheduleConversion && !('error' in scheduleConversion) ? scheduleConversion : null;
  const convertedQuantity = !!computed?.conversion;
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
  const qtyHint = fixedFee
    ? 'Fixed fee: Rate is charged once and Qty/Multiplier stay 1.\n• Switch the unit away from Flat/Allow to use a quantity again.'
    : qtyFormulaNote
      ? 'Qty comes from the Qty formula.\n• Clear the formula to edit Qty manually.'
      : qtyState?.mode === 'linked'
        ? `Following the schedule in ${sourceUnitName}${sourceUnit ? ` (${scheduleQty ?? 0} ${sourceUnitName})` : ''}.\n• Editing Qty pins it and stops following ${currentLinkLabel || 'the schedule'}.`
        : undefined;
  const rateHint = rateOverrideActive
    ? [
      `Override effective ${formatMoney(effectiveRateCents, rateMoney)} · stored ${formatMoney(line.rateCents, rateMoney)}`,
      ...(rateFormulaNote ? [`Rate formula wins over the stored override (${formatMoney(line.rateOverride!, rateMoney)})`] : []),
      'Reset returns to the stored rate.',
    ].join('\n• ')
    : rateFormulaNote
      ? 'Rate comes from the Rate formula.\n• Clear the formula to edit Rate manually.'
      : undefined;
  const multHint = fixedFee
    ? 'Fixed fee: Multiplier is inactive and stays 1.'
    : multiplierFormulaNote
      ? 'Multiplier comes from the X formula.\n• Clear the formula to edit Multiplier manually.'
      : undefined;
  const formulaResult = (field: FormulaFieldKey): { text: string; error?: boolean } | null => {
    if (!computed) return null;
    const code = formulaFieldErrorCode(computed.errors, field);
    if (code) return { text: code, error: true };
    if (field === 'qty') return { text: String(computed.qty) };
    if (field === 'rate') return { text: formatMoney(computed.rateCents, { ...lineSettings, decimals: 2 }) };
    return { text: String(computed.multiplier) };
  };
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

      <div ref={formulaRowRef} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className={qtyFormulaNote ? 'min-w-0 sm:col-span-3' : 'min-w-0'}>
          <LineField
            label={qtyHint ? <span className="inline-flex items-center gap-1">Qty <LineInfoHint label="About Qty" content={qtyHint} /></span> : 'Qty'}
          >
            <LineFormulaValueField
              field="qty"
              formulaValue={fixedFee ? '' : line.qtyFormula || ''}
              onCommitFormula={v => onUpdate({ qtyFormula: v || undefined })}
              editable={editable && !fixedFee}
              addLabel="Add Qty formula"
              ariaLabel="Qty formula"
              placeholder="e.g. SHOOT_DAYS * 2"
              entries={formulaEntries}
              lineRefs={lineRefsByField.qty}
              units={model.budget.units}
              preview={qtyPreview}
              result={formulaResult('qty')}
              clearValidation={() => onQtyValidationChange?.(null)}
              numeric={(
                <QtyField
                  value={fixedFee ? 1 : effectiveQty}
                  onCommit={v => {
                    const patch = commitBudgetLineQty(line, v, { readOnly: !editable, locked: !!model.version.locked });
                    if (patch) onUpdate(patch);
                  }}
                  readOnly={!editable || fixedFee}
                  ariaLabel="Quantity"
                  validationError={qtyError}
                  onValidationChange={onQtyValidationChange}
                />
              )}
            />
          </LineField>
        </div>
        <div className={rateFormulaNote ? 'min-w-0 sm:col-span-3' : 'min-w-0'}>
          <LineField
            label={rateHint ? <span className="inline-flex items-center gap-1">Rate <LineInfoHint label="About Rate" content={rateHint} /></span> : 'Rate'}
          >
            <LineFormulaValueField
              field="rate"
              formulaValue={line.rateFormula || ''}
              onCommitFormula={v => onUpdate({ rateFormula: v || undefined })}
              editable={editable}
              addLabel="Add Rate formula"
              ariaLabel="Rate formula"
              placeholder="e.g. PREP_WEEKS * 500"
              entries={formulaEntries}
              lineRefs={lineRefsByField.rate}
              units={model.budget.units}
              preview={ratePreview}
              result={formulaResult('rate')}
              clearValidation={() => onRateValidationChange?.(null)}
              numeric={(
                <div className="flex min-w-0 items-center gap-1">
                  <div className="min-w-0 flex-1">
                    <MoneyField
                      cents={effectiveRateCents}
                      onCommit={v => onUpdate({ rateCents: v })}
                      readOnly={!editable || rateOverrideActive}
                      symbol={computed?.currencySymbol}
                      ariaLabel="Rate"
                      validationError={rateError}
                      onValidationChange={onRateValidationChange}
                    />
                  </div>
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
              )}
            />
          </LineField>
        </div>
        <div className={multiplierFormulaNote ? 'min-w-0 sm:col-span-3' : 'min-w-0'}>
          <LineField
            label={multHint ? <span className="inline-flex items-center gap-1">Multiplier <LineInfoHint label="About Multiplier" content={multHint} /></span> : 'Multiplier'}
          >
            <LineFormulaValueField
              field="x"
              formulaValue={fixedFee ? '' : line.multiplierFormula || ''}
              onCommitFormula={v => onUpdate({ multiplierFormula: v || undefined })}
              editable={editable && !fixedFee}
              addLabel="Add X formula"
              ariaLabel="X formula"
              placeholder="e.g. 1 + 0.1"
              entries={formulaEntries}
              lineRefs={lineRefsByField.x}
              units={model.budget.units}
              preview={xPreview}
              result={formulaResult('x')}
              clearValidation={() => onMultiplierValidationChange?.(null)}
              numeric={(
                <MultiplierField
                  value={fixedFee ? 1 : effectiveMultiplier}
                  onCommit={v => {
                    const patch = commitBudgetLineMultiplier(line, v, { readOnly: !editable, locked: !!model.version.locked });
                    if (patch) onUpdate(patch);
                  }}
                  readOnly={!editable || fixedFee}
                  ariaLabel="Multiplier"
                  validationError={multiplierError}
                  onValidationChange={onMultiplierValidationChange}
                />
              )}
            />
          </LineField>
        </div>
      </div>

      {fixedFee && (
        <p className="text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]" data-budget-fixed-fee>
          Fixed fee — Rate is charged once; Qty and Multiplier stay 1.
        </p>
      )}

      {line.source && !fixedFee && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]" data-budget-schedule-unit>
          <span>
            Schedule source: {scheduleQty ?? 0} {sourceUnitName}
            {convertedQuantity
              ? ` → ${effectiveQty} ${currentUnitName}`
              : ` · charged as ${effectiveQty} ${currentUnitName}`}
          </span>
          {convertedQuantity ? (
            editable && (
              <button
                type="button"
                className="underline decoration-dotted underline-offset-2 hover:text-[color:var(--ui-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-accent-focus)] rounded"
                onClick={() => onUpdate(removeScheduleConversionPatch())}
              >
                Use {sourceUnitName} as charged
              </button>
            )
          ) : scheduleConversionPlan ? (
            <>
              <span className="tabular-nums">
                Convert to {scheduleConversionPlan.after.qty} {currentUnitName} — {formatMoney(scheduleConversionPlan.before.totalCents, { ...lineSettings, decimals: 2, currencySymbol: computed?.currencySymbol })} → {formatMoney(scheduleConversionPlan.after.totalCents, { ...lineSettings, decimals: 2, currencySymbol: computed?.currencySymbol })}
              </span>
              {editable && (
                <Button variant="outline" className="h-6 px-2 text-[11px]" onClick={() => onUpdate(scheduleConversionPlan.patch)}>
                  Convert
                </Button>
              )}
            </>
          ) : scheduleConversionError ? (
            <span className="text-amber-700" data-budget-schedule-conversion-error>Conversion unavailable: {scheduleConversionError}</span>
          ) : !computed?.linked && editable ? (
            <span>Unpin Qty to convert the linked quantity.</span>
          ) : null}
        </div>
      )}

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
                  onClick={() => {
                    setUnitOpen(false);
                    if (!editable) return;
                    const targetsFlat = unit.type === 'flat';
                    if (unit.id === line.unit) {
                      // A legacy Flat/Allow line can be explicitly converted.
                      if (targetsFlat && !fixedFee) setFixedFeeTarget(unit.id);
                      return;
                    }
                    if (targetsFlat && !fixedFee) {
                      // Switching to a fixed deal always previews the effect first.
                      setFixedFeeTarget(unit.id);
                      return;
                    }
                    onUpdate(unitChangePatch(line, unit.id, units));
                  }}
                  icon={unit.id === line.unit ? <span className="text-[10px]">✓</span> : undefined}
                >
                  {label}
                </DropdownItem>
              );
            })}
            {currentUnit && isFixedFeeUnit(currentUnit.id, units) && !fixedFee && editable && (
              <DropdownItem onClick={() => { setUnitOpen(false); setFixedFeeTarget(currentUnit.id); }}>
                Convert to fixed fee…
              </DropdownItem>
            )}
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

      <div ref={sourceRef} data-budget-general-source className="flex items-start gap-2 min-w-0">
        <span className="w-24 shrink-0 pt-1.5 text-xs text-[color:var(--ui-text-muted)]">Source</span>
        <div className="min-w-0 flex-1">
          <LineSchedulePanel
            line={line}
            computed={computed}
            model={model}
            project={project}
            editable={editable}
            qtyState={qtyState}
            currentLinkId={currentLinkId}
            currentLinkLabel={currentLinkLabel}
            sourceIssue={sourceIssue}
            onLink={onLink}
            onUnlink={onUnlink}
            onPin={onPin}
            onUnpin={onUnpin}
          />
        </div>
      </div>

      <LineField label="Notes">
        <BudgetInput value={line.notes || ''} onCommit={v => onUpdate({ notes: v })} readOnly={!editable} placeholder="Notes" />
      </LineField>

      <FixedFeeConversionModal
        open={!!fixedFeeTarget && !!fixedFeePlan}
        plan={fixedFeePlan}
        settings={model.settings}
        onCancel={() => setFixedFeeTarget(null)}
        onConfirm={plan => {
          setFixedFeeTarget(null);
          onUpdate(plan.patch);
        }}
      />
    </div>
  );
}
