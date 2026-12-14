/** Content inside a final paginated report page exceeded its logical box. */
export interface ReportPageOverflow {
  /** 1-based page number in the rendered report. */
  page: number;
  overflowPx: number;
}

/** Only absorb subpixel/serialization rounding noise; real clipping is larger. */
export const REPORT_PAGE_OVERFLOW_TOLERANCE_PX = 1;

/**
 * Inspect the rendered `.report-page` fixed-height inner logical boxes (the
 * child of `[data-report-scale]`). Blank structural pages have no scale box
 * and are ignored. Returns the first clipped page, if any.
 */
export function findReportPageOverflow(
  root: HTMLElement | null | undefined,
  tolerancePx = REPORT_PAGE_OVERFLOW_TOLERANCE_PX,
): ReportPageOverflow | null {
  if (!root) return null;
  const pages = Array.from(root.querySelectorAll<HTMLElement>('.report-page'));
  for (let i = 0; i < pages.length; i++) {
    const scaleBox = pages[i].querySelector<HTMLElement>('[data-report-scale]');
    const inner = scaleBox?.firstElementChild as HTMLElement | null | undefined;
    if (!inner) continue;
    const overflowPx = inner.scrollHeight - inner.clientHeight;
    if (overflowPx > tolerancePx) return { page: i + 1, overflowPx };
  }
  return null;
}

export function reportPageOverflowMessage(page: number): string {
  return `Page ${page} has content taller than the printable area. Reduce scale or split the block.`;
}

export class ReportPageOverflowError extends Error {
  readonly page: number;

  constructor(page: number) {
    super(reportPageOverflowMessage(page));
    this.name = 'ReportPageOverflowError';
    this.page = page;
  }
}
