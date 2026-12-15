import React from 'react';
import type { BudgetLine, BudgetLineSource, Project } from '../../../types';
import type { BudgetModel, ComputedBudgetLine } from '../../../lib/budget/calc';
import type { BudgetQtyState } from '../../../lib/budget/lineQty';
import type { LineDialogTab, LineFieldError, LineFieldKey, LineTabBadge } from '../../../lib/budget/lineDialog';
import { buildFormulaBook } from '../../../lib/budget/formulaBook';
import { scheduleSourceDescription, scheduleSourceIssue, scheduleSourceKey } from '../../../lib/budget/scheduleSync';
import { ModalTabPanel, ModalTabs, type ModalTabOption } from '../../ModalTabs';
import { LineGeneralPanel } from './LineGeneralPanel';
import { LineSchedulePanel } from './LineSchedulePanel';
import { LineAdjustmentsPanel } from './LineAdjustmentsPanel';
import { LineFormulasPanel } from './LineFormulasPanel';
import { linkOptionsOf } from './lineModalShared';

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
  line, computed, model, project, editable, qtyState, badges, initialTab = 'general', fieldErrors = [], onFieldValidationChange,
  onUpdate, onLink, onUnlink, onPin, onUnpin,
}: {
  line: BudgetLine;
  computed?: ComputedBudgetLine;
  model: BudgetModel;
  project: Project;
  editable: boolean;
  qtyState: BudgetQtyState | null;
  badges: Record<LineDialogTab, LineTabBadge[]>;
  /** Opening section (e.g. the Qty cell glyph opens Schedule directly;
   *  info-lane/details opens default General). */
  initialTab?: LineDialogTab;
  fieldErrors?: LineFieldError[];
  onFieldValidationChange?: (field: LineFieldKey, error: string | null) => void;
} & LineDialogCallbacks) {
  const [tab, setTab] = React.useState<LineDialogTab>(initialTab);
  const idBase = React.useId();
  const linkOptions = React.useMemo(() => linkOptionsOf(project), [project]);
  const currentLinkId = scheduleSourceKey(line.source);
  const currentLinkLabel = line.source
    ? scheduleSourceDescription(project, line.source)
    : '';
  const sourceIssue = scheduleSourceIssue(project, line.source);
  const formulaEntries = React.useMemo(
    () => buildFormulaBook(model.globals, model.budget.globals),
    [model.globals, model.budget.globals],
  );

  /** Commit-on-blur before a tab switch: a still-focused field is blurred
   *  first, so its onBlur commit lands before the panel unmounts. */
  const selectTab = (next: LineDialogTab) => {
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    if (active instanceof HTMLElement && active.matches('input, textarea, [contenteditable="true"]')) {
      active.blur();
    }
    setTab(next);
  };

  const options: ModalTabOption<LineDialogTab>[] = [
    { id: 'general', label: 'General', badges: badges.general, dataProps: { 'data-line-tab': 'general' } },
    { id: 'schedule', label: 'Schedule', badges: badges.schedule, dataProps: { 'data-line-tab': 'schedule' } },
    { id: 'adjustments', label: 'Adjustments', badges: badges.adjustments, dataProps: { 'data-line-tab': 'adjustments' } },
    { id: 'formulas', label: 'Formulas', badges: badges.formulas, dataProps: { 'data-line-tab': 'formulas' } },
  ];

  return (
    <>
      <div className="px-5 pt-3">
        <ModalTabs
          value={tab}
          onChange={selectTab}
          options={options}
          ariaLabel="Line sections"
          idBase={idBase}
          mountedPanels={[tab]}
        />
      </div>
      <ModalTabPanel
        idBase={idBase}
        tab={tab}
        className="max-h-[min(46vh,420px)] overflow-y-auto scrollbar-custom px-5 py-4"
      >
        {tab === 'general' && (
          <LineGeneralPanel
            line={line}
            computed={computed}
            model={model}
            editable={editable}
            onUpdate={onUpdate}
            qtyState={qtyState}
            currentLinkLabel={currentLinkLabel}
            onPin={onPin}
            onUnpin={onUnpin}
            onOpenSchedule={() => selectTab('schedule')}
            sourceIssue={sourceIssue}
            qtyError={fieldErrors.find(error => error.field === 'qty')?.message ?? null}
            rateError={fieldErrors.find(error => error.field === 'rate')?.message ?? null}
            multiplierError={fieldErrors.find(error => error.field === 'multiplier')?.message ?? null}
            onQtyValidationChange={error => onFieldValidationChange?.('qty', error)}
            onRateValidationChange={error => onFieldValidationChange?.('rate', error)}
            onMultiplierValidationChange={error => onFieldValidationChange?.('multiplier', error)}
          />
        )}
        {tab === 'schedule' && (
          <LineSchedulePanel
            line={line}
            computed={computed}
            model={model}
            project={project}
            editable={editable}
            qtyState={qtyState}
            linkOptions={linkOptions}
            currentLinkId={currentLinkId}
            currentLinkLabel={currentLinkLabel}
            sourceIssue={sourceIssue}
            onLink={onLink}
            onUnlink={onUnlink}
            onPin={onPin}
            onUnpin={onUnpin}
          />
        )}
        {tab === 'adjustments' && (
          <LineAdjustmentsPanel
            line={line}
            computed={computed}
            model={model}
            editable={editable}
            onUpdate={onUpdate}
          />
        )}
        {tab === 'formulas' && (
          <LineFormulasPanel
            line={line}
            computed={computed}
            model={model}
            editable={editable}
            onUpdate={onUpdate}
            formulaEntries={formulaEntries}
          />
        )}
      </ModalTabPanel>
    </>
  );
}
