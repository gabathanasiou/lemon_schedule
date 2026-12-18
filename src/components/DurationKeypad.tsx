import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Delete } from 'lucide-react';
import { usePortalTarget, useCurrentDocument, useCurrentWindow } from '../lib/popoutTarget';
import { isImeConfirm } from '../lib/keys';
import { swallowNextClick } from '../lib/swallowNextClick';
import {
  formatScheduleDuration,
  planScheduleDurationEdit,
  scheduleDurationCommitError,
} from '../lib/scheduleDurationEdit';

/**
 * DurationKeypadSurface — the shared mobile duration panel (digits, H/M,
 * Backspace, Clear, Enter) used by both the legacy `DurationKeypad` trigger
 * and the stripboard's selection-aware duration editor (RM-479). It owns only
 * the draft interaction; the caller owns validation/commit. Relative-math
 * keys (`+ − × ÷ %`) are opt-in for the stripboard session.
 */
export interface DurationKeypadSurfaceProps {
  draft: string;
  onDraftChange: (next: string) => void;
  onCommit: () => void;
  onCancel: () => void;
  ariaLabel: string;
  sceneNumber?: string;
  pageCount?: string;
  /** Show the relative-math operator keys (+ − × ÷ %). */
  relative?: boolean;
  /** Short result/error line shown inside the display box. */
  previewText?: string;
  previewError?: boolean;
  /** Extra aria-live summary (screen readers get the long message). */
  liveSummary?: string;
}

const KEY = 'flex items-center justify-center rounded-md text-base font-semibold transition-all cursor-pointer active:scale-90 h-11 min-w-[48px] select-none';
const NUM = `${KEY} bg-[var(--ui-card-count-bg)] text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-border-strong)] hover:text-[color:var(--ui-text-strong)] active:bg-[var(--ui-text-faint)] active:text-[color:var(--ui-text-strong)]`;
const ACT = `${KEY} bg-[var(--ui-card-band)] text-[color:var(--ui-text-muted)] hover:bg-[var(--ui-border-strong)] hover:text-[color:var(--ui-text)] active:bg-[var(--ui-text-faint)] active:text-[color:var(--ui-text-strong)]`;
const CMD = `${KEY} bg-[var(--ui-text-strong)] text-[var(--ui-panel-bg)] hover:bg-[var(--ui-text)] active:bg-[var(--ui-text-muted)]`;
const PNUM = 'bg-[var(--ui-text-faint)] text-[color:var(--ui-text-strong)] scale-90';
const PACT = 'bg-[var(--ui-text-faint)] text-[color:var(--ui-text-strong)] scale-90';
const PCMD = 'bg-[var(--ui-text-muted)] text-[var(--ui-panel-bg)] scale-90';

function KeyButton({
  children, className, label, pressed, onPress,
}: {
  children: React.ReactNode;
  className: string;
  label?: string;
  pressed: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`${className} ${pressed ? PNUM : ''}`}
      onPointerDown={(e) => { e.stopPropagation(); }}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onPress(); }}
    >
      {children}
    </button>
  );
}

export function DurationKeypadSurface({
  draft,
  onDraftChange,
  onCommit,
  onCancel,
  ariaLabel,
  sceneNumber,
  pageCount,
  relative = false,
  previewText,
  previewError = false,
  liveSummary,
}: DurationKeypadSurfaceProps) {
  const currentWindow = useCurrentWindow();
  const panelRef = useRef<HTMLDivElement>(null);
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const handlersRef = useRef({ onDraftChange, onCommit, onCancel });
  handlersRef.current = { onDraftChange, onCommit, onCancel };
  // The panel opens with the current duration prefilled and selected (matching
  // the desktop field): the first typed key replaces it instead of appending
  // to it (`45m` + `+20` would otherwise become the invalid `45m+20`).
  const pristineRef = useRef(true);

  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
  }, []);

  const press = useCallback((ch: string) => {
    const next = pristineRef.current ? ch : draftRef.current + ch;
    pristineRef.current = false;
    handlersRef.current.onDraftChange(next);
  }, []);
  const backspace = useCallback(() => {
    pristineRef.current = false;
    handlersRef.current.onDraftChange(draftRef.current.slice(0, -1));
  }, []);
  const clear = useCallback(() => {
    pristineRef.current = false;
    handlersRef.current.onDraftChange('');
  }, []);
  const cancel = useCallback(() => {
    handlersRef.current.onCancel();
  }, []);

  useEffect(() => {
    const keydownHandler = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !isImeConfirm(e)) {
        e.preventDefault(); e.stopPropagation();
        setPressedKey('Enter'); handlersRef.current.onCommit(); return;
      }
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        handlersRef.current.onCancel(); return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault(); e.stopPropagation();
        setPressedKey('Backspace'); backspace(); return;
      }
      if (relative) {
        if (/^[0-9hm+\-*/×÷%.]$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          setPressedKey(e.key.toLowerCase()); press(e.key.toLowerCase()); return;
        }
        return;
      }
      if (/^[0-9hm]$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setPressedKey(e.key.toLowerCase()); press(e.key.toLowerCase());
      }
    };
    const keyupHandler = () => setPressedKey(null);
    currentWindow.addEventListener('keydown', keydownHandler, true);
    currentWindow.addEventListener('keyup', keyupHandler, true);
    return () => {
      currentWindow.removeEventListener('keydown', keydownHandler, true);
      currentWindow.removeEventListener('keyup', keyupHandler, true);
      setPressedKey(null);
    };
  }, [currentWindow, relative, press, backspace]);

  const pk = pressedKey;
  const previewChanged = previewText !== undefined && previewText !== '';
  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={`${ariaLabel} keypad`}
      tabIndex={-1}
      className="bg-[var(--ui-panel-bg)] backdrop-blur-md border border-[color:var(--ui-border)] rounded-lg shadow-[0_-1px_8px_rgba(0,0,0,0.04),0_12px_40px_rgba(0,0,0,0.13)] p-4 min-w-[220px] font-sans outline-none"
      onPointerDown={e => { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); }}
    >
      {(sceneNumber || pageCount) && (
        <div className="flex items-center justify-between text-[11px] text-[color:var(--ui-text-muted)] font-medium mb-3 px-1">
          <span>{sceneNumber ? `Scene ${sceneNumber}` : ''}</span>
          <span>{pageCount ? `${pageCount} pgs` : ''}</span>
        </div>
      )}
      <div
        data-duration-draft
        className="text-right text-[color:var(--ui-text-strong)] text-base font-mono mb-3 px-3 py-2 bg-[var(--ui-card-count-bg)] border-2 border-[color:var(--ui-border-strong)] rounded min-h-[32px]"
      >
        <div>{draft || '\u00A0'}</div>
        {previewChanged && (
          <div
            data-duration-preview
            data-duration-error={previewError ? 'true' : undefined}
            className={`text-xs font-sans mt-1 truncate ${previewError ? 'font-semibold text-red-600 dark:text-red-400' : 'font-semibold text-[color:var(--ui-text-muted)]'}`}
          >
            {previewText}
          </div>
        )}
      </div>
      {liveSummary && <span role="status" aria-live="polite" className="sr-only">{liveSummary}</span>}
      {relative ? (
        <>
          <div className="grid grid-cols-4 gap-2">
            <KeyButton className={NUM} pressed={pk === '1'} onPress={() => press('1')}>1</KeyButton>
            <KeyButton className={NUM} pressed={pk === '2'} onPress={() => press('2')}>2</KeyButton>
            <KeyButton className={NUM} pressed={pk === '3'} onPress={() => press('3')}>3</KeyButton>
            <KeyButton className={ACT} label="Backspace" pressed={pk === 'Backspace'} onPress={backspace}><Delete className="w-5 h-5" aria-hidden="true" /></KeyButton>
            {(['4', '5', '6'] as const).map(k => (
              <KeyButton key={k} className={NUM} pressed={pk === k} onPress={() => press(k)}>{k}</KeyButton>
            ))}
            <KeyButton className={ACT} pressed={pk === 'h'} onPress={() => press('h')}>H</KeyButton>
            {(['7', '8', '9'] as const).map(k => (
              <KeyButton key={k} className={NUM} pressed={pk === k} onPress={() => press(k)}>{k}</KeyButton>
            ))}
            <KeyButton className={ACT} pressed={pk === 'm'} onPress={() => press('m')}>M</KeyButton>
            <KeyButton className={ACT} pressed={pk === '+'} onPress={() => press('+')}>+</KeyButton>
            <KeyButton className={ACT} pressed={pk === '-'} onPress={() => press('-')}>−</KeyButton>
            <KeyButton className={ACT} pressed={pk === '×'} onPress={() => press('×')}>×</KeyButton>
            <KeyButton className={ACT} pressed={pk === '÷'} onPress={() => press('÷')}>÷</KeyButton>
            <KeyButton className={NUM} pressed={pk === '0'} onPress={() => press('0')}>0</KeyButton>
            <KeyButton className={ACT} pressed={pk === '%'} onPress={() => press('%')}>%</KeyButton>
            <KeyButton className={ACT} pressed={false} onPress={clear}>Clear</KeyButton>
            <KeyButton className={ACT} pressed={false} onPress={cancel}>Cancel</KeyButton>
            <button
              type="button"
              aria-label="Enter"
              className={`${CMD} col-span-4 ${pk === 'Enter' ? PCMD : ''}`}
              onPointerDown={(e) => { e.stopPropagation(); }}
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); onCommit(); }}
            >⏎</button>
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-2">
            <KeyButton className={NUM} pressed={pk === '1'} onPress={() => press('1')}>1</KeyButton>
            <KeyButton className={NUM} pressed={pk === '2'} onPress={() => press('2')}>2</KeyButton>
            <KeyButton className={NUM} pressed={pk === '3'} onPress={() => press('3')}>3</KeyButton>
            <KeyButton className={ACT} label="Backspace" pressed={pk === 'Backspace'} onPress={backspace}><Delete className="w-5 h-5" aria-hidden="true" /></KeyButton>
            {(['4', '5', '6'] as const).map(k => (
              <KeyButton key={k} className={NUM} pressed={pk === k} onPress={() => press(k)}>{k}</KeyButton>
            ))}
            <KeyButton className={ACT} pressed={pk === 'h'} onPress={() => press('h')}>H</KeyButton>
            {(['7', '8', '9'] as const).map(k => (
              <KeyButton key={k} className={NUM} pressed={pk === k} onPress={() => press(k)}>{k}</KeyButton>
            ))}
            <KeyButton className={ACT} pressed={pk === 'm'} onPress={() => press('m')}>M</KeyButton>
            <KeyButton className={ACT} pressed={false} onPress={clear}>Clear</KeyButton>
            <KeyButton className={NUM} pressed={pk === '0'} onPress={() => press('0')}>0</KeyButton>
            <KeyButton className={ACT} pressed={false} onPress={cancel}>Cancel</KeyButton>
            <button
              type="button"
              aria-label="Enter"
              className={`${CMD} ${pk === 'Enter' ? PCMD : ''}`}
              onPointerDown={(e) => { e.stopPropagation(); }}
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); onCommit(); }}
            >⏎</button>
          </div>
        </>
      )}
    </div>
  );
}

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

/**
 * Legacy self-contained trigger + mobile keypad (Day Manager forms, banners).
 * The stripboard's selection-aware editor renders the same surface from its
 * shared session overlay instead.
 */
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
  const [commitError, setCommitError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });

  const displayText = display ?? formatScheduleDuration(value || 0);
  const triggerLabel = ariaLabel || (sceneNumber ? `Scene ${sceneNumber} — Duration` : 'Duration');
  const plan = useMemo(
    () => planScheduleDurationEdit([{ key: 'value', value: value || 0 }], draft),
    [value, draft],
  );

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
    const initial = formatScheduleDuration(value || 0);
    setDraft(initial);
    draftRef.current = initial;
    setCommitError(null);
    setOpen(true);
    openRef.current = true;
    onOpen?.();
  }, [reposition, value, onOpen]);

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
  }, [currentDocument]);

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
    setCommitError(null);
    currentWindow.requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  }, [currentWindow]);

  const handleCommit = useCallback(() => {
    const fresh = planScheduleDurationEdit([{ key: 'value', value: value || 0 }], draftRef.current);
    if (!fresh.ok) {
      setCommitError(scheduleDurationCommitError(fresh) || 'Enter a duration.');
      return;
    }
    onChange(fresh.updates.value ?? 0);
    handleClose();
    onExit?.();
  }, [value, onChange, handleClose, onExit]);

  const handleCancel = useCallback(() => {
    handleClose();
    onExit?.();
  }, [handleClose, onExit]);

  useEffect(() => {
    if (!open) return;
    currentWindow.addEventListener('scroll', reposition, true);
    currentWindow.addEventListener('resize', reposition);
    return () => {
      currentWindow.removeEventListener('scroll', reposition, true);
      currentWindow.removeEventListener('resize', reposition);
    };
  }, [open, reposition]);

  const previewText = plan.ok
    ? formatScheduleDuration(plan.updates.value ?? 0)
    : (commitError ? 'Invalid' : (plan.status === 'incomplete' ? '…' : undefined));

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
          className="click-outside-ignore fixed inset-0 z-[10002]"
          style={{ pointerEvents: 'auto' }}
          onPointerDown={(e) => {
            if (e.target !== e.currentTarget) return;
            e.preventDefault();
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
            swallowNextClick(e.currentTarget.ownerDocument, e.clientX, e.clientY);
            handleCommit();
          }}
        >
          <div
            className="click-outside-ignore fixed z-[10003] outline-none"
            style={{ top: pos.top, left: pos.left }}
            onClick={(e) => e.stopPropagation()}
          >
            <DurationKeypadSurface
              draft={draft}
              onDraftChange={(next) => { setDraft(next); draftRef.current = next; setCommitError(null); }}
              onCommit={handleCommit}
              onCancel={handleCancel}
              ariaLabel={triggerLabel}
              sceneNumber={sceneNumber}
              pageCount={pageCount}
              relative={false}
              previewText={previewText}
              previewError={!plan.ok && !!commitError}
              liveSummary={commitError ?? undefined}
            />
          </div>
        </div>,
        portalTarget ?? document.body,
      )}
    </>
  );
}
