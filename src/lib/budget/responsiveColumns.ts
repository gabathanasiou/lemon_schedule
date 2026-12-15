/**
 * Budget / Cost Report workspace helpers. Columns always stay visible (the
 * sheet scrolls horizontally when it does not fit), so only the category rail
 * auto-collapse threshold remains here.
 */

export const RAIL_AUTO_COLLAPSE_CUSHION = 8;

/**
 * Adapt the category rail before squeezing the sheet: when the workspace is
 * narrower than the expanded rail plus the designed sheet width (plus a small
 * cushion), the rail auto-collapses to its compact icon strip. Manual
 * collapse/expand always wins over this in the component.
 */
export function shouldAutoCollapseRail(
  workspaceWidth: number,
  expandedRailWidth: number,
  sheetFullWidth: number,
  cushion = RAIL_AUTO_COLLAPSE_CUSHION,
): boolean {
  if (!Number.isFinite(workspaceWidth) || workspaceWidth <= 0) return false;
  const needed = expandedRailWidth + sheetFullWidth + cushion;
  return workspaceWidth < needed;
}
