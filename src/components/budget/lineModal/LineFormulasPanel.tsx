import React from 'react';
import type { BudgetLine, Project } from '../../../types';
import type { BudgetModel, ComputedBudgetLine } from '../../../lib/budget/calc';
import type { FormulaBookEntry } from '../../../lib/budget/formulaBook';
import type { FormulaLinkQtyState } from '../../../lib/budget/formula';
import { previewFormulaDraft, type FormulaFieldKey, type FormulaPreview } from '../../../lib/budget/formulaEntry';
import type { FormulaLineRefsContext } from '../../../lib/budget/formulaLinePicker';
import { classifyLineErrorTab } from '../../../lib/budget/lineDialog';
import { formatMoney } from '../../../lib/budget/format';
import { FormulaField } from '../FormulaField';
import { LineField, LineInfoHint, lineCurrencySettings } from './lineModalShared';

function ResultMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-[9px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">{label}</span>
      <span className="text-xs font-semibold text-[color:var(--ui-text-strong)] truncate">{value}</span>
    </div>
  );
}

export function LineFormulasPanel({
  line, computed, model, project, linkQty, lineRefsByField, editable, onUpdate, formulaEntries,
}: {
  line: BudgetLine;
  computed?: ComputedBudgetLine;
  model: BudgetModel;
  project: Project;
  linkQty: FormulaLinkQtyState;
  lineRefsByField: Record<FormulaFieldKey, FormulaLineRefsContext>;
  editable: boolean;
  onUpdate: (updates: Partial<BudgetLine>) => void;
  formulaEntries: FormulaBookEntry[];
}) {
  const lineSettings = lineCurrencySettings(model, computed);
  const formulaErrors = (computed?.errors ?? []).filter(error => classifyLineErrorTab(error) === 'formulas');
  const lineRefLabels = React.useMemo(
    () => lineRefsByField.qty.labels,
    [lineRefsByField],
  );
  /** Same context as the Budget sheet preview: shared evaluator, globals,
   *  version lines, live schedule quantities, units and friendly line-ref labels. */
  const previewContext = React.useMemo(() => ({
    globals: model.globals,
    globalErrors: model.globalErrors,
    lines: model.version.lines,
    quantities: model.quantities,
    units: model.budget.units,
    project,
    line,
    lineId: line.id,
    lineRefLabels: lineRefLabels,
    linkQty,
    settings: model.settings,
    currencySymbol: computed?.currencySymbol,
  }), [
    model.globals, model.globalErrors, model.version.lines, model.quantities,
    model.budget.units, project, line, lineRefLabels, linkQty, model.settings,
    computed?.currencySymbol,
  ]);
  const qtyPreview = React.useCallback(
    (draft: string): FormulaPreview | null => previewFormulaDraft('qty', draft, previewContext),
    [previewContext],
  );
  const ratePreview = React.useCallback(
    (draft: string): FormulaPreview | null => previewFormulaDraft('rate', draft, previewContext),
    [previewContext],
  );
  const xPreview = React.useCallback(
    (draft: string): FormulaPreview | null => previewFormulaDraft('x', draft, previewContext),
    [previewContext],
  );

  return (
    <div className="space-y-4" data-budget-line-formulas>
      <div className="space-y-2">
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">Formula fields</span>
          <LineInfoHint
            label="About formulas"
            content={'Type to autocomplete, or open the book.\n• Functions: ROUND, MIN, MAX, ABS, CLAMP.\n• Errors show on the line; unknown names are #REF!.'}
          />
        </div>
        <LineField label="Qty formula">
          <FormulaField
            value={line.qtyFormula || ''}
            onCommit={v => onUpdate({ qtyFormula: v || undefined })}
            entries={formulaEntries}
            readOnly={!editable}
            ariaLabel="Qty formula"
            placeholder="e.g. SHOOT_DAYS * 2"
            lineRefs={lineRefsByField.qty}
            preview={qtyPreview}
          />
        </LineField>
        <LineField label="Rate formula">
          <FormulaField
            value={line.rateFormula || ''}
            onCommit={v => onUpdate({ rateFormula: v || undefined })}
            entries={formulaEntries}
            readOnly={!editable}
            ariaLabel="Rate formula"
            placeholder="e.g. PREP_WEEKS * 500"
            lineRefs={lineRefsByField.rate}
            preview={ratePreview}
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
            lineRefs={lineRefsByField.x}
            preview={xPreview}
          />
        </LineField>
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
            {formulaErrors.length > 0 && (
              <div role="alert" className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1" data-budget-formula-errors>
                {formulaErrors.join(' · ')}
              </div>
            )}
          </>
        ) : (
          <p className="text-[11px] text-[color:var(--ui-text-muted)]">No computed result available.</p>
        )}
      </section>
    </div>
  );
}
