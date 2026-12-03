import { useLayoutEffect, useState, type RefObject } from 'react';
import { REPORT_PAGE_METRICS } from './reportStyle';

/** The inner (padding-box) width of a report table container before it has
 *  been measured: the page's content width minus the container's left border.
 *  Print and preview expose the exact page content width, so the very first
 *  render is already correct there; the designer's block cards and nested
 *  columns are narrower and get corrected by the ResizeObserver.
 *
 *  Item 160 Phase 3 replaces the orientation fallback with the design's actual
 *  `pageGeometry(setup).contentWidth` (paper + margins + scale); the measured
 *  `clientWidth` already overrides it in every mounted surface. */
export function reportTableFallbackWidth(
  pageSize: 'portrait' | 'landscape' | undefined,
  border: string,
): number {
  const contentWidth = REPORT_PAGE_METRICS[pageSize ?? 'portrait'].contentWidth;
  return Math.max(1, contentWidth - (border === 'none' ? 0 : 1));
}

/** Measured inner width for a `.report-table-cols` container. `clientWidth`
 *  excludes the container border and is already an integer, which is exactly
 *  what `integerColumnWidths` needs: the cells' border-box widths can then sum
 *  to the content box with no fractional edges. */
export function useReportTableInnerWidth(
  ref: RefObject<HTMLElement | null>,
  pageSize: 'portrait' | 'landscape' | undefined,
  border: string,
): number {
  const [width, setWidth] = useState(() => reportTableFallbackWidth(pageSize, border));
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const next = el.clientWidth;
      if (next > 0) setWidth(next);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}
