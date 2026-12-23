import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Info } from 'lucide-react';
import { useKitTheme } from '@gabriel/ui-kit';
import type { GridCell } from '@glideapps/glide-data-grid';
import type { Action } from '../../../../store/reducer';
import type { ReportPayRow } from '../../../../lib/dailyReportPay';
import type {
  DailyReport, DailyReportActualFields, DailyReportBaseline, DailyReportMealActual,
} from '../../../../types';
import {
  plannedMealMinutes, resolveMealValue, resolveReportFinishAndMeal,
  type DailyReportActualScope,
} from '../../../../lib/dailyReport';
import { formatDuration } from '../../../../lib/utils';
import { reportClock, reportBreakMinutes } from './reportClock';
import {
  isSeededNoop, multiActionFieldCell, seededTextCell, sourceStatusTheme, textCell,
  SOURCE_STATUS_TONES, type SourceStatusIcon,
} from '../../../../lib/glideCells';
import type { GlideColumnEditor } from '../../../../lib/glideEditor';
import InlineGlideTable, { type InlineGlideColumn, type InlineGlideEdit, type InlineGlideRowAction } from '../../../InlineGlideTable';
import { ContextMenuItem } from '../../../ContextMenu';
import BreakFactsModal, {
  departmentForAssignment, findReportAssignment, reportActualFieldsFor,
  resolveAbsoluteClock,
} from './BreakFactsModal';

export interface ReportGridProps {
  payRows?: ReadonlyMap<string, ReportPayRow>;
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

export const personTimeColumns: InlineGlideColumn[] = [
  { key: 'call', label: 'Start', width: 112, align: 'center' },
  { key: 'wrap', label: 'Wrap', width: 112, align: 'center' },
  { key: 'lunch', label: 'Break', width: 145, align: 'center' },
  { key: 'worked', label: 'Worked', width: 90, align: 'center', role: 'calculated' },
  { key: 'ot', label: 'OT', width: 76, align: 'center', role: 'calculated' },
];

export function workedCells(row?: ReportPayRow) {
  const needsBreak = row?.issues.some(issue => issue === 'meal-duration-unknown' || issue === 'unreported-meal');
  return {
    worked: row?.workedMinutes != null ? formatDuration(row.workedMinutes)
      : row?.start && row.finish && needsBreak ? 'Set break' : '',
    ot: row?.otMinutes == null ? '' : formatDuration(row.otMinutes),
  };
}

const editableKeys = new Set(['call', 'wrap', 'lunch']);
export function breakChoices(plannedMinutes?: number) {
  return [...(plannedMinutes ? ['As planned'] : []), 'CWD', 'No break', '15m', '30m', '45m', '1h', 'Missed'];
}

type EditableFieldKey = 'call' | 'wrap' | 'lunch';
type ClockFieldKey = 'call' | 'wrap';

/** Simple informative labels — no instructions, no multi-value lists. */
const SOURCE_STATUS_LABELS: Record<SourceStatusIcon, string> = {
  plan: 'Planned',
  department: 'Department',
  day: 'Day',
  custom: 'Custom value',
  calculated: 'Calculated',
};

const MUTED_BLANK_THEME = { textDark: '#71717a', textMedium: '#71717a', textLight: '#71717a' } as const;

export function mealInput(value: string, existing?: DailyReportMealActual, inheritedMinutes?: number) {
  const s = value.trim();
  let base: DailyReportMealActual | undefined;
  if (/^cwd$/i.test(s)) base = { kind: 'cwd' };
  else if (/^(?:no break|0m?)$/i.test(s)) base = { kind: 'minutes', minutes: 0 };
  else if (/^as planned(?: \(.+\))?$/i.test(s)) base = { kind: 'asPlanned' };
  else if (/^missed$/i.test(s)) base = { kind: 'missed' };
  else {
    const minutes = reportBreakMinutes(s, inheritedMinutes);
    if (minutes != null) base = { kind: 'minutes', minutes };
  }
  if (!base) return;
  if (!existing) return base;
  // Inline picker changes the base outcome only; preserve recorded break facts/note.
  const next: DailyReportMealActual = { ...base };
  if (existing.note) next.note = existing.note;
  if (existing.start) next.start = existing.start;
  if (existing.end) next.end = existing.end;
  if (existing.interrupted) next.interrupted = true;
  if (typeof existing.interruptionMinutes === 'number') next.interruptionMinutes = existing.interruptionMinutes;
  if (existing.additionalBreaks?.length) next.additionalBreaks = existing.additionalBreaks;
  if (existing.reason) next.reason = existing.reason;
  return next;
}

function editableTarget(row: TimeRow, key: string) {
  if (!editableKeys.has(key) || (key === 'call' && row.target?.scope === 'department')) return;
  return row.target;
}

function isStoredOverride(
  report: DailyReport | undefined,
  target: TimeRow['target'],
  field: EditableFieldKey,
): boolean {
  if (!report || !target) return false;
  if (field === 'call' && target.scope === 'department') return false;
  const own = reportActualFieldsFor(report, target.scope, target.targetId);
  if (field === 'lunch') return !!own?.lunch;
  const value = own?.[field];
  return typeof value === 'string' && value.trim() !== '';
}

/** Source/status icon for one time cell: plan (planned/default), department
 *  (inherited from department), day (inherited from day) or custom (explicit
 *  stored override). Blank/Not reported cells have no icon. */
function timeCellSourceKind(
  report: DailyReport | undefined,
  baseline: DailyReportBaseline,
  line: TimeRow | undefined,
  field: EditableFieldKey,
  value: string,
): SourceStatusIcon | undefined {
  if (!line || !value) return undefined;
  const target = line.target;
  if (!report || !target) return 'plan';
  if (isStoredOverride(report, target, field)) return 'custom';
  if (target.scope === 'day') return 'plan';
  if (target.scope === 'department') {
    if (field === 'call') return 'plan';
    if (field === 'wrap') return report.actuals?.day?.wrap ? 'day' : 'plan';
    return report.actuals?.day?.lunch ? 'day' : 'plan';
  }
  if (field === 'call') return 'plan';
  if (target.scope === 'cast') {
    if (field === 'wrap') return report.actuals?.day?.wrap ? 'day' : 'plan';
    return report.actuals?.day?.lunch ? 'day' : 'plan';
  }
  const dept = departmentForAssignment(report, baseline, target.targetId || '');
  if (field === 'wrap') {
    if (dept && report.actuals?.departments?.[dept]?.wrap) return 'department';
    if (report.actuals?.day?.wrap) return 'day';
    return 'plan';
  }
  if (dept && report.actuals?.departments?.[dept]?.lunch) return 'department';
  if (report.actuals?.day?.lunch) return 'day';
  return 'plan';
}

/**
 * Relative-time anchors for grid actual clocks (Day Manager parity: the same
 * `parseTimeExpression` / `resolveCallExpression` helpers as Call Times):
 *  - day actual call → captured general call (`baseline.generalCall`)
 *  - day actual wrap → planned wrap (`baseline.plannedWrap`)
 *  - department wrap → reported day actual wrap, else planned wrap
 *  - assignment call → that slot's captured planned call
 *  - assignment wrap → inherited parent wrap (department, then day), else planned wrap
 * Resolved values are stored as absolute historical `HH:MM` actuals; an
 * invalid expression or a missing anchor is ignored.
 */
function timeAnchorFor(
  report: DailyReport,
  baseline: DailyReportBaseline,
  line: TimeRow,
  field: ClockFieldKey,
): string {
  const target = line.target;
  if (!target) return '';
  if (target.scope === 'day') {
    return resolveAbsoluteClock(field === 'call' ? baseline.generalCall : baseline.plannedWrap);
  }
  if (target.scope === 'department') {
    return resolveAbsoluteClock(report.actuals?.day?.wrap) || resolveAbsoluteClock(baseline.plannedWrap);
  }
  if (target.scope === 'cast') {
    // Cast start anchors to its displayed paid start (reported override or
    // captured Arrival) — never the day call or first call.
    if (field === 'call') return resolveAbsoluteClock(line.cells.call);
    return resolveAbsoluteClock(report.actuals?.day?.wrap) || resolveAbsoluteClock(baseline.plannedWrap);
  }
  const assignment = findReportAssignment(report, baseline, target.targetId || '');
  if (field === 'call') return resolveAbsoluteClock(assignment?.plannedCall);
  const dept = assignment?.dept || departmentForAssignment(report, baseline, target.targetId || '');
  const parent = dept ? resolveReportFinishAndMeal(report, dept) : undefined;
  const inheritedWrap = resolveAbsoluteClock(parent?.wrapTime) || resolveAbsoluteClock(report.actuals?.day?.wrap);
  return inheritedWrap || resolveAbsoluteClock(baseline.plannedWrap);
}

function factsSubject(line: TimeRow, baseline: DailyReportBaseline): string {
  const target = line.target;
  if (!target) return '';
  if (target.scope === 'day') return `${baseline.dayLabel ? `${baseline.dayLabel} · ` : ''}Day summary`;
  if (target.scope === 'department') return `${target.targetId || 'Department'} · Department`;
  if (target.scope === 'cast') return `${line.cells.name || 'Cast'} · Cast`;
  const name = line.cells.name || 'Crew';
  const role = line.cells.role ? ` · ${line.cells.role}` : '';
  return `${name}${role}`;
}

export function plannedTimes(baseline: DailyReportBaseline) {
  return {
    call: baseline.generalCall,
    wrap: baseline.plannedWrap,
    lunch: baseline.plannedLunchMin == null ? 'None planned' : formatDuration(baseline.plannedLunchMin),
  };
}

function clockFor(report: DailyReport, line: TimeRow, field: ClockFieldKey) {
  return reportClock(report, timeAnchorFor(report, report.baseline, line, field),
    field === 'wrap' ? line.cells.call : undefined);
}

export function ReportTimesGrid({ lines, columns, scope, report, dispatch, readOnly, baseline }: ReportGridProps & {
  lines: TimeRow[];
  columns: InlineGlideColumn[];
}) {
  const locked = !report || readOnly;
  const breakEditor = useMemo<GlideColumnEditor>(() => ({
    kind: 'entity', mode: 'single', displayMode: 'name', uppercase: false, allowFreeText: true,
    placeholder: '45m, 1h 15m, +10m…', sortItems: items => items,
    items: breakChoices(baseline.plannedLunchMin).map(name => ({ id: name, name })),
  }), [baseline.plannedLunchMin]);
  const getEditor = useCallback((index: number, key: string): GlideColumnEditor | undefined => {
    const line = lines[index];
    if (locked || !report || !line || !editableTarget(line, key)) return;
    if (key === 'lunch') return breakEditor;
    if (key === 'call' || key === 'wrap') {
      return { kind: 'callTime', align: 'center', ...clockFor(report, line, key) };
    }
  }, [lines, report, locked, breakEditor]);
  const gridDark = useKitTheme()?.mode === 'dark';
  const rows = useMemo(() => lines.map(line => line.cells), [lines]);
  const hasFactsRows = useMemo(() => lines.some(line => !!line.target), [lines]);
  const [facts, setFacts] = useState<{ scope: DailyReportActualScope; targetId?: string; subject: string } | null>(null);

  useEffect(() => {
    if (!report) setFacts(null);
  }, [report]);

  const openFacts = useCallback((rowIndex: number) => {
    if (!report) return;
    const line = lines[rowIndex];
    const target = line?.target;
    if (!line || !target) return;
    setFacts({
      scope: target.scope,
      targetId: target.targetId,
      subject: factsSubject(line, baseline),
    });
  }, [report, lines, baseline]);

  const getCellContent = useCallback((col: InlineGlideColumn, row: Record<string, string>, index: number): GridCell => {
    const line = lines[index];
    const value = row[col.key] || '';
    const isTimeColumn = col.key === 'call' || col.key === 'wrap' || col.key === 'lunch';
    if (!isTimeColumn) {
      return textCell(value, {
        readonly: true, allowOverlay: false, align: col.align, role: col.role, displayData: value || '—',
      });
    }
    const target = editableTarget(line, col.key);
    const field = col.key as EditableFieldKey;
    const sourceKind = timeCellSourceKind(report, baseline, line, field, value);
    if (sourceKind) {
      return multiActionFieldCell({
        value,
        displayValue: value,
        align: col.align,
        readonly: target ? locked : true,
        allowOverlay: target ? !locked : false,
        state: {
          icon: sourceKind,
          label: SOURCE_STATUS_LABELS[sourceKind],
          tone: SOURCE_STATUS_TONES[sourceKind],
        },
        statePlacement: 'trailing',
        themeOverride: sourceKind === 'custom' ? sourceStatusTheme('custom', gridDark) : undefined,
      });
    }
    if (!target) {
      return textCell(value, {
        readonly: true, allowOverlay: false, align: col.align, role: col.role, displayData: value || '—',
      });
    }
    if (!value) {
      return seededTextCell('', {
        readonly: locked,
        align: col.align,
        displayData: '—',
        themeOverride: { ...MUTED_BLANK_THEME },
      });
    }
    return seededTextCell(value, { readonly: locked, align: col.align, displayData: value });
  }, [lines, locked, report, baseline, gridDark]);

  const onCommit = useCallback((edits: InlineGlideEdit[]) => {
    if (locked || !report) return;
    const actions: Action[] = [];
    for (const { row: rowIndex, colKey: field, value: raw } of edits) {
      const line = lines[rowIndex];
      if (!line || (field !== 'call' && field !== 'wrap' && field !== 'lunch')) continue;
      const target = editableTarget(line, field);
      if (!target) continue;
      const own = reportActualFieldsFor(report, target.scope, target.targetId);
      const input = raw.trim();
      if (field === 'lunch') {
        const planned = plannedMealMinutes(baseline);
        const prior = own?.lunch ? resolveMealValue(own.lunch, planned).label : '';
        if (isSeededNoop(prior, line.cells.lunch, input)) continue;
        const dept = target.scope === 'assignment' ? departmentForAssignment(report, baseline, target.targetId || '') : '';
        const meal = own?.lunch ?? report.actuals.departments?.[dept]?.lunch ?? report.actuals.day?.lunch;
        const minutes = meal ? resolveMealValue(meal, planned).minutes : baseline.plannedLunchMin;
        const value = !input ? null : mealInput(input, own?.lunch, minutes ?? undefined);
        if (value === undefined) continue;
        actions.push({
          type: 'SET_DAILY_REPORT_ACTUAL',
          payload: {
            reportId: report.id, expectedRevision: report.revision,
            scope: target.scope, targetId: target.targetId, field: 'lunch', value,
          },
        });
        continue;
      }
      const clockField = field;
      const prior = own?.[clockField]?.trim() || '';
      if (!input) {
        if (!prior) continue;
        actions.push({
          type: 'SET_DAILY_REPORT_ACTUAL',
          payload: {
            reportId: report.id, expectedRevision: report.revision,
            scope: target.scope, targetId: target.targetId, field: clockField, value: null,
          },
        });
        continue;
      }
      const resolved = clockFor(report, line, clockField).commit(input);
      if (resolved === undefined || resolved === null) continue;
      if (resolved === prior) continue;
      if (!prior && resolved === resolveAbsoluteClock(line.cells[clockField])) continue;
      actions.push({
        type: 'SET_DAILY_REPORT_ACTUAL',
        payload: {
          reportId: report.id, expectedRevision: report.revision,
          scope: target.scope, targetId: target.targetId, field: clockField, value: resolved,
        },
      });
    }
    if (actions.length > 1) dispatch({ type: 'BATCH_START' });
    for (const action of actions) dispatch(action);
    if (actions.length > 1) dispatch({ type: 'BATCH_COMMIT' });
  }, [locked, dispatch, lines, report, baseline]);

  const rowActions = useCallback((rowIndex: number): InlineGlideRowAction[] => {
    const line = lines[rowIndex];
    if (!line?.target) return [];
    return [{
      key: 'break-facts',
      title: 'Break facts',
      icon: 'info',
      onClick: () => openFacts(rowIndex),
    }];
  }, [lines, openFacts]);

  const rowMenuItems = useCallback((rowIndex: number, close: () => void) => {
    const line = lines[rowIndex];
    if (!line?.target) return null;
    return (
      <ContextMenuItem
        onClick={() => { close(); openFacts(rowIndex); }}
        icon={<Info className="w-3.5 h-3.5" />}
      >
        Break facts
      </ContextMenuItem>
    );
  }, [lines, openFacts]);

  const iconTooltip = useCallback((row: Record<string, string>, rowIndex: number, columnKey: string) => {
    if (columnKey !== 'call' && columnKey !== 'wrap' && columnKey !== 'lunch') return null;
    const field = columnKey as EditableFieldKey;
    const kind = timeCellSourceKind(report, baseline, lines[rowIndex], field, row[columnKey] || '');
    return kind ? SOURCE_STATUS_LABELS[kind] : null;
  }, [report, baseline, lines]);

  return (
    <>
      <InlineGlideTable
        dataAttr="data-daily-report-times" presenceScope={scope}
        columns={columns} rows={rows} getCellContent={getCellContent}
        columnSizing="fill"
        getEditor={getEditor} editableKeys={editableKeys} readOnly={locked}
        onCommit={onCommit}
        rowActions={!locked && hasFactsRows ? rowActions : undefined}
        rowMenuItems={hasFactsRows ? rowMenuItems : undefined}
        iconTooltip={iconTooltip}
      />
      {facts && report && (
        <BreakFactsModal
          key={`${report.id}:${facts.scope}:${facts.targetId || ''}`}
          report={report}
          baseline={baseline}
          scope={facts.scope}
          targetId={facts.targetId}
          subject={facts.subject}
          readOnly={locked}
          dispatch={dispatch}
          onClose={() => setFacts(null)}
        />
      )}
    </>
  );
}
