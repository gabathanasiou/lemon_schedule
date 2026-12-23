import React from 'react';
import Modal from '../../../Modal';
import ReportPaySection, { type ReportPaySectionProps } from '../pay/ReportPaySection';
import DailyReportTurnaroundCard, { type DailyReportTurnaroundCardProps } from './DailyReportTurnaroundCard';

export type ReportDetail = 'payroll' | 'rest';

export function ReportDetailModal({ detail, onClose, ...props }: ReportPaySectionProps &
  Pick<DailyReportTurnaroundCardProps, 'days' | 'timezone' | 'scope'> & {
    detail: ReportDetail;
    onClose: () => void;
  }) {
  return (
    <Modal open theme="light" width="max-w-5xl" title={detail === 'rest' ? 'Turnaround' : 'Payroll & overtime'}
      onClose={onClose}>
      <div className="p-4">
        {detail === 'rest' ? <DailyReportTurnaroundCard {...props} /> : <ReportPaySection {...props} />}
      </div>
    </Modal>
  );
}
