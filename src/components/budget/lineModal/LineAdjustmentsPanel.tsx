import React from 'react';
import { ChevronDown } from 'lucide-react';
import { Checklist, type ChecklistItem } from '@gabriel/ui-kit';
import type { BudgetLine } from '../../../types';
import type { BudgetModel, ComputedBudgetLine } from '../../../lib/budget/calc';
import { formatMoney } from '../../../lib/budget/format';
import { fringeAssignment, fringesForLine } from '../../../lib/budget/fringes';
import Button from '../../Button';
import DropdownMenu from '../../DropdownMenu';
import DropdownItem from '../../DropdownItem';
import { LineInfoHint, lineCurrencySettings } from './lineModalShared';
import { GroupColorDot } from '../GroupColorDot';

export function LineAdjustmentsPanel({
  line, computed, model, editable, onUpdate,
}: {
  line: BudgetLine;
  computed?: ComputedBudgetLine;
  model: BudgetModel;
  editable: boolean;
  onUpdate: (updates: Partial<BudgetLine>) => void;
}) {
  const [groupsOpen, setGroupsOpen] = React.useState(false);
  const fringes = model.budget.fringes || [];
  const groups = model.budget.groups || [];
  const selectedFringes = line.fringes || [];
  const selectedGroups = line.groups || [];
  const lineSettings = lineCurrencySettings(model, computed);
  const groupNameById = new Map(groups.map(group => [group.id, group.name]));

  const fringeItems: ChecklistItem[] = fringes.map(fringe => {
    const contribution = computed?.fringes.find(item => item.id === fringe.id)?.cents;
    const definition = fringe.calc === 'percent'
      ? `${fringe.percent || 0}%`
      : formatMoney(fringe.amountCents || 0, model.settings);
    const assignment = fringeAssignment(fringe, line);
    const viaGroups = assignment.groupIds
      .map(id => groupNameById.get(id))
      .filter((name): name is string => !!name)
      .join(', ');
    const viaNote = assignment.groupIds.length > 0 ? ` · via ${viaGroups || 'group'}` : '';
    return {
      id: fringe.id,
      label: assignment.groupIds.length > 0
        ? <span title={`Applied automatically through group ${viaGroups || 'group'} — edit this line’s Groups to change it.`}>{fringe.name}</span>
        : fringe.name,
      // Canonical computeBudget contribution for THIS line (roadmap 338).
      secondary: contribution != null
        ? `+ ${formatMoney(contribution, model.settings)} · ${definition}${viaNote}`
        : `${definition} · —${viaNote}`,
      dataProps: {
        'data-budget-fringe-id': fringe.id,
        ...(assignment.groupIds.length > 0 ? { 'data-budget-fringe-auto': viaGroups || 'group' } : {}),
      },
    };
  });
  const groupItems = groups.map(group => ({ id: group.id, label: group.name, color: group.color }));
  const selectedGroupItems = groupItems.filter(group => selectedGroups.includes(group.id));
  const appliedFringes = fringesForLine(line, fringes);
  const appliedFringeIds = appliedFringes.map(fringe => fringe.id);
  const hasGroupDerivedFringe = appliedFringes.some(fringe => !selectedFringes.includes(fringe.id));

  if (fringes.length === 0 && groups.length === 0) {
    return (
      <p className="text-xs text-[color:var(--ui-text-muted)]">
        No fringes or groups in the library yet. Add them in Library → Fringes / Groups.
      </p>
    );
  }

  return (
    <div className="space-y-4" data-budget-line-adjustments>
      {computed && (
        <section className="space-y-1.5 rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2" data-budget-fringe-effect>
          <div className="flex items-center justify-between gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1 text-[color:var(--ui-text-muted)]">
              Fringes on this line ({appliedFringes.length} applied)
              {hasGroupDerivedFringe && (
                <LineInfoHint
                  label="About group fringes"
                  content="Includes fringes applied through this line’s groups."
                />
              )}
            </span>
            <strong className="text-[color:var(--ui-text-strong)]" data-budget-fringe-total>
              + {formatMoney(computed.localFringeCents, lineSettings)}
            </strong>
          </div>
        </section>
      )}

      {fringes.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">Fringes</h3>
          <Checklist
            items={fringeItems}
            selected={appliedFringeIds}
            disabled={!editable}
            onToggle={(id) => {
              const fringeId = String(id);
              const fringe = fringes.find(item => item.id === fringeId);
              // Group-derived fringes stay checked; their group owns them.
              if (!fringe || fringeAssignment(fringe, line).groupIds.length > 0) return;
              const set = new Set(selectedFringes);
              if (set.has(fringeId)) set.delete(fringeId); else set.add(fringeId);
              onUpdate({ fringes: [...set] });
            }}
            maxHeight={160}
            emptyHint="No fringes in the library yet"
          />
        </section>
      )}

      {groups.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">Groups</h3>
          <DropdownMenu
            open={groupsOpen}
            onOpenChange={setGroupsOpen}
            theme="light"
            multiple={{
              selectedIds: selectedGroups,
              commitLabel: count => `Apply groups (${count})`,
              onCommit: ids => onUpdate({ groups: ids }),
            }}
            trigger={
              <Button variant="outline" disabled={!editable} className="w-full justify-between">
                <span className="truncate">{selectedGroups.length ? `${selectedGroups.length} selected` : 'No groups'}</span>
                <ChevronDown className="w-3 h-3 shrink-0" />
              </Button>
            }
          >
            {groupItems.map(group => (
              <DropdownItem
                key={group.id}
                itemId={group.id}
                icon={<GroupColorDot color={group.color} reserveSpace />}
                onClick={() => {}}
              >
                {group.label}
              </DropdownItem>
            ))}
          </DropdownMenu>
          {selectedGroupItems.length > 0 && (
            <p className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[10px] leading-relaxed text-[color:var(--ui-text-faint)]">
              <span className="shrink-0">Selected:</span>
              {selectedGroupItems.map((group, index) => (
                <span key={group.id} className="inline-flex min-w-0 max-w-full items-center gap-1">
                  <GroupColorDot color={group.color} />
                  <span className="break-words">{group.label}{index < selectedGroupItems.length - 1 ? ',' : ''}</span>
                </span>
              ))}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
