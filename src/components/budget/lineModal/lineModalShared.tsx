import React from 'react';
import { Link2, Pin } from 'lucide-react';
import type { BudgetLine, BudgetLineSource, Project } from '../../../types';
import type { ComputedBudgetLine, BudgetModel } from '../../../lib/budget/calc';
import type { BudgetQtyState } from '../../../lib/budget/lineQty';
import Button from '../../Button';

export interface LineLinkOption {
  id: string;
  label: string;
  group: string;
  source: BudgetLineSource;
}

export function linkOptionsOf(project: Project): LineLinkOption[] {
  const out: LineLinkOption[] = [
    { id: 'shootDays', label: 'Shoot days', group: 'Schedule', source: { kind: 'shootDays' } },
  ];
  for (const role of project.crewRoles || []) {
    const people = project.crew?.[role.key] || [];
    if (people.length === 0) continue;
    out.push({ id: `role:${role.key}`, label: `${role.label} — any person`, group: 'Crew', source: { kind: 'crewRole', roleKey: role.key } });
    for (const person of people) {
      out.push({
        id: `crew:${role.key}:${person.id}`,
        label: `${person.name} — ${role.label}`,
        group: 'Crew',
        source: { kind: 'crewRole', roleKey: role.key, personId: person.id },
      });
    }
  }
  for (const member of project.castMembers || []) {
    out.push({ id: `cast:${member.id}`, label: `${member.id}. ${member.name}`, group: 'Cast', source: { kind: 'cast', castId: member.id } });
  }
  for (const location of project.locations || []) {
    out.push({ id: `loc:${location.id}`, label: location.name, group: 'Locations', source: { kind: 'location', locationId: location.id } });
  }
  return out;
}

export function LineField({
  label, children, labelWidthClass = 'w-24',
}: {
  label: string;
  children: React.ReactNode;
  labelWidthClass?: string;
}) {
  return (
    <label className="flex items-center gap-2 min-w-0">
      <span className={`${labelWidthClass} shrink-0 text-xs text-[color:var(--ui-text-muted)]`}>{label}</span>
      <div className="flex-1 min-w-0">{children}</div>
    </label>
  );
}

/** The shared 397 quantity state row: effective Qty, mode, live schedule
 *  count, and the Pin/Unpin control. Rendered in General (source summary) and
 *  Schedule (live quantity), never showing an inert editable snapshot. */
export function QtyStateSummary({
  line, computed, qtyState, currentLinkLabel, editable, onPin, onUnpin,
}: {
  line: BudgetLine;
  computed?: ComputedBudgetLine;
  qtyState: BudgetQtyState | null;
  currentLinkLabel: string;
  editable: boolean;
  onPin: (qty: number) => void;
  onUnpin: () => void;
}) {
  if (!computed || !qtyState) {
    return (
      <p className="text-[11px] text-[color:var(--ui-text-muted)]">
        {line.source ? `Linked to ${currentLinkLabel || 'the schedule'}` : 'Not linked to the schedule — manual quantity'}
      </p>
    );
  }
  const qtyUnitLabel = qtyState.qty === 1 ? 'unit' : 'units';
  return (
    <div
      className="flex flex-wrap items-center gap-2 text-[11px] text-[color:var(--ui-text-muted)]"
      data-budget-qty-state={qtyState.mode}
      data-budget-effective-qty={qtyState.qty}
      data-budget-schedule-qty={qtyState.scheduleQty ?? ''}
    >
      {qtyState.mode === 'formula' ? (
        <>
          <Link2 className="w-3 h-3 shrink-0" />
          <span>
            Formula — Qty <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong> from the Qty formula
            {line.source ? ` (schedule now ${qtyState.scheduleQty ?? 0}; the formula wins)` : ''}
          </span>
        </>
      ) : qtyState.mode === 'pinned' ? (
        <>
          <Pin className="w-3 h-3 shrink-0" />
          <span>
            Pinned manual override — Qty <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong>
            {' '}from {currentLinkLabel || 'the schedule'} (schedule now {qtyState.scheduleQty ?? 0})
          </span>
          <Button variant="subtle" onClick={onUnpin} disabled={!editable} title="Follow the schedule again">
            <Pin className="w-3 h-3" /> Unpin
          </Button>
        </>
      ) : qtyState.mode === 'linked' ? (
        <>
          <Link2 className="w-3 h-3 shrink-0" />
          <span>
            Following the schedule — Qty <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong>
            {' '}{qtyUnitLabel} from {currentLinkLabel || 'the schedule'} (schedule now {qtyState.scheduleQty ?? 0})
          </span>
          <Button variant="subtle" onClick={() => onPin(qtyState.scheduleQty ?? qtyState.qty)} disabled={!editable} title="Freeze the current quantity">
            <Pin className="w-3 h-3" /> Pin
          </Button>
        </>
      ) : (
        <span>
          Manual — Qty <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong> {qtyUnitLabel} (not linked to the schedule)
        </span>
      )}
    </div>
  );
}

export function lineCurrencySettings(model: BudgetModel, computed?: ComputedBudgetLine) {
  return computed
    ? { ...model.settings, currencySymbol: computed.currencySymbol }
    : model.settings;
}
