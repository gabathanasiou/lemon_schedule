import React, { useEffect, useRef } from 'react';
import { useCurrentDocument } from '../lib/popoutTarget';
import { useTouchMode } from '../lib/useMarquee';
import { formatScheduleDuration } from '../lib/scheduleDurationEdit';
import { useScheduleDurationEdit, type ScheduleDurationField } from './ScheduleDurationEdit';

export interface ScheduleDurationCellProps {
  rowId: string;
  field: ScheduleDurationField;
  value: number;
  display?: string;
  ariaLabel: string;
  className?: string;
  autoFocus?: boolean;
  sceneNumber?: string;
  pageCount?: string;
  style?: React.CSSProperties;
  suffix?: string;
}

/**
 * Stripboard duration cell trigger (RM-479). At rest it renders the value as a
 * focusable field; every focus/click/tap opens the shared edit session overlay
 * (kit FormulaInput on desktop, keypad surface on touch) instead of editing
 * in place. The trigger keeps `data-col="duration"` + `data-duration-anchor`
 * so row keyboard navigation and the overlay's cue anchoring stay stable.
 */
export function ScheduleDurationCell({
  rowId,
  field,
  value,
  display,
  ariaLabel,
  className = '',
  autoFocus = false,
  sceneNumber,
  pageCount,
  style,
  suffix,
}: ScheduleDurationCellProps) {
  const edit = useScheduleDurationEdit();
  const isTouch = useTouchMode();
  const currentDocument = useCurrentDocument();
  const triggerRef = useRef<HTMLInputElement & HTMLDivElement>(null);
  const pointerFocusRef = useRef(false);
  const rawDisplay = display ?? formatScheduleDuration(value || 0);
  const displayText = rawDisplay && suffix ? `${rawDisplay}\u00A0${suffix}` : rawDisplay;
  const open = () => {
    if (edit?.locked) return;
    edit?.open({ rowId, field, ariaLabel });
  };

  useEffect(() => {
    if (!autoFocus || edit?.locked) return;
    const el = triggerRef.current;
    if (!el) return;
    if (isTouch) {
      open();
    } else if (currentDocument.activeElement !== el) {
      el.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFocus, edit?.locked, isTouch]);

  if (isTouch) {
    return (
      <div
        ref={triggerRef as React.RefObject<HTMLDivElement>}
        role="button"
        tabIndex={0}
        data-col="duration"
        data-duration-anchor={field}
        data-schedule-duration-trigger=""
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-disabled={edit?.locked ? true : undefined}
        className={`duration-cell-trigger cursor-pointer ${className}`}
        style={style}
        onPointerDown={(e) => {
          e.stopPropagation();
          open();
        }}
        onClick={(e) => {
          if (!(e.currentTarget as HTMLElement).closest('[data-edit-mode="1"]')) e.stopPropagation();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            open();
          }
        }}
      >
        {displayText || '\u00A0'}
      </div>
    );
  }

  return (
    <input
      ref={triggerRef as React.RefObject<HTMLInputElement>}
      type="text"
      data-col="duration"
      data-duration-anchor={field}
      data-schedule-duration-trigger=""
      aria-label={ariaLabel}
      aria-haspopup="dialog"
      aria-disabled={edit?.locked ? true : undefined}
      value={displayText}
      readOnly
      tabIndex={0}
      className={`duration-cell-trigger bg-transparent border-transparent outline-none ${className}`}
      style={style}
      onFocus={() => { if (!pointerFocusRef.current) open(); }}
      onPointerDown={(e) => {
        e.stopPropagation();
        pointerFocusRef.current = true;
        window.setTimeout(() => { pointerFocusRef.current = false; }, 0);
      }}
      onClick={(e) => {
        if (!(e.currentTarget as HTMLElement).closest('[data-edit-mode="1"]')) e.stopPropagation();
        pointerFocusRef.current = false;
        open();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          open();
        }
      }}
    />
  );
}

export default ScheduleDurationCell;
