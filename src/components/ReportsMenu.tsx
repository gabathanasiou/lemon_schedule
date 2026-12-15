import React, { useState } from 'react';
import { FileChartColumn, History, Printer, RotateCcw, Save } from 'lucide-react';
import type { ReportDesign } from '../types';
import { reportDesignMenuLabel } from '../lib/budget/reportDesignNames';
import DropdownMenu from './DropdownMenu';
import DropdownItem from './DropdownItem';
import DropdownDivider from './DropdownDivider';
import DropdownSubmenu from './DropdownSubmenu';
import Button from './Button';

/**
 * ONE template-first Reports menu (Budget, Cost Report and the RM-361 Daily
 * Report): choose a report template first, then Print or Save as design. The
 * transient template designs pass straight to the Reports Designer print
 * dialog and the explicit save flow. Daily Report also adds History and
 * Regenerate daily report… commands through the optional callbacks.
 */
export function ReportsMenu({
  designs, onPrintDesign, onSaveDesign, readOnly, onHistory, historyCount, onRegenerate,
}: {
  designs: ReportDesign[];
  onPrintDesign?: (design: ReportDesign) => void;
  onSaveDesign?: (design: ReportDesign) => void;
  readOnly?: boolean;
  onHistory?: () => void;
  historyCount?: number;
  onRegenerate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu
      open={open}
      onOpenChange={setOpen}
      width="w-64"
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
      {designs.map((design, index) => (
        <DropdownSubmenu
          key={`${design.name}-${index}`}
          id={`report-template-${index}`}
          label={reportDesignMenuLabel(design.name)}
          width="w-48"
        >
          <DropdownItem
            icon={<Printer className="w-3.5 h-3.5" />}
            disabled={!onPrintDesign}
            onClick={() => { setOpen(false); onPrintDesign?.(design); }}
          >
            Print
          </DropdownItem>
          <DropdownItem
            icon={<Save className="w-3.5 h-3.5" />}
            disabled={readOnly || !onSaveDesign}
            onClick={() => { setOpen(false); onSaveDesign?.(design); }}
          >
            Save as design…
          </DropdownItem>
        </DropdownSubmenu>
      ))}
      {(onHistory || onRegenerate) && (
        <>
          {designs.length > 0 && <DropdownDivider />}
          {onHistory && (
            <DropdownItem
              icon={<History className="w-3.5 h-3.5" />}
              onClick={() => { setOpen(false); onHistory(); }}
            >
              <span className="flex items-center gap-1.5">
                History…
                {typeof historyCount === 'number' && historyCount > 0 && (
                  <span className="text-[10px] tabular-nums opacity-70">({historyCount})</span>
                )}
              </span>
            </DropdownItem>
          )}
          {onRegenerate && (
            <DropdownItem
              icon={<RotateCcw className="w-3.5 h-3.5" />}
              onClick={() => { setOpen(false); onRegenerate(); }}
            >
              Regenerate daily report…
            </DropdownItem>
          )}
        </>
      )}
    </DropdownMenu>
  );
}
