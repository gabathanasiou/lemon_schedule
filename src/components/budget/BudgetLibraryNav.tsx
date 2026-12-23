import React from 'react';
import {
  BUDGET_LIBRARY_SECTIONS,
  budgetLibrarySectionForKey,
  type BudgetLibrarySectionId,
} from '../../lib/budget/librarySections';

const NAV_GROUPS: { label: string; ids: BudgetLibrarySectionId[] }[] = [
  { label: 'Setup', ids: ['general', 'overtime'] },
  { label: 'Definitions', ids: ['fringes', 'groups', 'globals', 'units', 'currencies', 'markups'] },
];

/**
 * Compact Library section navigation (roadmap 410): a grouped vertical rail
 * on desktop (Setup / Definitions) and a contained horizontal strip at
 * narrow widths. Real tablist semantics with roving focus and arrow/Home/End
 * keys.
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
    <aside className="shrink-0 border-b border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] lg:w-[176px] lg:border-b-0 lg:border-r lg:overflow-y-auto">
      <div
        role="tablist"
        aria-label="Budget Settings sections"
        className="flex min-w-0 items-center gap-0.5 overflow-x-auto scrollbar-custom p-2 lg:flex-col lg:items-stretch lg:gap-0.5 lg:overflow-visible"
      >
        {NAV_GROUPS.map((group, groupIndex) => (
          <React.Fragment key={group.label}>
            {groupIndex > 0 && (
              <div
                className="mx-1.5 my-1.5 hidden h-px bg-[color:var(--ui-border)] lg:block"
                aria-hidden="true"
              />
            )}
            <div
              className="hidden px-2.5 pb-1 pt-1.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ui-text-faint)] lg:block"
              aria-hidden="true"
            >
              {group.label}
            </div>
            {group.ids.map(id => {
              const index = BUDGET_LIBRARY_SECTIONS.findIndex(section => section.id === id);
              const section = BUDGET_LIBRARY_SECTIONS[index];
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
                  className={`relative flex shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-md px-2.5 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-accent-focus)] lg:w-full ${
                    selected
                      ? 'bg-[var(--ui-item-hover-bg)] font-semibold text-[color:var(--ui-text-strong)]'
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
          </React.Fragment>
        ))}
      </div>
    </aside>
  );
}
