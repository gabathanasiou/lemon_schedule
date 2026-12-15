import type { BudgetLine } from '../../types';

/** Sort plan for inserting a new line below an anchor line in one account. */
export interface BudgetLineInsertPlan {
  /** Sort value for the new line. */
  sort: number;
  /** Existing sibling sorts to rewrite first (only when there is no gap). */
  sortUpdates: { id: string; sort: number }[];
}

export interface BudgetLineInsertOptions {
  /** Locked/read-only versions refuse insertion (defense-in-depth). */
  locked?: boolean;
}

/** Sort value that appends after every line currently in the account. */
export function nextBudgetLineSort(lines: readonly BudgetLine[], accountId: string): number {
  let hasSibling = false;
  let max = -Infinity;
  for (const line of lines) {
    if (line.accountId !== accountId) continue;
    hasSibling = true;
    const sort = Number.isFinite(line.sort) ? line.sort : 0;
    if (sort > max) max = sort;
  }
  return hasSibling ? max + 1 : 0;
}

/**
 * Plan a line inserted immediately below `anchorLineId` within `accountId`.
 * Uses the midpoint between the anchor and its next sibling when representable;
 * otherwise renumbers that account's siblings to leave an exact slot. Returns
 * null when locked or when the anchor is not in the account.
 */
export function planBudgetLineInsertBelow(
  lines: readonly BudgetLine[],
  accountId: string,
  anchorLineId: string,
  options: BudgetLineInsertOptions = {},
): BudgetLineInsertPlan | null {
  if (options.locked) return null;
  const siblings = lines
    .map((line, index) => ({
      line,
      index,
      sort: Number.isFinite(line.sort) ? line.sort : 0,
    }))
    .filter(item => item.line.accountId === accountId)
    .sort((a, b) => a.sort - b.sort || a.index - b.index);
  const pos = siblings.findIndex(item => item.line.id === anchorLineId);
  if (pos < 0) return null;
  const anchorSort = siblings[pos].sort;
  const next = siblings[pos + 1];
  if (!next) return { sort: anchorSort + 1, sortUpdates: [] };
  const nextSort = next.sort;
  const mid = anchorSort + (nextSort - anchorSort) / 2;
  if (Number.isFinite(mid) && mid > anchorSort && mid < nextSort) {
    return { sort: mid, sortUpdates: [] };
  }
  // Equal or unrepresentable neighbours: renumber in display order, leaving
  // a slot at pos + 1 for the new line.
  const sortUpdates: { id: string; sort: number }[] = [];
  siblings.forEach((item, index) => {
    const nextIndex = index <= pos ? index : index + 1;
    if (item.sort !== nextIndex) sortUpdates.push({ id: item.line.id, sort: nextIndex });
  });
  return { sort: pos + 1, sortUpdates };
}
