import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FormulaInput } from '@gabriel/ui-kit';
import { useCurrentDocument, useCurrentWindow } from '../lib/popoutTarget';
import { useTouchMode } from '../lib/useMarquee';
import { swallowNextClick } from '../lib/swallowNextClick';
import { isImeConfirm } from '../lib/keys';
import {
  formatScheduleDuration,
  planScheduleDurationEdit,
  scheduleDurationCommitError,
  type ScheduleDurationPlan,
} from '../lib/scheduleDurationEdit';
import { DurationKeypadSurface } from './DurationKeypad';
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

function shortErrorLabel(plan: ScheduleDurationPlan): string {
  if (plan.status === 'incomplete') return '…';
  const code = plan.error?.code;
  if (code === 'negative-duration') return 'Negative';
  if (code === 'zero-divisor') return '÷ 0';
  if (code === 'date-time-unit' || code === 'unsupported-operator' || code === 'unsupported-operand') return 'Invalid';
  return 'Invalid';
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
  const activePreviewText = commitError
    ? 'Not saved'
    : plan.ok
      ? formatScheduleDuration(activeValue ?? 0)
      : shortErrorLabel(plan);
  const activePreviewError = !!commitError || !plan.ok;
  const activePreviewTitle = commitError || plan.error?.message || '';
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
    const gap = 4;
    const padX = 4;
    const baseW = Math.max(24, Math.ceil(anchorRect.width));
    const baseH = Math.max(16, Math.ceil(anchorRect.height));
    const draftWidth = measureText(currentDocument, draft, font) + padX * 2 + 2;
    const maxInputW = Math.max(baseW, viewport.width - margin * 2);
    let inputW = Math.min(Math.max(baseW, Math.ceil(draftWidth)), maxInputW);
    let inputLeft = Math.max(margin, Math.min(anchorRect.left, viewport.width - margin - inputW));
    let previewLeft: number | null = null;
    let previewW = 0;
    if (previewVisible) {
      const previewWidth = Math.max(24, Math.ceil(measureText(currentDocument, activePreviewText, font) + 10));
      previewW = Math.min(previewWidth, Math.max(24, viewport.width - margin * 2));
      const rightSpace = viewport.width - margin - (inputLeft + inputW + gap);
      const leftSpace = inputLeft - gap - margin;
      if (rightSpace >= previewW) {
        previewLeft = inputLeft + inputW + gap;
      } else if (leftSpace >= previewW) {
        previewLeft = inputLeft - gap - previewW;
      } else {
        const preferLeft = leftSpace >= rightSpace;
        const available = preferLeft ? leftSpace : rightSpace;
        const reserved = Math.min(previewW, Math.max(16, available));
        inputW = Math.max(Math.min(baseW, viewport.width - margin * 2), Math.min(inputW, viewport.width - margin * 2 - gap - reserved));
        inputLeft = Math.max(margin, Math.min(anchorRect.left, viewport.width - margin - inputW));
        if (preferLeft) {
          previewW = Math.min(previewW, Math.max(16, inputLeft - gap - margin));
          previewLeft = Math.max(margin, inputLeft - gap - previewW);
        } else {
          previewW = Math.min(previewW, Math.max(16, viewport.width - margin - (inputLeft + inputW + gap)));
          previewLeft = Math.min(viewport.width - margin - previewW, inputLeft + inputW + gap);
        }
      }
    }
    return {
      input: { left: inputLeft, top: anchorRect.top, width: inputW, height: baseH },
      preview: previewLeft === null ? null : { left: previewLeft, top: anchorRect.top, width: previewW, height: baseH },
    };
  }, [activePreviewText, currentDocument, draft, isTouch, metrics, previewVisible]);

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

  const editorStyle = metrics.anchorRect && layout ? {
    position: 'fixed' as const,
    left: layout.input.left,
    top: layout.input.top,
    width: layout.input.width,
    height: layout.input.height,
    zIndex: 10020,
    fontFamily: metrics.font.family,
    fontSize: metrics.font.size,
    fontWeight: metrics.font.weight,
    lineHeight: metrics.font.lineHeight,
    textAlign: metrics.font.align,
    color: 'var(--ui-text-strong)',
    background: 'var(--ui-panel-bg)',
    boxShadow: activePreviewError || commitError
      ? '0 0 0 1.5px #dc2626, 0 4px 14px rgba(0,0,0,0.12)'
      : '0 0 0 1.5px var(--ui-accent-500, #2563eb), 0 4px 14px rgba(0,0,0,0.12)',
    boxSizing: 'border-box' as const,
    display: 'flex',
    alignItems: 'stretch',
  } : null;

  const previewStyle = metrics.anchorRect && layout?.preview ? {
    position: 'fixed' as const,
    left: layout.preview.left,
    top: layout.preview.top,
    width: layout.preview.width,
    height: layout.preview.height,
    zIndex: 10020,
    fontFamily: metrics.font.family,
    fontSize: metrics.font.size,
    fontWeight: 600,
    lineHeight: metrics.font.lineHeight,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '0 4px',
    boxSizing: 'border-box' as const,
    whiteSpace: 'nowrap' as const,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    background: activePreviewError
      ? 'color-mix(in srgb, #dc2626 12%, var(--ui-panel-bg))'
      : 'color-mix(in srgb, var(--ui-accent-500, #2563eb) 14%, var(--ui-panel-bg))',
    color: activePreviewError ? '#dc2626' : 'var(--ui-text-strong)',
    boxShadow: activePreviewError
      ? '0 0 0 1px #dc2626'
      : '0 0 0 1px color-mix(in srgb, var(--ui-accent-500, #2563eb) 45%, transparent)',
    borderRadius: 2,
  } : null;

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
            onEntryTrigger={() => { mathEntryRef.current = true; }}
            autoFocus
            ariaLabel={session.ariaLabel}
            commitOnTab
            containEscape
            showPreview={false}
            blockCommitOnError={false}
            className="schedule-duration-formula h-full w-full"
            inputClassName="schedule-duration-editor-input"
            panelWidth="min(320px, calc(100vw - 16px))"
          />
        </div>
      )}
      {previewStyle && (
        <div
          data-duration-active-preview
          data-duration-error={activePreviewError ? 'true' : undefined}
          role={activePreviewError || commitError ? 'alert' : 'status'}
          title={activePreviewTitle}
          className="tabular-nums"
          style={previewStyle}
          onPointerDown={(e) => e.preventDefault()}
        >
          {activePreviewText}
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
