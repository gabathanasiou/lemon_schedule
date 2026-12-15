import React from 'react';
import type { BudgetLine, Project } from '../../../types';
import type { BudgetModel, ComputedBudgetLine } from '../../../lib/budget/calc';
import type { FormulaLinkQtyState } from '../../../lib/budget/formula';
import { previewFormulaDraft, type FormulaFieldKey, type FormulaPreview } from '../../../lib/budget/formulaEntry';
import type { FormulaLineRefsContext } from '../../../lib/budget/formulaLinePicker';

/** The shared live-preview context for the three General formula fields: the
 *  same evaluator, globals, version lines, live schedule quantities, units and
 *  friendly line-ref labels as the Budget sheet inline editor. */
export function useLineFormulaPreviews({
  line, computed, model, project, linkQty, lineRefsByField,
}: {
  line: BudgetLine;
  computed?: ComputedBudgetLine;
  model: BudgetModel;
  project: Project;
  linkQty: FormulaLinkQtyState;
  lineRefsByField: Record<FormulaFieldKey, FormulaLineRefsContext>;
}) {
  const lineRefLabels = React.useMemo(
    () => lineRefsByField.qty.labels,
    [lineRefsByField],
  );
  const previewContext = React.useMemo(() => ({
    globals: model.globals,
    globalErrors: model.globalErrors,
    lines: model.version.lines,
    quantities: model.quantities,
    units: model.budget.units,
    project,
    line,
    lineId: line.id,
    lineRefLabels,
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
  return { qtyPreview, ratePreview, xPreview };
}
