import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info, TriangleAlert } from 'lucide-react';
import { useCurrentDocument, useCurrentWindow, usePortalTarget } from '../../lib/popoutTarget';

/**
 * Shared Budget validation feedback (quiet validation slice).
 *
 * Replaces the old in-flow `BudgetErrorBanner`: a rejected edit no longer
 * shifts the grid down. One floating, pointer-events-none message appears near
 * the failing cell (or grid surface), auto-dismisses after ~4 seconds, is
 * replaced by a newer message, clears on success, and closes on Escape —
 * without ever stealing focus. The visible `role="alert"` card is the ONE
 * live announcement (keyed per show so a repeated message re-announces);
 * there is no second hidden live region to double-announce. Portalled through
 * `usePortalTarget` for pop-out windows.
 */

export interface BudgetFeedbackRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Viewport-coordinate anchor, resolved on demand so scroll/resize can follow
 *  the cell (or fall back to the grid surface). */
export interface BudgetFeedbackAnchor {
  resolve: () => BudgetFeedbackRect | null;
}

/** Structural subset of `InlineGlideCellAnchor` (kept local so this shared
 *  feedback module does not depend on the grid component). */
export interface BudgetFeedbackCellRectSource {
  cell: (rowKey: string, colKey: string) => BudgetFeedbackRect | null;
  grid: () => BudgetFeedbackRect | null;
}

/** Build the standard cell-or-grid anchor for a host grid. A cell scrolled
 *  outside the grid's surface falls back to the grid rect. */
export function budgetFeedbackCellAnchor(
  getAnchor: () => BudgetFeedbackCellRectSource | null,
  rowKey?: string,
  colKey?: string,
): BudgetFeedbackAnchor {
  return {
    resolve: () => {
      const anchor = getAnchor();
      if (!anchor) return null;
      const grid = anchor.grid();
      const cell = rowKey && colKey ? anchor.cell(rowKey, colKey) : null;
      const gridAnchor = grid
        ? { left: grid.left + 8, top: grid.top + 8, width: Math.max(0, grid.width - 16), height: 0 }
        : null;
      if (!cell) return gridAnchor;
      if (grid && (
        cell.left + cell.width <= grid.left
        || cell.left >= grid.left + grid.width
        || cell.top + cell.height <= grid.top
        || cell.top >= grid.top + grid.height
      )) return gridAnchor;
      return cell;
    },
  };
}

export type BudgetFeedbackTone = 'error' | 'status';

export interface BudgetFeedbackShowOptions {
  anchor?: BudgetFeedbackAnchor;
  tone?: BudgetFeedbackTone;
  /** Called when the message dismisses itself (timer or Escape), not when the
   *  host explicitly clears it after a successful edit. */
  onDismiss?: () => void;
}

interface BudgetFeedbackEntry {
  id: number;
  text: string;
  tone: BudgetFeedbackTone;
  anchor?: BudgetFeedbackAnchor;
  onDismiss?: () => void;
}

const AUTO_DISMISS_MS = 4000;
const FADE_OUT_MS = 180;

export interface BudgetFeedbackController {
  show: (text: string, options?: BudgetFeedbackShowOptions) => void;
  /** Clears any stale message immediately (e.g. on a successful commit). */
  clear: () => void;
  /** Render once inside the host: the portaled alert card when active. */
  region: React.ReactNode;
}

/** Shareable subset for hosts that delegate to a parent's controller (e.g.
 *  CostReportGrid inside BudgetView) so only ONE card can ever be visible. */
export interface BudgetFeedbackActions {
  show: BudgetFeedbackController['show'];
  clear: BudgetFeedbackController['clear'];
}

/** Per-host feedback controller (single active message, replacing stale ones).
 *  Destructure `{ show, clear, region }`; `show`/`clear` are stable. */
export function useBudgetFeedback(): BudgetFeedbackController {
  const [message, setMessage] = useState<BudgetFeedbackEntry | null>(null);
  const [leaving, setLeaving] = useState(false);
  const messageRef = useRef<BudgetFeedbackEntry | null>(null);
  messageRef.current = message;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountNotifyRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seqRef = useRef(0);
  const currentDocument = useCurrentDocument();

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (fadeTimerRef.current !== null) {
      clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
  }, []);

  /** Consume the active entry once and notify its owner (if any). Subsequent
   *  clears/dismisses see no entry, so onDismiss never double-fires. */
  const finish = useCallback((notify: boolean) => {
    clearTimers();
    const current = messageRef.current;
    messageRef.current = null;
    setLeaving(false);
    setMessage(null);
    if (notify && current) current.onDismiss?.();
  }, [clearTimers]);

  const clear = useCallback(() => finish(true), [finish]);

  const show = useCallback((text: string, options?: BudgetFeedbackShowOptions) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    clearTimers();
    setLeaving(false);
    const id = ++seqRef.current;
    const entry: BudgetFeedbackEntry = {
      id,
      text: trimmed,
      tone: options?.tone ?? 'error',
      anchor: options?.anchor,
      onDismiss: options?.onDismiss,
    };
    messageRef.current = entry;
    setMessage(entry);
    // Start the exit animation shortly before the 4s budget so the card fades
    // out smoothly instead of vanishing mid-read.
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (messageRef.current?.id !== id) return;
      setLeaving(true);
      fadeTimerRef.current = setTimeout(() => {
        fadeTimerRef.current = null;
        if (messageRef.current?.id === id) finish(true);
      }, FADE_OUT_MS);
    }, Math.max(0, AUTO_DISMISS_MS - FADE_OUT_MS));
  }, [clearTimers, finish]);

  const dismiss = useCallback(() => finish(true), [finish]);

  // Escape dismisses the floating message without stopping propagation (the
  // enclosing editor/modal still receives its own Escape handling).
  useEffect(() => {
    if (!message) return;
    const doc = currentDocument ?? (typeof document !== 'undefined' ? document : null);
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };
    doc.addEventListener('keydown', onKey, true);
    return () => doc.removeEventListener('keydown', onKey, true);
  }, [message, dismiss, currentDocument]);

  // Unmount cleanup: cancel any pending timer AND notify the active entry's
  // owner so host error state does not survive a section/tab unmount and
  // resurrect on remount. Deferred one tick so React StrictMode's simulated
  // mount/unmount cycle cancels it in the next setup instead of clearing a
  // live host error state.
  useEffect(() => {
    if (unmountNotifyRef.current !== null) {
      clearTimeout(unmountNotifyRef.current);
      unmountNotifyRef.current = null;
    }
    return () => {
      clearTimers();
      const current = messageRef.current;
      messageRef.current = null;
      if (!current?.onDismiss) return;
      unmountNotifyRef.current = setTimeout(() => {
        unmountNotifyRef.current = null;
        current.onDismiss?.();
      }, 0);
    };
  }, [clearTimers]);

  return {
    show,
    clear,
    region: <BudgetFeedbackRegion message={message} leaving={leaving} />,
  };
}

function BudgetFeedbackRegion({ message, leaving }: { message: BudgetFeedbackEntry | null; leaving: boolean }) {
  const portalTarget = usePortalTarget();
  const currentDocument = useCurrentDocument();
  const currentWindow = useCurrentWindow();
  if (!message) return null;
  return createPortal(
    <BudgetFeedbackCard
      key={message.id}
      message={message}
      leaving={leaving}
      currentDocument={currentDocument}
      currentWindow={currentWindow}
    />,
    portalTarget ?? currentDocument?.body ?? document.body,
  );
}

const MARGIN = 8;
const GAP = 6;

function BudgetFeedbackCard({
  message, leaving, currentDocument, currentWindow,
}: {
  message: BudgetFeedbackEntry;
  leaving: boolean;
  currentDocument: Document | null;
  currentWindow: Window | null;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const lastRectRef = useRef<BudgetFeedbackRect | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const compute = useCallback(() => {
    const card = cardRef.current;
    if (!card) return;
    const resolved = message.anchor?.resolve() ?? null;
    if (resolved) lastRectRef.current = resolved;
    const rect = resolved ?? lastRectRef.current;
    const win = currentWindow ?? (typeof window !== 'undefined' ? window : null);
    if (!win) return;
    const cardRect = card.getBoundingClientRect();
    let left = rect ? rect.left : MARGIN;
    let top = rect ? rect.top + rect.height + GAP : MARGIN;
    if (top + cardRect.height > win.innerHeight - MARGIN) {
      const above = rect ? rect.top - GAP - cardRect.height : MARGIN;
      top = above >= MARGIN ? above : win.innerHeight - cardRect.height - MARGIN;
    }
    if (left + cardRect.width > win.innerWidth - MARGIN) left = win.innerWidth - cardRect.width - MARGIN;
    left = Math.max(MARGIN, left);
    top = Math.max(MARGIN, Math.min(top, win.innerHeight - cardRect.height - MARGIN));
    setPos(prev => (prev && prev.left === left && prev.top === top ? prev : { left, top }));
  }, [message.anchor, currentWindow]);

  useLayoutEffect(() => {
    compute();
  }, [compute, message.id]);

  useEffect(() => {
    const win = currentWindow ?? currentDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    if (!win) return;
    let raf: number | null = null;
    const schedule = () => {
      if (raf !== null) return;
      raf = win.requestAnimationFrame(() => {
        raf = null;
        compute();
      });
    };
    const doc = currentDocument ?? win.document;
    win.addEventListener('scroll', schedule, true);
    win.addEventListener('resize', schedule);
    doc.addEventListener('scroll', schedule, true);
    win.visualViewport?.addEventListener('resize', schedule);
    win.visualViewport?.addEventListener('scroll', schedule);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    if (cardRef.current && ro) ro.observe(cardRef.current);
    return () => {
      win.removeEventListener('scroll', schedule, true);
      win.removeEventListener('resize', schedule);
      doc.removeEventListener('scroll', schedule, true);
      win.visualViewport?.removeEventListener('resize', schedule);
      win.visualViewport?.removeEventListener('scroll', schedule);
      if (raf !== null) win.cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [compute, message.id, currentDocument, currentWindow]);

  const isStatus = message.tone === 'status';
  const toneClass = isStatus
    ? 'border-[color:var(--ui-border-strong)]'
    : 'border-rose-300/80';
  const iconWrapClass = isStatus
    ? 'bg-[var(--ui-chip-bg,var(--ui-panel-bg))] text-[color:var(--ui-text-muted)]'
    : 'bg-rose-500/15 text-rose-500';
  const timerClass = isStatus ? 'bg-[var(--ui-text-muted)]/40' : 'bg-rose-500/70';

  return (
    <div
      ref={cardRef}
      role="alert"
      data-budget-feedback={message.tone}
      data-leaving={leaving ? '1' : undefined}
      style={{
        position: 'fixed',
        left: pos?.left ?? -9999,
        top: pos?.top ?? -9999,
      }}
      className={`budget-feedback-card pointer-events-none z-[99990] flex max-w-[min(22rem,calc(100vw-16px))] items-start gap-2 overflow-hidden rounded-lg border bg-[var(--ui-panel-bg)] py-2 pl-2 pr-3 text-[11px] leading-[1.45] shadow-lg ${toneClass}`}
    >
      <span className={`mt-[1px] inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${iconWrapClass}`} aria-hidden="true">
        {isStatus ? <Info className="h-2.5 w-2.5" /> : <TriangleAlert className="h-2.5 w-2.5" />}
      </span>
      <span className="min-w-0 break-words text-[color:var(--ui-text-strong)]">{message.text}</span>
      <span aria-hidden="true" className={`budget-feedback-timer absolute inset-x-0 bottom-0 h-[2px] origin-left ${timerClass}`} />
    </div>
  );
}

