import React from 'react';
import { CircleHelp, Link2, Pin, Sigma } from 'lucide-react';
import type { BudgetLine, BudgetLineSource, Project } from '../../../types';
import type { ComputedBudgetLine, BudgetModel } from '../../../lib/budget/calc';
import type { BudgetQtyState } from '../../../lib/budget/lineQty';
import { scheduleSourceDescription } from '../../../lib/budget/scheduleSync';
import { Tooltip } from '../../Tooltip';
import Button from '../../Button';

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
      Missing schedule target — {sourceIssue}. Relink or unlink on Schedule.
    </span>
  ) : null;
  if (!computed || !qtyState) {
    return (
      <div className="space-y-1 text-[11px] text-[color:var(--ui-text-muted)]">
        <p>{line.source ? `Linked to ${currentLinkLabel || 'a missing schedule target'}` : 'Manual quantity'}</p>
        {issue}
      </div>
    );
  }
  const qtyUnitLabel = qtyState.qty === 1 ? 'unit' : 'units';
  const hint = qtyState.mode === 'formula'
    ? `Qty from the Qty formula${line.source ? ` (schedule now ${qtyState.scheduleQty ?? 0}; formula wins)` : ''}.\n• Clear it on Formulas to edit manually.`
    : qtyState.mode === 'pinned'
      ? 'Schedule changes leave the pinned Qty and total unchanged.\n• Unpin follows live; editing Qty updates the pin.'
      : qtyState.mode === 'linked'
        ? `Schedule changes update Qty and total live.\n• Pin freezes ${qtyUnitLabel}; editing Qty pins a new value.`
        : 'Not linked to the schedule; edit Qty above.';
  return (
    <div className="space-y-1" {...qtyStateDataAttrs(qtyState)}>
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[color:var(--ui-text-muted)]">
        {qtyState.mode === 'formula' ? (
          <>
            <Sigma className="w-3 h-3 shrink-0" />
            <span>Qty <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong> · Formula</span>
          </>
        ) : qtyState.mode === 'pinned' ? (
          <>
            <Pin className="w-3 h-3 shrink-0" />
            <span>
              Pinned at <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong> · schedule now {qtyState.scheduleQty ?? 0}
            </span>
            <Button variant="subtle" onClick={onUnpin} disabled={!editable} title="Follow the schedule again">
              <Pin className="w-3 h-3" /> Unpin
            </Button>
          </>
        ) : qtyState.mode === 'linked' ? (
          <>
            <Link2 className="w-3 h-3 shrink-0" />
            <span>
              Following the schedule live — {currentLinkLabel || 'the schedule'} · Qty <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong>
            </span>
            <Button variant="subtle" onClick={() => onPin(qtyState.scheduleQty ?? qtyState.qty)} disabled={!editable} title="Freeze the current quantity">
              <Pin className="w-3 h-3" /> Pin
            </Button>
          </>
        ) : (
          <span>Manual · Qty <strong className="text-[color:var(--ui-text-strong)]">{qtyState.qty}</strong></span>
        )}
        <LineInfoHint label="About quantity source" content={hint} />
      </div>
      {issue}
    </div>
  );
}

export function lineCurrencySettings(model: BudgetModel, computed?: ComputedBudgetLine) {
  return computed
    ? { ...model.settings, currencySymbol: computed.currencySymbol }
    : model.settings;
}
