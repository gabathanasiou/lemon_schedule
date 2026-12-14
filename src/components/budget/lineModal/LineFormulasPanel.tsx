import React from 'react';
import type { BudgetLine } from '../../../types';
import type { BudgetModel, ComputedBudgetLine } from '../../../lib/budget/calc';
import type { FormulaBookEntry } from '../../../lib/budget/formulaBook';
import { classifyLineErrorTab } from '../../../lib/budget/lineDialog';
import { formatMoney } from '../../../lib/budget/format';
import { FormulaField } from '../FormulaField';
import { LineField, lineCurrencySettings } from './lineModalShared';

function ResultMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-[9px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">{label}</span>
      <span className="text-xs font-semibold text-[color:var(--ui-text-strong)] truncate">{value}</span>
    </div>
  );
}

export function LineFormulasPanel({
  line, computed, model, editable, onUpdate, formulaEntries,
}: {
  line: BudgetLine;
  computed?: ComputedBudgetLine;
  model: BudgetModel;
  editable: boolean;
  onUpdate: (updates: Partial<BudgetLine>) => void;
  formulaEntries: FormulaBookEntry[];
}) {
  const lineSettings = lineCurrencySettings(model, computed);
  const formulaErrors = (computed?.errors ?? []).filter(error => classifyLineErrorTab(error) === 'formulas');

  return (
    <div className="space-y-4" data-budget-line-formulas>
      <div className="space-y-2">
        <LineField label="Qty formula">
          <FormulaField
            value={line.qtyFormula || ''}
            onCommit={v => onUpdate({ qtyFormula: v || undefined })}
            entries={formulaEntries}
            readOnly={!editable}
            ariaLabel="Qty formula"
            placeholder="e.g. SHOOT_DAYS * 2"
          />
        </LineField>
        <LineField label="Rate formula">
          <FormulaField
            value={line.rateFormula || ''}
            onCommit={v => onUpdate({ rateFormula: v || undefined })}
            entries={formulaEntries}
            readOnly={!editable}
            ariaLabel="Rate formula"
            placeholder="e.g. PREP_WEEKS * 5000"
          />
        </LineField>
        <LineField label="X formula">
          <FormulaField
            value={line.multiplierFormula || ''}
            onCommit={v => onUpdate({ multiplierFormula: v || undefined })}
            entries={formulaEntries}
            readOnly={!editable}
            ariaLabel="X formula"
            placeholder="e.g. 1 + 0.1"
          />
        </LineField>
        <p className="text-[10px] text-[color:var(--ui-text-faint)]">
          Type to autocomplete, or open the book. Functions: ROUND, MIN, MAX, ABS, CLAMP. Error codes show on the line; unknown names are #REF!.
        </p>
      </div>

      <section className="space-y-2 rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2" data-budget-formula-result>
        <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">Live result</h3>
        {computed ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <ResultMetric label="Qty" value={String(computed.qty)} />
              <ResultMetric
                label="Rate"
                value={formatMoney(computed.rateCents, { ...lineSettings, decimals: 2 })}
              />
              <ResultMetric label="Multiplier" value={String(computed.multiplier)} />
              <ResultMetric
                label="Line base"
                value={formatMoney(computed.localBaseCents, lineSettings)}
              />
            </div>
            {formulaErrors.length > 0 ? (
              <div role="alert" className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1" data-budget-formula-errors>
                {formulaErrors.join(' · ')}
              </div>
            ) : (
              <p className="text-[10px] text-[color:var(--ui-text-faint)]">No formula errors.</p>
            )}
          </>
        ) : (
          <p className="text-[11px] text-[color:var(--ui-text-muted)]">No computed result available.</p>
        )}
      </section>
    </div>
  );
}
