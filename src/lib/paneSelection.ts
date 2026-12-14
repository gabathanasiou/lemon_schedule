/** Remembered selection + scroll place for one keyboard pane (stripboard/calendar vs boneyard). */
export interface PanePlace {
  selectedIds: string[];
  anchorId: string | null;
  scrollTop: number;
}

export interface RestoredPaneSelection {
  selectedIds: string[];
  anchorId: string;
}

/**
 * Restore a pane's remembered selection/anchor. Rows that no longer exist are
 * dropped; if nothing remembered remains (or there was no memory) fall back to
 * the pane's first row. Returns null when the target pane has no rows at all.
 */
export function restorePaneSelection(
  remembered: Pick<PanePlace, 'selectedIds' | 'anchorId'> | null | undefined,
  targetIds: readonly string[],
): RestoredPaneSelection | null {
  if (targetIds.length === 0) return null;
  const targetSet = new Set(targetIds);
  const selected = remembered ? remembered.selectedIds.filter(id => targetSet.has(id)) : [];
  if (selected.length === 0) {
    return { selectedIds: [targetIds[0]], anchorId: targetIds[0] };
  }
  const anchor = remembered?.anchorId && targetSet.has(remembered.anchorId)
    ? remembered.anchorId
    : selected[0];
  return { selectedIds: selected, anchorId: anchor };
}

export interface PanePlaceWithIndex extends PanePlace {
  rowIndex?: number | null;
}

export type SchedulePaneMemory = {
  scheduled: PanePlaceWithIndex | null;
  boneyard: PanePlaceWithIndex | null;
};
