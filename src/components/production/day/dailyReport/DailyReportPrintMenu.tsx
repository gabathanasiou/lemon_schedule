import React, { useMemo, useState } from 'react';
import { FileChartColumn, History, Printer, RotateCcw, Save } from 'lucide-react';
import type { DailyReport, Project, ReportDesign } from '../../../../types';
import { reportDesignMenuLabel } from '../../../../lib/budget/reportDesignNames';
import type { ReportedScope } from '../../../../lib/reportedDays';
import { payrollReviewDesign, reportedDayDesign } from '../../../../lib/reportedTemplates';
import Button from '../../../Button';
import DropdownMenu from '../../../DropdownMenu';
import DropdownItem from '../../../DropdownItem';
import DropdownDivider from '../../../DropdownDivider';
import DropdownSubmenu from '../../../DropdownSubmenu';

export interface DailyReportPrintMenuProps {
  project: Project;
  report: DailyReport;
  onPrintDesign?: (design: ReportDesign) => void;
  onSaveDesign: (design: ReportDesign) => void;
  readOnly?: boolean;
  onHistory: () => void;
  historyCount: number;
  onRegenerate?: () => void;
}

/**
 * RM-361 Wave 5 — Daily Report print menu bound to one reported revision.
 *
 * The ordinary template is time-only (no pay or notes); Payroll & OT Review
 * is a separate explicit selection. Saved project designs are listed only when
 * their stored `reportedScope` targets this exact report revision — there is
 * no live-template fallback for historical data. The height cap keeps a long
 * saved-design list scrollable instead of overflowing the viewport.
 */
export function DailyReportPrintMenu({
  project, report, onPrintDesign, onSaveDesign, readOnly, onHistory, historyCount, onRegenerate,
}: DailyReportPrintMenuProps) {
  const [open, setOpen] = useState(false);
  const scope = useMemo<ReportedScope>(
    () => ({ reportId: report.id, revision: report.revision }),
    [report.id, report.revision],
  );
  const ordinaryDesign = useMemo(() => reportedDayDesign(project, scope), [project, scope]);
  const payrollDesign = useMemo(() => payrollReviewDesign(project, scope), [project, scope]);
  const savedDesigns = useMemo(
    () => (project.reportDesigns || []).filter(design => {
      const bound = design.reportedScope;
      return !!bound
        && bound.reportId === scope.reportId
        && bound.revision === scope.revision;
    }),
    [project.reportDesigns, scope],
  );

  const close = () => setOpen(false);
  const print = (design: ReportDesign) => {
    close();
    onPrintDesign?.(design);
  };
  const save = (design: ReportDesign) => {
    close();
    onSaveDesign(design);
  };

  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      width="w-64"
      maxMenuHeight={360}
      theme="light"
      trigger={
        <Button
          theme="light"
          icon={<FileChartColumn className="w-3.5 h-3.5" />}
          collapse
          revealOnHover
          aria-label="Reports"
          title="Print or save a report design"
        >
          Reports
        </Button>
      }
    >
      <DropdownSubmenu
        id="daily-report-ordinary"
        label={reportDesignMenuLabel(ordinaryDesign.name)}
        width="w-48"
      >
        <DropdownItem
          icon={<Printer className="w-3.5 h-3.5" />}
          disabled={!onPrintDesign}
          onClick={() => print(ordinaryDesign)}
        >
          Print
        </DropdownItem>
        <DropdownItem
          icon={<Save className="w-3.5 h-3.5" />}
          disabled={readOnly}
          onClick={() => save(ordinaryDesign)}
        >
          Save as design…
        </DropdownItem>
      </DropdownSubmenu>

      <DropdownDivider />

      <DropdownSubmenu
        id="daily-report-payroll"
        label={reportDesignMenuLabel(payrollDesign.name)}
        width="w-48"
      >
        <DropdownItem
          icon={<Printer className="w-3.5 h-3.5" />}
          disabled={!onPrintDesign}
          onClick={() => print(payrollDesign)}
        >
          Print
        </DropdownItem>
        <DropdownItem
          icon={<Save className="w-3.5 h-3.5" />}
          disabled={readOnly}
          onClick={() => save(payrollDesign)}
        >
          Save as design…
        </DropdownItem>
      </DropdownSubmenu>

      {savedDesigns.length > 0 && (
        <>
          <DropdownDivider />
          {savedDesigns.map((design, index) => (
            <DropdownSubmenu
              key={design.id || `${design.name}-${index}`}
              id={`daily-report-saved-${design.id || index}`}
              label={reportDesignMenuLabel(design.name)}
              width="w-48"
            >
              <DropdownItem
                icon={<Printer className="w-3.5 h-3.5" />}
                disabled={!onPrintDesign}
                onClick={() => print(design)}
              >
                Print
              </DropdownItem>
            </DropdownSubmenu>
          ))}
        </>
      )}

      {(onHistory || onRegenerate) && (
        <>
          <DropdownDivider />
          {onHistory && (
            <DropdownItem
              icon={<History className="w-3.5 h-3.5" />}
              onClick={() => { close(); onHistory(); }}
            >
              <span className="flex items-center gap-1.5">
                History…
                {historyCount > 0 && (
                  <span className="text-[10px] tabular-nums opacity-70">({historyCount})</span>
                )}
              </span>
            </DropdownItem>
          )}
          {onRegenerate && (
            <DropdownItem
              icon={<RotateCcw className="w-3.5 h-3.5" />}
              onClick={() => { close(); onRegenerate(); }}
            >
              Regenerate daily report…
            </DropdownItem>
          )}
        </>
      )}
    </DropdownMenu>
  );
}

export default DailyReportPrintMenu;
