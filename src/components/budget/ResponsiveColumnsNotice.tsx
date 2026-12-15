import React from 'react';

/**
 * Roadmap 407 — one quiet, explainable notice above a Budget / Cost Report
 * sheet when the responsive priority layer hides optional columns at the
 * current width, or when the explicit "Show all columns" override is active.
 * The button is the always-available path to either see every column
 * (horizontal scroll allowed) or return to the fit-width view. It never edits
 * the 402 personal layout or saved widths.
 */
export function ResponsiveColumnsNotice({
  hiddenLabels, forced, overflowing = false, onShowAll, onFitToWidth,
}: {
  hiddenLabels: string[];
  forced: boolean;
  overflowing?: boolean;
  onShowAll: () => void;
  onFitToWidth: () => void;
}) {
  if (!forced && hiddenLabels.length === 0 && !overflowing) return null;
  const message = forced
    ? 'Showing all columns — scroll sideways to see the rest'
    : hiddenLabels.length > 0
      ? `Hidden at this width: ${hiddenLabels.join(', ')}${overflowing ? ' · saved widths need sideways scroll' : ''}`
      : 'Saved column widths are wider than this view — scroll sideways';
  const showAction = forced || hiddenLabels.length > 0;
  return (
    <div
      className="flex items-center gap-2 px-2 pt-1 text-[10px] text-[color:var(--ui-text-muted)] shrink-0"
      data-budget-responsive-columns
      data-responsive-forced={forced ? 'true' : 'false'}
      data-responsive-overflowing={overflowing ? 'true' : 'false'}
      data-hidden-columns={hiddenLabels.join(', ')}
    >
      <span className="min-w-0 leading-tight">{message}</span>
      {showAction && (
        <button
          type="button"
          onClick={forced ? onFitToWidth : onShowAll}
          className="ml-auto shrink-0 rounded border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-1.5 py-0.5 font-medium text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-item-hover-bg)]"
          data-budget-responsive-action
        >
          {forced ? 'Fit to width' : 'Show all columns'}
        </button>
      )}
    </div>
  );
}
