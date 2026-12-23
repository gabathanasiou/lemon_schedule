import React from 'react';
import type { GridCell, Item } from '@glideapps/glide-data-grid';
import type { DayTypeDef } from '../types';
import type { ElementManagerRow } from './elementManagerData';
import type { ElementDayStats } from './elementDayStats';
import type { GlideColumnDef, GlideRow, GlideShellCellContext, GlideShellConfig, GlideShellToolbarContext, GlidePastePlan } from './glideShell';
import { buildCategoryPastePlan } from './glideShell';
import { CAST_DETAIL_FIELDS } from './castDetails';
import { textCell } from './glideCells';
import { WORKSPACE_SELECTION_BG } from './glideTheme';
import { formatDateShort } from './utils';
import { kitActionFieldCell, kitGlyphCell } from '@gabriel/ui-kit/glide-controls';
import type { PasteColumn, PasteRange } from './glidePaste';
import { elementManagerPresenceScope, elementManagerWidthStorageKey } from './elementManagerView';
import type { GlideBuiltinColumnPreset } from './glideColumnView';

/**
 * Element Manager Glide view config (roadmaps 330, 434).
 *
 * One Glide view over the shared `useRowBuffer` write engine. Pure column/row
 * builders + the full-height `GlideGridShell` config. The Board ID lock is its
 * own narrow leading column immediately before Board ID; the actions lane is
 * Delete-only; View lives in the Name cell's info lane and is revealed only on
 * the hovered/selected row. Whole-table copy skips both synthetic lanes.
 */

export const ELEMENT_GLIDE_ACTIONS_KEY = 'actions';
export const ELEMENT_GLIDE_LOCK_KEY = 'idLock';
export const ELEMENT_GLIDE_BOARD_ID_KEY = 'boardId';
export const ELEMENT_GLIDE_NAME_KEY = 'name';
export const ELEMENT_GLIDE_OCC_KEY = 'occ';
export const ELEMENT_GLIDE_START_KEY = 'startDate';
export const ELEMENT_GLIDE_FINISH_KEY = 'finishDate';
export const ELEMENT_GLIDE_TOTAL_DAYS_KEY = 'totalDays';

/** Shared column vocabulary (headers, named views and whole-table copy). */
export const ELEMENT_COLUMN_LABELS = {
  lock: 'Lock',
  boardId: 'Board ID',
  name: 'Name',
  scenes: 'Scenes',
  totalDays: 'Total Days',
  start: 'Start',
  finish: 'Finish',
  workDays: 'Work Days',
} as const;

/** Compact default widths for the dense Element Manager grid (roadmap 434). */
export const ELEMENT_GLIDE_WIDTHS = {
  actions: 48,
  lock: 44,
  boardId: 68,
  name: 190,
  dayStat: 80,
  totalDays: 84,
  date: 104,
  scenes: 66,
} as const;

export const ELEMENT_GLIDE_SELECTED_BG = WORKSPACE_SELECTION_BG;
export const ELEMENT_GLIDE_FLASH_BG = '#fee2e2';

export function elementGlideDayKey(typeKey: string): string {
  return `day_${typeKey}`;
}

/** Built-in `work` day count reads "Work Days" in headers/copy; custom day
 *  types keep their project label. */
export function elementDayTypeColumnLabel(type: Pick<DayTypeDef, 'key' | 'label'>): string {
  return type.key === 'work' ? ELEMENT_COLUMN_LABELS.workDays : type.label;
}

export function isElementGlideSyntheticKey(key: string): boolean {
  return key === ELEMENT_GLIDE_ACTIONS_KEY || key === ELEMENT_GLIDE_LOCK_KEY;
}

/** Default Glide visible keys, in resolved order:
 *  Board ID · Lock · Name · Scenes · Work Days · Total Days · Start · Finish. */
export function elementGlideDefaultColumnKeys(
  dayTypes: readonly Pick<DayTypeDef, 'key' | 'label'>[],
): string[] {
  const keys: string[] = [
    ELEMENT_GLIDE_BOARD_ID_KEY,
    ELEMENT_GLIDE_LOCK_KEY,
    ELEMENT_GLIDE_NAME_KEY,
    ELEMENT_GLIDE_OCC_KEY,
  ];
  if (dayTypes.some(t => t.key === 'work')) keys.push(elementGlideDayKey('work'));
  keys.push(ELEMENT_GLIDE_TOTAL_DAYS_KEY, ELEMENT_GLIDE_START_KEY, ELEMENT_GLIDE_FINISH_KEY);
  return keys;
}

export interface ElementGlideNamedView {
  id: string;
  name: string;
  /** Visible column keys in display order (includes locked leading columns). */
  keys: readonly string[];
}

/** Host named views offered in View → Column views. They are live layout
 *  templates: switching never touches saved personal presets. */
export function buildElementGlideNamedViews(
  category: string,
  dayTypes: readonly Pick<DayTypeDef, 'key' | 'label'>[],
): ElementGlideNamedView[] {
  const base = [ELEMENT_GLIDE_BOARD_ID_KEY, ELEMENT_GLIDE_LOCK_KEY, ELEMENT_GLIDE_NAME_KEY];
  const views: ElementGlideNamedView[] = [
    { id: 'summary', name: 'Summary', keys: elementGlideDefaultColumnKeys(dayTypes) },
  ];
  if (category === 'cast') {
    views.push({
      id: 'booking-details',
      name: 'Booking details',
      keys: [...base, ...CAST_DETAIL_FIELDS.map(f => f.key)],
    });
  }
  views.push({
    id: 'day-counts',
    name: 'Day counts',
    keys: [...base, ELEMENT_GLIDE_TOTAL_DAYS_KEY, ...dayTypes.map(t => elementGlideDayKey(t.key))],
  });
  return views;
}

/** Stable built-in preset id for a named view in the shared View model. */
export function elementGlideNamedPresetId(viewId: string): string {
  return `element-named-${viewId}`;
}

/** Named views as shared 402 host built-in presets: the same model drives the
 *  View → Column views menu and the Columns dialog, resolved live against the
 *  current specs (unknown/hidden columns never reappear; built-ins protected). */
export function buildElementGlideBuiltinPresets(
  category: string,
  dayTypes: readonly Pick<DayTypeDef, 'key' | 'label'>[],
): GlideBuiltinColumnPreset[] {
  return buildElementGlideNamedViews(category, dayTypes).map(view => ({
    id: elementGlideNamedPresetId(view.id),
    name: view.name,
    keys: view.keys,
    // Summary's visible order is the default spec order; keep hidden columns
    // in their natural slots so revealing one lands beside its neighbours.
    ...(view.id === 'summary' ? { keepSpecOrder: true } : {}),
  }));
}

/** Default host view when some available columns are hidden by default
 *  (Summary matches the default visible layout); otherwise the shared default
 *  live All layout wins, matching the rest of the app. */
export function elementGlideDefaultPresetId(columnDefs: readonly GlideColumnDef[]): string | null {
  const hidesByDefault = columnDefs.some(c =>
    c.key !== ELEMENT_GLIDE_ACTIONS_KEY && !c.locked && c.defaultVisible === false,
  );
  return hidesByDefault ? elementGlideNamedPresetId('summary') : null;
}

export function isElementGlideCastDetailKey(key: string): boolean {
  return CAST_DETAIL_FIELDS.some(f => f.key === key);
}

/** Identity / editability of a data column key in the Glide view. */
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
 * available (All / Manage columns). Defaults: Board ID, Lock, Name, Scenes,
 * Work Days, Total Days, Start and Finish — Booking details / Day counts /
 * Summary are named views in View → Column views.
 */
export function buildElementGlideColumnDefs(
  category: string,
  dayTypes: readonly Pick<DayTypeDef, 'key' | 'label'>[],
): GlideColumnDef[] {
  const isCast = category === 'cast';
  const defs: GlideColumnDef[] = [
    // Fixed painted delete lane (never managed by the column manager / copy).
    { key: ELEMENT_GLIDE_ACTIONS_KEY, label: '', width: ELEMENT_GLIDE_WIDTHS.actions },
    {
      key: ELEMENT_GLIDE_BOARD_ID_KEY,
      label: ELEMENT_COLUMN_LABELS.boardId,
      width: ELEMENT_GLIDE_WIDTHS.boardId,
      align: 'center',
      group: 'Element',
      identity: true,
      locked: true,
      priority: 1,
      description: 'Board ID label — lock it in the Lock column to skip this ID during Auto-ID',
    },
    {
      // Narrow Board ID lock toggle, pinned immediately before Board ID.
      key: ELEMENT_GLIDE_LOCK_KEY,
      label: ELEMENT_COLUMN_LABELS.lock,
      width: ELEMENT_GLIDE_WIDTHS.lock,
      align: 'center',
      kind: 'computed',
      group: 'Element',
      identity: false,
      locked: true,
      priority: 1,
      description: 'Board ID lock — skip this ID during Auto-ID (only the ID; the rest of the row stays editable)',
    },
    {
      key: ELEMENT_GLIDE_NAME_KEY,
      label: ELEMENT_COLUMN_LABELS.name,
      width: ELEMENT_GLIDE_WIDTHS.name,
      group: 'Element',
      identity: true,
      priority: 1,
      description: 'Element name (cast and sets are uppercase) — View details from the lane beside the name when the row is active',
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
        description: `Cast ${f.label.toLowerCase()} — hidden by default; use Booking details`,
      });
    }
  }
  defs.push({
    key: ELEMENT_GLIDE_OCC_KEY,
    label: ELEMENT_COLUMN_LABELS.scenes,
    width: ELEMENT_GLIDE_WIDTHS.scenes,
    align: 'center',
    kind: 'computed',
    group: 'Schedule',
    priority: 2,
    description: 'Scenes that reference this element',
  });
  for (const t of dayTypes) {
    defs.push({
      key: elementGlideDayKey(t.key),
      label: elementDayTypeColumnLabel(t),
      width: ELEMENT_GLIDE_WIDTHS.dayStat,
      align: 'center',
      kind: 'computed',
      group: 'Day types',
      defaultVisible: t.key === 'work',
      priority: t.key === 'work' ? 2 : 4,
      description: t.key === 'work' ? 'Production days scheduled' : `Days attached as ${t.label}`,
    });
  }
  defs.push(
    {
      key: ELEMENT_GLIDE_TOTAL_DAYS_KEY,
      label: ELEMENT_COLUMN_LABELS.totalDays,
      width: ELEMENT_GLIDE_WIDTHS.totalDays,
      align: 'center',
      kind: 'computed',
      group: 'Schedule',
      priority: 3,
      description: 'Production days + attached day-type days',
    },
    {
      key: ELEMENT_GLIDE_START_KEY,
      label: ELEMENT_COLUMN_LABELS.start,
      width: ELEMENT_GLIDE_WIDTHS.date,
      kind: 'computed',
      group: 'Schedule',
      priority: 3,
      description: 'First scheduled or attached day',
    },
    {
      key: ELEMENT_GLIDE_FINISH_KEY,
      label: ELEMENT_COLUMN_LABELS.finish,
      width: ELEMENT_GLIDE_WIDTHS.date,
      kind: 'computed',
      group: 'Schedule',
      priority: 3,
      description: 'Last scheduled or attached day',
    },
  );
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

/** Copy column projection: synthetic lanes (actions + Board ID lock) are
 *  skipped in both current-view and all-data-columns scopes. */
export interface ElementCopyColumn {
  key: string;
  label: string;
}

export function buildElementGlideCopyColumns(
  columnDefs: readonly GlideColumnDef[],
  visibleKeys: readonly string[],
  orderedKeys: readonly string[],
): { view: ElementCopyColumn[]; all: ElementCopyColumn[] } {
  const labels = new Map<string, string>();
  for (const def of columnDefs) {
    if (isElementGlideSyntheticKey(def.key)) continue;
    labels.set(def.key, def.label || def.key);
  }
  const project = (keys: readonly string[]): ElementCopyColumn[] => {
    const out: ElementCopyColumn[] = [];
    const seen = new Set<string>();
    for (const key of keys) {
      if (seen.has(key)) continue;
      const label = labels.get(key);
      if (label === undefined) continue;
      seen.add(key);
      out.push({ key, label });
    }
    return out;
  };
  return { view: project(visibleKeys), all: project(orderedKeys) };
}

export interface ElementGlideVisualState {
  flashKeys: ReadonlySet<string>;
  rejectedKey: string | null;
  lockedIds: ReadonlySet<string>;
  selectedRowKey: string | null;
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
  selectedRowKey?: string | null;
  /** Live visual state override (root passes a ref getter so rejection/flash/
   *  lock/selection repaints never rebuild the grid config or churn
   *  DataEditor props while an overlay editor is open). */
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
  /** Stable host built-in presets from the composition root (avoids churning
   *  the shared column-view hook when rows change). */
  builtinPresets?: readonly GlideBuiltinColumnPreset[];
}

/** Build the shared full-height shell config for the Element Manager Glide
 *  view (the manager's one write buffer). */
export function buildElementGlideConfig(opts: ElementGlideConfigOptions): GlideShellConfig {
  const { category, categoryLabel, dayTypes, columnDefs, rows, dayStats, locked } = opts;
  const glideRows = buildElementGlideRows(rows, dayStats, dayTypes, category, categoryLabel);
  const visualState = (): ElementGlideVisualState => opts.getVisualState?.() ?? {
    flashKeys: opts.flashKeys,
    rejectedKey: opts.rejectedKey,
    lockedIds: opts.lockedIds,
    selectedRowKey: opts.selectedRowKey ?? null,
  };

  const renderCell = (ctx: GlideShellCellContext): GridCell | null => {
    const { row, colDef, colKey, readOnly, locked: rowLocked } = ctx;
    const visual = visualState();
    const flash = visual.flashKeys.has(row.key);
    const rejected = visual.rejectedKey === row.key && colKey === ELEMENT_GLIDE_BOARD_ID_KEY;
    const selected = visual.selectedRowKey === row.key;
    // Search flash wins while live; the selected row keeps its persistent tint.
    const themeOverride = flash || rejected
      ? { bgCell: ELEMENT_GLIDE_FLASH_BG, bgCellMedium: ELEMENT_GLIDE_FLASH_BG }
      : selected
        ? { bgCell: ELEMENT_GLIDE_SELECTED_BG, bgCellMedium: ELEMENT_GLIDE_SELECTED_BG }
        : undefined;
    const raw = String(row[colKey] ?? '');

    if (colKey === ELEMENT_GLIDE_ACTIONS_KEY) {
      const labelBase = row.name || row[ELEMENT_GLIDE_BOARD_ID_KEY] || row.key;
      if (rowLocked) {
        // Read-only/viewer: View lives beside the Name (read-only-safe), so
        // the row-action lane is blank. Only the real lock (`locked`) hides
        // Delete; kbLocked (iPad keyboard off) keeps row actions live.
        return textCell('', { readonly: true, allowOverlay: false, themeOverride }) as unknown as GridCell;
      }
      const cell = kitGlyphCell({
        icon: 'trash',
        label: `Delete ${labelBase}`,
        // Quiet at rest; danger only under hover (reduces repeated red bins).
        tone: ctx.hovered ? 'danger' : 'neutral',
        hoverBg: 'rgba(220,38,38,0.14)',
        lane: 'full',
        onActivate: () => opts.onDeleteRow(row.key),
      });
      return themeOverride ? { ...cell, themeOverride } as GridCell : cell;
    }

    if (colKey === ELEMENT_GLIDE_LOCK_KEY) {
      const isLocked = visual.lockedIds.has(row.key);
      const labelBase = row.name || row[ELEMENT_GLIDE_BOARD_ID_KEY] || row.key;
      const cell = kitGlyphCell({
        icon: isLocked ? 'lock' : 'unlock',
        label: isLocked
          ? `Unlock Board ID ${labelBase} — locked: Auto-ID skips this ID`
          : `Lock Board ID ${labelBase} — unlocked: skip this ID during Auto-ID`,
        // Closed padlock reads accented; the open padlock stays muted.
        tone: isLocked ? 'accent' : 'neutral',
        lane: 'full',
        // Lock/unlock stays live whenever the grid is not truly locked
        // (kbLocked only disables text editing above via `readOnly`).
        onActivate: rowLocked ? undefined : () => opts.onToggleLock(row.key),
      });
      return themeOverride ? { ...cell, themeOverride } as GridCell : cell;
    }

    if (colKey === ELEMENT_GLIDE_BOARD_ID_KEY) {
      return textCell(raw, {
        readonly: readOnly,
        allowOverlay: !readOnly,
        align: 'center',
        themeOverride,
      });
    }

    if (colKey === ELEMENT_GLIDE_NAME_KEY) {
      const labelBase = raw || row[ELEMENT_GLIDE_BOARD_ID_KEY] || row.key;
      const rowActive = ctx.rowActive ?? (Boolean(ctx.rowHovered) || Boolean(ctx.rowSelected));
      // Details sit beside the name ONLY on the hovered, selected, active or
      // keyboard-focused row (and on touch once selected); never at rest.
      const cell = kitActionFieldCell({
        value: raw,
        displayValue: elementGlideDisplayValue(colKey, raw),
        readonly: readOnly,
        allowOverlay: !readOnly,
        themeOverride,
        action: rowActive ? {
          icon: 'info',
          label: `View ${labelBase}`,
          tone: 'neutral',
          onActivate: () => opts.onOpenView(row.key),
        } : undefined,
      });
      return cell as unknown as GridCell;
    }

    if (isElementGlideCastDetailKey(colKey)) {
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
  const builtinPresets = opts.builtinPresets ?? buildElementGlideBuiltinPresets(category, dayTypes);

  return {
    widthStorageKey: elementManagerWidthStorageKey(category),
    presenceScope: elementManagerPresenceScope(category),
    configurableColumns: true,
    builtinPresets,
    defaultPresetId: elementGlideDefaultPresetId(columnDefs),
    followPlace: { tab: 'breakdown', sub: 'elements' },
    disableFollow: true,
    disableHeaderSort: true,
    // Element Manager hides the left row-number gutter (roadmap 434).
    rowMarkers: false,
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
    canRangeFill: opts.canRangeFill ?? (colKey => colKey !== ELEMENT_GLIDE_BOARD_ID_KEY && colKey !== ELEMENT_GLIDE_LOCK_KEY),
    onSelectionRowKeyChange: opts.onSelectionRowKeyChange,
  };
}
