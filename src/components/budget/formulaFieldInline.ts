/** Budget `FormulaField`'s inline Glide-overlay box recipes. Geometry lives in
 *  the shared `formulaInlineOverlay.ts` (also used by Day Manager TimeField
 *  call cells). */

import type { CSSProperties } from 'react';
import { INLINE_LINE_HEIGHT, INLINE_PAD_RIGHT } from '../formulaInlineOverlay';

export {
  INLINE_MIN_WIDTH,
  INLINE_MAX_WIDTH,
  INLINE_VIEWPORT_MARGIN,
  INLINE_LINE_HEIGHT,
  INLINE_MAX_LINES,
  INLINE_PAD_TOP,
  INLINE_PAD_BOTTOM,
  INLINE_PAD_LEFT,
  INLINE_PAD_RIGHT,
  INLINE_PREFIX_WIDTH,
  INLINE_GAP,
  INLINE_RESERVED,
  measureFormulaInlineLayout,
  computeFormulaInlineGeometry,
  type InlineCellBox,
  type FormulaInlineMeasurementInput,
  type FormulaInlineMeasurement,
  type FormulaInlineGeometryInput,
  type FormulaInlineGeometry,
} from '../formulaInlineOverlay';

/** Input class/style recipes for the inline Glide overlay core. */
export function formulaInlineInputClassName(hasHighlight: boolean): string {
  return `min-w-0 bg-transparent border-0 outline-none p-0 font-sans text-[12px] leading-[16px] text-[color:var(--gdg-text-dark,#18181b)] placeholder:text-[color:var(--gdg-text-light,#a1a1aa)]${hasHighlight ? ' selection:bg-[rgba(59,130,246,0.35)]' : ''}`;
}

export function formulaFieldInputClassName(inline: boolean, hasHighlight: boolean): string {
  return inline
    ? formulaInlineInputClassName(hasHighlight)
    : `w-full pr-8 font-sans${hasHighlight ? ' selection:bg-[rgba(59,130,246,0.35)]' : ''}`;
}

export function formulaInlineInputStyle(): CSSProperties {
  return {
    textAlign: 'left',
    padding: 0,
    paddingRight: INLINE_PAD_RIGHT,
    margin: 0,
    background: 'transparent',
    border: 'none',
    outline: 'none',
    boxShadow: 'none',
    resize: 'none',
    width: '100%',
    fontSize: 12,
    lineHeight: `${INLINE_LINE_HEIGHT}px`,
    color: 'var(--gdg-text-dark,#18181b)',
    caretColor: 'var(--gdg-text-dark,#18181b)',
    overflowWrap: 'anywhere',
    wordBreak: 'break-word',
  };
}

export function formulaInlineRootStyle({
  geometry, visible, absoluteMathMode, relativeOperator,
}: {
  geometry: import('../formulaInlineOverlay').FormulaInlineGeometry;
  visible: boolean;
  absoluteMathMode?: boolean;
  relativeOperator?: string | null;
}): CSSProperties {
  return {
    position: 'fixed',
    left: geometry.left,
    top: geometry.top,
    width: geometry.width,
    maxWidth: geometry.maxW,
    minHeight: geometry.cellH,
    visibility: visible ? 'visible' : 'hidden',
    zIndex: 20,
    padding: `${4}px 0 ${4}px ${8}px`,
    boxSizing: 'border-box',
    display: 'flex',
    alignItems: 'center',
    transition: 'box-shadow 180ms ease-out, background-color 180ms ease-out',
    background: 'var(--gdg-bg-cell, #fff)',
    borderRadius: 3,
    boxShadow: absoluteMathMode
      ? '0 0 0 1px #059669, 0 6px 16px rgba(0, 0, 0, 0.18)'
      : relativeOperator
        ? '0 0 0 1px #d97706, 0 6px 16px rgba(0, 0, 0, 0.18)'
        : '0 0 0 1px var(--gdg-accent-color, #2563eb), 0 6px 16px rgba(0, 0, 0, 0.18)',
  };
}
