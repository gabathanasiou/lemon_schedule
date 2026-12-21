import { InspectorAssignments } from './InspectorAssignments';
import type { BudgetGroup, Project } from '../../types';
import { formatMoney } from '../../lib/budget/format';
import type { BudgetModel } from '../../lib/budget/calc';
import { InspectorSection } from '../inspector';

function signedMoney(cents: number, settings: Parameters<typeof formatMoney>[1]): string {
  const abs = formatMoney(Math.abs(cents), settings);
  return cents > 0 ? `+${abs}` : cents < 0 ? `−${abs}` : formatMoney(0, settings);
}

export interface BudgetInspectorVersionProps {
  project: Project;
  model: BudgetModel;
  readOnly: boolean;
  onSetGroupExcluded: (groupId: string, excluded: boolean) => void;
  onSetLibraryGroups: (groups: BudgetGroup[]) => void;
  onSetLibraryFringes: (fringes: BudgetModel['budget']['fringes']) => void;
  onEditFringe: (id: string) => void;
  onEditGroup: (groupId: string) => void;
}

/**
 * Budget Inspector — Version destination (RM-450 extraction). Scenario
 * controls only: excluded-spend warning, section/group inclusion, fringe
 * totals and adjustments. Creation drafts stay owned by the inspector shell.
 */
export function BudgetInspectorVersion({
  project, model, readOnly, onSetGroupExcluded, onSetLibraryGroups, onEditGroup, onSetLibraryFringes, onEditFringe,
}: BudgetInspectorVersionProps) {
  const settings = model.settings;
  return (
    <>
      <div className="flex items-baseline justify-between gap-3 text-sm font-semibold text-[color:var(--ui-text-strong)]">
        <span className="truncate">{model.version.name}</span>
        <span className="shrink-0 tabular-nums">{formatMoney(model.totals.netTotalCents, settings)}</span>
      </div>
      {(model.excludedSpendCents !== 0 || model.excludedSpendLineIds.length > 0 || model.excludedSpendAccountIds.length > 0) && (
        <div className="rounded border border-[color:var(--ui-warning-border)] bg-[var(--ui-warning-bg)] px-2 py-1.5 text-[10.5px] leading-snug text-[color:var(--ui-warning-text)]" data-budget-inspector-spend-warning>
          Excluded items carry {formatMoney(model.excludedSpendCents, settings)} recorded spend — visible in Cost Report.
        </div>
      )}

      <InspectorAssignments model={model} project={project} readOnly={readOnly} kind="groups"
          onSet={onSetLibraryGroups} onToggle={(id, checked) => onSetGroupExcluded(id, !checked)} onEdit={onEditGroup} />
      <InspectorAssignments model={model} readOnly={readOnly} kind="fringes"
            onSet={onSetLibraryFringes} onEdit={onEditFringe} />
      <InspectorSection flat label="Adjustments">
        {model.markups.length === 0 ? (
          <p className="text-[10.5px] text-[color:var(--ui-text-muted)]">No adjustments or credits.</p>
        ) : (
          <div className="divide-y divide-[var(--ui-border)]">
            {model.markups.map(row => (
              <div key={row.markup.id} className="flex items-baseline justify-between gap-2 py-1 first:pt-0 last:pb-0" data-budget-inspector-markup={row.markup.id}>
                <span className="min-w-0 truncate text-[11px] text-[color:var(--ui-text-strong)]">
                  {row.markup.name}
                  {row.incentive && <span className="ml-1 text-[9px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">est.</span>}
                </span>
                <span className="shrink-0 text-[11px] tabular-nums text-[color:var(--ui-text-muted)]">{signedMoney(row.sign * row.cents, settings)}</span>
              </div>
            ))}
          </div>
        )}
      </InspectorSection>
    </>
  );
}
