import React from 'react';
import {
  BUDGET_LIBRARY_SECTIONS,
  budgetLibrarySectionForKey,
  type BudgetLibrarySectionId,
} from '../../lib/budget/librarySections';

/**
 * Compact Library section navigation (roadmap 410): a vertical rail on
 * desktop and a contained horizontal strip at 768/1024 widths. Real tablist
 * semantics with roving focus and arrow/Home/End keys.
 */
export function BudgetLibraryNav({
  active, onChange, counts,
}: {
  active: BudgetLibrarySectionId;
  onChange: (id: BudgetLibrarySectionId) => void;
  counts?: Partial<Record<BudgetLibrarySectionId, number>>;
}) {
  const refs = React.useRef<Array<HTMLButtonElement | null>>([]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = budgetLibrarySectionForKey(active, event.key);
    if (!next) return;
    event.preventDefault();
    onChange(next);
    const nextIndex = BUDGET_LIBRARY_SECTIONS.findIndex(section => section.id === next);
    refs.current[nextIndex >= 0 ? nextIndex : index]?.focus();
  };

  return (
    <aside className="shrink-0 border-b border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] lg:w-44 lg:border-b-0 lg:border-r">
      <div
        role="tablist"
        aria-label="Library sections"
        className="flex min-w-0 items-center gap-0.5 overflow-x-auto scrollbar-custom p-1.5 lg:flex-col lg:items-stretch lg:overflow-visible"
      >
        {BUDGET_LIBRARY_SECTIONS.map((section, index) => {
          const selected = section.id === active;
          const count = counts?.[section.id];
          return (
            <button
              key={section.id}
              ref={el => { refs.current[index] = el; }}
              type="button"
              role="tab"
              id={`budget-library-tab-${section.id}`}
              aria-label={section.label}
              aria-selected={selected}
              aria-controls={`budget-library-panel-${section.id}`}
              tabIndex={selected ? 0 : -1}
              data-library-section={section.id}
              title={count != null ? `${section.label} (${count})` : undefined}
              onClick={() => onChange(section.id)}
              onKeyDown={event => onKeyDown(event, index)}
              className={`relative flex shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-[var(--ui-radius-inset)] px-2.5 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-accent-focus)] lg:w-full ${
                selected
                  ? 'bg-[var(--ui-item-hover-bg)] font-semibold text-[color:var(--ui-text-strong)] shadow-[inset_2px_0_0_var(--ui-accent-header-fill)]'
                  : 'font-medium text-[color:var(--ui-text-muted)] hover:bg-[var(--ui-item-hover-bg)] hover:text-[color:var(--ui-text-strong)]'
              }`}
            >
              <span className="truncate">{section.label}</span>
              {count != null && (
                <span
                  aria-hidden="true"
                  className="shrink-0 text-[10px] font-medium tabular-nums text-[color:var(--ui-text-faint)]"
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </aside>
  );
}
