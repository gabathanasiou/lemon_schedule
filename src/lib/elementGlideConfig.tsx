import React from 'react';
import type { GridCell, Item } from '@glideapps/glide-data-grid';
import type { DayTypeDef } from '../types';
import type { ElementManagerRow } from './elementManagerData';
import type { ElementDayStats } from './elementDayStats';
import type { GlideColumnDef, GlideRow, GlideShellCellContext, GlideShellConfig, GlideShellToolbarContext, GlidePastePlan } from './glideShell';
import { buildCategoryPastePlan } from './glideShell';
import { CAST_DETAIL_FIELDS } from './castDetails';
import { textCell } from './glideCells';
import { formatDateShort } from './utils';
import { kitActionFieldCell, kitGlyphCell, kitGlyphGroupCell } from '@gabriel/ui-kit/glide-controls';
import type { PasteColumn, PasteRange } from './glidePaste';
import { elementManagerPresenceScope, elementManagerWidthStorageKey } from './elementManagerView';

/**
 * Element Manager Glide view config (roadmap 330).
 *
 * Pure column/row builders + the shared full-height `GlideGridShell` config.
 * The classic table and this view share the SAME `useRowBuffer` write engine
 * (`onCellEdit` feeds the buffer), category/search/actions and validation; the
 * pure helpers below are unit-tested for column keys, default visibility,
 * priorities, day statistics and raw copy values.
 */

export const ELEMENT_GLIDE_ACTIONS_KEY = 'actions';
export const ELEMENT_GLIDE_BOARD_ID_KEY = 'boardId';
export const ELEMENT_GLIDE_NAME_KEY = 'name';
export const ELEMENT_GLIDE_OCC_KEY = 'occ';
export const ELEMENT_GLIDE_START_KEY = 'startDate';
export const ELEMENT_GLIDE_FINISH_KEY = 'finishDate';
export const ELEMENT_GLIDE_TOTAL_DAYS_KEY = 'totalDays';

export function elementGlideDayKey(typeKey: string): string {
  return `day_${typeKey}`;
}

export function isElementGlideCastDetailKey(key: string): boolean {
  return CAST_DETAIL_FIELDS.some(f => f.key === key);
}

/** Identity / editability of a column key in the Glide view. */
export function isElementGlideEditableKey(key: string): boolean {
  return key === ELEMENT_GLIDE_BOARD_ID_KEY
    || key === ELEMENT_GLIDE_NAME_KEY
    || isElementGlideCastDetailKey(key);
}

export function isElementGlideComputedKey(key: string): boolean {
  return key === ELEMENT_GLIDE_OCC_KEY
    || key === ELEMENT_GLIDE_START_KEY
    || key === ELEMENT_GLIDE_FINISH_KEY
    || key === ELEMENT_GLIDE_TOTAL_DAYS_KEY
    || key.startsWith('day_');
}

/**
 * Available columns for one category. Cast-only booking details are hidden by
 * default via 402 `defaultVisible: false`; every day statistic is always
 * available (All / Manage columns). Defaults: Board ID, Name, Occ, Start,
 * Finish and the built-in Work day count — full stats + cast Details via 402.
 */
export function buildElementGlideColumnDefs(
  category: string,
  dayTypes: readonly Pick<DayTypeDef, 'key' | 'label'>[],
): GlideColumnDef[] {
  const isCast = category === 'cast';
  const defs: GlideColumnDef[] = [
    // Fixed painted View/Delete lane (never managed by the column manager).
    { key: ELEMENT_GLIDE_ACTIONS_KEY, label: '', width: 66 },
    {
      key: ELEMENT_GLIDE_BOARD_ID_KEY,
      label: 'Board ID',
      width: 96,
      align: 'center',
      group: 'Element',
      identity: true,
      priority: 1,
      description: 'Board ID label (lock it so Auto-ID never renumbers it)',
    },
    {
      key: ELEMENT_GLIDE_NAME_KEY,
      label: 'Name',
      width: 240,
      group: 'Element',
      identity: true,
      priority: 1,
      description: 'Element name (cast and sets are uppercase)',
    },
  ];
  if (isCast) {
    for (const f of CAST_DETAIL_FIELDS) {
      defs.push({
        key: f.key,
        label: f.label,
        width: f.width,
        group: 'Booking details',
        defaultVisible: false,
        priority: 5,
        description: `Cast ${f.label.toLowerCase()} — hidden by default; reveal via View`,
      });
    }
  }
  defs.push(
    {
      key: ELEMENT_GLIDE_OCC_KEY,
      label: 'Occ',
      width: 66,
      align: 'center',
      kind: 'computed',
      group: 'Schedule',
      priority: 2,
      description: 'Scenes that reference this element',
    },
    {
      key: ELEMENT_GLIDE_START_KEY,
      label: 'Start Date',
      width: 104,
      kind: 'computed',
      group: 'Schedule',
      priority: 3,
      description: 'First scheduled or attached day',
    },
    {
      key: ELEMENT_GLIDE_FINISH_KEY,
      label: 'Finish Date',
      width: 104,
      kind: 'computed',
      group: 'Schedule',
      priority: 3,
      description: 'Last scheduled or attached day',
    },
    {
      key: ELEMENT_GLIDE_TOTAL_DAYS_KEY,
      label: 'Total Days',
      width: 84,
      align: 'center',
      kind: 'computed',
      group: 'Schedule',
      defaultVisible: false,
      priority: 4,
      description: 'Production days + attached day-type days',
    },
  );
  for (const t of dayTypes) {
    defs.push({
      key: elementGlideDayKey(t.key),
      label: t.label,
      width: 80,
      align: 'center',
      kind: 'computed',
      group: 'Day types',
      defaultVisible: t.key === 'work',
      priority: t.key === 'work' ? 2 : 4,
      description: t.key === 'work' ? 'Production days scheduled' : `Days attached as ${t.label}`,
    });
  }
  return defs;
}

/** Flatten the buffered manager rows + day stats into the shell's string rows.
 *  Values stay RAW (ISO dates, unformatted numbers, multiline names) — the
 *  renderer formats display text and whole-table copy reads these values. */
export function buildElementGlideRows(
  rows: readonly ElementManagerRow[],
  dayStats: ReadonlyMap<string, ElementDayStats>,
  dayTypes: readonly Pick<DayTypeDef, 'key' | 'label'>[],
  category: string,
  categoryLabel: string,
): GlideRow[] {
  const isCast = category === 'cast';
  return rows.map(row => {
    const stats = dayStats.get(row.key);
    const out: GlideRow = {
      key: row.key,
      categoryKey: category,
      categoryLabel,
      [ELEMENT_GLIDE_BOARD_ID_KEY]: isCast ? row.id : row.boardId,
      [ELEMENT_GLIDE_NAME_KEY]: row.name,
      [ELEMENT_GLIDE_OCC_KEY]: String(row.occ ?? 0),
      [ELEMENT_GLIDE_START_KEY]: stats?.startDate ?? '',
      [ELEMENT_GLIDE_FINISH_KEY]: stats?.finishDate ?? '',
      [ELEMENT_GLIDE_TOTAL_DAYS_KEY]: String(stats?.totalDays ?? 0),
    };
    if (isCast) {
      for (const f of CAST_DETAIL_FIELDS) out[f.key] = String(row[f.key] ?? '');
    }
    for (const t of dayTypes) {
      out[elementGlideDayKey(t.key)] = String(t.key === 'work' ? (stats?.workDays ?? 0) : (stats?.statusCounts[t.key] ?? 0));
    }
    return out;
  });
}

/** Display text for one cell (copy/editing always use the raw row value). */
export function elementGlideDisplayValue(colKey: string, raw: string): string {
  if (colKey === ELEMENT_GLIDE_START_KEY || colKey === ELEMENT_GLIDE_FINISH_KEY) {
    return raw ? formatDateShort(raw) : '';
  }
  if (colKey === ELEMENT_GLIDE_NAME_KEY && raw.includes('\n')) {
    // Names may carry newlines from imported data; paint them on one line
    // without mutating the stored/copy value.
    return raw.replace(/\s*\n\s*/g, ' ');
  }
  return raw;
}

/** Classic table whole-table copy columns (kept in one pure helper so both
 *  manager views share the same data-column vocabulary and order). */
export interface ElementCopyColumn {
  key: string;
  label: string;
}

export function buildElementClassicCopyColumns(
  isCast: boolean,
  castDetailsOpen: boolean,
  dayTypes: readonly Pick<DayTypeDef, 'key' | 'label'>[],
): { view: ElementCopyColumn[]; all: ElementCopyColumn[] } {
  const base: ElementCopyColumn[] = [{ key: '__boardId', label: 'Board ID' }, { key: 'name', label: 'Name' }];
  const detailCols: ElementCopyColumn[] = isCast ? CAST_DETAIL_FIELDS.map(f => ({ key: f.key, label: f.label })) : [];
  const visibleDetails = isCast && castDetailsOpen ? detailCols : [];
  const stats: ElementCopyColumn[] = [
    { key: '__occ', label: 'Occ' },
    { key: '__startDate', label: 'Start Date' },
    { key: '__finishDate', label: 'Finish Date' },
    { key: '__totalDays', label: 'Total Days' },
    ...dayTypes.map(t => ({ key: `__day_${t.key}`, label: t.label })),
  ];
  return {
    view: [...base, ...visibleDetails, ...stats],
    all: [...base, ...detailCols, ...stats],
  };
}

export interface ElementGlideVisualState {
  flashKeys: ReadonlySet<string>;
  rejectedKey: string | null;
  lockedIds: ReadonlySet<string>;
}

export interface ElementGlideConfigOptions {
  category: string;
  categoryLabel: string;
  dayTypes: readonly DayTypeDef[];
  columnDefs: GlideColumnDef[];
  rows: readonly ElementManagerRow[];
  dayStats: ReadonlyMap<string, ElementDayStats>;
  lockedIds: ReadonlySet<string>;
  flashKeys: ReadonlySet<string>;
  rejectedKey: string | null;
  /** Live visual state override (root passes a ref getter so rejection/flash/
   *  lock repaints never rebuild the grid config or churn DataEditor props
   *  while an overlay editor is open). */
  getVisualState?: () => ElementGlideVisualState;
  locked: boolean;
  onCellEdit: (rowKey: string, colKey: string, value: string) => void;
  onToggleLock: (rowKey: string) => void;
  onOpenView: (rowKey: string) => void;
  onDeleteRow: (rowKey: string) => void;
  /** Multi-row delete (one buffer update/commit/undo). */
  onDeleteRows?: (rowKeys: string[]) => void;
  onAddRow: () => void;
  onPaste: (edits: { rowKey: string; colKey: string; value: string }[], newRows: Record<string, string>[]) => void;
  onSelectionRowKeyChange?: (rowKey: string | null) => void;
  renderToolbar: (ctx: GlideShellToolbarContext) => React.ReactNode;
  canRangeFill?: (colKey: string) => boolean;
}

/** Build the shared full-height shell config for the Element Manager Glide
 *  view (one manager workspace, both views over the same write buffer). */
export function buildElementGlideConfig(opts: ElementGlideConfigOptions): GlideShellConfig {
  const { category, categoryLabel, dayTypes, columnDefs, rows, dayStats, locked } = opts;
  const glideRows = buildElementGlideRows(rows, dayStats, dayTypes, category, categoryLabel);
  const flashBg = '#fee2e2';
  const visualState = (): ElementGlideVisualState => opts.getVisualState?.() ?? {
    flashKeys: opts.flashKeys,
    rejectedKey: opts.rejectedKey,
    lockedIds: opts.lockedIds,
  };

  const renderCell = (ctx: GlideShellCellContext): GridCell | null => {
    const { row, colDef, colKey, readOnly, locked: rowLocked } = ctx;
    const visual = visualState();
    const flash = visual.flashKeys.has(row.key);
    const rejected = visual.rejectedKey === row.key && colKey === ELEMENT_GLIDE_BOARD_ID_KEY;
    const themeOverride = flash || rejected ? { bgCell: flashBg, bgCellMedium: flashBg } : undefined;
    const raw = String(row[colKey] ?? '');

    if (colKey === ELEMENT_GLIDE_ACTIONS_KEY) {
      const labelBase = row.name || row[ELEMENT_GLIDE_BOARD_ID_KEY] || row.key;
      const viewButton = {
        icon: 'info' as const,
        label: `View ${labelBase}`,
        tone: 'neutral' as const,
        onActivate: () => opts.onOpenView(row.key),
      };
      let cell: GridCell;
      if (rowLocked) {
        // Read-only/viewer: View stays live (read-only-safe), trash hidden.
        // Only the real lock (`locked`) hides Delete; kbLocked (iPad keyboard
        // off) gates text editing, never lock/trash actions.
        cell = kitGlyphCell({ ...viewButton, lane: 'full' });
      } else {
        cell = kitGlyphGroupCell({
          lane: 'full',
          buttons: [
            viewButton,
            {
              icon: 'trash',
              label: `Delete ${labelBase}`,
              tone: 'danger',
              onActivate: () => opts.onDeleteRow(row.key),
            },
          ],
        });
      }
      return themeOverride ? { ...cell, themeOverride } as GridCell : cell;
    }

    if (colKey === ELEMENT_GLIDE_BOARD_ID_KEY) {
      const isLocked = visual.lockedIds.has(row.key);
      const labelBase = row.name || raw || row.key;
      const cell = kitActionFieldCell({
        value: raw,
        displayValue: raw,
        align: 'center',
        readonly: readOnly,
        allowOverlay: !readOnly,
        themeOverride,
        action: {
          icon: isLocked ? 'lock' : 'unlock',
          label: `${isLocked ? 'Unlock' : 'Lock'} Board ID ${labelBase}`,
          tone: 'neutral',
          // Lock/unlock stays live whenever the grid is not truly locked
          // (kbLocked only disables text editing above via `readOnly`).
          onActivate: rowLocked ? undefined : () => opts.onToggleLock(row.key),
        },
      });
      return cell as unknown as GridCell;
    }

    if (colKey === ELEMENT_GLIDE_NAME_KEY || isElementGlideCastDetailKey(colKey)) {
      return textCell(raw, {
        displayData: elementGlideDisplayValue(colKey, raw),
        readonly: readOnly,
        allowOverlay: !readOnly,
        themeOverride,
      });
    }

    // Computed day-statistic columns: calculated and read-only, never edited.
    const align = colDef.align === 'center' ? 'center' : colDef.align === 'right' ? 'right' : undefined;
    return textCell(raw, {
      displayData: elementGlideDisplayValue(colKey, raw),
      readonly: true,
      allowOverlay: false,
      align,
      role: 'calculated',
      themeOverride,
    });
  };

  const rowsVersion = [rows, dayStats, locked];

  return {
    widthStorageKey: elementManagerWidthStorageKey(category),
    presenceScope: elementManagerPresenceScope(category),
    followPlace: { tab: 'breakdown', sub: 'elements' },
    disableFollow: true,
    disableHeaderSort: true,
    hoverMode: 'cell',
    columnDefs,
    rowsVersion,
    buildRows: () => glideRows,
    categories: () => [],
    resolveCategoryKey: () => null,
    commitEdit: (_dispatch, row, colKey, newVal) => {
      if (locked) return;
      opts.onCellEdit(row.key, colKey, newVal);
    },
    createFromAddRow: () => {
      if (locked) return;
      opts.onAddRow();
    },
    planPaste: (target: Item, values: readonly (readonly string[])[], rowList: GlideRow[], columns: PasteColumn[], selection: PasteRange | null | undefined): GlidePastePlan => {
      const plan = buildCategoryPastePlan(target, values, rowList, columns, selection, raw => ({
        categoryKey: category,
        categoryLabel,
        values: raw,
      }));
      return {
        editRows: plan.editRows.filter(e => isElementGlideEditableKey(e.colKey)),
        newRows: plan.newRows,
      };
    },
    commitPaste: (_dispatch, plan, rowList) => {
      const edits = plan.editRows
        .map(e => ({ rowKey: rowList[e.row]?.key ?? '', colKey: e.colKey, value: e.val }))
        .filter(e => !!e.rowKey);
      opts.onPaste(edits, plan.newRows.map(nr => nr.values));
    },
    deleteRow: (_dispatch, row) => {
      if (locked) return;
      opts.onDeleteRow(row.key);
    },
    deleteRows: (_dispatch, rowsToDelete) => {
      if (locked) return;
      const keys = rowsToDelete.map(row => row.key);
      if (keys.length === 0) return;
      if (opts.onDeleteRows) opts.onDeleteRows(keys);
      else for (const key of keys) opts.onDeleteRow(key);
    },
    sortAction: () => { /* header sort disabled — the shared Sort menu owns order */ },
    async parseCSV() {
      return { count: 0, newCategories: [] };
    },
    commitImport: () => {},
    exportCSV: () => {},
    labels: {
      infoTitle: categoryLabel,
      infoCounts: () => [],
      importTitle: `Import ${categoryLabel} CSV`,
      importNoun: 'elements',
      importSummary: '',
      exportNoun: categoryLabel,
      goToManager: row => `Go to ${categoryLabel} → ${row.name || row.key}`,
    },
    renderCell,
    renderToolbar: opts.renderToolbar,
    canRangeFill: opts.canRangeFill ?? (colKey => colKey !== ELEMENT_GLIDE_BOARD_ID_KEY),
    onSelectionRowKeyChange: opts.onSelectionRowKeyChange,
  };
}
