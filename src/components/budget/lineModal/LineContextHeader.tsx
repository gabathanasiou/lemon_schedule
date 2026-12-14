import React from 'react';
import type { BudgetAccount, BudgetCategory } from '../../../types';
import type { LineBadgeTone, LineSummaryChip } from '../../../lib/budget/lineDialog';

const CHIP_TONE: Record<LineBadgeTone, string> = {
  error: 'border-rose-300 bg-rose-50 text-rose-700',
  warn: 'border-amber-300 bg-amber-50 text-amber-800',
  info: 'border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] text-[color:var(--ui-text-muted)]',
};

/** Persistent line context: account path, active-override chips and every
 *  canonical computed error, pinned above the tabs so nothing hides on an
 *  inactive tab. */
export function LineContextHeader({
  category, account, chips, errors,
}: {
  category?: BudgetCategory;
  account?: BudgetAccount;
  chips: LineSummaryChip[];
  errors: string[];
}) {
  return (
    <div className="border-b border-[color:var(--ui-border)] px-5 pt-4 pb-3 space-y-2" data-budget-line-context>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Account</div>
          <div className="text-xs font-semibold text-[color:var(--ui-text-strong)] truncate">
            {category ? `${category.number} ${category.name}` : 'No category'}
            <span className="mx-1.5 text-[color:var(--ui-text-faint)]">›</span>
            {account ? `${account.number} ${account.name}` : 'No account'}
          </div>
        </div>
        {chips.length > 0 && (
          <div className="flex flex-wrap items-center justify-end gap-1.5 max-w-full" data-budget-line-summary>
            {chips.map(chip => (
              <span
                key={chip.id}
                data-budget-summary-chip={chip.id}
                className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium ${CHIP_TONE[chip.tone]}`}
              >
                {chip.label}
              </span>
            ))}
          </div>
        )}
      </div>
      {errors.length > 0 && (
        <div
          role="alert"
          data-budget-line-errors
          className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1"
        >
          {errors.join(' · ')}
        </div>
      )}
    </div>
  );
}
