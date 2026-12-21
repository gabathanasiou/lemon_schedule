import React from 'react';
import { useCurrentDocument } from '../lib/popoutTarget';

/** Shared inline Glide-overlay geometry for host-owned formula fields
 *  (`FormulaField` in Budget, `TimeField` call cells in the Day Manager).
 *  The kit `FormulaInput` owns the input core (wrap/auto-grow/caret/selection);
 *  the host owns this fixed, viewport-clamped overlay box: comfortable 240px
 *  start, grow with the draft up to a viewport-clamped max, then wrap inside
 *  the enlarged box (up to 6 lines). Pure geometry + DOM measuring; no
 *  formula/call-time business logic lives here. */

export const INLINE_MIN_WIDTH = 240;
export const INLINE_MAX_WIDTH = 600;
export const INLINE_VIEWPORT_MARGIN = 8;
export const INLINE_LINE_HEIGHT = 16;
export const INLINE_MAX_LINES = 6;
export const INLINE_PAD_TOP = 4;
export const INLINE_PAD_BOTTOM = 4;
export const INLINE_PAD_LEFT = 8;
export const INLINE_PAD_RIGHT = 28;
export const INLINE_PREFIX_WIDTH = 10;
export const INLINE_GAP = 4;
export const INLINE_RESERVED = INLINE_PAD_LEFT + INLINE_PAD_RIGHT + INLINE_PREFIX_WIDTH + INLINE_GAP;

export interface InlineCellBox {
  left: number;
  top: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
}

export interface FormulaInlineMeasurementInput {
  draft: string;
  placeholder?: string;
  absoluteMathMode: boolean;
  relativeBaseLabel?: string;
  /** `relativeEquation.left` when the relative ghost is shown, else null. */
  relativeEquationLeft: string | null;
  measure: (text: string) => number;
}

export interface FormulaInlineMeasurement {
  inlineInputMeasureText: string;
  equationMeasureText: string;
  absolutePlaceholderWidth: number;
  compactLeadingPx: number;
  compactInputTextPx: number;
}

/** Measure the texts/leading widths feeding the inline overlay box. Pure given
 *  the host's font `measure` callback. */
export function measureFormulaInlineLayout(input: FormulaInlineMeasurementInput): FormulaInlineMeasurement {
  const {
    draft, placeholder, absoluteMathMode, relativeBaseLabel, relativeEquationLeft, measure,
  } = input;
  const inlineInputMeasureText = absoluteMathMode && draft === '' ? (placeholder ?? '') : draft;
  const equationMeasureText = absoluteMathMode && relativeBaseLabel
    ? `${relativeBaseLabel} → ${draft || placeholder || ''}`
    : relativeEquationLeft !== null
      ? `${relativeEquationLeft} ${draft}`
      : draft;
  const absolutePlaceholderWidth = absoluteMathMode && relativeBaseLabel
    ? Math.ceil(measure(`${relativeBaseLabel} → ${placeholder || ''}`) + 24)
    : 0;
  const compactLeadingPx = absoluteMathMode && relativeBaseLabel
    ? measure(relativeBaseLabel) + INLINE_GAP + measure('→')
    : relativeEquationLeft !== null
      ? measure(relativeEquationLeft)
      : 0;
  const compactInputTextPx = measure(inlineInputMeasureText);
  return {
    inlineInputMeasureText,
    equationMeasureText,
    absolutePlaceholderWidth,
    compactLeadingPx,
    compactInputTextPx,
  };
}

export interface FormulaInlineGeometryInput {
  cell: InlineCellBox | null;
  viewportWidth: number;
  viewportHeight: number;
  /** Measured draft/equation text width (the legacy box width formula). */
  textPx: number;
  /** Measured leading content width for compact math (ghost/arrow/gaps). */
  compactLeadingPx: number;
  /** Measured input text width for compact math (draft or placeholder). */
  compactInputTextPx: number;
  relativeOperator: boolean;
  absoluteMathMode: boolean;
  absolutePlaceholderWidth: number;
  /** Measured outer box height once rendered (viewport clamping); null before. */
  boxHeight: number | null;
  /** Optional content-sized minimum width (hosts that must not start at the
   *  cell/240px width). Omitted keeps the Budget formula-box floor. */
  minWidth?: number;
}

export interface FormulaInlineGeometry {
  maxW: number;
  cellW: number;
  cellH: number;
  minW: number;
  compactMath: boolean;
  contentW: number;
  wrap: boolean;
  width: number;
  height: number;
  left: number;
  top: number;
}

export function computeFormulaInlineGeometry(input: FormulaInlineGeometryInput): FormulaInlineGeometry {
  const {
    cell, viewportWidth, viewportHeight, textPx, compactLeadingPx, compactInputTextPx,
    relativeOperator, absoluteMathMode, absolutePlaceholderWidth, boxHeight, minWidth,
  } = input;
  const maxW = Math.min(
    INLINE_MAX_WIDTH,
    Math.max(120, viewportWidth - INLINE_VIEWPORT_MARGIN * 2),
  );
  const cellW = cell?.width ?? minWidth ?? INLINE_MIN_WIDTH;
  const cellH = cell?.height ?? 24;
  const minW = minWidth !== undefined
    ? Math.min(maxW, Math.max(minWidth, 1))
    : Math.min(maxW, Math.max(INLINE_MIN_WIDTH, cellW));
  const compactMath = Boolean(relativeOperator || absoluteMathMode);
  const contentW = textPx + (compactMath ? 34 : INLINE_RESERVED) + 2;
  const wrap = contentW > maxW;
  let width: number;
  if (wrap) {
    width = maxW;
  } else if (compactMath) {
    const compactMinW = minWidth !== undefined
      ? Math.min(maxW, Math.max(minWidth, absolutePlaceholderWidth))
      : Math.min(maxW, Math.max(cellW, 72, absolutePlaceholderWidth));
    // Include the actual leading content plus the input's trailing book-button
    // clearance so compact math never clips the draft at its caret.
    const compactContentW = INLINE_PAD_LEFT
      + compactLeadingPx
      + (compactLeadingPx > 0 ? INLINE_GAP : 0)
      + compactInputTextPx
      + 4
      + INLINE_PAD_RIGHT;
    width = Math.min(
      maxW,
      Math.max(compactMinW, Math.ceil(Math.max(contentW, compactContentW))),
    );
  } else {
    width = Math.max(minW, Math.min(maxW, Math.ceil(contentW)));
  }
  const height = Math.max(cellH, boxHeight ?? (INLINE_LINE_HEIGHT + INLINE_PAD_TOP + INLINE_PAD_BOTTOM));
  const left = cell
    ? Math.max(
      INLINE_VIEWPORT_MARGIN,
      Math.min(cell.left, viewportWidth - INLINE_VIEWPORT_MARGIN - width),
    )
    : INLINE_VIEWPORT_MARGIN;
  const top = cell
    ? Math.max(
      INLINE_VIEWPORT_MARGIN,
      Math.min(cell.top, viewportHeight - INLINE_VIEWPORT_MARGIN - height),
    )
    : INLINE_VIEWPORT_MARGIN;
  return { maxW, cellW, cellH, minW, compactMath, contentW, wrap, width, height, left, top };
}

export interface UseFormulaInlineGeometryOptions {
  inline: boolean;
  /** The portaled overlay box (also the query root for the kit's input). */
  wrapperRef: React.RefObject<HTMLDivElement | null>;
  draft: string;
  placeholder?: string;
  relativeOperator?: '+' | '-' | '*' | '/' | null;
  absoluteMathMode?: boolean;
  relativeBaseLabel?: string;
  relativeEquationLeft: string | null;
  /** Optional content-sized minimum box width (see computeFormulaInlineGeometry). */
  minWidth?: number;
  /** Run once when the measured overlay is ready for focus. */
  onReady(): void;
}

export interface UseFormulaInlineGeometryResult {
  overlayMarkerRef: React.RefObject<HTMLDivElement | null>;
  inlineCell: InlineCellBox | null;
  inlineGeometry: FormulaInlineGeometry | null;
}

/** Host-side inline Glide-overlay measurement: cell box tracking (marker),
 *  viewport clamping, canvas text measurement and box-height observation.
 *  The box geometry itself is pure (this module). Shared by Budget
 *  `FormulaField` and Day Manager call-time `TimeField` inline cells. */
export function useFormulaInlineGeometry({
  inline, wrapperRef, draft, placeholder, relativeOperator, absoluteMathMode,
  relativeBaseLabel, relativeEquationLeft, minWidth, onReady,
}: UseFormulaInlineGeometryOptions): UseFormulaInlineGeometryResult {
  const doc = useCurrentDocument();
  const overlayMarkerRef = React.useRef<HTMLDivElement>(null);
  const inlineCellElRef = React.useRef<HTMLElement | null>(null);
  const measureCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const focusedOnceRef = React.useRef(false);
  const onReadyRef = React.useRef(onReady);
  onReadyRef.current = onReady;
  const [inlineCell, setInlineCell] = React.useState<InlineCellBox | null>(null);
  const [inlineBoxHeight, setInlineBoxHeight] = React.useState<number | null>(null);

  const measureInlineTextWidth = (text: string): number => {
    const fallback = Math.max(1, text.length) * 7.2;
    if (!inline || typeof document === 'undefined') return fallback;
    const canvas = measureCanvasRef.current ?? (measureCanvasRef.current = document.createElement('canvas'));
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallback;
    const el = wrapperRef.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea') ?? null;
    const style = el ? getComputedStyle(el) : null;
    ctx.font = style
      ? `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      : '12px ui-sans-serif, system-ui, sans-serif';
    const width = ctx.measureText(text || 'M').width;
    return Number.isFinite(width) && width > 0 ? width : fallback;
  };

  const measurement = inline ? measureFormulaInlineLayout({
    draft,
    placeholder,
    absoluteMathMode: Boolean(absoluteMathMode),
    relativeBaseLabel,
    relativeEquationLeft,
    measure: measureInlineTextWidth,
  }) : null;
  const inlineVW = inlineCell?.viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1024);
  const inlineVH = inlineCell?.viewportHeight ?? (typeof window !== 'undefined' ? window.innerHeight : 768);
  const inlineGeometry = inline && measurement
    ? computeFormulaInlineGeometry({
      cell: inlineCell,
      viewportWidth: inlineVW,
      viewportHeight: inlineVH,
      textPx: measureInlineTextWidth(measurement.equationMeasureText),
      compactLeadingPx: measurement.compactLeadingPx,
      compactInputTextPx: measurement.compactInputTextPx,
      relativeOperator: Boolean(relativeOperator),
      absoluteMathMode: Boolean(absoluteMathMode),
      absolutePlaceholderWidth: measurement.absolutePlaceholderWidth,
      boxHeight: inlineBoxHeight,
      minWidth,
    })
    : null;

  const measureInlineCell = React.useCallback(() => {
    if (!inline) return;
    const root = overlayMarkerRef.current;
    if (!root) return;
    if (!inlineCellElRef.current) {
      const clip = root.closest('.gdg-clip-region');
      inlineCellElRef.current = (clip?.parentElement as HTMLElement | null) ?? root.parentElement;
    }
    const cellEl = inlineCellElRef.current;
    if (!cellEl) return;
    const rect = cellEl.getBoundingClientRect();
    const win = doc?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    const viewportWidth = win?.innerWidth ?? Math.max(rect.right + 8, 240);
    const viewportHeight = win?.innerHeight ?? Math.max(rect.bottom + 8, 120);
    setInlineCell(prev => {
      if (prev
        && Math.abs(prev.left - rect.left) < 0.5
        && Math.abs(prev.top - rect.top) < 0.5
        && Math.abs(prev.width - rect.width) < 0.5
        && Math.abs(prev.height - rect.height) < 0.5
        && prev.viewportWidth === viewportWidth
        && prev.viewportHeight === viewportHeight) return prev;
      return { left: rect.left, top: rect.top, width: rect.width, height: rect.height, viewportWidth, viewportHeight };
    });
  }, [inline, doc]);

  React.useLayoutEffect(() => {
    if (!inline) return;
    measureInlineCell();
    const win = doc?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    if (!win) return;
    const schedule = () => measureInlineCell();
    win.addEventListener('resize', schedule);
    win.visualViewport?.addEventListener('resize', schedule);
    win.visualViewport?.addEventListener('scroll', schedule);
    const onScroll = (event: Event) => {
      const root = wrapperRef.current;
      if (root && event.target instanceof Node && root.contains(event.target)) return;
      schedule();
    };
    win.document.addEventListener('scroll', onScroll, true);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && inlineCellElRef.current) {
      ro = new ResizeObserver(schedule);
      ro.observe(inlineCellElRef.current);
    }
    return () => {
      win.removeEventListener('resize', schedule);
      win.visualViewport?.removeEventListener('resize', schedule);
      win.visualViewport?.removeEventListener('scroll', schedule);
      win.document.removeEventListener('scroll', onScroll, true);
      ro?.disconnect();
    };
  }, [inline, doc, measureInlineCell, wrapperRef]);

  // Track the portaled box height so the viewport clamp stays accurate as the
  // kit textarea grows up to 6 lines.
  React.useLayoutEffect(() => {
    if (!inline) return;
    const el = wrapperRef.current;
    if (!el) return;
    const measure = () => {
      const next = el.getBoundingClientRect().height;
      if (next > 0) setInlineBoxHeight(prev => (prev !== null && Math.abs(prev - next) < 0.5 ? prev : next));
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    }
    return () => ro?.disconnect();
  }, [inline, wrapperRef]);

  // Take focus once measured/visible and select the whole expression so typing
  // replaces it.
  React.useLayoutEffect(() => {
    if (!inline || !inlineCell || focusedOnceRef.current) return;
    focusedOnceRef.current = true;
    onReadyRef.current();
  }, [inline, inlineCell]);

  return { overlayMarkerRef, inlineCell, inlineGeometry };
}
