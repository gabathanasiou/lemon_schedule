import React, { useState } from 'react';
import { StretchHorizontal, Palette, FileText } from 'lucide-react';
import PageToolbar from './PageToolbar';
import RibbonTab from './RibbonTab';
import { ColorsTab } from './ColorsTab';
import ReportDesigner from './reports/ReportDesigner';
import { ReportDesign } from '../types';
import { PopoutPlaceholder } from './PopoutWindow';

interface DesignTabProps {
  subTab: 'colors' | 'ribbons' | 'designer';
  onSubTabChange: (t: 'colors' | 'ribbons' | 'designer') => void;
  onReportPrint?: (design: ReportDesign, daySectionIndex?: number) => void;
  onReportExportPdf?: (design: ReportDesign, daySectionIndex?: number) => void;
  poppedOutSubTabs: Set<string>;
  onToggleSubPopout: (id: string) => void;
  onCloseSubPopout: (id: string) => void;
}

export default function DesignTab({ subTab, onSubTabChange, onReportPrint, onReportExportPdf, poppedOutSubTabs, onToggleSubPopout, onCloseSubPopout }: DesignTabProps) {
  const [portalTarget, setPortalTarget] = useState<HTMLDivElement | null>(null);

  const subTabLabels: Record<string, string> = {
    ribbons: 'Ribbon Designer', colors: 'Colors', designer: 'Reports Designer',
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <PageToolbar
        theme="dark"
        tabs={[
          { id: 'ribbons', label: 'Ribbon Designer', icon: <StretchHorizontal className="w-3.5 h-3.5" /> },
          { id: 'colors', label: 'Colors', icon: <Palette className="w-3.5 h-3.5" /> },
          { id: 'designer', label: 'Reports Designer', icon: <FileText className="w-3.5 h-3.5" /> },
        ]}
        activeTab={subTab}
        onChange={onSubTabChange}
        onPopout={onToggleSubPopout}
        rightContent={<div ref={setPortalTarget} className="flex items-center gap-2" />}
      />
      {poppedOutSubTabs.has(subTab) ? (
        <PopoutPlaceholder title={subTabLabels[subTab]} onBringBack={() => onCloseSubPopout(subTab)} />
      ) : (
        subTab === 'colors' ? (
          <ColorsTab headerTarget={portalTarget} />
        ) : subTab === 'designer' ? (
          <div className="flex-1 flex overflow-hidden bg-[var(--ui-modal-header-base)] min-h-0">
            <ReportDesigner headerTarget={portalTarget} onPrint={onReportPrint} onExportPdf={onReportExportPdf} />
          </div>
        ) : (
          <div className="flex-1 flex overflow-hidden bg-[var(--ui-modal-header-base)]"><RibbonTab headerTarget={portalTarget} /></div>
        )
      )}
    </div>
  );
}
