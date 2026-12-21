import React from 'react';

export function BudgetGridHint({ children }: { children: React.ReactNode }) {
  return (
    <div role="tooltip" className="max-w-[min(20rem,calc(100vw-16px))] space-y-0.5 break-words rounded-md bg-[var(--ui-tooltip-bg,#18181b)] px-2.5 py-1.5 text-[11px] leading-snug text-[color:var(--ui-tooltip-text,#fff)] shadow-lg">
      {children}
    </div>
  );
}
