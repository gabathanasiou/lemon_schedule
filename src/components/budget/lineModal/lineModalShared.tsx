import React from 'react';
import { Link2, Pin } from 'lucide-react';
import type { BudgetLine, BudgetLineSource, Project } from '../../../types';
import type { ComputedBudgetLine, BudgetModel } from '../../../lib/budget/calc';
import type { BudgetQtyState } from '../../../lib/budget/lineQty';
import { scheduleSourceDescription } from '../../../lib/budget/scheduleSync';
import Button from '../../Button';

export interface LineLinkOption {
  id: string;
  label: string;
  group: string;
  source: BudgetLineSource;
}

export function linkOptionsOf(project: Project): LineLinkOption[] {
  const out: LineLinkOption[] = [];
  const add = (id: string, group: string, source: BudgetLineSource) => {
    out.push({ id, label: scheduleSourceDescription(project, source), group, source });
  };
  add('shootDays', 'Schedule', { kind: 'shootDays' });
  for (const role of project.crewRoles || []) {
    const people = project.crew?.[role.key] || [];
    if (people.length === 0) continue;
    add(`role:${role.key}`, 'Crew', { kind: 'crewRole', roleKey: role.key });
    for (const person of people) {
      add(`crew:${role.key}:${person.id}`, 'Crew', { kind: 'crewRole', roleKey: role.key, personId: person.id });
    }
  }
  for (const member of project.castMembers || []) {
    add(`cast:${member.id}`, 'Cast', { kind: 'cast', castId: member.id });
  }
  for (const location of project.locations || []) {
    add(`loc:${location.id}`, 'Locations', { kind: 'location', locationId: location.id });
  }
  return out;
}

/** Shared data hooks for the Qty state row (General + Schedule tabs). */
export function qtyStateDataAttrs(qtyState: BudgetQtyState | null) {
  return {
    'data-budget-qty-state': qtyState?.mode ?? 'unknown',
    'data-budget-effective-qty': qtyState ? String(qtyState.qty) : '',
    'data-budget-schedule-qty': qtyState?.scheduleQty != null ? String(qtyState.scheduleQty) : '',
  };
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
  line, computed, qtyState, currentLinkLabel, editable, onPin, onUnpin, sourceIssue,
}: {
  line: BudgetLine;
  computed?: ComputedBudgetLine;
  qtyState: BudgetQtyState | null;
  currentLinkLabel: string;
  editable: boolean;
  onPin: (qty: number) => void;
  onUnpin: () => void;
  sourceIssue?: string | null;
}) {
  const issue = sourceIssue ? (
    <span data-budget-source-missing className="w-full text-[10px] leading-relaxed text-amber-700">
      Missing schedule target — {sourceIssue}. Relink or unlink on Schedule; the charged Qty stays visible.
    </span>
  ) : null;
  if (!computed || !qtyState) {
    return (
      <div className="space-y-1 text-[11px] text-[color:var(--ui-text-muted)]">
        <p>{line.source ? `Linked to ${currentLinkLabel || 'a missing schedule target'}` : 'Not linked to the schedule — manual quantity'}</p>
        {issue}
      </div>
    );
  }
  const qtyUnitLabel = qtyState.qty === 1 ? 'unit' : 'units';
  return (
    <div
      className="flex flex-wrap items-center gap-2 text-[11px] text-[color:var(--ui-text-muted)]"
      {...qtyStateDataAttrs(qtyState)}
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
            Pinned at <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong>
            {' '}from {currentLinkLabel || 'the schedule'} · schedule now {qtyState.scheduleQty ?? 0}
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
      {issue}
    </div>
  );
}

export function lineCurrencySettings(model: BudgetModel, computed?: ComputedBudgetLine) {
  return computed
    ? { ...model.settings, currencySymbol: computed.currencySymbol }
    : model.settings;
}
