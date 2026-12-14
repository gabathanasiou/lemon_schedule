import React from 'react';
import { ReportBlock, ReportDesign, ReportPageSetup } from '../../types';
import { ReportCtx, ReportPrintOptions, ReportScopeFilter } from '../../lib/reportData';
import { ReportFieldDef } from '../../lib/reportFields';
import { ReportChunkPage } from './ReportBlockView';
import { reportOutputSetup, pageGeometry, reportPageStyle, PAPER_SIZES } from '../../lib/reportPage';
import { paginateBlocks } from '../../lib/reportPagination';
import { useReportPaginator, ReportMeasureContainer } from './useReportPaginator';
import ReportScaledContent from './ReportScaledContent';
import { X } from 'lucide-react';

// Paginated preview — pages mirror print pagination exactly (same measured
// chunks). The card is the design's paper with its margins; content lays out at
// the LOGICAL box and the shared scale wrapper maps it to the physical content
// box (item 160). The preview is FINAL output (item 386): full schedule
// ribbons, the same scope/ribbon/orientation options as print/PDF, and no
// editor sampling (the designer canvas keeps its own sampling).

interface ReportPreviewProps {
  design: ReportDesign;
  ctx: ReportCtx;
  fieldMap: Record<string, ReportFieldDef>;
  scopeFilter?: ReportScopeFilter;
  /** Print-dialog draft options (item 386): ribbon overrides + orientation. */
  printOptions?: ReportPrintOptions;
  onExit: () => void;
  /** Inline pane mode (Day Manager live preview): light background, no exit
   *  chrome — the host owns the surrounding layout. */
  embedded?: boolean;
  /** Per-day call-sheet zone content (item 10) — overrides the template zone. */
  callSheetBlocks?: ReportBlock[];
}

export function reportMarginsSummary(margins: ReportPageSetup['margins']): string {
  const { top, right, bottom, left } = margins;
  if (top === right && top === bottom && top === left) return `${top} mm margins`;
  if (top === bottom && left === right) return `${top}/${left} mm margins`;
  return `${top}/${right}/${bottom}/${left} mm margins`;
}

/** Human-readable effective paper settings (item 386): paper · orientation ·
 *  margins · scale. Shared by the preview header and the print dialog. */
export function reportSetupSummary(setup: ReportPageSetup): string {
  const orientation = setup.orientation === 'landscape' ? 'Landscape' : 'Portrait';
  return `${PAPER_SIZES[setup.size].label} · ${orientation} · ${reportMarginsSummary(setup.margins)} · ${setup.scale}%`;
}

const ReportPreview: React.FC<ReportPreviewProps> = ({ design, ctx, fieldMap, scopeFilter, printOptions, onExit, embedded = false, callSheetBlocks }) => {
  const pages = React.useMemo(() => paginateBlocks(design.blocks || []), [design.blocks]);
  const setup = reportOutputSetup(design, printOptions);
  const geometry = pageGeometry(setup);
  const ribbonOverrides = printOptions?.ribbonOverrides;
  const measureRef = React.useRef<HTMLDivElement>(null);

  const { chunks, measured } = useReportPaginator({
    measureRef,
    pages,
    headerBlocks: design.header,
    footerBlocks: design.footer,
    headerSkipFirst: design.headerSkipFirst,
    footerSkipFirst: design.footerSkipFirst,
    setup,
    ctx,
    fieldMap,
    scopeFilter,
    ribbonOverrides,
    callSheetBlocks,
  });

  const pageCountText = chunks ? `${chunks.length} page${chunks.length !== 1 ? 's' : ''}` : '…';

  return (
    <div
      className={embedded ? 'flex-1 overflow-auto bg-zinc-100 p-4' : 'flex-1 overflow-auto bg-[var(--ui-input-bg)] p-8'}
      data-report-preview="true"
      data-report-preview-paper={setup.size}
      data-report-preview-orientation={setup.orientation}
      data-report-preview-scale={setup.scale}
    >
      {!embedded && (
        <div className="sticky top-0 z-20 mb-4 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              onClick={onExit}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs bg-[var(--ui-panel-bg)] border border-[color:var(--ui-card-border)] text-[color:var(--ui-text)] hover:text-[color:var(--ui-text-strong)]"
            >
              <X className="w-3.5 h-3.5" /> Exit Preview
            </button>
            <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs text-[color:var(--ui-text-faint)]">
              <span className="font-medium text-[color:var(--ui-text-muted)]" data-report-preview-output="final">Final preview</span>
              <span className="tabular-nums" data-report-preview-setup>{reportSetupSummary(setup)}</span>
              <span className="tabular-nums">{pageCountText}</span>
              <span>Esc also exits</span>
            </div>
          </div>
        </div>
      )}
      <div className="flex flex-col items-center gap-6" data-paginated={chunks ? 'true' : 'false'}>
        {chunks
          ? chunks.map((chunk, pi) => (
              <div
                key={pi}
                data-report-preview-page={pi}
                className={`report-page mx-auto bg-white relative ${embedded ? 'shadow-md border border-zinc-200' : 'shadow-2xl'}`}
                style={{
                  ...reportPageStyle(setup),
                  height: geometry.contentHeight + geometry.margins.top + geometry.margins.bottom,
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                {pi > 0 && (
                  <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[10px] text-[color:var(--ui-text-muted)]">Page {pi + 1}</span>
                )}
                <ReportScaledContent setup={setup} fixedHeight={geometry.budgetHeight}>
                  <ReportChunkPage
                    chunk={chunk}
                    ctx={ctx}
                    fieldMap={fieldMap}
                    scopeFilter={scopeFilter}
                    pageIndex={pi}
                    pageCount={chunks.length}
                    headerBlocks={design.header}
                    footerBlocks={design.footer}
                    ribbonOverrides={ribbonOverrides}
                    callSheetBlocks={callSheetBlocks}
                  />
                </ReportScaledContent>
              </div>
            ))
          : (
            <div className="flex flex-col items-center gap-3 py-24 text-[color:var(--ui-text-muted)]">
              <div className="w-6 h-6 border-2 border-[color:var(--ui-text-faint)] border-t-transparent rounded-full animate-spin" aria-hidden />
              <span className="text-xs">Paginating…</span>
            </div>
          )}
      </div>
      {!measured && <ReportMeasureContainer ref={measureRef} pages={pages} headerBlocks={design.header} footerBlocks={design.footer} headerSkipFirst={design.headerSkipFirst} footerSkipFirst={design.footerSkipFirst} setup={setup} ctx={ctx} fieldMap={fieldMap} scopeFilter={scopeFilter} ribbonOverrides={ribbonOverrides} callSheetBlocks={callSheetBlocks} />}
    </div>
  );
};

export default ReportPreview;
