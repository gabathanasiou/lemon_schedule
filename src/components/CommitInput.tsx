import React, { useRef, useState } from 'react';
import { isImeConfirm } from '../lib/keys';
import { useEscapeCapture } from '../lib/dropdown';

export const inputCls = 'flex-1 min-w-0 bg-white border border-zinc-300 rounded px-2 py-1 text-xs text-zinc-800 outline-none focus:border-zinc-500 focus:ring-1 focus:ring-zinc-400 disabled:opacity-50';

/** Commit-on-blur input (CellInput contract: never per-keystroke). */
export const CommitInput: React.FC<{
  value: string;
  onCommit: (v: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
  onEscape?: () => void;
  ariaLabel?: string;
  inputMode?: 'decimal' | 'numeric';
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
}> = ({
  value, onCommit, readOnly, placeholder, className, autoFocus, onEscape, ariaLabel, inputMode, ariaInvalid, ariaDescribedBy,
}) => {
  const [draft, setDraft] = useState(value);
  const [dirty, setDirty] = useState(false);
  const [focused, setFocused] = useState(false);
  const cancelRef = useRef(false);
  // Escape while editing cancels only this field (window capture beats Radix's
  // document-capture modal dismiss), keeping the enclosing modal open.
  useEscapeCapture(focused && !readOnly, () => {
    cancelRef.current = true;
    setDraft(value);
    setDirty(false);
    onEscape?.();
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  const commit = () => {
    if (cancelRef.current) {
      cancelRef.current = false;
      setDirty(false);
      return;
    }
    if (!dirty) return;
    setDirty(false);
    if (draft !== value) onCommit(draft);
  };
  return (
    <input
      value={dirty ? draft : value}
      placeholder={placeholder}
      disabled={readOnly}
      autoFocus={autoFocus}
      className={className || inputCls}
      aria-label={ariaLabel}
      aria-invalid={ariaInvalid || undefined}
      aria-describedby={ariaDescribedBy || undefined}
      inputMode={inputMode}
      onChange={e => { setDraft(e.target.value); setDirty(true); }}
      onFocus={e => { setFocused(true); setDraft(value); setDirty(false); e.target.select(); }}
      onBlur={() => { setFocused(false); commit(); }}
      onKeyDown={e => {
        if (e.key === 'Enter' && !isImeConfirm(e)) (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          cancelRef.current = true;
          setDraft(value);
          setDirty(false);
          onEscape?.();
          e.preventDefault();
          e.stopPropagation();
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
};
