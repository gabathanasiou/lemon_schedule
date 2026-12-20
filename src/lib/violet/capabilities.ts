/** Violet capability registry and action levels (RM-503). Pure metadata:
 * suggestions and visibility derive from one registry; activation is still
 * re-checked by the session and host guards. */
import type { VioletScope } from './types';

export type VioletActionLevel = 0 | 1 | 2 | 3 | 4;

export const VIOLET_LEVEL_LABELS: Record<VioletActionLevel, string> = {
  0: '0 · Read',
  1: '1 · View',
  2: '2 · Prepare',
  3: '3 · Change',
  4: '4 · Sensitive',
};

export interface VioletCapabilityDef {
  id: string;
  label: string;
  level: VioletActionLevel;
  description: string;
  examples: string[];
  /** Direct writes are unavailable on shared/read-only/viewer scopes. */
  requiresEdit?: boolean;
  /** Level 4 stays with its dedicated editor workflow; Violet only hands off. */
  handoffOnly?: boolean;
}

export const VIOLET_CAPABILITIES: VioletCapabilityDef[] = [
  {
    id: 'read.explain', label: 'Explain and compare', level: 0,
    description: 'Answer project questions, calculations, explanations, comparisons and health checks without writes.',
    examples: ['What’s tomorrow’s call?', 'Compare Day 1 and Day 2', 'Are we ready?'],
  },
  {
    id: 'read.rates', label: 'Rates and budgets', level: 0,
    description: 'Compare known booking rates, explain budget formulas and review quantities read-only.',
    examples: ['Rank cast rates per day', 'Show budget formula errors'],
  },
  {
    id: 'view.open', label: 'Open allowed destinations', level: 1,
    description: 'Open a known Lemon place or day through the allow-listed navigation.',
    examples: ['Open Day Manager', 'Open Day 2', 'Open that day'],
  },
  {
    id: 'view.select', label: 'Select scene results', level: 1,
    description: 'Select matching stripboard scenes in the open Schedule view; temporary and reversible.',
    examples: ['Select those scenes', 'Show their scenes', 'Clear selection'],
  },
  {
    id: 'view.filter', label: 'Temporary schedule filter', level: 1,
    description: 'Filter the Schedule view to matching scenes with an explicit Clear; project data is unchanged.',
    examples: ['Filter schedule to those scenes', 'Clear filter'],
  },
  {
    id: 'prepare.crewRole', label: 'Crew role draft', level: 2,
    description: 'Prepare a new crew role with duplicate checks; nothing is created until a guarded review is applied.',
    examples: ['Create crew role Night Gaffer in Grip & Electric'],
  },
  {
    id: 'prepare.booking', label: 'Booking terms draft', level: 2,
    description: 'Prepare booking-term handoff fields for a cast member; the owning editor saves.',
    examples: ['Prepare booking terms for cast 1'],
  },
  {
    id: 'prepare.links', label: 'Linked-element review', level: 2,
    description: 'Review links or prepare a link draft with propagation and duplicate warnings; the owning editor saves.',
    examples: ['Review links for cast 1', 'Prepare a link from cast 1 to prop 1'],
  },
  {
    id: 'prepare.rule', label: 'Availability rule draft', level: 2,
    description: 'Prepare an availability rule handoff for the Rules editor; no rule is created.',
    examples: ['Prepare an availability rule for cast 1 on Day 1'],
  },
  {
    id: 'prepare.cleanup', label: 'Duplicate and unused checks', level: 0,
    description: 'Report duplicate identities and unused elements read-only; merges and removals stay in the element editor.',
    examples: ['Find duplicate elements', 'Find unused elements'],
  },
  {
    id: 'change.dayCall', label: 'Change a day call', level: 3, requiresEdit: true,
    description: 'Preview, recheck and apply a day-call change on local projects.',
    examples: ['Set Day 2’s day call to 07:30'],
  },
  {
    id: 'change.sceneMove', label: 'Move scenes', level: 3, requiresEdit: true,
    description: 'Preview, recheck and apply a scene move or a selected-scene move on local projects.',
    examples: ['Move scene 12 to Monday', 'Move selected scenes to Day 2'],
  },
  {
    id: 'change.dayRows', label: 'Day rows and durations', level: 3, requiresEdit: true,
    description: 'Add a day note or break or change a scene duration after a guarded preview.',
    examples: ['Add a note to Day 2: Check permits', 'Add a 30 minute break to Day 2', 'Set scene 12 duration to 45 minutes'],
  },
  {
    id: 'change.crewRole', label: 'Create a crew role', level: 3, requiresEdit: true,
    description: 'Apply a reviewed crew role draft once with read-back verification on local projects.',
    examples: ['Create crew role Night Gaffer in Grip & Electric'],
  },
  {
    id: 'prepare.budgetDraft', label: 'Budget formula draft', level: 2,
    description: 'Evaluate a schedule-linked quantity formula and unit-aware rate with canonical working; nothing is written to the budget.',
    examples: ['Prepare a budget draft for SHOOT_DAYS + 2 at £500/day'],
  },
  {
    id: 'prepare.reports', label: 'Call sheet checklist and report drafts', level: 2,
    description: 'Check a day call sheet against the report registry or prepare a department report draft; the owning editor saves or exports.',
    examples: ['Prepare a call sheet checklist for Day 2', 'Prepare a department report draft for Camera'],
  },
  {
    id: 'read.scenarios', label: 'What-if simulations', level: 0,
    description: 'Read-only scenarios over a frozen snapshot comparing days, calls, casts, wraps and warnings; Review requests a fresh live proposal.',
    examples: ['What if we move scene 12 to Day 2?', 'What if Day 2 call is 07:30?'],
  },
  {
    id: 'change.duplicateSchedule', label: 'Duplicate schedule with resolved moves', level: 3, requiresEdit: true,
    description: 'Duplicate a schedule, move resolved scenes on the copy, check conflicts and publish atomically with one undo.',
    examples: ['Duplicate the schedule and move scenes 2 and 3 to Day 2'],
  },
  {
    id: 'sensitive.workflow', label: 'Dedicated workflow operations', level: 4, handoffOnly: true,
    description: 'Deletion, merging, day swaps, day types, crew copying, publishing, sharing, approvals and payments stay in their owning editors.',
    examples: ['Swap Day 1 and Day 2', 'Copy crew from Day 1 to Day 2'],
  },
];

export interface ScopedCapability {
  capability: VioletCapabilityDef;
  enabled: boolean;
  reason?: string;
}

/** Visibility derived from scope; never used as the only gate on activation. */
export function capabilityAvailability(capability: VioletCapabilityDef, scope: VioletScope): { enabled: boolean; reason?: string } {
  if (capability.handoffOnly) {
    return { enabled: false, reason: 'Handled in the owning editor workflow.' };
  }
  if (capability.requiresEdit) {
    if (scope.shared) return { enabled: false, reason: 'Shared-project edits stay disabled (RM-490).' };
    if (scope.readOnly || !scope.canEdit) return { enabled: false, reason: 'The project is read-only.' };
  }
  return { enabled: true };
}

export function capabilitiesForScope(scope: VioletScope): ScopedCapability[] {
  return VIOLET_CAPABILITIES.map(capability => ({
    capability,
    ...capabilityAvailability(capability, scope),
  }));
}

/** Enabled suggestions derived from the registry (no hidden edit examples). */
export function enabledCapabilityExamples(scope: VioletScope, limit = 8): string[] {
  const groups = capabilitiesForScope(scope)
    .filter(entry => entry.enabled)
    .map(entry => entry.capability.examples);
  const examples: string[] = [];
  let round = 0;
  while (examples.length < limit) {
    let added = false;
    for (const group of groups) {
      const example = group[round];
      if (!example) continue;
      added = true;
      if (!examples.includes(example)) examples.push(example);
      if (examples.length >= limit) break;
    }
    if (!added) break;
    round += 1;
  }
  return examples;
}
