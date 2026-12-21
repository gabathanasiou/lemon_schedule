import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FormulaInput, type FormulaPreview } from '@gabriel/ui-kit';
import { useCurrentDocument, useCurrentWindow } from '../lib/popoutTarget';
import { useTouchMode } from '../lib/useMarquee';
import { swallowNextClick } from '../lib/swallowNextClick';
import { isImeConfirm } from '../lib/keys';
import {
  durationPlanPreview,
  formatScheduleDuration,
  planScheduleDurationEdit,
  scheduleDurationCommitError,
  shortErrorLabel,
  type ScheduleDurationPlan,
} from '../lib/scheduleDurationEdit';
import { DurationKeypadSurface } from './DurationKeypad';
import { RelativeEquationGhost } from './RelativeEquation';
import type { ScheduleDurationSession } from './ScheduleDurationEdit';

export type DurationEditMovement = 'stay' | 'tab' | 'shift-tab' | 'prev-row' | 'next-row';
export interface DurationCommitResult {
  ok: boolean;
  message?: string;
}

export interface ScheduleDurationOverlayProps {
  session: ScheduleDurationSession;
  onCommit: (plan: ScheduleDurationPlan, movement: DurationEditMovement) => DurationCommitResult;
  onCancel: () => void;
  /** Close an untouched field without writing (Tab still moves to the adjacent field). */
  onDismiss: (movement: DurationEditMovement) => void;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface CueMetric {
  rect: Box;
  visible: boolean;
}

interface OverlayMetrics {
  ready: boolean;
  anchorRect: Box | null;
  cues: Record<string, CueMetric>;
  viewport: { width: number; height: number };
  font: {
    family: string;
    size: number;
    weight: string;
    lineHeight: string;
    align: 'left' | 'center' | 'right';
  };
}

const EMPTY_METRICS: OverlayMetrics = {
  ready: false,
  anchorRect: null,
  cues: {},
  viewport: { width: 1024, height: 768 },
  font: {
    family: 'Helvetica, sans-serif',
    size: 12,
    weight: '400',
    lineHeight: '1.2',
    align: 'center',
  },
};

function attrValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function boxOf(el: Element): Box | null {
  if (!el.isConnected) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 && r.height <= 0) return null;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function measureText(
  doc: Document,
  text: string,
  font: OverlayMetrics['font'],
): number {
  if (!text) return 0;
  const canvas = doc.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return text.length * font.size * 0.62;
  ctx.font = `${font.weight} ${font.size}px ${font.family}`;
  return ctx.measureText(text).width;
}

function isCueVisible(rect: Box, viewport: { width: number; height: number }, container: Box | null): boolean {
  if (rect.left + rect.width <= 0 || rect.left >= viewport.width) return false;
  if (rect.top + rect.height <= 0 || rect.top >= viewport.height) return false;
  if (!container) return true;
  return (
    rect.left + rect.width > container.left &&
    rect.left < container.left + container.width &&
    rect.top + rect.height > container.top &&
    rect.top < container.top + container.height
  );
}

/**
 * The stripboard's floating duration editor (RM-479): a kit FormulaInput on
 * desktop or the shared keypad surface on touch, anchored to the edited cell.
 * Preview cues are portal-painted over each affected cell rect by row id (pinned
 * through scroll) — never modifying row layout or heights. Immediate cancel
 * clears every cue; commit dispatches once and closes in the same update.
 */
export function ScheduleDurationOverlay({ session, onCommit, onCancel, onDismiss }: ScheduleDurationOverlayProps) {
  const currentDocument = useCurrentDocument();
  const currentWindow = useCurrentWindow();
  const isTouch = useTouchMode();
  const [draft, setDraft] = useState(session.initialRaw);
  const draftRef = useRef(session.initialRaw);
  const [inlineMode, setInlineMode] = useState<'normal' | 'formula' | 'absolute'>('normal');
  // Untouched fields only display their prefilled value: no previews, cues,
  // announcements or commits (a multi-selection range must never be flattened
  // just because the editor opened with the anchor's own value).
  const [edited, setEdited] = useState(false);
  const editedRef = useRef(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<OverlayMetrics>(EMPTY_METRICS);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const closingRef = useRef(false);
  const mathEntryRef = useRef(false);

  const plan = useMemo(
    () => planScheduleDurationEdit(session.targets, draft),
    [session.targets, draft],
  );

  const focusInput = useCallback(() => {
    const input = wrapperRef.current?.querySelector<HTMLInputElement>('input');
    input?.focus();
  }, []);

  const measure = useCallback(() => {
    const doc = currentDocument;
    const win = currentWindow;
    const rowSelector = (rowId: string) =>
      `[data-row-id="${attrValue(rowId)}"] [data-duration-anchor="${session.targetField}"]`;
    const anchorEl = doc.querySelector<HTMLElement>(rowSelector(session.anchorRowId));
    const anchorRect = anchorEl ? boxOf(anchorEl) : null;
    const containerEl = anchorEl?.closest<HTMLElement>('[data-marquee-container]') ?? null;
    const containerRect = containerEl ? boxOf(containerEl) : null;
    const viewport = { width: win.innerWidth, height: win.innerHeight };
    const cues: Record<string, CueMetric> = {};
    for (const target of session.targets) {
      const el = doc.querySelector<HTMLElement>(rowSelector(target.key));
      const rect = el ? boxOf(el) : null;
      if (rect) cues[target.key] = { rect, visible: isCueVisible(rect, viewport, containerRect) };
    }
    const style = anchorEl ? win.getComputedStyle(anchorEl) : null;
    const sizePx = parseFloat(style?.fontSize || '') || 12;
    const rawAlign = style?.textAlign;
    const align: 'left' | 'center' | 'right' =
      rawAlign === 'left' || rawAlign === 'right' ? rawAlign : 'center';
    const lineHeight = style?.lineHeight && style.lineHeight !== 'normal'
      ? style.lineHeight
      : `${Math.round(sizePx * 1.2)}px`;
    setMetrics({
      ready: true,
      anchorRect,
      cues,
      viewport,
      font: {
        family: style?.fontFamily || 'Helvetica, sans-serif',
        size: sizePx,
        weight: style?.fontWeight || '400',
        lineHeight,
        align,
      },
    });
  }, [currentDocument, currentWindow, session]);

  // Anchor/cue geometry is re-derived by row id on mount, draft changes and
  // scroll/resize — preview cues stay pinned to the real cells.
  useLayoutEffect(() => {
    measure();
  }, [measure, draft, plan.status]);

  useEffect(() => {
    let raf = 0;
    const scheduleMeasure = () => {
      if (raf) return;
      raf = requestAnimationFrameSafe(currentWindow, () => {
        raf = 0;
        measure();
      });
    };
    currentWindow.addEventListener('scroll', scheduleMeasure, true);
    currentWindow.addEventListener('resize', scheduleMeasure);
    const container = currentDocument.querySelector('[data-marquee-container]');
    let observer: ResizeObserver | null = null;
    if (container && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(scheduleMeasure);
      observer.observe(container);
    }
    return () => {
      if (raf) currentWindow.cancelAnimationFrame(raf);
      currentWindow.removeEventListener('scroll', scheduleMeasure, true);
      currentWindow.removeEventListener('resize', scheduleMeasure);
      observer?.disconnect();
    };
  }, [currentDocument, currentWindow, measure]);

  // The kit preview popover portals to the document body at z-index 10001,
  // below the stripboard's cue overlays (10004). Lift this editor's popover
  // above the cues while keeping the editor (10020) and badge (10021) on top.
  useEffect(() => {
    if (isTouch) return;
    const doc = currentDocument;
    const lift = () => {
      doc.querySelectorAll<HTMLElement>('[data-formula-popover]').forEach(el => {
        if (el.style.zIndex !== '10005') el.style.zIndex = '10005';
      });
    };
    lift();
    if (typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(lift);
    observer.observe(doc.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [currentDocument, isTouch]);

  // Open with the current value fully selected so the first typed key replaces
  // it (matching the old clear-on-type strip cells). The kit field's own
  // autoFocus runs first; this runs after it and keeps the selection.
  useEffect(() => {
    if (isTouch) return;
    const select = () => {
      const input = wrapperRef.current?.querySelector<HTMLInputElement>('input');
      if (!input) return;
      input.focus();
      input.select();
    };
    select();
    const raf = requestAnimationFrameSafe(currentWindow, select);
    return () => currentWindow.cancelAnimationFrame(raf);
  }, [currentWindow, isTouch, session.nonce]);

  const handleDraftChange = useCallback((next: string) => {
    editedRef.current = true;
    draftRef.current = next;
    setEdited(true);
    if (next) mathEntryRef.current = false;
    setDraft(next);
    setCommitError(null);
  }, []);

  const submitPlan = useCallback((planToCommit: ScheduleDurationPlan, rawDraft: string, movement: DurationEditMovement) => {
    if (rawDraft === '' && mathEntryRef.current) {
      closingRef.current = false;
      setCommitError('Enter a duration or adjustment.');
      requestAnimationFrameSafe(currentWindow, focusInput);
      return;
    }
    if (!planToCommit.ok) {
      closingRef.current = false;
      setCommitError(scheduleDurationCommitError(planToCommit));
      requestAnimationFrameSafe(currentWindow, focusInput);
      return;
    }
    const result = onCommit(planToCommit, movement);
    if (!result.ok) {
      closingRef.current = false;
      setCommitError(result.message || 'Duration was not saved.');
      requestAnimationFrameSafe(currentWindow, focusInput);
      return;
    }
    closingRef.current = true;
  }, [currentWindow, focusInput, onCommit]);

  const handleDesktopCommit = useCallback((expression: string, info: { movement: DurationEditMovement }) => {
    if (closingRef.current) return;
    if (!editedRef.current) {
      closingRef.current = true;
      onDismiss(info.movement);
      return;
    }
    const fresh = planScheduleDurationEdit(session.targets, expression);
    setDraft(expression);
    if (!fresh.ok) {
      closingRef.current = false;
      setCommitError(scheduleDurationCommitError(fresh));
      requestAnimationFrameSafe(currentWindow, focusInput);
      return;
    }
    submitPlan(fresh, expression, info.movement);
  }, [currentWindow, focusInput, onDismiss, session.targets, submitPlan]);

  const handleDesktopKeyDownCapture = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeConfirm(event)) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const arrow = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    if (arrow && event.shiftKey) return;
    const move = arrow
      ? (event.key === 'ArrowUp' ? 'prev-row' : 'next-row')
      : event.key === 'Enter' && event.shiftKey
        ? 'next-row'
        : null;
    if (!move) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    handleDesktopCommit(draftRef.current, { movement: move });
  }, [handleDesktopCommit]);

  const handleCancel = useCallback(() => {
    closingRef.current = true;
    onCancel();
  }, [onCancel]);

  const handleKeypadCommit = useCallback(() => {
    if (!editedRef.current) {
      closingRef.current = true;
      onDismiss('stay');
      return;
    }
    const fresh = planScheduleDurationEdit(session.targets, draft);
    if (!fresh.ok) {
      setCommitError(scheduleDurationCommitError(fresh));
      return;
    }
    submitPlan(fresh, draft, 'stay');
  }, [draft, onDismiss, session.targets, submitPlan]);

  const handleBackdropPointerDown = useCallback((event: React.PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    swallowNextClick(currentDocument, event.clientX, event.clientY);
    handleKeypadCommit();
  }, [currentDocument, handleKeypadCommit]);

  const handleWrapperBlur = useCallback((event: React.FocusEvent<HTMLDivElement>) => {
    if (closingRef.current) return;
    const next = event.relatedTarget as Node | null;
    if (next && wrapperRef.current?.contains(next)) return;
    if (!plan.ok) {
      const freshPlan = planScheduleDurationEdit(session.targets, draft);
      if (!freshPlan.ok) {
        requestAnimationFrameSafe(currentWindow, focusInput);
      }
    }
  }, [currentWindow, draft, focusInput, plan.ok, session.targets]);

  const changedKeys = edited && plan.ok ? Object.keys(plan.changes) : [];
  const errorKeys = edited && (plan.status === 'invalid' || plan.status === 'incomplete')
    ? plan.targets.filter(t => t.error).map(t => t.key)
    : [];
  const cueKeys = plan.ok ? changedKeys : errorKeys;
  const offscreenCount = cueKeys.filter(key => {
    const cue = metrics.cues[key];
    return !cue?.visible;
  }).length;

  const previewVisible = edited || !!commitError || !plan.ok;
  const activeValue = plan.ok
    ? plan.updates[session.anchorRowId] ?? plan.updates[changedKeys[0]] ?? session.targets.find(t => t.key === session.anchorRowId)?.value ?? 0
    : null;
  const activePreviewError = !!commitError || !plan.ok;
  const liveSummary = useMemo(() => {
    if (!edited && !commitError) return '';
    if (commitError) return commitError;
    if (plan.status === 'invalid') return plan.error?.message || 'Invalid duration.';
    if (plan.status === 'incomplete') return '';
    if (plan.ok) {
      const changed = Object.entries(plan.changes);
      if (changed.length === 0) return '';
      if (changed.length === 1) return `Duration set to ${formatScheduleDuration(changed[0][1])}.`;
      return `${changed.length} scene durations: ${changed.slice(0, 4).map(([, value]) => formatScheduleDuration(value)).join(', ')}${changed.length > 4 ? '…' : ''}.`;
    }
    return '';
  }, [commitError, edited, plan]);

  const layout = useMemo(() => {
    if (isTouch || !metrics.anchorRect) return null;
    const { anchorRect, viewport, font } = metrics;
    const margin = 8;
    const padX = 4;
    const baseW = Math.max(24, Math.ceil(anchorRect.width));
    const baseH = Math.max(16, Math.ceil(anchorRect.height));
    const baseMinutes = session.targets.find(t => t.key === session.anchorRowId)?.value ?? 0;
    const baseText = formatScheduleDuration(baseMinutes);
    const mathDraft = /^[+\-*/×÷]/.test(draft.trim());
    const modeKind = mathDraft ? 'math' : inlineMode === 'absolute' ? 'absolute' : inlineMode === 'formula' ? 'formula' : 'normal';
    const leadingText = modeKind === 'math'
      ? baseText
      : modeKind === 'absolute'
        ? `${baseText} →`
        : modeKind === 'formula'
          ? '='
          : '';
    const leadingW = leadingText ? measureText(currentDocument, leadingText, font) + 4 : 0;
    const draftWidth = measureText(currentDocument, draft, font) + leadingW + padX * 2 + 2;
    const maxInputW = Math.max(baseW, viewport.width - margin * 2);
    // Normal edit matches the cell; formula/math modes size to their content
    // and grow as text is typed.
    const minW = modeKind === 'normal' ? baseW : 48;
    const inputW = Math.min(Math.max(minW, Math.ceil(draftWidth)), maxInputW);
    const inputLeft = Math.max(margin, Math.min(anchorRect.left, viewport.width - margin - inputW));
    return {
      input: { left: inputLeft, top: anchorRect.top, width: inputW, height: baseH },
      modeKind,
      baseText,
      baseMinutes,
    };
  }, [currentDocument, draft, inlineMode, isTouch, metrics, session.anchorRowId, session.targets]);

  const previewForDraft = (expression: string): FormulaPreview | null => {
    if (!editedRef.current && !commitError) return null;
    if (commitError) return { result: 'Not saved', error: commitError };
    const freshPlan = planScheduleDurationEdit(session.targets, expression);
    if (!freshPlan.ok) {
      return {
        result: shortErrorLabel(freshPlan),
        error: scheduleDurationCommitError(freshPlan) ?? freshPlan.error?.message ?? undefined,
      };
    }
    const previewValue = freshPlan.updates[session.anchorRowId]
      ?? Object.values(freshPlan.changes)[0]
      ?? session.targets.find(t => t.key === session.anchorRowId)?.value
      ?? 0;
    return { result: durationPlanPreview(freshPlan, previewValue) };
  };

  const cueElements = [] as React.ReactNode[];
  if (metrics.ready && metrics.cues && metrics.anchorRect) {
    const { font } = metrics;
    for (const target of session.targets) {
      if (target.key === session.anchorRowId) continue;
      const cue = metrics.cues[target.key];
      if (!cue?.visible) continue;
      if (edited && plan.ok) {
        if (!changedKeys.includes(target.key)) continue;
        const next = plan.changes[target.key];
        cueElements.push(
          <div
            key={target.key}
            data-duration-cue
            data-duration-cue-row={target.key}
            aria-hidden="true"
            className="schedule-duration-cue pointer-events-none fixed z-[10004] flex items-center justify-center overflow-hidden whitespace-nowrap rounded-[2px] tabular-nums"
            style={{
              left: cue.rect.left,
              top: cue.rect.top,
              width: cue.rect.width,
              height: cue.rect.height,
              fontFamily: font.family,
              fontSize: font.size,
              fontWeight: font.weight,
              lineHeight: font.lineHeight,
              textAlign: font.align,
            }}
          >
            {formatScheduleDuration(next)}
          </div>,
        );
      } else if (errorKeys.includes(target.key)) {
        cueElements.push(
          <div
            key={`err:${target.key}`}
            data-duration-cue
            data-duration-cue-row={target.key}
            data-duration-cue-error=""
            aria-hidden="true"
            className="schedule-duration-cue schedule-duration-cue-error pointer-events-none fixed z-[10004] rounded-[2px]"
            style={{
              left: cue.rect.left,
              top: cue.rect.top,
              width: cue.rect.width,
              height: cue.rect.height,
            }}
          />,
        );
      }
    }
  }

  const modeRing = layout?.modeKind === 'math'
    ? '#d97706'
    : layout?.modeKind === 'absolute'
      ? '#059669'
      : 'var(--ui-accent-500, #2563eb)';
  const editorStyle = metrics.anchorRect && layout ? {
    position: 'fixed' as const,
    left: layout.input.left,
    top: layout.input.top,
    width: layout.input.width,
    height: layout.input.height,
    zIndex: 10020,
    color: 'var(--ui-text-strong)',
    background: 'var(--ui-panel-bg)',
    boxShadow: activePreviewError || commitError
      ? '0 0 0 1.5px #dc2626, 0 4px 14px rgba(0,0,0,0.12)'
      : `0 0 0 1.5px ${modeRing}, 0 4px 14px rgba(0,0,0,0.12)`,
    boxSizing: 'border-box' as const,
    display: 'flex',
    alignItems: 'center',
  } : null;

  const durationLeading = layout?.modeKind === 'math' ? (
    <RelativeEquationGhost kind="left">{layout.baseText}</RelativeEquationGhost>
  ) : layout?.modeKind === 'absolute' ? (
    <>
      <RelativeEquationGhost kind="left">{layout.baseText}</RelativeEquationGhost>
      <span aria-hidden="true" className="shrink-0 select-none font-sans text-[12px] leading-[16px] text-[color:var(--ui-text-muted)]" data-formula-equation-arrow>→</span>
    </>
  ) : layout?.modeKind === 'formula' ? (
    <span aria-hidden="true" data-formula-mode-prefix="formula" className="shrink-0 select-none font-sans text-[12px] leading-[16px] text-[color:var(--ui-text-muted)]">=</span>
  ) : undefined;

  const offscreenBadge = offscreenCount > 0 ? (
    <div
      data-duration-offscreen
      className="pointer-events-none fixed z-[10021] rounded-[2px] border border-[color:var(--ui-border-strong)] bg-[var(--ui-panel-bg)] px-1.5 py-0.5 text-[10px] font-sans font-semibold text-[color:var(--ui-text-muted)] shadow-sm"
      style={layout ? {
        left: Math.max(8, Math.min(metrics.viewport.width - 84, layout.input.left + layout.input.width - 58)),
        top: Math.max(8, layout.input.top - 20),
      } : undefined}
    >
      +{offscreenCount} offscreen
    </div>
  ) : null;

  if (isTouch) {
    const mobilePreviewText = previewVisible
      ? (commitError ? 'Not saved' : plan.ok ? `→ ${formatScheduleDuration(activeValue ?? 0)}` : shortErrorLabel(plan))
      : undefined;
    return (
      <>
        {cueElements}
        <div
          data-duration-mobile-scrim
          className="fixed inset-0 z-[10002] bg-black/20"
          style={{ pointerEvents: 'auto' }}
          onPointerDown={handleBackdropPointerDown}
        />
        <div
          data-schedule-duration-mobile
          className="fixed left-1/2 z-[10003] w-[280px] max-w-[calc(100vw-24px)] -translate-x-1/2"
          style={{ bottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}
        >
          <DurationKeypadSurface
            draft={draft}
            onDraftChange={handleDraftChange}
            onCommit={handleKeypadCommit}
            onCancel={handleCancel}
            ariaLabel={session.ariaLabel}
            sceneNumber={session.sceneNumber}
            pageCount={session.pageCount}
            relative
            previewText={mobilePreviewText}
            previewError={!!commitError || !plan.ok}
            liveSummary={liveSummary}
          />
        </div>
      </>
    );
  }

  return (
    <>
      {cueElements}
      {editorStyle && (
        <div
          ref={wrapperRef}
          data-schedule-duration-editor
          data-duration-row={session.anchorRowId}
          className="schedule-duration-editor rounded-[2px]"
          style={editorStyle}
          onBlur={handleWrapperBlur}
          onKeyDownCapture={handleDesktopKeyDownCapture}
        >
          <FormulaInput
            value={session.initialRaw}
            onCommit={handleDesktopCommit}
            onDraftChange={handleDraftChange}
            onCancel={handleCancel}
            onEntryTrigger={() => { mathEntryRef.current = true; setInlineMode('formula'); }}
            onKeyDown={(event, context) => {
              if (event.key !== '=' || context.draft !== '') return undefined;
              if (inlineMode === 'formula') {
                event.preventDefault();
                event.stopPropagation();
                setInlineMode('absolute');
                return true;
              }
              if (inlineMode === 'normal') setInlineMode('formula');
              return undefined;
            }}
            preview={previewForDraft}
            previewPlacement="popover"
            showPreview
            autoFocus
            ariaLabel={session.ariaLabel}
            commitOnTab
            containEscape
            blockCommitOnError={false}
            bare
            leading={durationLeading}
            className="w-full min-w-0"
            inputStyle={{
              width: '100%',
              height: layout?.input.height ?? 24,
              padding: '0 4px',
              margin: 0,
              border: 0,
              borderRadius: 0,
              background: 'transparent',
              boxShadow: 'none',
              color: 'var(--ui-text-strong)',
              fontFamily: metrics.font.family,
              fontSize: metrics.font.size,
              fontWeight: metrics.font.weight,
              lineHeight: metrics.font.lineHeight,
              textAlign: metrics.font.align,
              letterSpacing: 'inherit',
            }}
          />
        </div>
      )}
      {offscreenBadge}
      <span role="status" aria-live="polite" className="sr-only">{liveSummary}</span>
    </>
  );
}

function requestAnimationFrameSafe(win: Window, fn: FrameRequestCallback): number {
  if (typeof win.requestAnimationFrame === 'function') return win.requestAnimationFrame(fn);
  return win.setTimeout(() => fn(Date.now()), 16) as unknown as number;
}
