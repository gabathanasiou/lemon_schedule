import React from 'react';
import type { BudgetLine, BudgetLineSource, Project } from '../../../types';
import { flatBudgetLines, type BudgetModel, type ComputedBudgetLine } from '../../../lib/budget/calc';
import type { BudgetQtyState } from '../../../lib/budget/lineQty';
import type { LineDialogTab, LineFieldError, LineFieldKey, LineTabBadge } from '../../../lib/budget/lineDialog';
import { buildFormulaLineRefLabels } from '../../../lib/budget/formula';
import { buildFormulaBook } from '../../../lib/budget/formulaBook';
import { formulaFieldErrorCode, type FormulaFieldKey } from '../../../lib/budget/formulaEntry';
import {
  buildFormulaLineRefTargets, type FormulaLineRefsContext,
} from '../../../lib/budget/formulaLinePicker';
import {
  computeSystemGlobalsDetailed, lineLinkQtyContext,
  scheduleSourceDescription, scheduleSourceIssue, scheduleSourceKey,
} from '../../../lib/budget/scheduleSync';
import { Seg } from '@gabriel/ui-kit';
import { LineGeneralPanel } from './LineGeneralPanel';

export type LineEditorTab = 'general' | 'adjustments';

export interface LineDialogCallbacks {
  onUpdate: (updates: Partial<BudgetLine>) => void;
  onLink: (source: BudgetLineSource) => void;
  onUnlink: () => void;
  onPin: (qty: number) => void;
  onUnpin: () => void;
}

/** The tabbed editor body. Keyed by line.id from the modal, so switching lines
 *  while the dialog is open remounts local tab/menu/draft state cleanly. */
export function LineEditor({
  adjustments, line, computed, model, project, editable, qtyState, badges, initialTab = 'general', fieldErrors = [], onFieldValidationChange,
  onUpdate, onLink, onUnlink, onPin, onUnpin,
}: {
  adjustments: React.ReactNode;
  line: BudgetLine;
  computed?: ComputedBudgetLine;
  model: BudgetModel;
  project: Project;
  editable: boolean;
  qtyState: BudgetQtyState | null;
  badges: Record<LineDialogTab, LineTabBadge[]>;
  /** Old schedule/formula shortcuts still open General (with their fields in
   *  view); adjustments opens Adjustments; info-lane details defaults General. */
  initialTab?: LineDialogTab;
  fieldErrors?: LineFieldError[];
  onFieldValidationChange?: (field: LineFieldKey, error: string | null) => void;
} & LineDialogCallbacks) {
  const [tab, setTab] = React.useState<LineEditorTab>(initialTab === 'adjustments' ? 'adjustments' : 'general');
  const initialGeneralFocus = initialTab === 'schedule' || initialTab === 'formulas' ? initialTab : null;
  const currentLinkId = scheduleSourceKey(line.source);
  const currentLinkLabel = line.source
    ? scheduleSourceDescription(project, line.source)
    : '';
  const sourceIssue = scheduleSourceIssue(project, line.source);
  const systemGlobals = React.useMemo(
    () => computeSystemGlobalsDetailed(project, model.quantities),
    [project, model.quantities],
  );
  const linkQty = React.useMemo(
    () => lineLinkQtyContext(project, line, model.quantities),
    [project, line, model.quantities],
  );
  const formulaEntries = React.useMemo(
    () => buildFormulaBook({
      system: systemGlobals.values,
      globals: model.budget.globals,
      values: model.globals,
      errors: model.globalErrors,
      linkQty,
      systemMissingDates: systemGlobals.missingDates,
      units: model.budget.units,
    }),
    [
      systemGlobals.values, systemGlobals.missingDates,
      model.budget.globals, model.globals, model.globalErrors, linkQty, model.budget.units,
    ],
  );
  /** `@` line-reference targets shared by Qty, Rate and Mult: every line in
   *  the version (never filtered), with chart account context and the current
   *  effective quantity/error from the one computation graph. */
  const lineRefsByField = React.useMemo<Record<FormulaFieldKey, FormulaLineRefsContext>>(() => {
    const accountFor = new Map((model.budget.accounts || []).map(account => [
      account.id,
      { number: account.number, name: account.name },
    ]));
    const computedByLine = new Map(flatBudgetLines(model).map(item => [item.line.id, item]));
    const targets = buildFormulaLineRefTargets(model.version.lines || [], accountFor, target => {
      const computedLine = computedByLine.get(target.id);
      if (!computedLine) return undefined;
      const qtyError = formulaFieldErrorCode(computedLine.errors, 'qty');
      const rateError = formulaFieldErrorCode(computedLine.errors, 'rate');
      const multError = formulaFieldErrorCode(computedLine.errors, 'x')
        ?? (computedLine.errors.find(error => error.startsWith('X '))?.slice(2).trim() || undefined);
      const totalOverflow = computedLine.errors.some(error => /Line total is too large/i.test(error));
      const totalError = qtyError || rateError || multError || (totalOverflow ? '#VALUE!' : undefined);
      return {
        ...(qtyError ? {} : { qty: computedLine.qty }),
        ...(rateError ? {} : { rate: computedLine.rateCents / 100 }),
        ...(multError ? {} : { mult: computedLine.multiplier }),
        ...(totalError ? {} : { total: computedLine.localBaseCents / 100 }),
        errors: {
          ...(qtyError ? { qty: qtyError } : {}),
          ...(rateError ? { rate: rateError } : {}),
          ...(multError ? { mult: multError } : {}),
          ...(totalError ? { total: totalError } : {}),
        },
      };
    });
    const labels = buildFormulaLineRefLabels(targets);
    return {
      qty: { field: 'qty', targets, labels },
      rate: { field: 'rate', targets, labels },
      x: { field: 'x', targets, labels },
    };
  }, [model]);

  /** Commit-on-blur before a tab switch: a still-focused field is blurred
   *  first, so its onBlur commit lands before the panel unmounts. */
  const selectTab = (next: LineEditorTab) => {
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    if (active instanceof HTMLElement && active.matches('input, textarea, [contenteditable="true"]')) {
      active.blur();
    }
    setTab(next);
  };

  const errors = badges.general.length;
  const count = badges.adjustments.find(badge => badge.count)?.count;
  return (
    <>
      <div className="shrink-0 px-3 pt-3">
        <Seg stretch value={tab} ariaLabel="Line sections" onChange={value => selectTab(value as LineEditorTab)}
          options={[
            { v: 'general', l: errors ? 'General !' : 'General' },
            { v: 'adjustments', l: count ? `Adjustments (${count})` : 'Adjustments' },
          ]} />
      </div>
      <div className="space-y-3 px-3 py-4">
        {tab === 'general' && (
          <LineGeneralPanel
            line={line}
            computed={computed}
            model={model}
            project={project}
            editable={editable}
            onUpdate={onUpdate}
            qtyState={qtyState}
            currentLinkId={currentLinkId}
            currentLinkLabel={currentLinkLabel}
            onLink={onLink}
            onUnlink={onUnlink}
            onPin={onPin}
            onUnpin={onUnpin}
            sourceIssue={sourceIssue}
            linkQty={linkQty}
            lineRefsByField={lineRefsByField}
            formulaEntries={formulaEntries}
            initialFocus={initialGeneralFocus}
            qtyError={fieldErrors.find(error => error.field === 'qty')?.message ?? null}
            rateError={fieldErrors.find(error => error.field === 'rate')?.message ?? null}
            multiplierError={fieldErrors.find(error => error.field === 'multiplier')?.message ?? null}
            onQtyValidationChange={error => onFieldValidationChange?.('qty', error)}
            onRateValidationChange={error => onFieldValidationChange?.('rate', error)}
            onMultiplierValidationChange={error => onFieldValidationChange?.('multiplier', error)}
          />
        )}
        {tab === 'adjustments' && adjustments}
      </div>
    </>
  );
}
