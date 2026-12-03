import React, { useLayoutEffect, useRef, useState } from 'react';
import type { ReportPageSetup } from '../../types';
import { pageGeometry, reportContentStyle } from '../../lib/reportPage';

/**
 * The ONE scale wrapper for report surfaces (item 160). Content lays out at
 * the LOGICAL width (`budgetWidth`) and is transformed down/up to the physical
 * content box — print, preview, the designer canvas and the Call Sheet all use
 * the same recipe, so text wraps identically everywhere.
 *
 * `fixedHeight` = a paginated page (the logical budget); omitted = auto height
 * (the continuous designer sheet / Call Sheet page) — the wrapper measures the
 * rendered content so scale >100% never spills past the page card.
 */
const ReportScaledContent: React.FC<{
  setup: ReportPageSetup;
  /** Logical height for a paginated page; omitted = measure the content. */
  fixedHeight?: number;
  children: React.ReactNode;
}> = ({ setup, fixedHeight, children }) => {
  const geometry = pageGeometry(setup);
  const innerRef = useRef<HTMLDivElement>(null);
  const [autoHeight, setAutoHeight] = useState(0);
  const auto = fixedHeight == null;

  useLayoutEffect(() => {
    if (!auto) return;
    const el = innerRef.current;
    if (!el) return;
    const measure = () => setAutoHeight(el.offsetHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [auto]);

  const logicalHeight = fixedHeight ?? autoHeight;
  return (
    <div
      data-report-scale={geometry.setup.scale}
      style={{
        // The logical box can be wider than the physical page at scale <100%;
        // pin the outer wrapper to the content box and clip so the oversized
        // layout box never creates a scrollbar or spills into the margins.
        width: geometry.contentWidth,
        // Editor surfaces (designer / Call Sheet) draw a 1px outline exactly
        // on the content edge; clipping here shaved it off. Fixed pages
        // (preview/print) keep the hard content-box clip.
        overflow: auto ? 'visible' : 'hidden',
        ...(logicalHeight > 0 ? { height: logicalHeight * geometry.scale } : {}),
      }}
    >
      <div
        ref={innerRef}
        style={{
          ...reportContentStyle(setup),
          // Paginated pages fill their logical budget (the footer pins to the
          // page bottom); auto-height surfaces keep normal block flow so
          // existing margin collapsing is unchanged.
          ...(fixedHeight != null ? { height: fixedHeight, display: 'flex', flexDirection: 'column' } : {}),
        }}
      >
        {children}
      </div>
    </div>
  );
};

export default ReportScaledContent;
