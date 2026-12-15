import React, { useMemo, useCallback } from 'react';
import type { DailyReport } from '../../../../types';
import {
  projectDailyReportTurnaround,
  type TurnaroundDayLike,
} from '../../../../lib/dailyReportTurnaround';
import { textCell } from '../../../../lib/glideCells';
import { createDayTimesTheme } from '../../../../lib/glideTheme';
import InlineGlideTable, { type InlineGlideColumn } from '../../../InlineGlideTable';

const columns: InlineGlideColumn[] = [
  { key: 'person', label: 'Person', width: 180, identity: true },
  { key: 'reportedWrap', label: 'Reported wrap', width: 150, align: 'center' },
  { key: 'nextCall', label: 'Next planned call', width: 230, align: 'center' },
  { key: 'rest', label: 'Rest', width: 110, align: 'center', role: 'calculated' },
];

const readOnlyKeys = new Set<string>();

function getCellContent(col: InlineGlideColumn, row: Record<string, string>) {
  const value = row[col.key] || '';
  return textCell(value, {
    readonly: true,
    allowOverlay: false,
    align: col.align,
    role: col.role,
    displayData: value || '—',
  });
}

export interface DailyReportTurnaroundCardProps {
  /** Draft report whose captured baseline supplies the crew people. */
  report?: DailyReport | null;
  /** Live production days for finding each person's next planned call. */
  days?: readonly TurnaroundDayLike[] | null;
  /** Production IANA timezone; empty falls back to the browser timezone. */
  timezone?: string | null;
  /** Facts are always read-only; accepted for call-site parity with locked views. */
  readOnly?: boolean;
  scope?: string;
}

/**
 * Read-only turnaround facts card. Shows the elapsed rest from each person's
 * reported wrap on the captured baseline to their earliest planned call on a
 * later live production day. No thresholds or warnings are calculated; unknown
 * states are shown as text.
 */
export default function DailyReportTurnaroundCard({
  report,
  days,
  timezone,
  readOnly = true,
  scope,
}: DailyReportTurnaroundCardProps) {
  const rows = useMemo(
    () => (report && days != null ? projectDailyReportTurnaround(report, days, timezone) : []),
    [report, days, timezone],
  );
  const gridRows = useMemo(
    () => rows.map(row => ({
      key: row.personId || row.name,
      ...row.cells,
    })),
    [rows],
  );
  const onCommit = useCallback(() => {}, []);

  if (!report) {
    return (
      <p className="text-xs leading-relaxed text-[color:var(--ui-text-faint)]" data-daily-report-turnaround-guidance>
        Start the daily report to compare each crew member&rsquo;s reported wrap with their next planned call on a later live production day.
      </p>
    );
  }

  if (days == null) {
    return (
      <p className="text-xs leading-relaxed text-[color:var(--ui-text-faint)]" data-daily-report-turnaround-unavailable>
        Next planned call information is unavailable in this view.
      </p>
    );
  }

  if (rows.length === 0) {
    return (
      <p className="text-xs text-[color:var(--ui-text-faint)]" data-daily-report-turnaround-empty>
        No crew on this report&rsquo;s captured baseline.
      </p>
    );
  }

  return (
    <div className="space-y-2" data-daily-report-turnaround data-daily-report-turnaround-readonly={readOnly ? 'true' : undefined}>
      <InlineGlideTable
        dataAttr="data-daily-report-turnaround-grid"
        presenceScope={scope ? `${scope}:turnaround` : undefined}
        columns={columns}
        rows={gridRows}
        getCellContent={getCellContent}
        editableKeys={readOnlyKeys}
        readOnly
        onCommit={onCommit}
        createTheme={createDayTimesTheme}
      />
      <p className="text-[11px] text-[color:var(--ui-text-faint)]">
        Rest runs from each person&rsquo;s reported wrap to their earliest planned call on a later live production day.
        Unknown means no later call is planned or a time is unavailable; no minimum-rest threshold is applied.
      </p>
    </div>
  );
}
