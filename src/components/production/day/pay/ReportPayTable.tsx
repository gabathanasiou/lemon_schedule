import React from 'react';
import type { ReportPayRow } from '../../../../lib/dailyReportPay';
import { DAY_ALIGN, DAY_TABLE, DAY_TABLE_WRAP, DAY_TH } from '../tableStyles';
import ReportPayRowView from './ReportPayRowView';

export interface ReportPayTableProps {
  rows: ReportPayRow[];
  showCosts: boolean;
  currency: string;
  locked: boolean;
  onEdit: (key: string) => void;
}

const TH = (align: 'left' | 'right') => `${DAY_TH} ${DAY_ALIGN[align]}`;

/**
 * Semantic, keyboard-scrollable pay table (one compact table — never a second
 * Glide grid). Money columns mount only when Show costs is explicit.
 */
export default function ReportPayTable({
  rows,
  showCosts,
  currency,
  locked,
  onEdit,
}: ReportPayTableProps) {
  return (
    <div
      className={DAY_TABLE_WRAP}
      role="region"
      aria-label="Crew and cast pay summary"
      tabIndex={0}
      data-report-pay-table-region
    >
      <table
        className={`${DAY_TABLE} ${showCosts ? 'min-w-[720px]' : 'min-w-[560px]'}`}
        data-report-pay-table
        data-report-pay-costs={showCosts ? 'true' : 'false'}
      >
        <caption className="sr-only">Crew and cast pay summary</caption>
        <thead>
          <tr className="border-b border-[color:var(--ui-border)]">
            <th scope="col" className={TH('left')}>Person</th>
            <th scope="col" className={TH('left')}>Profile</th>
            <th scope="col" className={TH('right')}>Worked</th>
            <th scope="col" className={TH('right')}>Deductions</th>
            <th scope="col" className={TH('right')}>OT</th>
            {showCosts && (
              <>
                <th scope="col" className={TH('left')}>Rate</th>
                <th scope="col" className={TH('right')}>OT cost</th>
                <th scope="col" className={TH('right')}>Total</th>
              </>
            )}
            <th scope="col" className={TH('right')}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <ReportPayRowView
              key={row.key}
              row={row}
              showCosts={showCosts}
              currency={currency}
              locked={locked}
              onEdit={onEdit}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
