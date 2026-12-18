import React from 'react';
import { Plus } from 'lucide-react';
import { useKitTheme } from '@gabriel/ui-kit';
import type { BudgetGroup, Project } from '../../types';
import { planBudgetGroupToggle } from '../../lib/budget/groups';
import { formatMoney } from '../../lib/budget/format';
import type { BudgetModel } from '../../lib/budget/calc';
import { GroupColorDot } from './GroupColorDot';
import Button from '../Button';
import Checkbox from '../Checkbox';
import { InspectorSection } from '../inspector';
import { InspectorInfoButton } from './InspectorInfoButton';
import { GroupQuickCreateRow } from './BudgetEntityForms';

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
  quickGroupOpen: boolean;
  onQuickGroupOpenChange: (open: boolean) => void;
  onEditGroup: (groupId: string) => void;
}

/**
 * Budget Inspector — Version destination (RM-450 extraction). Scenario
 * controls only: excluded-spend warning, section/group inclusion, fringe
 * totals and adjustments. Creation drafts stay owned by the inspector shell.
 */
export function BudgetInspectorVersion({
  project, model, readOnly, onSetGroupExcluded, onSetLibraryGroups, quickGroupOpen, onQuickGroupOpenChange, onEditGroup,
}: BudgetInspectorVersionProps) {
  const kitTheme = (useKitTheme()?.mode ?? 'light') as 'light' | 'dark';
  const infoDisabled = readOnly || !!model.version.locked;
  const settings = model.settings;
  const groups = model.budget.groups || [];
  const fringes = model.budget.fringes || [];
  const plans = React.useMemo(() => {
    const map = new Map<string, ReturnType<typeof planBudgetGroupToggle>>();
    for (const summary of model.groupSummaries) {
      map.set(summary.id, planBudgetGroupToggle(project, summary.id, model.version.id));
    }
    return map;
  }, [project, model]);
  const versionFringeTotals = React.useMemo(() => {
    const map = new Map<string, { cents: number; lines: number }>();
    for (const cat of model.categories) {
      for (const acc of cat.accounts) {
        for (const line of acc.lines) {
          if (!line.included) continue;
          for (const item of line.fringes) {
            if (item.cents === 0) continue;
            const current = map.get(item.id) || { cents: 0, lines: 0 };
            current.cents += item.cents;
            current.lines += 1;
            map.set(item.id, current);
          }
        }
      }
    }
    return map;
  }, [model]);
  const sectionSummaries = React.useMemo(
    () => model.groupSummaries.filter(summary => summary.kind === 'section'),
    [model.groupSummaries],
  );
  const customSummaries = React.useMemo(
    () => model.groupSummaries.filter(summary => summary.kind === 'custom'),
    [model.groupSummaries],
  );

  return (
    <>
      {(model.excludedSpendCents !== 0 || model.excludedSpendLineIds.length > 0 || model.excludedSpendAccountIds.length > 0) && (
        <div className="rounded border border-[color:var(--ui-warning-border)] bg-[var(--ui-warning-bg)] px-2 py-1.5 text-[10.5px] leading-snug text-[color:var(--ui-warning-text)]" data-budget-inspector-spend-warning>
          Excluded items carry {formatMoney(model.excludedSpendCents, settings)} recorded spend — visible in Cost Report.
        </div>
      )}

      <InspectorSection label={`Included in ${model.version.name}`}>
        {[{ label: 'Sections', list: sectionSummaries }, { label: 'Groups', list: customSummaries }]
          .filter(part => part.list.length > 0)
          .map(part => (
            <div key={part.label} className="space-y-1" role="list" aria-label={`Budget ${part.label.toLowerCase()}`}>
              <div className="text-[9px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">{part.label}</div>
              <div className="divide-y divide-[var(--ui-border)]">
                {part.list.map(summary => {
                  const group = groups.find(item => item.id === summary.id) || { id: summary.id, name: summary.name, color: summary.color };
                  const plan = plans.get(summary.id);
                  const disabled = readOnly || !!plan?.locked;
                  const delta = plan?.deltaGrandTotalCents ?? 0;
                  const amountTitle = summary.excluded
                    ? (summary.toggleLineCount > 0 && plan
                      ? `Excluded from ${model.version.name} · Restoring adds ${signedMoney(delta, settings)}`
                      : `Excluded from ${model.version.name}`)
                    : `Subtotal in ${model.version.name}`;
                  return (
                    <div
                      key={summary.id}
                      role="listitem"
                      className={`group flex items-center gap-1.5 py-1.5 first:pt-0 last:pb-0 ${summary.excluded ? 'opacity-80' : ''}`}
                      data-budget-inspector-group={summary.id}
                      data-excluded={summary.excluded ? '1' : ''}
                    >
                      <Checkbox
                        variant="plain"
                        checked={!summary.excluded}
                        disabled={disabled}
                        onChange={checked => onSetGroupExcluded(summary.id, !checked)}
                        label={<span className="sr-only">Include {summary.name} in {model.version.name}</span>}
                      />
                      <GroupColorDot color={group.color} />
                      <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-[color:var(--ui-text-strong)]" title={summary.name}>
                        {summary.name}
                      </span>
                      <InspectorInfoButton
                        label={`Edit shared group ${summary.name}`}
                        title="Edit shared group (changes affect every version)"
                        disabled={infoDisabled}
                        onClick={() => onEditGroup(summary.id)}
                      />
                      <span className="max-w-[48%] shrink-0 truncate text-[10px] tabular-nums text-[color:var(--ui-text-muted)]" data-budget-inspector-impact title={amountTitle}>
                        {summary.excluded ? (
                          summary.toggleLineCount > 0 && plan
                            ? <>Restore {signedMoney(delta, settings)}</>
                            : <>Excluded</>
                        ) : (
                          formatMoney(summary.subtotalCents, settings)
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        {quickGroupOpen ? (
          <GroupQuickCreateRow
            groups={groups}
            readOnly={readOnly}
            onCreate={group => {
              onSetLibraryGroups([...groups, group]);
              onQuickGroupOpenChange(false);
            }}
            onCancel={() => onQuickGroupOpenChange(false)}
          />
        ) : (
          <div>
            <Button
              variant="outline"
              theme={kitTheme}
              disabled={readOnly}
              onClick={() => onQuickGroupOpenChange(true)}
              data-budget-inspector-new-group
              title="Create a library group (not assigned to a line)"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> New group
            </Button>
          </div>
        )}
      </InspectorSection>

      {fringes.length > 0 && (
        <InspectorSection label={`Fringes in ${model.version.name}`}>
          {versionFringeTotals.size === 0 ? (
            <p className="text-[10.5px] text-[color:var(--ui-text-muted)]" data-budget-inspector-fringes-empty>No fringe costs included.</p>
          ) : (
            <div className="divide-y divide-[var(--ui-border)]">
              {fringes.map(fringe => {
                const total = versionFringeTotals.get(fringe.id);
                if (!total || total.cents === 0) return null;
                return (
                  <div key={fringe.id} className="flex items-baseline justify-between gap-2 py-1 first:pt-0 last:pb-0" data-budget-inspector-fringe-total={fringe.id}>
                    <span className="min-w-0 truncate text-[11px] text-[color:var(--ui-text-strong)]" title={fringe.name}>{fringe.name}</span>
                    <span className="shrink-0 text-[11px] tabular-nums text-[color:var(--ui-text-muted)]">{formatMoney(total.cents, settings)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </InspectorSection>
      )}

      <InspectorSection label="Adjustments">
        {model.markups.length === 0 ? (
          <p className="text-[10.5px] text-[color:var(--ui-text-muted)]">No adjustments or credits.</p>
        ) : (
          <div className="divide-y divide-[var(--ui-border)]">
            {model.markups.map(row => (
              <div key={row.markup.id} className="flex items-baseline justify-between gap-2 py-1 first:pt-0 last:pb-0" data-budget-inspector-markup={row.markup.id}>
                <span className="min-w-0 truncate text-[11px] text-[color:var(--ui-text-strong)]" title={row.markup.name}>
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
