import React, { useRef, useState } from 'react';
import { isImeConfirm } from '../lib/keys';

export const inputCls = 'flex-1 min-w-0 bg-white border border-zinc-300 rounded px-2 py-1 text-xs text-zinc-800 outline-none focus:border-zinc-500 focus:ring-1 focus:ring-zinc-400 disabled:opacity-50';

/** Commit-on-blur input (CellInput contract: never per-keystroke). */
export const CommitInput: React.FC<{ value: string; onCommit: (v: string) => void; readOnly?: boolean; placeholder?: string; className?: string; autoFocus?: boolean; onEscape?: () => void; ariaLabel?: string }> = ({ value, onCommit, readOnly, placeholder, className, autoFocus, onEscape, ariaLabel }) => {
  const [draft, setDraft] = useState(value);
  const [dirty, setDirty] = useState(false);
  const cancelRef = useRef(false);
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
      onChange={e => { setDraft(e.target.value); setDirty(true); }}
      onFocus={e => { setDraft(value); setDirty(false); e.target.select(); }}
      onBlur={commit}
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
