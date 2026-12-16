import type { BudgetGroupKind, Project } from '../../types';
import { computeBudget, flatBudgetLines, type BudgetModel } from './calc';
import { activeBudgetVersion, budgetGroupRollup } from './model';

/**
 * Package D (RM-426) scenario read models. One canonical preview route: clone
 * the selected version with one exclusion toggled and re-run `computeBudget`,
 * so fringes ranges, caps, percentage bases and markups all recompute through
 * the same engine. No component re-derives totals.
 */

export interface GroupToggleSnapshot {
  grandTotalCents: number;
  baseCents: number;
  fringeCents: number;
  markupCents: number;
  excludedLineCount: number;
  excludedSpendCents: number;
  excludedSpendLineIds: string[];
}

export interface GroupTogglePreview {
  ok: boolean;
  error?: string;
  locked?: boolean;
  groupId: string;
  groupName: string;
  versionId: string;
  kind: 'section' | 'custom';
  rollupKind?: BudgetGroupKind;
  currentlyExcluded: boolean;
  /** Subtotal (base + fringes, before general markups) gained or removed. */
  subtotalBeforeMarkupsCents: number;
  affectedLineCount: number;
  before: GroupToggleSnapshot;
  after: GroupToggleSnapshot;
  /** after − before (negative = estimate gets cheaper when excluding). */
  deltaGrandTotalCents: number;
}

function snapshot(model: BudgetModel): GroupToggleSnapshot {
  return {
    grandTotalCents: model.totals.grandTotalCents,
    baseCents: model.totals.baseCents,
    fringeCents: model.totals.fringeCents,
    markupCents: model.totals.markupCents,
    excludedLineCount: model.excludedLineCount,
    excludedSpendCents: model.excludedSpendCents,
    excludedSpendLineIds: [...model.excludedSpendLineIds],
  };
}

/** Preview toggling one group in one version (defaults to the active version).
 *  Pure/read-only; never dispatches. `locked` reports that the toggle would be
 *  refused by the reducer. */
export function planBudgetGroupToggle(
  project: Project,
  groupId: string,
  versionId?: string,
): GroupTogglePreview | null {
  const budget = project.budget;
  if (!budget) return null;
  const targetId = versionId ?? activeBudgetVersion(budget)?.id;
  const version = budget.versions.find(v => v.id === targetId);
  if (!version) return null;
  const group = (budget.groups || []).find(g => g.id === groupId);
  if (!group) return null;
  const beforeModel = computeBudget(project, { versionId: version.id });
  if (!beforeModel) return null;
  const summary = beforeModel.groupSummaries.find(item => item.id === group.id);
  if (!summary) return null;
  const rollup = budgetGroupRollup(group.id);
  const excluded = summary.excluded;
  const nextVersion = rollup
    ? {
      ...version,
      excludedSections: excluded
        ? (version.excludedSections || []).filter(kind => kind !== rollup)
        : [...(version.excludedSections || []), rollup],
    }
    : {
      ...version,
      excludedGroups: excluded
        ? (version.excludedGroups || []).filter(id => id !== group.id)
        : [...(version.excludedGroups || []), group.id],
    };
  const nextProject: Project = {
    ...project,
    budget: {
      ...budget,
      versions: budget.versions.map(v => (v.id === version.id ? nextVersion : v)),
    },
  };
  const afterModel = computeBudget(nextProject, { versionId: version.id });
  if (!afterModel) return null;
  const before = snapshot(beforeModel);
  const after = snapshot(afterModel);
  return {
    ok: true,
    locked: !!version.locked,
    groupId: group.id,
    groupName: group.name,
    versionId: version.id,
    kind: summary.kind,
    ...(summary.rollupKind ? { rollupKind: summary.rollupKind } : {}),
    currentlyExcluded: excluded,
    subtotalBeforeMarkupsCents: summary.toggleSubtotalCents,
    affectedLineCount: summary.toggleLineCount,
    before,
    after,
    deltaGrandTotalCents: after.grandTotalCents - before.grandTotalCents,
  };
}

/** Combined subtotal (before general markups) of the included lines that
 *  match ANY selected group. Each line counts once even when it carries
 *  several selected groups; excluded lines never count. */
export function combinedGroupSubtotalCents(
  model: BudgetModel,
  groupIds: readonly string[],
): { lineCount: number; subtotalCents: number; lineIds: string[] } {
  const selected = new Set(groupIds);
  if (selected.size === 0) return { lineCount: 0, subtotalCents: 0, lineIds: [] };
  const rollups = new Set<BudgetGroupKind>();
  const tags = new Set<string>();
  for (const groupId of selected) {
    const rollup = budgetGroupRollup(groupId);
    if (rollup) rollups.add(rollup);
    else tags.add(groupId);
  }
  const lineIds: string[] = [];
  let subtotalCents = 0;
  for (const line of flatBudgetLines(model)) {
    if (!line.included) continue;
    const matches = rollups.has(line.category.group)
      || (line.line.groups || []).some(groupId => tags.has(groupId));
    if (!matches) continue;
    lineIds.push(line.line.id);
    subtotalCents += line.totalCents;
  }
  return { lineCount: lineIds.length, subtotalCents, lineIds };
}

/** Whether a group is excluded in a given version (default active). */
export function isGroupExcludedInVersion(model: BudgetModel, groupId: string): boolean {
  return model.groupSummaries.find(summary => summary.id === groupId)?.excluded ?? false;
}
