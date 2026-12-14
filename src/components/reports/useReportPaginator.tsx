import React, { useLayoutEffect, useRef, useState } from 'react';
import { ReportBlock, ReportPageSetup } from '../../types';
import { ReportCtx, ReportScopeFilter, RibbonPrintOptions, scopedDayItem } from '../../lib/reportData';
import { ReportFieldDef } from '../../lib/reportFields';
import { PageChunk, splittableKind } from '../../lib/reportPagination';
import { pageGeometry } from '../../lib/reportPage';
import { blockGapMargin } from './reportStyle';
import { ReportBlockView } from './ReportBlockView';
import { computeChunks } from './reportPaginatorChunks';

// Measured pagination for reports. The structural pages from paginateBlocks
// (top-level pageBreak splits) are rendered offscreen for measurement
// (ReportMeasureContainer), element heights are read from the real engine's
// layout, and content is split into page-sized chunks. Both print and preview
// render the SAME chunks, so the preview always equals the print
// (reportPagination.md rule 7).
//
// A `pageBreak` block ANYWHERE in the render is a hard chunk boundary: the
// block renders a zero-height `data-rm-pagebreak` marker, the walker emits a
// `break` unit for it, and fillPages closes the current page there (a break at
// the START of a page is a no-op — items that render nothing produce no pages).
// Containers that cannot be sliced (columns/callSheetEdit) get `breakBefore`:
// the whole container starts a new page when it contains a break.
//
// Granularity (universal):
//  - whole blocks keep together (move to the next page when they don't fit);
//  - repeat/relative items dissolve into their CHILDREN (whole blocks, split
//    ribbons between strips, split tables between rows repeating the header,
//    split nested repeats between items) — items fill pages contiguously;
//  - tables split between ROWS, repeating the column header on continuation
//    pages (classic "thead repeats" behavior);
//  - ribbons split between STRIPS/note/break/daybreak units — never mid-strip;
//  - day boxes split between strips, dropping the box border on fragments;
//  - oversized text blocks / table rows expand into measured flow slices
//    (reportFlow); remaining indivisible units stay put and overflow.

interface PaginatorParams {
  measureRef: React.RefObject<HTMLDivElement | null>;
  pages: ReportBlock[][];
  headerBlocks?: ReportBlock[];
  footerBlocks?: ReportBlock[];
  headerSkipFirst?: boolean;
  footerSkipFirst?: boolean;
  /** Page geometry (item 160) — the paginator measures at the LOGICAL width
   *  and budgets the LOGICAL height (`content / scale`). */
  setup: ReportPageSetup;
  ctx: ReportCtx;
  fieldMap: Record<string, ReportFieldDef>;
  scopeFilter?: ReportScopeFilter;
  ribbonOverrides?: Record<string, RibbonPrintOptions>;
  previewLimit?: boolean;
  callSheetBlocks?: ReportBlock[];
  onReady?: () => void;
}

/** Bounded wait for embedded image intrinsic sizes before measurement.
 *  Only unresolved embedded images (data:image/...) block; already-loaded,
 *  broken (complete + zero natural size), image-free and remote map-tile
 *  images do not. Errors/timeouts settle cleanly so measurement always proceeds
 *  and export can report its own decisive image error. */
const EMBEDDED_IMAGE_WAIT_MS = 10_000;

function waitForEmbeddedImages(root: HTMLElement): { promise: Promise<void>; cancel: () => void } | null {
  const pending = Array.from(root.querySelectorAll<HTMLImageElement>('img')).filter((img) => {
    const src = (img.getAttribute('src') || '').trim();
    if (!/^data:image\//i.test(src)) return false;
    if (img.complete) return false;
    return !(img.naturalWidth > 0 && img.naturalHeight > 0);
  });
  if (pending.length === 0) return null;
  let settled = false;
  let remaining = pending.length;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cleanups: Array<() => void> = [];
  let resolveWait!: () => void;
  const cleanup = () => {
    for (const off of cleanups) off();
    cleanups.length = 0;
    if (timer !== undefined) clearTimeout(timer);
  };
  const finish = () => {
    if (settled) return;
    settled = true;
    cleanup();
    resolveWait();
  };
  const promise = new Promise<void>((resolve) => {
    resolveWait = resolve;
    timer = setTimeout(finish, EMBEDDED_IMAGE_WAIT_MS);
    for (const img of pending) {
      let done = false;
      const settle = () => {
        if (done || settled) return;
        done = true;
        remaining -= 1;
        if (remaining <= 0) finish();
      };
      const onLoad = () => {
        if (typeof img.decode === 'function') img.decode().then(settle, settle);
        else settle();
      };
      const onError = () => settle();
      img.addEventListener('load', onLoad, { once: true });
      img.addEventListener('error', onError, { once: true });
      cleanups.push(() => {
        img.removeEventListener('load', onLoad);
        img.removeEventListener('error', onError);
      });
      if (img.complete) {
        if (img.naturalWidth > 0 && typeof img.decode === 'function') img.decode().then(settle, settle);
        else settle();
      } else if (typeof img.decode === 'function') {
        img.decode().then(settle, settle);
      }
    }
  });
  return { promise, cancel: finish };
}

/** Offscreen render of the structural pages. Heights are read from here in a
 *  layout effect; it must stay in the DOM while the chunks are displayed. */
export const ReportMeasureContainer = React.forwardRef<HTMLDivElement, {
  pages: ReportBlock[][];
  headerBlocks?: ReportBlock[];
  footerBlocks?: ReportBlock[];
  headerSkipFirst?: boolean;
  footerSkipFirst?: boolean;
  setup: ReportPageSetup;
  ctx: ReportCtx;
  fieldMap: Record<string, ReportFieldDef>;
  scopeFilter?: ReportScopeFilter;
  ribbonOverrides?: Record<string, RibbonPrintOptions>;
  previewLimit?: boolean;
  callSheetBlocks?: ReportBlock[];
}>((props, ref) => {
  const { pages, headerBlocks, footerBlocks, setup, ctx, fieldMap, scopeFilter, ribbonOverrides, previewLimit, callSheetBlocks } = props;
  const geometry = pageGeometry(setup);
  // Mirror ReportChunkPage exactly (measurement must match the render):
  // a call-sheet page resolves against its single scoped day (roadmap 380).
  // ITEM only — ancestors would scene-scope a `days` repeat (empty-day drop).
  const zoneItem = callSheetBlocks ? scopedDayItem(ctx, scopeFilter) : undefined;
  const zoneProps = zoneItem ? { item: zoneItem, parentCollection: 'days' as const } : {};
  return (
    <div ref={ref} aria-hidden data-rm-container="true" style={{ position: 'absolute', left: -99999, top: 0, width: geometry.budgetWidth, visibility: 'hidden', pointerEvents: 'none' }}>
      {pages.map((items, pi) => (
        <div key={pi} className="rm-page" data-rm-page={pi}>
          {headerBlocks && headerBlocks.length > 0 && (
            <div className="rm-header-zone" style={{ marginBottom: '8pt' }}>
              {headerBlocks.map((b, i) => (
                <div key={b.id} className="rm-block" data-rm-kind="block" data-rm-block-id={b.id} style={{ marginTop: blockGapMargin(b, i === 0) }}>
                  <ReportBlockView block={b} ctx={ctx} fieldMap={fieldMap} scopeFilter={scopeFilter} aux={{ pageIndex: pi, pageCount: pages.length, callSheetBlocks }} previewLimit={previewLimit} ribbonOverrides={ribbonOverrides} {...zoneProps} />
                </div>
              ))}
            </div>
          )}
          <div className="rm-body">
            {items.map((it, k) => (
              <div key={it.id} className="rm-block" data-rm-kind={splittableKind(it.type)} data-rm-block-id={it.id} data-rm-gap={it.type === 'repeat' ? (it.gap ?? 8) : 0} data-rm-title-repeat={it.titleRepeat ? '1' : undefined} data-rm-header-repeat={it.repeatHeader === false ? '0' : undefined} style={{ marginTop: blockGapMargin(it, k === 0) }}>
                <ReportBlockView block={it} ctx={ctx} fieldMap={fieldMap} scopeFilter={scopeFilter} aux={{ pageIndex: pi, pageCount: pages.length, callSheetBlocks }} previewLimit={previewLimit} ribbonOverrides={ribbonOverrides} {...zoneProps} />
              </div>
            ))}
          </div>
          {footerBlocks && footerBlocks.length > 0 && (
            <div className="rm-footer-zone" style={{ paddingTop: "8pt" }}>
              {footerBlocks.map((b, i) => (
                <div key={b.id} className="rm-block" data-rm-kind="block" data-rm-block-id={b.id} style={{ marginTop: blockGapMargin(b, i === 0) }}>
                  <ReportBlockView block={b} ctx={ctx} fieldMap={fieldMap} scopeFilter={scopeFilter} aux={{ pageIndex: pi, pageCount: pages.length, callSheetBlocks }} previewLimit={previewLimit} ribbonOverrides={ribbonOverrides} {...zoneProps} />
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
});
ReportMeasureContainer.displayName = 'ReportMeasureContainer';

/** Measures content and returns the page chunks. `chunks` is null until the
 *  measurement layout effect has run (print must wait for it via onReady).
 *  `measured` turns true once the chunks are computed — callers unmount the
 *  measurement container then, so the hidden DOM (and its text) never
 *  pollutes the rendered pages. */
export function useReportPaginator({
  measureRef,
  pages,
  headerBlocks,
  footerBlocks,
  headerSkipFirst,
  footerSkipFirst,
  setup,
  ctx,
  fieldMap,
  scopeFilter,
  ribbonOverrides,
  previewLimit,
  callSheetBlocks,
  onReady,
}: PaginatorParams): { chunks: PageChunk[] | null; measured: boolean } {
  // Geometry is part of the memo signature: paper/orientation, margins, scale
  // and the resulting logical box all re-measure (item 160).
  const geometry = pageGeometry(setup);
  const [measuredState, setMeasuredState] = useState<{ sig: string; chunks: PageChunk[] } | null>(null);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const sig = JSON.stringify([
    pages, headerBlocks ?? null, footerBlocks ?? null, ctx, fieldMap, scopeFilter, ribbonOverrides, headerSkipFirst, footerSkipFirst, previewLimit, callSheetBlocks,
    setup.size, setup.orientation, setup.margins, setup.scale, geometry.budgetWidth, geometry.budgetHeight,
  ]);
  // One measured state tied to the signature: chunks from an older signature
  // are never exposed (callers re-mount the measurement container instead).
  const current = measuredState?.sig === sig ? measuredState : null;
  const chunks = current ? current.chunks : null;
  const measured = current !== null;
  const readySigRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (measured) return;
    const el = measureRef.current;
    if (!el) return;
    let cancelled = false;
    const commit = () => {
      if (cancelled) return;
      const next = computeChunks(el, pages, !!headerSkipFirst, !!footerSkipFirst, geometry.budgetHeight);
      // Always commit the fresh measurement: the signature already covers all
      // inputs (including same-length text edits in sliced flow nodes).
      setMeasuredState({ sig, chunks: next });
    };
    const wait = waitForEmbeddedImages(el);
    if (!wait) {
      commit();
      return;
    }
    void wait.promise.then(commit);
    return () => {
      cancelled = true;
      wait.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, measured]);

  React.useEffect(() => {
    if (!chunks || readySigRef.current === sig) return;
    readySigRef.current = sig;
    onReadyRef.current?.();
  }, [chunks, sig]);

  return { chunks, measured };
}
