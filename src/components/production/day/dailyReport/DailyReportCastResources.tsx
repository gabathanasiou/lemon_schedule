import React, { useMemo } from 'react';
import type { Action } from '../../../../store/reducer';
import type {
  DailyReport, DailyReportBaseline, DailyReportBaselineElement, Project,
} from '../../../../types';
import { getLabel } from '../../../../lib/categories';
import { textCell } from '../../../../lib/glideCells';
import { createDayTimesTheme } from '../../../../lib/glideTheme';
import { removedCastAssignmentKey, removedReportCast } from '../../../../lib/dailyReportRegeneration';
import InlineGlideTable, { type InlineGlideColumn } from '../../../InlineGlideTable';
import { buildCastTimeRow, castPaidStarts } from './CastActuals';
import { ReportTimesGrid, type TimeRow } from './ReportTimesGrid';

const castPreviewColumns: InlineGlideColumn[] = [
  { key: 'id', label: 'ID', width: 56, align: 'center' },
  { key: 'name', label: 'Character', width: 240, identity: true },
  { key: 'call', label: 'Planned call', width: 128, align: 'center' },
  { key: 'added', label: 'Added on day', width: 120, align: 'center' },
];
const castColumns: InlineGlideColumn[] = [
  { key: 'id', label: 'ID', width: 56, align: 'center' },
  { key: 'name', label: 'Character', width: 220, identity: true },
  { key: 'call', label: 'Start', width: 140, align: 'center' },
  { key: 'wrap', label: 'Finish', width: 150, align: 'center' },
  { key: 'lunch', label: 'Break', width: 220, align: 'center' },
  { key: 'span', label: 'On duty', width: 88, align: 'center', role: 'calculated' },
];
const removedCastColumns: InlineGlideColumn[] = [
  castColumns[0],
  castColumns[1],
  { key: 'status', label: 'Status', width: 150 },
  ...castColumns.slice(2),
];
const elementColumns: InlineGlideColumn[] = [
  { key: 'category', label: 'Category', width: 160 },
  { key: 'id', label: 'ID', width: 56, align: 'center' },
  { key: 'name', label: 'Element', width: 240, identity: true },
  { key: 'call', label: 'Planned call', width: 128, align: 'center' },
  { key: 'added', label: 'Added on day', width: 120, align: 'center' },
];
const readOnlyKeys = new Set<string>();
function getCellContent(col: InlineGlideColumn, row: Record<string, string>) {
  return textCell(row[col.key], { readonly: true, allowOverlay: false, align: col.align });
}

function CapturedGrid({ entries, scope, categoryLabels, cast }: {
  entries: DailyReportBaselineElement[];
  scope: string;
  categoryLabels: Project['categoryLabels'];
  cast: boolean;
}) {
  const rows = useMemo(() => entries.map(el => ({
    key: `${el.category}:${el.key}`,
    category: getLabel(el.category, el.category, categoryLabels),
    id: el.boardId || (cast ? el.key : ''),
    name: el.name,
    call: el.plannedCall || '—',
    added: el.added ? 'Yes' : '',
  })), [entries, categoryLabels, cast]);
  return (
    <div>
      <h4 className="mb-1 text-xs font-semibold text-[color:var(--ui-text)]">
        {cast ? 'Cast' : 'Called elements'} · {entries.length}
      </h4>
      <InlineGlideTable
        presenceScope={`${scope}:${cast ? 'cast' : 'elements'}`}
        columns={cast ? castPreviewColumns : elementColumns} rows={rows} getCellContent={getCellContent}
        editableKeys={readOnlyKeys} readOnly onCommit={() => {}} createTheme={createDayTimesTheme}
      />
    </div>
  );
}

export interface DailyReportCastResourcesProps {
  baseline: DailyReportBaseline;
  project: Project;
  scope: string;
  report?: DailyReport;
  readOnly?: boolean;
  dispatch?: React.Dispatch<Action>;
}

export default function DailyReportCastResources({
  baseline, project, scope, report, readOnly, dispatch,
}: DailyReportCastResourcesProps) {
  const locked = readOnly ?? !report;
  const castRows = useMemo<TimeRow[]>(() => {
    if (!report) return [];
    const paidStarts = castPaidStarts(report);
    return baseline.cast.map(element => buildCastTimeRow(element, report, paidStarts.get(element.key)));
  }, [baseline.cast, report]);
  const removedCast = useMemo(() => (report ? removedReportCast(report) : []), [report]);
  const removedRows = useMemo<TimeRow[]>(() => {
    if (!report) return [];
    const paidStarts = castPaidStarts(report);
    return removedCast.map(entry => {
      const row = buildCastTimeRow(
        {
          category: entry.category,
          key: entry.key,
          name: entry.name,
          ...(entry.boardId ? { boardId: entry.boardId } : {}),
          plannedCall: entry.plannedCall,
          ...(entry.added ? { added: true } : {}),
        },
        report,
        paidStarts.get(removedCastAssignmentKey(entry)),
        entry.actual,
      );
      return {
        cells: { ...row.cells, status: 'No longer scheduled' },
      };
    });
  }, [removedCast, report]);
  const noopDispatch = useMemo<React.Dispatch<Action>>(() => (() => {}) as React.Dispatch<Action>, []);
  const gridDispatch = dispatch ?? noopDispatch;

  if (!baseline.cast.length && !baseline.elements.length && removedCast.length === 0) {
    return <p className="text-xs text-[color:var(--ui-text-faint)]">No cast or called elements were captured for this day.</p>;
  }

  return (
    <div className="space-y-3" data-daily-report-cast-resources>
      {baseline.cast.length > 0 && (report ? (
        <div data-daily-report-cast>
          <h4 className="mb-1 text-xs font-semibold text-[color:var(--ui-text)]">
            Cast · {baseline.cast.length}
          </h4>
          <ReportTimesGrid
            baseline={baseline}
            report={report}
            readOnly={locked}
            dispatch={gridDispatch}
            scope={`${scope}:cast`}
            lines={castRows}
            columns={castColumns}
          />
        </div>
      ) : (
        <CapturedGrid entries={baseline.cast} scope={scope} categoryLabels={project.categoryLabels} cast />
      ))}
      {removedCast.length > 0 && (
        <section
          className="space-y-2 rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-band)] p-2.5"
          data-daily-report-removed-cast
          aria-label="No longer scheduled"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-full border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-muted)]">
              No longer scheduled
            </span>
            <span className="text-[11px] text-[color:var(--ui-text-faint)]">
              {removedCast.length} cast removed from the current plan — recorded work stays with this report.
            </span>
          </div>
          <ReportTimesGrid
            baseline={baseline}
            report={report}
            readOnly
            dispatch={gridDispatch}
            scope={`${scope}:cast:removed`}
            lines={removedRows}
            columns={removedCastColumns}
          />
        </section>
      )}
      {baseline.elements.length > 0 && (
        <CapturedGrid entries={baseline.elements} scope={scope} categoryLabels={project.categoryLabels} cast={false} />
      )}
    </div>
  );
}
