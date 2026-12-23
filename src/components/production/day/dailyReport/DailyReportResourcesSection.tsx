import React, { useCallback, useMemo } from 'react';
import { useKitTheme } from '@gabriel/ui-kit';
import type { GridCell } from '@glideapps/glide-data-grid';
import type { Action } from '../../../../store/reducer';
import type {
  DailyReport, DailyReportBaseline, DailyReportBaselineResource,
  DailyReportResourceActual, DailyReportResourceStatus, Project,
} from '../../../../types';
import { getLabel } from '../../../../lib/categories';
import { getCallTimeSettings } from '../../../../lib/callTimes';
import {
  RESOURCE_STATUSES, resourceKey, resourceVarianceMinutes,
} from '../../../../lib/dailyReportResources';
import { formatDuration } from '../../../../lib/utils';
import {
  multiActionFieldCell, seededTextCell, sourceStatusTheme, textCell,
} from '../../../../lib/glideCells';
import type { GlideColumnEditor } from '../../../../lib/glideEditor';
import InlineGlideTable, { type InlineGlideColumn, type InlineGlideEdit } from '../../../InlineGlideTable';
import { resolveAbsoluteClock } from './BreakFactsModal';
import { DayTable } from '../DayTable';
import { reportClock } from './reportClock';

/**
 * RM-361 Wave 2b — called-resources factual tracking.
 *
 * One compact InlineGlideTable per resource category. Columns are derived from
 * the category's captured `plannedStages` keys (plus any recorded actual stage
 * keys so a stored fact is never hidden); resources with no configured stages
 * still render their row, status, released, variance and note cells.
 *
 * Time entry uses the shared Day Manager contract (`kind: 'time'` — desktop
 * text entry / touch TimeKeypad, both through `parseTimeExpression` +
 * `resolveCallExpression` via `resolveReportClockInput`). Relative offsets
 * resolve against a captured planned clock and the ABSOLUTE `HH:MM` result is
 * stored:
 *   - stage cell: `plannedStages[stage]`, else the resource's last planned
 *     stage (configured order), else the captured general call;
 *   - Released cell: planned On Set, else the resource's last planned stage,
 *     else the captured general call.
 * Blank clears the field; invalid input / a missing anchor is ignored.
 *
 * Variance is a neutral calculated fact: reported Released minus planned
 * On Set (or the resource's last planned stage); when Released is blank, the
 * last reported stage actual minus that stage's planned clock. No pay,
 * overtime, rental, surcharge or delay causality is inferred or displayed here.
 *
 * Actual override cells share the trailing violet `custom` source mark +
 * `Custom value` tooltip; scheduled baseline values are plain (no icon/tint);
 * blank/unreported cells are muted `Not reported` with no icon. Removed
 * resources render in their own read-only grid labelled `No longer scheduled`.
 */

export interface DailyReportResourcesSectionProps {
  baseline: DailyReportBaseline;
  report?: DailyReport;
  project: Project;
  readOnly: boolean;
  dispatch: React.Dispatch<Action>;
  scope: string;
}

const STATUS_LABELS: Record<DailyReportResourceStatus, string> = {
  used: 'Used',
  unused: 'Unused',
  noShow: 'No-show',
};

const CUSTOM_STATE = { icon: 'custom', tone: 'violet', label: 'Custom value' } as const;
const MUTED_BLANK_THEME = { textDark: '#71717a', textMedium: '#71717a', textLight: '#71717a' } as const;
const EMPTY_KEYS = new Set<string>();
const STATUS_EDITOR: GlideColumnEditor = {
  kind: 'entity',
  mode: 'single',
  displayMode: 'name',
  uppercase: false,
  allowFreeText: true,
  placeholder: 'Not reported',
  sortItems: items => items,
  items: [
    ...RESOURCE_STATUSES.map(status => ({ id: STATUS_LABELS[status], name: STATUS_LABELS[status] })),
    { id: 'Not reported', name: 'Not reported' },
  ],
};

function hasOwn(record: Record<string, string> | undefined, key: string): boolean {
  return !!record && Object.prototype.hasOwnProperty.call(record, key);
}

function displayClock(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  return resolveAbsoluteClock(trimmed) || trimmed;
}

function statusLabelOf(status?: DailyReportResourceStatus): string {
  if (!status) return '';
  return STATUS_LABELS[status] || String(status);
}

function parseStatusInput(raw: string): { valid: true; value: DailyReportResourceStatus | null } | { valid: false } {
  const key = raw.trim().toLowerCase().replace(/\s+/g, '-');
  if (!key || key === 'clear' || key === 'not-reported') return { valid: true, value: null };
  if (key === 'used') return { valid: true, value: 'used' };
  if (key === 'unused') return { valid: true, value: 'unused' };
  if (key === 'no-show' || key === 'noshow') return { valid: true, value: 'noShow' };
  return { valid: false };
}

function orderedStageKeys(
  entries: ResourceEntry[],
  stageOrder: readonly string[],
  report: DailyReport | undefined,
  removed: boolean,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (key: string) => {
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  };
  for (const entry of entries) {
    for (const key of Object.keys(entry.resource.plannedStages || {})) add(key);
    const actual = removed ? entry.removedActual : report?.actuals?.resources?.[entry.rowKey];
    for (const key of Object.keys(actual?.stages || {})) add(key);
  }
  const rank = new Map(stageOrder.map((key, index) => [key, index]));
  const insertion = new Map(out.map((key, index) => [key, index]));
  return out.slice().sort((a, b) => {
    const ra = rank.get(a);
    const rb = rank.get(b);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return (insertion.get(a) ?? 0) - (insertion.get(b) ?? 0);
  });
}

function lastPlannedTime(plannedStages: Record<string, string> | undefined, stageKeys: readonly string[]): string {
  if (!plannedStages) return '';
  for (let i = stageKeys.length - 1; i >= 0; i--) {
    const time = resolveAbsoluteClock(plannedStages[stageKeys[i]]);
    if (time) return time;
  }
  return '';
}

/** Relative-offset anchor for a stage actual cell. */
function stageAnchor(
  plannedStages: Record<string, string> | undefined,
  stageKeys: readonly string[],
  stageKey: string,
  generalCall: string,
): string {
  const own = hasOwn(plannedStages, stageKey) ? resolveAbsoluteClock(plannedStages?.[stageKey]) : '';
  if (own) return own;
  return lastPlannedTime(plannedStages, stageKeys) || resolveAbsoluteClock(generalCall) || '';
}

/** Relative-offset anchor for the Released actual cell. */
function releasedAnchor(
  plannedStages: Record<string, string> | undefined,
  stageKeys: readonly string[],
  generalCall: string,
): string {
  const onSet = plannedStages ? resolveAbsoluteClock(plannedStages.onSet) : '';
  if (onSet) return onSet;
  return lastPlannedTime(plannedStages, stageKeys) || resolveAbsoluteClock(generalCall) || '';
}

/** Planned final stage: On Set when captured, else the resource's last planned stage. */
function plannedFinalTime(plannedStages: Record<string, string> | undefined, stageKeys: readonly string[]): string {
  const onSet = plannedStages ? resolveAbsoluteClock(plannedStages.onSet) : '';
  if (onSet) return onSet;
  return lastPlannedTime(plannedStages, stageKeys);
}

function signedVariance(minutes: number): string {
  if (minutes === 0) return '0m';
  return `${minutes > 0 ? '+' : '-'}${formatDuration(Math.abs(minutes))}`;
}

function resourceVariance(
  plannedStages: Record<string, string> | undefined,
  actual: DailyReportResourceActual | undefined,
  stageKeys: readonly string[],
): number | null {
  const released = resolveAbsoluteClock(actual?.released);
  if (released) {
    const plannedFinal = plannedFinalTime(plannedStages, stageKeys);
    return resourceVarianceMinutes(plannedFinal || undefined, released);
  }
  const stages = actual?.stages || {};
  for (let i = stageKeys.length - 1; i >= 0; i--) {
    const stageKey = stageKeys[i];
    const actualClock = resolveAbsoluteClock(stages[stageKey]);
    if (!actualClock) continue;
    const plannedClock = hasOwn(plannedStages, stageKey) ? resolveAbsoluteClock(plannedStages?.[stageKey]) : '';
    return plannedClock ? resourceVarianceMinutes(plannedClock, actualClock) : null;
  }
  return null;
}

interface ResourceEntry {
  plannedCall?: string;
  untracked?: boolean;
  rowKey: string;
  resource: DailyReportBaselineResource;
  /** Only for removed rows (their recorded facts live on removedResources). */
  removedActual?: DailyReportResourceActual;
}

interface ResourceLine {
  rowKey: string;
  resource: DailyReportBaselineResource;
  actual?: DailyReportResourceActual;
  editable: boolean;
}

function customCell(value: string, editable: boolean, align: InlineGlideColumn['align'], dark: boolean): GridCell {
  return multiActionFieldCell({
    value,
    displayValue: value,
    align,
    readonly: !editable,
    allowOverlay: editable,
    state: CUSTOM_STATE,
    statePlacement: 'trailing',
    themeOverride: sourceStatusTheme('custom', dark),
  });
}

function resourceAction(
  report: DailyReport,
  line: ResourceLine,
  field: 'status' | 'stage' | 'released' | 'note',
  value: string | null,
  stageKey?: string,
): Action {
  return {
    type: 'SET_DAILY_REPORT_RESOURCE_ACTUAL',
    payload: {
      reportId: report.id,
      expectedRevision: report.revision,
      resourceKey: line.rowKey,
      field,
      ...(stageKey !== undefined ? { stageKey } : {}),
      value,
    },
  };
}

interface ResourceGridProps extends DailyReportResourcesSectionProps {
  category: string;
  entries: ResourceEntry[];
  stageOrder: readonly string[];
  stageLabels: ReadonlyMap<string, string>;
  removed: boolean;
}

function ResourceGrid({
  baseline, report, readOnly, dispatch, scope, category, entries, stageOrder, stageLabels, removed,
}: ResourceGridProps) {
  const dark = useKitTheme()?.mode === 'dark';
  const locked = !report || readOnly;
  const preview = !report;
  const stageKeys = useMemo(
    () => orderedStageKeys(entries, stageOrder, report, removed),
    [entries, stageOrder, report, removed],
  );
  const showBoardId = useMemo(() => entries.some(entry => !!entry.resource.boardId), [entries]);
  const hasAdded = entries.some(entry => entry.resource.added);

  const lines = useMemo<ResourceLine[]>(() => entries.map(entry => {
    const rowKey = entry.rowKey;
    const actual = removed ? entry.removedActual : report?.actuals?.resources?.[rowKey];
    return {
      rowKey,
      resource: entry.resource,
      actual,
      editable: !locked && !removed && !entry.untracked,
    };
  }), [entries, removed, report, locked]);

  const columns = useMemo<InlineGlideColumn[]>(() => {
    const cols: InlineGlideColumn[] = [{ key: 'name', label: 'Element', width: 200, identity: true }];
    if (showBoardId) cols.push({ key: 'id', label: 'ID', width: 56, align: 'center' });
    if (removed) cols.push({ key: 'schedule', label: 'Schedule', width: 140 });
    else cols.push({ key: 'planned', label: 'Planned call', width: 108, align: 'center' });
    if (hasAdded) cols.push({ key: 'added', label: 'Added', width: 72 });
    if (!preview) cols.push({ key: 'status', label: 'Status', width: 116 });
    for (const key of stageKeys) {
      cols.push({ key: `stage:${key}`, label: stageLabels.get(key) || key, width: 104, align: 'center' });
    }
    if (!preview) {
      cols.push({ key: 'released', label: 'Released', width: 104, align: 'center' });
      cols.push({ key: 'variance', label: 'Variance', width: 96, align: 'center', role: 'calculated' });
      cols.push({ key: 'note', label: 'Note', width: 200 });
    }
    return cols;
  }, [showBoardId, removed, preview, stageKeys, stageLabels, hasAdded]);

  const rows = useMemo(() => lines.map((line, index) => {
    const plannedStages = line.resource.plannedStages || {};
    const actual = line.actual;
    const cells: Record<string, string> = {
      key: line.rowKey,
      name: line.resource.name || line.resource.key || '—',
      planned: entries[index].plannedCall || '',
      added: line.resource.added ? 'Yes' : '',
    };
    if (showBoardId) cells.id = line.resource.boardId || '';
    if (removed) cells.schedule = 'No longer scheduled';
    if (!preview) {
      cells.status = entries[index].untracked ? 'Plan only' : statusLabelOf(actual?.status);
      for (const stageKey of stageKeys) {
        const actualStage = (actual?.stages?.[stageKey] || '').trim();
        const planned = hasOwn(plannedStages, stageKey) ? displayClock(plannedStages[stageKey]) : '';
        cells[`stage:${stageKey}`] = actualStage ? displayClock(actualStage) : planned;
      }
      cells.released = displayClock(actual?.released);
      const variance = resourceVariance(plannedStages, actual, stageKeys);
      cells.variance = variance == null ? '' : signedVariance(variance);
      cells.note = (actual?.note || '').trim();
    } else {
      for (const stageKey of stageKeys) {
        cells[`stage:${stageKey}`] = hasOwn(plannedStages, stageKey) ? displayClock(plannedStages[stageKey]) : '';
      }
    }
    return cells;
  }), [lines, showBoardId, removed, preview, stageKeys, entries]);

  const editableKeys = useMemo(() => {
    if (locked || removed) return EMPTY_KEYS;
    const keys = new Set<string>(['status', 'released', 'note']);
    for (const stageKey of stageKeys) keys.add(`stage:${stageKey}`);
    return keys;
  }, [locked, removed, stageKeys]);

  const getEditor = useCallback((index: number, key: string): GlideColumnEditor | undefined => {
    const line = lines[index];
    if (!report || !line?.editable) return;
    if (key === 'status') return STATUS_EDITOR;
    if (key === 'note') return { kind: 'text', align: 'left', placeholder: 'Note' };
    if (key !== 'released' && !key.startsWith('stage:')) return;
    const stages = line.resource.plannedStages;
    const anchor = key === 'released' ? releasedAnchor(stages, stageKeys, baseline.generalCall)
      : stageAnchor(stages, stageKeys, key.slice(6), baseline.generalCall);
    return { kind: 'callTime', align: 'center', ...reportClock(report, anchor) };
  }, [lines, report, stageKeys, baseline.generalCall]);

  const getCellContent = useCallback((col: InlineGlideColumn, row: Record<string, string>, rowIndex: number): GridCell => {
    const line = lines[rowIndex];
    const value = row[col.key] || '';
    if (!line) return textCell('', { readonly: true, allowOverlay: false });
    if (col.key === 'name' || col.key === 'id' || col.key === 'schedule' || col.key === 'planned' || col.key === 'added') {
      return textCell(value, { readonly: true, allowOverlay: false, align: col.align, displayData: value || '—' });
    }
    if (col.key === 'variance') {
      if (!value) {
        return textCell('', {
          readonly: true, allowOverlay: false, align: col.align, role: 'calculated',
          displayData: 'Not reported', themeOverride: { ...MUTED_BLANK_THEME },
        });
      }
      return textCell(value, { readonly: true, allowOverlay: false, align: col.align, role: 'calculated' });
    }
    if (preview) {
      return textCell(value, {
        readonly: true, allowOverlay: false, align: col.align, displayData: value || '—',
      });
    }
    if (col.key === 'status') {
      if (value) return customCell(value, line.editable, col.align, dark);
      if (!line.editable) {
        return seededTextCell('', {
          readonly: true, allowOverlay: false, align: col.align,
          displayData: 'Not reported', themeOverride: { ...MUTED_BLANK_THEME },
        });
      }
      return multiActionFieldCell({
        value: '',
        placeholder: 'Not reported',
        align: col.align,
        readonly: false,
        allowOverlay: true,
      });
    }
    if (col.key === 'released') {
      if (value) return customCell(value, line.editable, col.align, dark);
      return seededTextCell('', {
        readonly: !line.editable, allowOverlay: line.editable, align: col.align,
        displayData: 'Not reported', themeOverride: { ...MUTED_BLANK_THEME },
      });
    }
    if (col.key === 'note') {
      if (value) {
        return seededTextCell(value, {
          readonly: !line.editable, allowOverlay: line.editable, align: col.align, displayData: value,
        });
      }
      return seededTextCell('', {
        readonly: !line.editable, allowOverlay: line.editable, align: col.align,
        displayData: 'Not reported', themeOverride: { ...MUTED_BLANK_THEME },
      });
    }
    if (col.key.startsWith('stage:')) {
      const stageKey = col.key.slice('stage:'.length);
      const plannedStages = line.resource.plannedStages || {};
      const hasPlanned = hasOwn(plannedStages, stageKey);
      const rawActual = (line.actual?.stages?.[stageKey] || '').trim();
      if (rawActual) return customCell(value, line.editable && hasPlanned, col.align, dark);
      if (!hasPlanned) {
        return seededTextCell('', {
          readonly: true, allowOverlay: false, align: col.align,
          displayData: 'Not reported', themeOverride: { ...MUTED_BLANK_THEME },
        });
      }
      if (value) {
        return seededTextCell(value, {
          readonly: !line.editable, allowOverlay: line.editable, align: col.align, displayData: value,
        });
      }
      return seededTextCell('', {
        readonly: !line.editable, allowOverlay: line.editable, align: col.align,
        displayData: 'Not reported', themeOverride: { ...MUTED_BLANK_THEME },
      });
    }
    return textCell(value, { readonly: true, allowOverlay: false, align: col.align, displayData: value || '—' });
  }, [lines, preview, dark]);

  const onCommit = useCallback((edits: InlineGlideEdit[]) => {
    if (locked || removed || !report) return;
    const actions: Action[] = [];
    for (const { row: rowIndex, colKey, value: raw } of edits) {
      const line = lines[rowIndex];
      if (!line || !line.editable) continue;
      const plannedStages = line.resource.plannedStages || {};
      const input = raw.trim();

      if (colKey === 'status') {
        const parsed = parseStatusInput(raw);
        if (!parsed.valid) continue;
        const prior = line.actual?.status ?? null;
        if (parsed.value === prior) continue;
        actions.push(resourceAction(report, line, 'status', parsed.value));
        continue;
      }

      if (colKey === 'note') {
        const next = input.slice(0, 500);
        const prior = (line.actual?.note || '').trim();
        if (next === prior) continue;
        actions.push(resourceAction(report, line, 'note', next || null));
        continue;
      }

      if (colKey === 'released') {
        const prior = (line.actual?.released || '').trim();
        if (!input) {
          if (!prior) continue;
          actions.push(resourceAction(report, line, 'released', null));
          continue;
        }
        const resolved = reportClock(report, releasedAnchor(plannedStages, stageKeys, baseline.generalCall)).commit(input);
        if (!resolved) continue;
        if (resolved === prior) continue;
        actions.push(resourceAction(report, line, 'released', resolved));
        continue;
      }

      if (colKey.startsWith('stage:')) {
        const stageKey = colKey.slice('stage:'.length);
        if (!hasOwn(plannedStages, stageKey)) continue;
        const prior = (line.actual?.stages?.[stageKey] || '').trim();
        if (!input) {
          if (!prior) continue;
          actions.push(resourceAction(report, line, 'stage', null, stageKey));
          continue;
        }
        const resolved = reportClock(report, stageAnchor(plannedStages, stageKeys, stageKey, baseline.generalCall)).commit(input);
        if (!resolved) continue;
        if (resolved === prior) continue;
        const plannedClock = resolveAbsoluteClock(plannedStages[stageKey]);
        if (!prior && plannedClock && resolved === plannedClock) continue;
        actions.push(resourceAction(report, line, 'stage', resolved, stageKey));
      }
    }
    if (actions.length === 0) return;
    if (actions.length > 1) dispatch({ type: 'BATCH_START' });
    for (const action of actions) dispatch(action);
    if (actions.length > 1) dispatch({ type: 'BATCH_COMMIT' });
  }, [locked, removed, report, lines, stageKeys, baseline.generalCall, dispatch]);

  const iconTooltip = useCallback((_row: Record<string, string>, rowIndex: number, columnKey: string) => {
    const line = lines[rowIndex];
    if (!line) return null;
    if (columnKey === 'status') return line.actual?.status ? 'Custom value' : null;
    if (columnKey === 'released') return (line.actual?.released || '').trim() ? 'Custom value' : null;
    if (columnKey.startsWith('stage:')) {
      const stageKey = columnKey.slice('stage:'.length);
      return (line.actual?.stages?.[stageKey] || '').trim() ? 'Custom value' : null;
    }
    return null;
  }, [lines]);

  return (
    <InlineGlideTable
      dataAttr="data-daily-report-resource-times"
      dataCategory={category}
      presenceScope={`${scope}:resources:${removed ? 'removed' : 'active'}:${category}`}
      columns={columns}
      rows={rows}
      getCellContent={getCellContent}
      getEditor={getEditor}
      columnSizing="fill"
      editableKeys={editableKeys}
      readOnly={removed ? true : locked}
      onCommit={onCommit}
      iconTooltip={iconTooltip}
    />
  );
}

export default function DailyReportResourcesSection({
  baseline, report, project, readOnly, dispatch, scope,
}: DailyReportResourcesSectionProps) {
  const settings = useMemo(() => getCallTimeSettings(project), [project]);
  const stageOrder = useMemo(() => (settings.stages || []).map(stage => stage.key), [settings]);
  const stageLabels = useMemo(
    () => new Map((settings.stages || []).map(stage => [stage.key, stage.label || stage.key])),
    [settings],
  );

  const activeByCategory = useMemo(() => {
    const map = new Map<string, ResourceEntry[]>();
    const seen = new Set<string>();
    const planned = new Map(baseline.elements.map(el => [resourceKey(el.category, el.key), el]));
    for (const resource of baseline.resources || []) {
      if (!resource || typeof resource.category !== 'string' || typeof resource.key !== 'string') continue;
      const rowKey = resourceKey(resource.category, resource.key);
      if (seen.has(rowKey)) continue;
      seen.add(rowKey);
      const entry: ResourceEntry = { rowKey, resource, plannedCall: planned.get(rowKey)?.plannedCall };
      const bucket = map.get(resource.category);
      if (bucket) bucket.push(entry);
      else map.set(resource.category, [entry]);
    }
    for (const [rowKey, element] of planned) {
      if (seen.has(rowKey)) continue;
      const entries = map.get(element.category) ?? [];
      entries.push({ rowKey, resource: { ...element, plannedStages: {} }, plannedCall: element.plannedCall, untracked: true });
      map.set(element.category, entries);
    }
    return map;
  }, [baseline.resources, baseline.elements]);

  const removedByCategory = useMemo(() => {
    const map = new Map<string, ResourceEntry[]>();
    const activeKeys = new Set<string>();
    for (const resource of baseline.resources || []) {
      if (resource && typeof resource.category === 'string' && typeof resource.key === 'string') {
        activeKeys.add(resourceKey(resource.category, resource.key));
      }
    }
    const seen = new Set<string>();
    for (const entry of report?.actuals?.removedResources || []) {
      if (!entry || typeof entry.category !== 'string' || typeof entry.key !== 'string') continue;
      const rowKey = resourceKey(entry.category, entry.key);
      if (activeKeys.has(rowKey) || seen.has(rowKey)) continue;
      seen.add(rowKey);
      const resource: DailyReportBaselineResource = {
        category: entry.category,
        key: entry.key,
        name: entry.name || entry.key,
        ...(entry.boardId ? { boardId: entry.boardId } : {}),
        plannedStages: entry.plannedStages || {},
      };
      const item: ResourceEntry = { rowKey, resource, removedActual: entry.actual };
      const bucket = map.get(entry.category);
      if (bucket) bucket.push(item);
      else map.set(entry.category, [item]);
    }
    return map;
  }, [baseline.resources, report?.actuals?.removedResources]);

  if (activeByCategory.size === 0 && removedByCategory.size === 0) {
    return <p className="text-xs text-[color:var(--ui-text-faint)]">No called resources were captured for this day.</p>;
  }

  let removedCount = 0;
  for (const entries of removedByCategory.values()) removedCount += entries.length;

  return (
    <div className="space-y-3" data-daily-report-resources>
      {[...activeByCategory.entries()].map(([category, entries]) => (
        <DayTable key={category} data-daily-report-resource-category={category}
          title={getLabel(category, category.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()), project.categoryLabels)}
          count={entries.length}>
          <ResourceGrid
            baseline={baseline}
            report={report}
            project={project}
            readOnly={readOnly}
            dispatch={dispatch}
            scope={scope}
            category={category}
            entries={entries}
            stageOrder={stageOrder}
            stageLabels={stageLabels}
            removed={false}
          />
        </DayTable>
      ))}
      {removedCount > 0 && (
        <section
          className="space-y-2 rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-band)] p-2.5"
          data-daily-report-removed-resources
          aria-label="No longer scheduled"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center rounded-full border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-muted)]"
              data-daily-report-removed-label
            >
              No longer scheduled
            </span>
            <span className="text-[11px] text-[color:var(--ui-text-faint)]">
              {removedCount} removed from the current plan — recorded facts stay with this report.
            </span>
          </div>
          {[...removedByCategory.entries()].map(([category, entries]) => (
            <div key={category} data-daily-report-removed-resource-category={category}>
              <h4 className="mb-1 text-xs font-semibold text-[color:var(--ui-text)]">
                {getLabel(category, category, project.categoryLabels)} · {entries.length}
              </h4>
              <ResourceGrid
                baseline={baseline}
                report={report}
                project={project}
                readOnly
                dispatch={dispatch}
                scope={scope}
                category={category}
                entries={entries}
                stageOrder={stageOrder}
                stageLabels={stageLabels}
                removed
              />
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
