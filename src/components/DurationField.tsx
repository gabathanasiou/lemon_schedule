import React, { useCallback, useRef } from 'react';
import { FormulaInput, type FormulaPreview } from '@gabriel/ui-kit';
import DurationKeypad from './DurationKeypad';
import { formatDuration } from '../lib/utils';
import { useTouchMode } from '../lib/useMarquee';
import { useCommittedGlideNotify } from '../lib/useGlideFlash';
import { useCurrentWindow } from '../lib/popoutTarget';
import {
  durationPlanPreview,
  planDurationFieldEdit,
  scheduleDurationCommitError,
} from '../lib/scheduleDurationEdit';

/**
 * Shared duration input: inline kit `FormulaInput` on desktop (popover live
 * preview, one planner), portal `DurationKeypad` on touch. Every standalone
 * duration field in the app uses this recipe; the stripboard's floating
 * selection editor lives in `ScheduleDurationOverlay`.
 */
export interface DurationFieldProps {
  value: number;
  onChange: (minutes: number) => void;
  readOnly?: boolean;
  className?: string;
  placeholder?: string;
  /** Override the displayed text (e.g. the raw draft). */
  display?: string;
  onExit?: () => void;
  autoFocus?: boolean;
  'data-row-id'?: string;
  'data-col'?: string;
  /** Broadcast a Glide local change after a committed `value` prop change
   *  (default true). Pass false for draft-only forms so draft edits never arm
   *  the derived diff. */
  notifyGlide?: boolean;
}

export const DurationField: React.FC<DurationFieldProps> = ({
  value,
  onChange,
  readOnly,
  className = '',
  placeholder,
  display,
  onExit,
  autoFocus,
  notifyGlide = true,
  ...rest
}) => {
  const isTouch = useTouchMode();
  const currentWindow = useCurrentWindow();
  const baseValue = value || 0;
  const text = display ?? formatDuration(baseValue);
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const armGlideNotify = useCommittedGlideNotify(String(value), notifyGlide);
  /** Commit a duration. The committed `value` prop change (observed by
   *  useCommittedGlideNotify) broadcasts the local change only if the parent
   *  actually accepted it — rejected/no-op/draft edits stay silent. */
  const commitChange = useCallback((minutes: number) => {
    armGlideNotify();
    onChange(minutes);
  }, [armGlideNotify, onChange]);

  if (readOnly) {
    return <span className={className}>{text || '\u00A0'}</span>;
  }

  if (isTouch) {
    return (
      <DurationKeypad
        value={baseValue}
        onChange={commitChange}
        display={display}
        onExit={onExit}
        className={className}
        autoFocus={autoFocus}
        {...rest}
      />
    );
  }

  const previewDraft = (draft: string): FormulaPreview | null => {
    if (draft === text) return null;
    const plan = planDurationFieldEdit(baseValue, draft);
    if (plan.ok) return { result: durationPlanPreview(plan) };
    return {
      result: durationPlanPreview(plan),
      error: scheduleDurationCommitError(plan) ?? plan.error?.message ?? undefined,
    };
  };

  const handleCommit = (expression: string) => {
    const plan = planDurationFieldEdit(baseValue, expression);
    if (!plan.ok) return;
    const next = plan.updates.value ?? 0;
    if (next !== baseValue) commitChange(next);
    // Enter finishes the inline field (the old CellInput blurred on Enter):
    // next frame the controlled value has refreshed, so blur re-seeds the
    // canonical display text and hides the now-stale preview.
    const input = wrapperRef.current?.querySelector<HTMLInputElement>('input');
    if (input && currentWindow.document.activeElement === input) {
      currentWindow.requestAnimationFrame(() => {
        if (wrapperRef.current?.querySelector('input') === input) input.blur();
      });
    }
  };

  const field = (
    <FormulaInput
      value={text}
      onCommit={handleCommit}
      preview={previewDraft}
      previewPlacement="popover"
      showPreview
      blockCommitOnError={false}
      placeholder={placeholder}
      autoFocus={autoFocus}
      bare
      className={className}
      inputClassName="w-full text-center tabular-nums"
    />
  );

  return (
    <span
      ref={wrapperRef}
      className="contents"
      data-row-id={rest['data-row-id']}
      data-col={rest['data-col']}
    >
      {field}
    </span>
  );
};

export default DurationField;
