import React from 'react';
import type { BudgetAccount, BudgetCategory } from '../../../types';

/** Persistent line context: account path and every canonical computed error,
 *  pinned above the tabs so nothing hides on an inactive tab. Status lives
 *  compactly in the fields/tabs themselves — no duplicate pills here. */
export function LineContextHeader({
  category, account, errors,
}: {
  category?: BudgetCategory;
  account?: BudgetAccount;
  errors: string[];
}) {
  return (
    <div className="border-b border-[color:var(--ui-border)] px-5 pt-4 pb-3 space-y-2" data-budget-line-context>
      <div className="min-w-0">
        <div className="text-[10px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">Account</div>
        <div className="text-xs font-semibold text-[color:var(--ui-text-strong)] truncate">
          {category ? `${category.number} ${category.name}` : 'No category'}
          <span className="mx-1.5 text-[color:var(--ui-text-faint)]">›</span>
          {account ? `${account.number} ${account.name}` : 'No account'}
        </div>
      </div>
      {errors.length > 0 && (
        <div
          role="alert"
          data-budget-line-errors
          className="text-[11px] text-[color:var(--ui-danger-text)] bg-[var(--ui-danger-bg)] border border-[color:var(--ui-danger-border)] rounded px-2 py-1"
        >
          {errors.join(' · ')}
        </div>
      )}
    </div>
  );
}
