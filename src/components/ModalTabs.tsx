import React from 'react';

/**
 * Shared modal tabs primitive (roadmap 408). A small focused tablist with
 * roving keyboard focus, tab/tabpanel ARIA wiring and compact badge chips so
 * errors and active overrides stay visible on inactive tabs. Used by the
 * budget line dialog; reusable by later multi-section modals without touching
 * ui-kit (roadmap 400 owns the kit).
 */

export type ModalTabTone = 'error' | 'warn' | 'info';

export interface ModalTabBadge {
  tone: ModalTabTone;
  /** Visible label when no count; the accessible noun phrase when `count` is set. */
  label: string;
  count?: number;
}

export interface ModalTabOption<T extends string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  badges?: ModalTabBadge[];
  dataProps?: Record<string, string>;
}

export function modalTabBadgeText(badge: ModalTabBadge): string {
  return badge.count != null ? `${badge.count} ${badge.label}` : badge.label;
}

const BADGE_TONE: Record<ModalTabTone, string> = {
  error: 'border-rose-300 bg-rose-50 text-rose-700',
  warn: 'border-amber-300 bg-amber-50 text-amber-800',
  info: 'border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] text-[color:var(--ui-text-muted)]',
};

export function ModalTabs<T extends string>({
  value, onChange, options, ariaLabel, idBase, mountedPanels = [],
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly ModalTabOption<T>[];
  ariaLabel: string;
  idBase: string;
  /** Tab ids whose `ModalTabPanel` is currently in the DOM. Only these tabs
   *  emit `aria-controls` — an unmounted panel must not leave a dangling
   *  reference (the active tab must be listed here). */
  mountedPanels?: readonly T[];
}) {
  const refs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(0, options.findIndex(option => option.id === value));

  const focusTab = (index: number) => {
    if (options.length === 0) return;
    const option = options[index];
    if (!option) return;
    onChange(option.id);
    refs.current[index]?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (options.length === 0) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      focusTab((selectedIndex + 1) % options.length);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focusTab((selectedIndex - 1 + options.length) % options.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusTab(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusTab(options.length - 1);
    }
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="relative flex w-full flex-wrap items-center gap-0.5 rounded-[var(--ui-radius-btn)] border border-[color:var(--ui-border-strong)] bg-[var(--ui-seg-track-bg)] p-0.5"
    >
      {options.map((option, index) => {
        const selected = option.id === value;
        return (
          <button
            key={option.id}
            ref={(el) => { refs.current[index] = el; }}
            type="button"
            role="tab"
            id={`${idBase}-tab-${option.id}`}
            aria-selected={selected}
            aria-controls={mountedPanels.includes(option.id) ? `${idBase}-panel-${option.id}` : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.id)}
            onKeyDown={onKeyDown}
            {...option.dataProps}
            className={`relative flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--ui-radius-inset)] px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--ui-accent-focus)] ${selected ? 'bg-[var(--ui-seg-pill)] text-[color:var(--ui-accent-pill-text)]' : 'text-[color:var(--ui-text-muted)] hover:bg-[var(--ui-seg-hover)] hover:text-[color:var(--ui-text-strong)]'}`}
          >
            {option.icon}
            <span>{option.label}</span>
            {option.badges?.map((badge, badgeIndex) => (
              <span
                key={`${badge.tone}:${badge.label}:${badgeIndex}`}
                data-modal-tab-badge={badge.tone}
                title={modalTabBadgeText(badge)}
                className={`inline-flex items-center justify-center rounded-full border px-1.5 py-0.5 text-[9px] font-semibold leading-none tracking-wide ${BADGE_TONE[badge.tone]}`}
              >
                {badge.count != null ? (
                  <>
                    <span aria-hidden="true">{badge.count}</span>
                    <span className="sr-only">{modalTabBadgeText(badge)}</span>
                  </>
                ) : badge.label}
              </span>
            ))}
          </button>
        );
      })}
    </div>
  );
}

export function ModalTabPanel({
  idBase, tab, className, children,
}: {
  idBase: string;
  tab: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role="tabpanel"
      id={`${idBase}-panel-${tab}`}
      aria-labelledby={`${idBase}-tab-${tab}`}
      className={className}
    >
      {children}
    </div>
  );
}
