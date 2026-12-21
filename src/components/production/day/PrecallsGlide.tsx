import React, { useCallback, useMemo } from 'react';
import { Clock } from 'lucide-react';
import { useKitTheme } from '@gabriel/ui-kit';
import type { GridCell } from '@glideapps/glide-data-grid';
import type { DayView } from '../../../lib/dayView';
import type { DayMeta, Project } from '../../../types';
import { dayCallContext, dayDepartments, hasDeptPrecallOverride, resolveDepartmentDraft, setDeptPrecall } from '../../../lib/dayCrew';
import { callRefOptions } from '../../../lib/callTimes';
import { createDayTimesTheme } from '../../../lib/glideTheme';
import { multiActionFieldCell, sourceStatusTheme, textCell } from '../../../lib/glideCells';
import type { GlideColumnEditor } from '../../../lib/glideEditor';
import InlineGlideTable, { type InlineGlideColumn, type InlineGlideEdit } from '../../InlineGlideTable';
import { ContextMenuItem } from '../../ContextMenu';

/**
 * Precalls glide (item 159) — the live face of the Precalls block in the Call
 * Sheet → Edit canvas, structured exactly like the Call Times glide: a compact
 * InlineGlideTable over the canonical `dayDepartments` pool. Cells seed the
 * effective pre-call expression (`-30m`, the template value included) and show
 * the resolved call time with a trailing source/status icon (custom day
 * override vs planned). Every write goes through the shared `setDeptPrecall` +
 * `patchMeta`, so the grid, the Day Manager Crew card and the call sheet can
 * never drift.
 *
 * `layout: 'horizontal'` transposes to one column per department with a single
 * call row (the block stores the same preference).
 */
export interface PrecallsGlideProps {
  day: DayView;
  project: Project;
  patchMeta: (patch: Partial<DayMeta>) => void;
  readOnly?: boolean;
  /** Include departments with no pre-call (their effective call shows). */
  includeAll?: boolean;
  /** `includeAll` mode: only these departments (undefined = every one). */
  include?: string[];
  layout?: 'vertical' | 'horizontal';
  /** Header right-click → "Edit Call Time Stages…" (template pre-calls live
   *  in the settings modal owned by the composition root). */
  onEditCallTimesSettings?: () => void;
  /** Peer-selection scope (roadmap 234) — the host names the LOGICAL grid;
   *  omitted = out of presence. */
  presenceScope?: string;
}

/** Simple informative label for a precall cell's source state. */
function sourceStatusLabel(overridden: boolean): 'Custom value' | 'Planned' {
  return overridden ? 'Custom value' : 'Planned';
}

const PrecallsGlide: React.FC<PrecallsGlideProps> = ({ day, project, patchMeta, readOnly, includeAll, include, layout = 'horizontal', onEditCallTimesSettings, presenceScope }) => {
  const gridMode = useKitTheme()?.mode ?? 'light';
  const dark = gridMode === 'dark';
  const departments = useMemo(
    () => dayDepartments(project, day.meta, day.callTime).filter(d => !d.excluded && (includeAll ? (!include || include.includes(d.dept)) : d.precall)),
    [project, day.meta, day.callTime, includeAll, include],
  );

  const vertical = layout !== 'horizontal';
  const callContext = useMemo(
    () => dayCallContext(project, day.meta, day.callTime, departments.map(d => d.dept)),
    [project, day.meta, day.callTime, departments],
  );
  const refOptions = useMemo(() => callRefOptions(callContext.departments), [callContext.departments]);

  // Vertical: one row per department. Horizontal: ONE row — each column is a
  // department (cells resolve by column key, not by row).
  const rows = useMemo<Record<string, string>[]>(
    () => vertical
      ? departments.map(d => ({
          key: d.dept,
          dept: d.dept,
          precall: d.precall,
          resolved: d.deptCall,
          resolvedOffset: d.deptCallDayOffset ? String(d.deptCallDayOffset) : '',
          resolvedIssue: d.deptCallIssue?.message || '',
          overridden: hasDeptPrecallOverride(day.meta, d.dept) ? 'true' : '',
        }))
      : [{ key: 'row' }],
    [vertical, departments, day.meta.departmentPrecalls],
  );

  const columns = useMemo<InlineGlideColumn[]>(() => vertical
    ? [
        { key: 'dept', label: 'Department', width: 180, group: 'Precalls', identity: true },
        { key: 'precall', label: 'Precall', width: 90, align: 'center' as const, group: 'Precalls' },
      ]
    : departments.map(d => ({ key: d.dept, label: d.dept, width: 100, align: 'center' as const, group: 'Departments' })),
    [vertical, departments]);

  const editableKeys = useMemo(
    () => new Set(vertical ? ['precall'] : departments.map(d => d.dept)),
    [vertical, departments],
  );

  /** One call cell: seed = effective expression (falls back to the resolved
   *  time), display = resolved, trailing source icon = day override vs planned. */
  const callCell = useCallback((precall: string, resolved: string, overridden: boolean, dayOffset = 0, issue = ''): GridCell => {
    const seed = precall || resolved;
    const offset = dayOffset ? (dayOffset > 0 ? ` +${dayOffset}d` : ` -${Math.abs(dayOffset)}d`) : '';
    const cell = multiActionFieldCell({
      value: seed,
      displayValue: issue ? '!' : `${resolved}${offset}`,
      align: 'center',
      readonly: !!readOnly,
      allowOverlay: !readOnly,
      themeOverride: overridden ? sourceStatusTheme('custom', dark) : undefined,
      state: overridden
        ? { icon: 'custom', label: sourceStatusLabel(true), tone: 'violet' }
        : { icon: 'plan', label: sourceStatusLabel(false), tone: 'neutral' },
      statePlacement: 'trailing',
      actions: [],
    });
    return {
      ...cell,
      selectionRange: seed.length > 0 ? ([0, seed.length] as const) : undefined,
    } as GridCell;
  }, [readOnly, dark]);

  /** Department pre-calls reuse the shared TimeField + token picker (RM-479). */
  const getEditor = useCallback((rowIndex: number, colKey: string): GlideColumnEditor | undefined => {
    if (!editableKeys.has(colKey)) return undefined;
    const dept = vertical ? rows[rowIndex]?.dept : colKey;
    if (!dept) return undefined;
    return {
      kind: 'callTime',
      align: 'center',
      ariaLabel: `${dept} pre-call`,
      callRefs: refOptions,
      expressionContext: callContext,
      resolveExpression: (raw: string) => resolveDepartmentDraft(project, day.meta, day.callTime, dept, raw),
    };
  }, [editableKeys, vertical, rows, refOptions, callContext, project, day.meta, day.callTime]);

  const getCellContent = useCallback((col: InlineGlideColumn, row: Record<string, string>): GridCell => {
    if (vertical && col.key === 'dept') {
      return textCell(row.dept, { readonly: true, allowOverlay: false, cursor: 'default', themeOverride: { textDark: '#52525b' } });
    }
    if (vertical) {
      return callCell(
        row.precall,
        row.resolved,
        row.overridden === 'true',
        Number(row.resolvedOffset) || 0,
        row.resolvedIssue || '',
      );
    }
    // Horizontal: the column IS the department.
    const d = departments.find(x => x.dept === col.key);
    if (!d) return textCell('', { readonly: true, allowOverlay: false });
    return callCell(
      d.precall,
      d.deptCall,
      hasDeptPrecallOverride(day.meta, d.dept),
      d.deptCallDayOffset || 0,
      d.deptCallIssue?.message || '',
    );
  }, [vertical, departments, day.meta.departmentPrecalls, callCell]);

  const onCommit = useCallback((edits: InlineGlideEdit[]) => {
    let meta: DayMeta = day.meta;
    let changed = false;
    const templatePrecalls = project.crewTemplate?.departmentPrecalls;
    for (const edit of edits) {
      const dept = vertical ? rows[edit.row]?.dept : edit.colKey;
      const d = dept ? departments.find(x => x.dept === dept) : undefined;
      if (!d) continue;
      const hasDay = hasDeptPrecallOverride(meta, d.dept);
      const prior = hasDay ? (meta.departmentPrecalls?.[d.dept] ?? '') : '';
      const template = (templatePrecalls?.[d.dept] ?? '').trim();
      const v = edit.value.trim();
      // Enter/blur on a seeded cell (the template pre-call or the resolved
      // time) must never pin a spurious override; clearing an inherited
      // template pre-call IS a real change (stores explicit none).
      if (v === '') {
        if ((hasDay && prior === '') || (!hasDay && !template)) continue;
      } else if (v === (prior || d.precall || d.deptCall).trim()) {
        continue;
      }
      meta = { ...meta, ...setDeptPrecall(meta, d.dept, edit.value, templatePrecalls) };
      changed = true;
    }
    if (changed) patchMeta({ departmentPrecalls: meta.departmentPrecalls });
  }, [day.meta, vertical, rows, departments, patchMeta, project.crewTemplate?.departmentPrecalls]);

  return (
    <InlineGlideTable
      dataAttr="data-precalls-glide"
      presenceScope={presenceScope}
      viewKey={false}
      selectionKey={presenceScope ?? `precalls:${day.sectionIndex}:${layout}`}
      columns={columns}
      rows={rows}
      getCellContent={getCellContent}
      onCommit={onCommit}
      flashValue={(row, _rowIndex, colKey) => {
        if (vertical) {
          if (colKey === 'precall') return row.resolved ?? '';
          return row[colKey] ?? '';
        }
        return departments.find(d => d.dept === colKey)?.deptCall ?? '';
      }}
      getEditor={getEditor}
      editableKeys={editableKeys}
      readOnly={readOnly}
      emptyLabel={readOnly ? 'No precalls on this day.' : 'No precalls yet — type a call time, or switch Departments to All.'}
      wrapHeaders={!vertical}
      baseHeaderHeight={vertical ? undefined : 46}
      createTheme={createDayTimesTheme}
      headerMenuItems={onEditCallTimesSettings ? close => (
        <ContextMenuItem
          onClick={() => { close(); onEditCallTimesSettings(); }}
          icon={<Clock className="w-3.5 h-3.5" />}
        >
          Edit Call Time Stages…
        </ContextMenuItem>
      ) : undefined}
      iconTooltip={(_row, rowIndex, colKey) => {
        if (!colKey) return null;
        if (vertical) {
          if (colKey !== 'precall' || !rows[rowIndex]) return null;
          return rows[rowIndex].resolvedIssue || sourceStatusLabel(rows[rowIndex].overridden === 'true');
        }
        const d = departments.find(x => x.dept === colKey);
        if (!d) return null;
        return d.deptCallIssue?.message || sourceStatusLabel(hasDeptPrecallOverride(day.meta, d.dept));
      }}
    />
  );
};

export default PrecallsGlide;
