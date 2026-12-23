import React, { useMemo } from 'react';
import { removedCastAssignmentKey, removedReportCast } from '../../../../lib/dailyReportRegeneration';
import type { InlineGlideColumn } from '../../../InlineGlideTable';
import { DayTable } from '../DayTable';
import { buildCastTimeRow } from './CastActuals';
import { personTimeColumns, ReportTimesGrid, type ReportGridProps } from './ReportTimesGrid';

const identity: InlineGlideColumn[] = [
  { key: 'id', label: 'ID', width: 56, align: 'center' },
  { key: 'name', label: 'Character', width: 254, identity: true },
];
const columns = [...identity, ...personTimeColumns];
const preview: InlineGlideColumn[] = [
  ...identity,
  { key: 'call', label: 'Planned call', width: 128, align: 'center' },
  { key: 'added', label: 'Added on day', width: 120, align: 'center' },
];

export default function DailyReportCast(props: ReportGridProps) {
  const { baseline, report, scope, payRows } = props;
  const rows = useMemo(() => baseline.cast.map(element => report
    ? buildCastTimeRow(element, report, payRows?.get(`cast:${element.key}`))
    : { cells: {
      key: element.key, id: element.boardId || element.key, name: element.name,
      call: element.plannedCall, added: element.added ? 'Yes' : '',
    } }), [baseline.cast, report, payRows]);
  const removed = useMemo(() => report ? removedReportCast(report).map(entry => ({
    cells: buildCastTimeRow(entry, report, payRows?.get(removedCastAssignmentKey(entry)), entry.actual).cells,
  })) : [], [report, payRows]);
  return (
    <>
      {rows.length > 0 && (
        <DayTable title="Cast" count={rows.length} data-daily-report-cast>
          <ReportTimesGrid {...props} scope={`${scope}:cast`} lines={rows} columns={report ? columns : preview} />
        </DayTable>
      )}
      {removed.length > 0 && (
        <DayTable title="Cast · No longer scheduled" count={removed.length} data-daily-report-removed-cast>
          <ReportTimesGrid {...props} readOnly scope={`${scope}:cast:removed`} lines={removed} columns={columns} />
        </DayTable>
      )}
    </>
  );
}
