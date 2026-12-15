import React, { useMemo } from 'react';
import { Project, ScheduleVersion, CalendarVersion, ReportBlock, ReportDesign } from '../../types';
import { buildReportCtx, costReportScopeFromDesign, ReportDaybreakData, ReportScopeFilter, ReportPrintOptions } from '../../lib/reportData';
import { reportedDaysForScope, reportedScopeFromOutput, reportedScopeKeyOf } from '../../lib/reportReportedScope';
import { getReportFieldMap } from '../../lib/reportFields';
import { ReportChunkPage } from './ReportBlockView';
import { paginateBlocks } from '../../lib/reportPagination';
import { BASE_PRINT_RESET } from '../print/shared/basePrintCss';
import { reportOutputSetup, pageCss, pageGeometry } from '../../lib/reportPage';
import { useReportPaginator, ReportMeasureContainer } from './useReportPaginator';
import ReportScaledContent from './ReportScaledContent';

interface ReportPrintProps {
  project: Project;
  version: ScheduleVersion;
  calendarVersion: CalendarVersion;
  design: ReportDesign;
  daybreak: ReportDaybreakData;
  scopeFilter?: ReportScopeFilter;
  printOptions?: ReportPrintOptions;
  /** Per-day call-sheet zone content (item 10). */
  callSheetBlocks?: ReportBlock[];
  onReady?: () => void;
}

const ReportPrint: React.FC<ReportPrintProps> = ({ project, version, calendarVersion, design, daybreak, scopeFilter, printOptions, callSheetBlocks, onReady }) => {
  const costScope = useMemo(() => costReportScopeFromDesign(design), [design]);
  const effectiveReportedScope = reportedScopeFromOutput(design, scopeFilter, printOptions);
  const reportedScopeKey = reportedScopeKeyOf(effectiveReportedScope);
  const reportedDays = useMemo(
    () => reportedDaysForScope(project, effectiveReportedScope),
    // `reportedScopeKey` captures every field of the scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, reportedScopeKey],
  );
  const ctx = useMemo(
    () => buildReportCtx(project, version, calendarVersion, daybreak, scopeFilter?.budget, costScope, reportedDays),
    [project, version, calendarVersion, daybreak, scopeFilter?.budget, costScope, reportedDays],
  );
  const fieldMap = useMemo(() => getReportFieldMap(project), [project]);
  // The dialog's page control overrides the ORIENTATION for this one run only;
  // margins/scale/paper always come from the design (item 160).
  const setup = reportOutputSetup(design, printOptions);
  const geometry = pageGeometry(setup);
  const pages = useMemo(() => paginateBlocks(design.blocks || []), [design.blocks]);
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
    ribbonOverrides: printOptions?.ribbonOverrides,
    callSheetBlocks,
    onReady,
  });

  const css = `
${BASE_PRINT_RESET}
${pageCss(setup)}
.report-root {
  font-family: Helvetica, sans-serif;
  color: #000;
  /* The measured print surface is PAPER: always a white page, even when the
     app chrome is dark (otherwise the cover/title text is dark-on-dark on
     screen before the print dialog opens). */
  background: #fff;
  min-height: 100vh;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
/* The content box: one measured page per sheet (item 160). Overflow is
   clipped so a scaled logical box can never spill onto the next sheet. */
.report-page {
  display: flex;
  flex-direction: column;
  width: ${geometry.contentWidth}px;
  height: ${geometry.contentHeight}px;
  margin: 0 auto;
  overflow: hidden;
}
.report-page-footer { margin-top: auto; padding-top: 8pt; }
.report-page-header { margin-bottom: 8pt; }
`;

  return (
    <div>
      <style>{css}</style>
      <div className="report-root" data-paginated={chunks ? 'true' : 'false'}>
        {chunks ? (
          <div style={{ width: geometry.contentWidth, margin: '0 auto' }}>
            {chunks.map((chunk, pi) => (
              <div key={pi} className="report-page" style={pi > 0 ? { pageBreakBefore: 'always', breakBefore: 'page' } : undefined}>
                {chunk.body.length === 0
                  ? <div style={{ height: 1 }} aria-hidden />
                  : (
                    <ReportScaledContent setup={setup} fixedHeight={geometry.budgetHeight}>
                      <ReportChunkPage chunk={chunk} ctx={ctx} fieldMap={fieldMap} scopeFilter={scopeFilter} pageIndex={pi} pageCount={chunks.length} headerBlocks={design.header} footerBlocks={design.footer} ribbonOverrides={printOptions?.ribbonOverrides} callSheetBlocks={callSheetBlocks} />
                    </ReportScaledContent>
                  )}
              </div>
            ))}
          </div>
        ) : null}
      </div>
      {!measured && <ReportMeasureContainer ref={measureRef} pages={pages} headerBlocks={design.header} footerBlocks={design.footer} headerSkipFirst={design.headerSkipFirst} footerSkipFirst={design.footerSkipFirst} setup={setup} ctx={ctx} fieldMap={fieldMap} scopeFilter={scopeFilter} ribbonOverrides={printOptions?.ribbonOverrides} previewLimit={false} callSheetBlocks={callSheetBlocks} />}
    </div>
  );
};

export default ReportPrint;