import React, { useMemo } from 'react';
import type { DailyReportBaseline, DailyReportBaselineElement, Project } from '../../../../types';
import { getLabel } from '../../../../lib/categories';
import { textCell } from '../../../../lib/glideCells';
import { createDayTimesTheme } from '../../../../lib/glideTheme';
import InlineGlideTable, { type InlineGlideColumn } from '../../../InlineGlideTable';

const columns: InlineGlideColumn[] = [
  { key: 'id', label: 'ID', width: 56, align: 'center' },
  { key: 'name', label: 'Character', width: 240, identity: true },
  { key: 'call', label: 'Planned call', width: 128, align: 'center' },
  { key: 'added', label: 'Added on day', width: 120, align: 'center' },
];
const elementColumns: InlineGlideColumn[] = [
  { key: 'category', label: 'Category', width: 160 },
  ...columns.map(c => c.key === 'name' ? { ...c, label: 'Element' } : c),
];
const readOnlyKeys = new Set<string>();
function getCellContent(col: InlineGlideColumn, row: Record<string, string>) {
  return textCell(row[col.key], { readonly: true, allowOverlay: false, align: col.align });
}

function CapturedGrid({ entries, scope, categoryLabels }: {
  entries: DailyReportBaselineElement[];
  scope: string;
  categoryLabels: Project['categoryLabels'];
}) {
  const cast = entries[0].category === 'cast';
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
        columns={cast ? columns : elementColumns} rows={rows} getCellContent={getCellContent}
        editableKeys={readOnlyKeys} readOnly onCommit={() => {}} createTheme={createDayTimesTheme}
      />
    </div>
  );
}

export default function DailyReportCastResources({ baseline, project, scope }: {
  baseline: DailyReportBaseline; project: Project; scope: string;
}) {
  if (!baseline.cast.length && !baseline.elements.length) {
    return <p className="text-xs text-[color:var(--ui-text-faint)]">No cast or called elements were captured for this day.</p>;
  }
  return (
    <div className="space-y-3" data-daily-report-cast-resources>
      {[baseline.cast, baseline.elements].map((entries, i) => entries.length > 0 && (
        <CapturedGrid key={i} entries={entries} scope={scope} categoryLabels={project.categoryLabels} />
      ))}
    </div>
  );
}
