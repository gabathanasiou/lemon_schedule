import React from 'react';

export interface InspectorInfoButtonProps {
  label: string;
  title: string;
  disabled?: boolean;
  onClick: () => void;
  testId?: string;
}

/** Shared hover/focus info action lane for Budget inspector lists (desktop
 *  hover reveal, keyboard focus, persistent coarse lane). Never used for a
 *  destructive action. Forwarded ref lets the caller restore focus when its
 *  detail modal closes. */
export const InspectorInfoButton = React.forwardRef<HTMLButtonElement, InspectorInfoButtonProps>(function InspectorInfoButton({
  label, title, disabled, onClick, testId,
}, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      aria-haspopup="dialog"
      title={title}
      disabled={disabled}
      onClick={onClick}
      data-inspector-info-button={testId}
      className="inspector-edit-lane inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[color:var(--ui-text-faint)] hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-text-strong)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-focus)]"
    >
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <path d="M12 16v-4M12 8h.01" />
      </svg>
    </button>
  );
});
