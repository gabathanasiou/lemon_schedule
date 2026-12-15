import React from 'react';
import { CircleHelp } from 'lucide-react';
import type { BudgetLineSource, Project } from '../../../types';
import type { ComputedBudgetLine, BudgetModel } from '../../../lib/budget/calc';
import type { BudgetQtyState } from '../../../lib/budget/lineQty';
import { scheduleSourceDescription } from '../../../lib/budget/scheduleSync';
import { Tooltip } from '../../Tooltip';

/** Compact info icon: secondary explanations live here, never as prose walls.
 *  Uses the shared kit Tooltip (hover + keyboard focus, Escape dismisses). */
export function LineInfoHint({ label, content, className = '' }: {
  label: string;
  content: string;
  className?: string;
}) {
  return (
    <Tooltip content={content}>
      <button
        type="button"
        aria-label={label}
        className={`inline-flex shrink-0 cursor-help items-center justify-center rounded text-[color:var(--ui-text-faint)] transition-colors hover:text-[color:var(--ui-text-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-accent-focus)] ${className}`}
        onClick={e => e.preventDefault()}
      >
        <CircleHelp className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </Tooltip>
  );
}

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
  label: React.ReactNode;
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

export function lineCurrencySettings(model: BudgetModel, computed?: ComputedBudgetLine) {
  return computed
    ? { ...model.settings, currencySymbol: computed.currencySymbol }
    : model.settings;
}
