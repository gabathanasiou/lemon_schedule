import React from 'react';
import { ClipboardList, TriangleAlert } from 'lucide-react';
import type { DayView } from '../../../../lib/dayView';
import { formatDateShort } from '../../../../lib/utils';
import Modal, { ModalFooter } from '../../../Modal';
import ModalFooterButton from '../../../ModalFooterButton';

export interface DailyReportStartModalProps {
  day: DayView;
  scheduleVersionName?: string;
  calendarVersionName?: string;
  staleNotice?: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

/**
 * Explicit Start gate (RM-361 Wave 0). Cancel writes nothing; confirm saves
 * the plan snapshot and creates the Draft in one atomic action.
 */
const DailyReportStartModal: React.FC<DailyReportStartModalProps> = ({
  day, staleNotice, onClose, onConfirm,
}) => {
  return (
    <Modal
      open
      onClose={onClose}
      title="Start daily report"
      icon={<ClipboardList className="w-4 h-4" />}
      width="max-w-md"
      footer={
        <ModalFooter>
          <ModalFooterButton variant="ghost" onClick={onClose}>Cancel</ModalFooterButton>
          <ModalFooterButton data-modal-confirm onClick={onConfirm}>Start report</ModalFooterButton>
        </ModalFooter>
      }
    >
      <div className="p-6 space-y-4" data-daily-report-start-modal>
        <p className="text-sm font-semibold text-[color:var(--ui-text-strong)]">
          Start a draft for {day.label} · {formatDateShort(day.date)}?
        </p>
        <p className="text-xs leading-relaxed text-[color:var(--ui-text-muted)]">
          This saves the current calls, people, resources and scenes. Later schedule changes won&rsquo;t update this report automatically. Actuals start blank.
        </p>
        {staleNotice && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
            <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" />
            <span>{staleNotice}</span>
          </div>
        )}
      </div>
    </Modal>
  );
};

export default DailyReportStartModal;
