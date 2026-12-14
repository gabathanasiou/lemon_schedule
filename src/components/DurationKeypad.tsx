import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Delete } from 'lucide-react';
import { parseDuration, formatDuration } from '../lib/utils';
import { usePortalTarget, useCurrentDocument, useCurrentWindow } from '../lib/popoutTarget';
import { isImeConfirm } from '../lib/keys';

interface DurationKeypadProps {
  value: number;
  onChange: (minutes: number) => void;
  display?: string;
  onExit?: () => void;
  onOpen?: () => void;
  className?: string;
  autoFocus?: boolean;
  'data-row-id'?: string;
  'data-col'?: string;
  sceneNumber?: string;
  pageCount?: string;
  /** Accessible name for the trigger and keypad dialog. */
  ariaLabel?: string;
}

const KEY = 'flex items-center justify-center rounded-md text-base font-semibold transition-all cursor-pointer active:scale-90 h-11 min-w-[48px] select-none';
const NUM = `${KEY} bg-[var(--ui-card-count-bg)] text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-border-strong)] hover:text-[color:var(--ui-text-strong)] active:bg-[var(--ui-text-faint)] active:text-[color:var(--ui-text-strong)]`;
const ACT = `${KEY} bg-[var(--ui-card-band)] text-[color:var(--ui-text-muted)] hover:bg-[var(--ui-border-strong)] hover:text-[color:var(--ui-text)] active:bg-[var(--ui-text-faint)] active:text-[color:var(--ui-text-strong)]`;
const CMD = `${KEY} bg-[var(--ui-text-strong)] text-[var(--ui-panel-bg)] hover:bg-[var(--ui-text)] active:bg-[var(--ui-text-muted)]`;
const PNUM = 'bg-[var(--ui-text-faint)] text-[color:var(--ui-text-strong)] scale-90';
const PACT = 'bg-[var(--ui-text-faint)] text-[color:var(--ui-text-strong)] scale-90';
const PCMD = 'bg-[var(--ui-text-muted)] text-[var(--ui-panel-bg)] scale-90';

export default function DurationKeypad({
  value,
  onChange,
  display,
  onExit,
  onOpen,
  className = '',
  autoFocus = false,
  sceneNumber,
  pageCount,
  ariaLabel,
  ...rest
}: DurationKeypadProps) {
  const portalTarget = usePortalTarget();
  const currentDocument = useCurrentDocument();
  const currentWindow = useCurrentWindow();
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const [draft, setDraft] = useState('');
  const draftRef = useRef('');
  const [isPristine, setIsPristine] = useState(true);
  const triggerRef = useRef<HTMLDivElement>(null);
  const keypadRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const [pressedKey, setPressedKey] = useState<string | null>(null);

  const displayText = display ?? formatDuration(value || 0);
  const triggerLabel = ariaLabel || (sceneNumber ? `Scene ${sceneNumber} — Duration` : 'Duration');

  const reposition = useCallback(() => {
    if (triggerRef.current) {
      triggerRef.current.scrollIntoView({ block: 'nearest' });
      const r = triggerRef.current.getBoundingClientRect();
      const rowEl = triggerRef.current.closest('[data-row-id]');
      const rowBounds = rowEl ? rowEl.getBoundingClientRect() : r;
      const pw = 260;
      const estHeight = 280;
      const gap = 6;

      const rightSpace = window.innerWidth - (r.right + gap);
      const leftSpace = r.left - gap;

      let left: number, top: number;

      const spaceBelow = window.innerHeight - rowBounds.bottom;
      const spaceAbove = rowBounds.top;

      if (rightSpace >= pw) {
        left = r.right + gap;
        top = spaceBelow >= estHeight + gap
          ? rowBounds.bottom + gap
          : Math.max(gap, rowBounds.top - estHeight - gap);
      } else if (leftSpace >= pw) {
        left = r.left - gap - pw;
        top = spaceBelow >= estHeight + gap
          ? rowBounds.bottom + gap
          : Math.max(gap, rowBounds.top - estHeight - gap);
      } else {
        const centerLeft = Math.max(8, Math.min(r.left + r.width / 2 - pw / 2, window.innerWidth - pw - 8));
        top = spaceBelow >= estHeight + gap ? rowBounds.bottom + gap : Math.max(gap, rowBounds.top - estHeight - gap);
        left = centerLeft;
      }

      setPos({ top, left });
    }
  }, []);

  const handleOpen = useCallback(() => {
    reposition();
    setDraft(displayText);
    draftRef.current = displayText;
    setIsPristine(true);
    setOpen(true);
    openRef.current = true;
    onOpen?.();
  }, [reposition, displayText, onOpen]);

  useEffect(() => {
    if (autoFocus) {
      handleOpen();
    }
  }, [autoFocus, handleOpen]);

  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden';
    }
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  useEffect(() => {
    const block = (e: Event) => {
      if (openRef.current) {
        e.stopPropagation();
        e.preventDefault();
      }
    };
    currentDocument.addEventListener('dblclick', block, true);
    currentDocument.addEventListener('click', block, true);
    currentDocument.addEventListener('pointerup', block, true);
    return () => {
      currentDocument.removeEventListener('dblclick', block, true);
      currentDocument.removeEventListener('click', block, true);
      currentDocument.removeEventListener('pointerup', block, true);
    };
  }, []);

  useEffect(() => {
    if (open) {
      openRef.current = true;
    } else {
      const id = setTimeout(() => { openRef.current = false; }, 200);
      return () => clearTimeout(id);
    }
  }, [open]);

  const handleClose = useCallback(() => {
    setOpen(false);
    setDraft('');
    draftRef.current = '';
    setIsPristine(true);
    setPressedKey(null);
    currentWindow.requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  }, [currentWindow]);

  useEffect(() => {
    if (!open) return;
    const target = keypadRef.current;
    if (target) target.focus({ preventScroll: true });
  }, [open]);

  const handleCommit = useCallback(() => {
    if (draft.length > 0) {
      onChange(parseDuration(draft));
    }
    handleClose();
    onExit?.();
  }, [draft, onChange, handleClose, onExit]);

  const handleCancel = useCallback(() => {
    handleClose();
    onExit?.();
  }, [handleClose, onExit]);

  const handleKeyPress = useCallback((ch: string) => {
    const next = isPristine ? ch : draftRef.current + ch;
    setDraft(next);
    draftRef.current = next;
    setIsPristine(false);
    onChange(parseDuration(next));
  }, [isPristine, onChange]);

  const backspace = useCallback(() => {
    const next = isPristine ? '' : draftRef.current.slice(0, -1);
    setDraft(next);
    draftRef.current = next;
    if (isPristine) setIsPristine(false);
    onChange(parseDuration(next || '0'));
  }, [isPristine, onChange]);

  const handleKeyPressText = useCallback((ch: string) => {
    const next = isPristine ? ch : draftRef.current + ch;
    setDraft(next);
    draftRef.current = next;
    setIsPristine(false);
  }, [isPristine]);

  const backspaceText = useCallback(() => {
    const next = isPristine ? '' : draftRef.current.slice(0, -1);
    setDraft(next);
    draftRef.current = next;
    if (isPristine) setIsPristine(false);
  }, [isPristine]);

  useEffect(() => {
    if (!open) return;
    const keydownHandler = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !isImeConfirm(e)) { e.preventDefault(); setPressedKey('Enter'); handleCommit(); return; }
      if (e.key === 'Escape') { e.preventDefault(); handleCancel(); return; }
      if (e.key === 'Backspace') { e.preventDefault(); setPressedKey('Backspace'); backspaceText(); return; }
      if (/^[0-9hm]$/i.test(e.key)) { e.preventDefault(); setPressedKey(e.key.toLowerCase()); handleKeyPressText(e.key.toLowerCase()); }
    };
    const keyupHandler = () => setPressedKey(null);
    currentWindow.addEventListener('keydown', keydownHandler, true);
    currentWindow.addEventListener('keyup', keyupHandler, true);
    return () => {
      currentWindow.removeEventListener('keydown', keydownHandler, true);
      currentWindow.removeEventListener('keyup', keyupHandler, true);
      setPressedKey(null);
    };
  }, [open, handleCommit, handleCancel, backspaceText, handleKeyPressText]);

  useEffect(() => {
    if (!open) return;
    currentWindow.addEventListener('scroll', reposition, true);
    currentWindow.addEventListener('resize', reposition);
    return () => {
      currentWindow.removeEventListener('scroll', reposition, true);
      currentWindow.removeEventListener('resize', reposition);
    };
  }, [open, reposition]);

  const pk = pressedKey;

  return (
    <>
      <div
        ref={triggerRef}
        role="button"
        tabIndex={0}
        aria-label={triggerLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`cursor-pointer ${className}`}
        onPointerDown={(e) => {
          e.stopPropagation();
          handleOpen();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            handleOpen();
          }
        }}
        data-col="duration"
        {...rest}
      >
        {displayText || '\u00A0'}
      </div>
      {open && createPortal(
        <div
          className="fixed inset-0 z-[10002]"
          style={{ pointerEvents: 'auto' }}
          onPointerDown={(e) => { e.nativeEvent.stopImmediatePropagation(); handleCommit(); }}
        >
          <div
            ref={keypadRef}
            role="dialog"
            aria-label={`${triggerLabel} keypad`}
            tabIndex={-1}
            className="fixed z-[10003] outline-none"
            style={{ top: pos.top, left: pos.left }}
            onPointerDown={e => { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); }}
          >
            <div className="bg-[var(--ui-panel-bg)] backdrop-blur-md border border-[color:var(--ui-border)] rounded-lg shadow-[0_-1px_8px_rgba(0,0,0,0.04),0_12px_40px_rgba(0,0,0,0.13)] p-4 min-w-[220px] font-sans">
              {(sceneNumber || pageCount) && (
                <div className="flex items-center justify-between text-[11px] text-[color:var(--ui-text-muted)] font-medium mb-3 px-1">
                  <span>{sceneNumber ? `Scene ${sceneNumber}` : ''}</span>
                  <span>{pageCount ? `${pageCount} pgs` : ''}</span>
                </div>
              )}
              <div className="text-right text-[color:var(--ui-text-strong)] text-base font-mono mb-3 px-3 py-2 bg-[var(--ui-card-count-bg)] border-2 border-[color:var(--ui-border-strong)] rounded min-h-[32px]">
                {draft || '\u00A0'}
              </div>
              <div className="grid grid-cols-4 gap-2">
                {(['1','2','3'] as const).map(k => (
                  <button key={k} type="button" className={`${NUM} ${pk === k ? PNUM : ''}`} onPointerDown={() => handleKeyPress(k)} onClick={(e) => { if (e.detail === 0) handleKeyPressText(k); }}>{k}</button>
                ))}
                <button type="button" aria-label="Backspace" className={`${ACT} ${pk === 'Backspace' ? PACT : ''}`} onPointerDown={backspace} onClick={(e) => { if (e.detail === 0) backspaceText(); }}><Delete className="w-5 h-5" aria-hidden="true" /></button>
                {(['4','5','6'] as const).map(k => (
                  <button key={k} type="button" className={`${NUM} ${pk === k ? PNUM : ''}`} onPointerDown={() => handleKeyPress(k)} onClick={(e) => { if (e.detail === 0) handleKeyPressText(k); }}>{k}</button>
                ))}
                <button type="button" className={`${ACT} ${pk === 'h' ? PACT : ''}`} onPointerDown={() => handleKeyPress('h')} onClick={(e) => { if (e.detail === 0) handleKeyPressText('h'); }}>H</button>
                {(['7','8','9'] as const).map(k => (
                  <button key={k} type="button" className={`${NUM} ${pk === k ? PNUM : ''}`} onPointerDown={() => handleKeyPress(k)} onClick={(e) => { if (e.detail === 0) handleKeyPressText(k); }}>{k}</button>
                ))}
                <button type="button" className={`${ACT} ${pk === 'm' ? PACT : ''}`} onPointerDown={() => handleKeyPress('m')} onClick={(e) => { if (e.detail === 0) handleKeyPressText('m'); }}>M</button>
                <div />
                <button type="button" className={`${NUM} ${pk === '0' ? PNUM : ''}`} onPointerDown={() => handleKeyPress('0')} onClick={(e) => { if (e.detail === 0) handleKeyPressText('0'); }}>0</button>
                <button type="button" aria-label="Enter" className={`${CMD} col-span-2 ${pk === 'Enter' ? PCMD : ''}`} onPointerDown={(e) => { e.nativeEvent.stopImmediatePropagation(); e.stopPropagation(); handleCommit(); }} onClick={(e) => { if (e.detail === 0) handleCommit(); }}>⏎ Enter</button>
              </div>
            </div>
          </div>
        </div>,
        portalTarget ?? document.body
      )}
    </>
  );
}
