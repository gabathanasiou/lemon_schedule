import React, { useCallback, useMemo } from 'react';
import type { Action } from '../../../../store/reducer';
import type { DailyReport, DailyReportActualFields, DailyReportBaseline } from '../../../../types';
import { normalizeClockInput, resolveMealValue, type DailyReportActualScope } from '../../../../lib/dailyReport';
import { formatDuration, parseDuration } from '../../../../lib/utils';
import { isSeededNoop, seededTextCell, textCell } from '../../../../lib/glideCells';
import type { GlideColumnEditor } from '../../../../lib/glideEditor';
import { createDayTimesTheme } from '../../../../lib/glideTheme';
import InlineGlideTable, { type InlineGlideColumn, type InlineGlideEdit } from '../../../InlineGlideTable';

export interface ReportGridProps {
  baseline: DailyReportBaseline;
  report?: DailyReport;
  readOnly: boolean;
  dispatch: React.Dispatch<Action>;
  scope: string;
}

export interface TimeRow {
  cells: Record<string, string>;
  target?: { scope: DailyReportActualScope; targetId?: string; own?: DailyReportActualFields };
}

const editableKeys = new Set(['call', 'wrap', 'lunch']);
const editors: Record<string, GlideColumnEditor> = {
  call: { kind: 'time', align: 'center' },
  wrap: { kind: 'time', align: 'center' },
  lunch: {
    kind: 'entity', mode: 'single', displayMode: 'name', uppercase: false,
    placeholder: 'Pick or type minutes', sortItems: items => items,
    items: ['As planned', '30m', '45m', '1h', 'Missed'].map(name => ({ id: name, name })),
  },
};

function mealInput(value: string) {
  if (/^as planned(?: \(.+\))?$/i.test(value)) return { kind: 'asPlanned' } as const;
  if (/^missed$/i.test(value)) return { kind: 'missed' } as const;
  if (!/^(?:\d+\s*h(?:\s*\d+\s*m?)?|\d+\s*m?)$/i.test(value)) return;
  const minutes = parseDuration(value);
  if (minutes > 0 && Number.isSafeInteger(minutes)) return { kind: 'minutes', minutes } as const;
}

function editableTarget(row: TimeRow, key: string) {
  if (!editableKeys.has(key) || (key === 'call' && row.target?.scope === 'department')) return;
  return row.target;
}

export function plannedTimes(baseline: DailyReportBaseline) {
  return {
    call: baseline.generalCall,
    wrap: baseline.plannedWrap,
    lunch: baseline.plannedLunchMin == null ? 'None planned' : formatDuration(baseline.plannedLunchMin),
  };
}

export function ReportTimesGrid({ lines, columns, scope, report, dispatch, readOnly, baseline }: ReportGridProps & {
  lines: TimeRow[];
  columns: InlineGlideColumn[];
}) {
  const locked = !report || readOnly;
  const rows = useMemo(() => lines.map(line => line.cells), [lines]);
  const getCellContent = useCallback((col: InlineGlideColumn, row: Record<string, string>, index: number) => {
    const target = editableTarget(lines[index], col.key);
    const value = row[col.key] || '';
    if (!target) return textCell(value, {
      readonly: true, allowOverlay: false, align: col.align, role: col.role, displayData: value || '—',
    });
    const source = row[`${col.key}Source`];
    return seededTextCell(value, {
      readonly: locked, align: col.align,
      displayData: value ? (source ? `${value} · ${source}` : value) : source || 'Not reported',
      themeOverride: source === 'Exception' ? { textDark: '#b45309' } : undefined,
    });
  }, [lines, locked]);

  const onCommit = useCallback((edits: InlineGlideEdit[]) => {
    if (locked || !report) return;
    const actions: Action[] = [];
    for (const { row, colKey: field, value: raw } of edits) {
      const line = lines[row];
      if (!line || (field !== 'call' && field !== 'wrap' && field !== 'lunch')) continue;
      const target = editableTarget(line, field);
      if (!target) continue;
      const { scope, targetId, own } = target;
      const prior = field === 'lunch'
        ? (own?.lunch ? resolveMealValue(own.lunch, baseline.plannedLunchMin).label : '')
        : own?.[field] || '';
      const input = raw.trim();
      if (isSeededNoop(prior, line.cells[field], input)) continue;
      const value = !input ? null : field === 'lunch' ? mealInput(input) : normalizeClockInput(input);
      if (value === undefined) continue;
      actions.push({
        type: 'SET_DAILY_REPORT_ACTUAL',
        payload: { reportId: report.id, expectedRevision: report.revision, scope, targetId, field, value },
      });
    }
    if (actions.length > 1) dispatch({ type: 'BATCH_START' });
    for (const action of actions) dispatch(action);
    if (actions.length > 1) dispatch({ type: 'BATCH_COMMIT' });
  }, [locked, dispatch, lines, report, baseline.plannedLunchMin]);

  return (
    <InlineGlideTable
      dataAttr="data-daily-report-times" presenceScope={scope}
      columns={columns} rows={rows} getCellContent={getCellContent}
      editors={editors} editableKeys={editableKeys} readOnly={locked}
      onCommit={onCommit} createTheme={createDayTimesTheme}
    />
  );
}
