import React, { useCallback, useMemo } from 'react';
import { Clock, X } from 'lucide-react';
import { useKitTheme } from '@gabriel/ui-kit';
import type { GridCell } from '@glideapps/glide-data-grid';
import type { DayElementEntry, DayView } from '../../../lib/dayView';
import type { DayMeta, Project } from '../../../types';
import { callRefOptions, computeElementCallChain, describeCalculatedCallStage, describeCallStageOverride, getCallTimeSettings, isValidTimeExpression, setElementCall, type ResolvedCallTimeExpression } from '../../../lib/callTimes';
import { dayCallContext } from '../../../lib/dayCrew';
import { createDayTimesTheme } from '../../../lib/glideTheme';
import { doodCellStyle, doodCellText } from '../../../lib/doodCells';
import { getLabel } from '../../../lib/categories';
import { isSeededNoop, multiActionFieldCell, sourceStatusTheme, textCell } from '../../../lib/glideCells';
import type { GlideColumnEditor } from '../../../lib/glideEditor';
import InlineGlideTable, { type InlineGlideColumn, type InlineGlideEdit } from '../../InlineGlideTable';
import { ContextMenuItem } from '../../ContextMenu';
import FirstSceneTooltip from './FirstSceneTooltip';

/**
 * Day Times Glide (roadmap 101) — one compact spreadsheet per element category,
 * embedded directly in the Day Manager's Call Times card. Rows are the day's
 * elements of that category; columns are
 * `ID | Character | SWF | <stage columns from the Call Times settings>`. Every
 * write goes through the SAME `daybreakMeta.elementCalls` path as the rest of
 * the app (`setElementCall` + `patchMeta`), so the grid and Copy-from-day can
 * never drift. Cells hold the raw expression; the resolved time shows when not
 * editing, with a trailing source/status icon (custom override vs calculated
 * from the next stage in the chain). Grid mechanics live in `InlineGlideTable`.
 */
export interface DayTimesGlideProps {
  day: DayView;
  category: string;
  patchMeta: (patch: Partial<DayMeta>) => void;
  project: Project;
  readOnly?: boolean;
  /** Right-click the grid header → "Edit Call Time Stages…" opens the settings
   *  modal (owned by the Day Manager composition root). */
  onEditCallTimesSettings?: () => void;
  /** Hovered row's first scene id (item 115) → highlight that strip. */
  onHighlightScene?: (sceneId: string | null) => void;
  /** Item 169: hide the first-scene hover preview while the Call Sheet's Times
   *  toggle is off (the preview is a times/durations affordance). */
  showTimes?: boolean;
  /** Item 164: remove an element the user ADDED to the day (no scene) from its
   *  row context menu. Omit to keep every row permanent. */
  onRemoveExtra?: (key: string) => void;
  /** Peer-selection scope (roadmap 234) — the host names the LOGICAL grid
   *  (`day:3:times:cast`, `callsheet:3:times:cast`); omitted = out of presence. */
  presenceScope?: string;
}

interface SheetColumn extends InlineGlideColumn {}

type GridRow = Record<string, string> & { key: string };

const ID_COL = 'id';
const NAME_COL = 'name';
const ARTISTE_COL = 'artiste';
const SWF_COL = 'swf';

/** Simple informative label for a timing cell's source state. */
function sourceStatusLabel(overridden: boolean): 'Custom value' | 'Calculated' {
  return overridden ? 'Custom value' : 'Calculated';
}

const DayTimesGlide: React.FC<DayTimesGlideProps> = ({ day, category, patchMeta, project, readOnly, onEditCallTimesSettings, onHighlightScene, showTimes = true, presenceScope, onRemoveExtra }) => {
  const gridMode = useKitTheme()?.mode ?? 'light';
  const dark = gridMode === 'dark';
  const settings = useMemo(() => getCallTimeSettings(project), [project]);
  const stageKeys = useMemo(() => settings.categoryStages[category] || [], [settings, category]);
  const stageDefs = useMemo(
    () => settings.stages.filter(s => stageKeys.includes(s.key)),
    [settings.stages, stageKeys],
  );
  const stageDefByKey = useMemo(() => new Map(stageDefs.map(d => [d.key, d])), [stageDefs]);
  // The LAST configured stage is the chain anchor (On Set) — its default is
  // the first-scene call, not a lead expression.
  const anchorKey = stageDefs.length > 0 ? stageDefs[stageDefs.length - 1].key : '';

  const entries: DayElementEntry[] = category === 'cast' ? day.cast : (day.elements[category] || []);
  const stageKeySet = useMemo(() => new Set(stageKeys), [stageKeys]);
  const callContext = useMemo(
    () => dayCallContext(project, day.meta, day.callTime, [category, ...day.crewGroups.map(g => g.dept)]),
    [project, day.meta, day.callTime, category, day.crewGroups],
  );
  const refOptions = useMemo(() => callRefOptions(callContext.departments), [callContext.departments]);

  const resolvedByKey = useMemo(() => {
    const map = new Map<string, Record<string, { time: string; dayOffset?: number; issue?: { code: string; message: string } }>>();
    for (const e of entries) {
      const overrides = day.meta.elementCalls?.[category]?.[e.key];
      map.set(e.key, computeElementCallChain(settings.stages, stageKeys, e.firstCallTime, overrides, callContext));
    }
    return map;
  }, [entries, day.meta.elementCalls, category, settings.stages, stageKeys, callContext]);

  const rows = useMemo<GridRow[]>(() => entries.map(e => {
    const row: GridRow = {
      key: e.key,
      [ID_COL]: e.boardId || '',
      [NAME_COL]: e.name,
      [ARTISTE_COL]: e.performer || '',
      // The SWF column is the element's DOOD start/work/finish letter for this
      // day (same vocabulary the stage-less fallback grids use) — NOT the day
      // status code.
      [SWF_COL]: e.dood || '',
    };
    const overrides = day.meta.elementCalls?.[category]?.[e.key];
    for (const key of stageKeys) row[key] = (overrides?.[key as keyof typeof overrides] as string | undefined) || '';
    return row;
  }), [entries, day.meta.elementCalls, category, stageKeys]);

  const columns = useMemo<SheetColumn[]>(() => [
    { key: ID_COL, label: 'ID', width: 48, align: 'center', group: 'Element', identity: false },
    { key: NAME_COL, label: 'Character', width: 220, group: 'Element', identity: true },
    ...(category === 'cast' ? [{ key: ARTISTE_COL, label: 'Artiste', width: 180, group: 'Element' } as SheetColumn] : []),
    { key: SWF_COL, label: 'SWF', width: 48, align: 'center', group: 'Element' },
    ...stageDefs.map<SheetColumn>(def => ({ key: def.key, label: def.abbrev || def.label, width: 88, align: 'center', group: 'Call times' })),
  ], [stageDefs, category]);

  const getCellContent = useCallback((col: InlineGlideColumn, row: Record<string, string>, _rowIndex: number): GridCell => {
    if (col.key === ID_COL) {
      return textCell(row[col.key], { readonly: true, allowOverlay: false, align: 'center', cursor: 'default', themeOverride: { textDark: '#a1a1aa' } });
    }
    if (col.key === SWF_COL) {
      const letter = row[SWF_COL];
      return textCell(letter, {
        readonly: true,
        allowOverlay: false,
        align: 'center',
        cursor: 'default',
        displayData: doodCellText(letter),
        themeOverride: { textDark: doodCellStyle(letter).fg },
      });
    }
    if (col.key === NAME_COL || col.key === ARTISTE_COL) {
      return textCell(row[col.key], { readonly: true, allowOverlay: false, cursor: 'default', themeOverride: { textDark: '#52525b' } });
    }
    const raw = row[col.key] || '';
    const resolvedCall = resolvedByKey.get(row.key)?.[col.key];
    const resolved = resolvedCall?.time || '';
    const resolvedDisplay = resolvedCall?.issue
      ? '!'
      : `${resolved}${resolvedCall?.dayOffset ? (resolvedCall.dayOffset > 0 ? ` +${resolvedCall.dayOffset}d` : ` -${Math.abs(resolvedCall.dayOffset)}d`) : ''}`;
    // No override stored → seed the editor with the DEFAULT expression (the
    // stage lead, e.g. `-1h`) when there is one, else the resolved time, fully
    // selected (roadmap 141) — so editing a computed cell shows what produced
    // the time, and typing replaces it instead of starting blank.
    const lead = resolved && col.key !== anchorKey ? (stageDefByKey.get(col.key)?.lead || '') : '';
    const overridden = !!raw;
    const seed = raw || lead || resolved;
    const cell = multiActionFieldCell({
      value: seed,
      displayValue: resolvedDisplay,
      align: 'center',
      readonly: !!readOnly,
      allowOverlay: !readOnly,
      themeOverride: overridden ? sourceStatusTheme('custom', dark) : undefined,
      state: overridden
        ? { icon: 'custom', label: sourceStatusLabel(true), tone: 'violet' }
        : { icon: 'calculated', label: sourceStatusLabel(false), tone: 'neutral' },
      statePlacement: 'trailing',
      actions: [],
    });
    return {
      ...cell,
      selectionRange: seed.length > 0 ? ([0, seed.length] as const) : undefined,
    } as GridCell;
  }, [resolvedByKey, readOnly, anchorKey, stageDefByKey, dark]);

  const resolveStageDraft = useCallback((
    entry: DayElementEntry,
    colKey: string,
    raw: string,
  ): ResolvedCallTimeExpression => {
    const trimmed = raw.trim();
    if (!trimmed) return { status: 'empty' };
    if (!isValidTimeExpression(trimmed)) {
      return {
        status: 'error',
        issue: { code: 'invalid-expression', message: 'Enter a time like 7:30, an offset like -30m, or a call reference.' },
      };
    }
    const current = ((day.meta.elementCalls?.[category]?.[entry.key] || {}) as Record<string, string>);
    const candidate = { ...current, [colKey]: trimmed };
    const chain = computeElementCallChain(settings.stages, stageKeys, entry.firstCallTime, candidate as typeof current as never, callContext);
    const resolved = chain[colKey];
    if (!resolved) return { status: 'error', issue: { code: 'missing-source', message: 'Call stage is not configured.' } };
    if (resolved.issue) return { status: 'error', issue: resolved.issue };
    if (!resolved.time) return { status: 'error', issue: { code: 'missing-source', message: 'The call time has no valid source.' } };
    return { status: 'clock', time: resolved.time, ...(resolved.dayOffset ? { dayOffset: resolved.dayOffset } : {}) };
  }, [day.meta.elementCalls, category, settings.stages, stageKeys, callContext]);

  /** Call-time cells reuse the shared TimeField + token picker (RM-479). */
  const getEditor = useCallback((rowIndex: number, colKey: string): GlideColumnEditor | undefined => {
    if (!stageKeySet.has(colKey)) return undefined;
    const entry = entries[rowIndex];
    if (!entry) return undefined;
    return {
      kind: 'callTime',
      align: 'center',
      ariaLabel: `${entry.name} — ${stageDefByKey.get(colKey)?.label || colKey}`,
      callRefs: refOptions,
      expressionContext: callContext,
      resolveExpression: (raw: string) => resolveStageDraft(entry, colKey, raw),
    };
  }, [stageKeySet, entries, stageDefByKey, refOptions, callContext, resolveStageDraft]);

  const onCommit = useCallback((edits: InlineGlideEdit[]) => {
    let calls = day.meta.elementCalls;
    let changed = false;
    for (const edit of edits) {
      const entry = entries[edit.row];
      if (!entry) continue;
      const prior = ((day.meta.elementCalls?.[category]?.[entry.key] || {}) as Record<string, string>)[edit.colKey] || '';
      const resolved = resolvedByKey.get(entry.key)?.[edit.colKey]?.time || '';
      const lead = resolved && edit.colKey !== anchorKey ? (stageDefByKey.get(edit.colKey)?.lead || '') : '';
      // The editor seeds with the default expression / resolved time when
      // nothing is stored — an unchanged commit (Enter/blur) must NOT pin a
      // spurious override.
      if (isSeededNoop(prior, prior || lead || resolved, edit.value)) continue;
      calls = setElementCall(calls, category, entry.key, edit.colKey, edit.value);
      changed = true;
    }
    if (changed) patchMeta({ elementCalls: calls });
  }, [day.meta.elementCalls, entries, category, resolvedByKey, anchorKey, stageDefByKey, patchMeta]);

  return (
    <InlineGlideTable
      dataAttr="data-day-times-glide"
      dataCategory={category}
      presenceScope={presenceScope}
      viewKey={false}
      selectionKey={presenceScope ?? `day-times:${day.sectionIndex}:${category}`}
      columns={columns}
      rows={rows}
      getCellContent={getCellContent}
      onCommit={onCommit}
      flashValue={(row, _rowIndex, colKey) => {
        if (!stageKeySet.has(colKey)) return row[colKey] ?? '';
        return resolvedByKey.get(row.key)?.[colKey]?.time || '';
      }}
      getEditor={getEditor}
      editableKeys={stageKeySet}
      readOnly={readOnly}
      createTheme={createDayTimesTheme}
      onRowHover={onHighlightScene ? (i) => {
        const e = i == null ? null : entries[i];
        onHighlightScene(e ? (day.scenes[e.firstScene - 1]?.scene?.id ?? null) : null);
      } : undefined}
      rowTooltip={showTimes ? (_row, i) => {
        const e = entries[i];
        if (!e) return null;
        const overrides = day.meta.elementCalls?.[category]?.[e.key];
        return (
          <FirstSceneTooltip
            project={project}
            day={day}
            firstScene={e.firstScene}
            callTime={e.firstCallTime}
            title={e.boardId ? `${e.boardId}. ${e.name}` : e.name}
            categoryLabel={getLabel(category, category, project.categoryLabels)}
            overridden={!!overrides && Object.values(overrides).some(Boolean)}
            added={e.added}
          />
        );
      } : undefined}
      iconTooltip={(row, rowIndex, colKey) => {
        if (!colKey || !stageKeySet.has(colKey) || !entries[rowIndex]) return null;
        const call = resolvedByKey.get(row.key || entries[rowIndex].key)?.[colKey];
        if (call?.issue) return call.issue.message;
        if (row[colKey]) return describeCallStageOverride(settings.stages, stageKeys, colKey, row[colKey]);
        return describeCalculatedCallStage(settings.stages, stageKeys, colKey);
      }}
      rowMenuItems={onRemoveExtra ? (rowIndex, close) => {
        const e = entries[rowIndex];
        if (!e?.added) return null;
        return (
          <ContextMenuItem
            onClick={() => { close(); onRemoveExtra(e.key); }}
            icon={<X className="w-3.5 h-3.5" />}
          >
            Remove from day
          </ContextMenuItem>
        );
      } : undefined}
      headerMenuItems={onEditCallTimesSettings ? close => (
        <ContextMenuItem
          onClick={() => { close(); onEditCallTimesSettings(); }}
          icon={<Clock className="w-3.5 h-3.5" />}
        >
          Edit Call Time Stages…
        </ContextMenuItem>
      ) : undefined}
    />
  );
};

export default DayTimesGlide;
