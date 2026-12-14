import React from 'react';
import { ChromeHeader, TB_BTN_ICON, TB_DANGER, TB_DIVIDER } from '@gabriel/ui-kit';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CopyPlus, RotateCcw, TableCellsMerge, Trash2, Ungroup } from 'lucide-react';
import { Project, ReportCellStyle, ReportTextStyle } from '../../types';
import type { MergeRect } from '../../lib/reportTableMerges';
import { RichTextEditorHandle, RichTextState } from './RichTextEditor';
import { ContentRow, EditorSection } from './reportEditorLayout';
import { InspectorAction, InspectorGroup } from '../inspector';
import RichTextControls from './RichTextControls';
import { CustomTableCells } from './useCustomTableCells';
import { DockInspectorButton } from './InspectorMode';

// Free-table cell controls (roadmap 189) — the ONE body rendered by both the
// floating cell chrome and the docked inspector. The floating chrome keeps the
// range actions (merge/unmerge/reset) in its header for quick access next to the
// selection; the dock has no room for them at its narrowest (240), so there the
// header carries only the label + mode controls and the range actions join the
// Structure rows, like every other editor's Delete. Reset clears the overrides +
// inline formatting back to the table defaults.

/** The selection label BOTH hosts show ("Cell A1", "Cells A1:C3"). Derived
 *  from the shared range rect so the floating chrome and the dock can never
 *  describe the same selection differently. The header band has no row
 *  number, so it reads as a column span. */
export function cellA1Label(rect: MergeRect | null): string {
  if (!rect) return 'No cells selected';
  const col = (index: number) => {
    let n = index + 1;
    let letters = '';
    while (n > 0) {
      letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
      n = Math.floor((n - 1) / 26);
    }
    return letters;
  };
  const first = `${col(rect.c0)}${rect.band === 'body' ? rect.r0 + 1 : ''}`;
  const last = `${col(rect.c1)}${rect.band === 'body' ? rect.r1 + 1 : ''}`;
  const range = first === last ? first : `${first}:${last}`;
  if (rect.band === 'header') return `Header · ${range}`;
  return `${rect.r0 === rect.r1 && rect.c0 === rect.c1 ? 'Cell' : 'Cells'} ${range}`;
}

/** Row/column structure actions for the selected range — ONE mapping from the
 *  shared cell model so the floating chrome and the docked inspector render
 *  the same controls. */
export interface CellStructureOps {
  headerSelection: boolean;
  canDeleteRows: boolean;
  canDeleteColumns: boolean;
  onInsertRowAbove: () => void;
  onInsertRowBelow: () => void;
  onDuplicateRow: () => void;
  onDeleteRows: () => void;
  onInsertColumnLeft: () => void;
  onInsertColumnRight: () => void;
  onDuplicateColumn: () => void;
  onDeleteColumns: () => void;
}

export function cellStructureOps(cells: CustomTableCells): CellStructureOps {
  const rect = cells.selectionRect;
  const focus = cells.selection?.focus;
  const focusRow = focus ? cells.rows.findIndex(r => r.id === focus.rowId) : -1;
  const focusCol = focus ? cells.columns.findIndex(c => c.id === focus.colId) : -1;
  return {
    headerSelection: rect?.band === 'header',
    canDeleteRows: cells.canDeleteRows,
    canDeleteColumns: cells.canDeleteColumns,
    onInsertRowAbove: () => { if (rect && rect.band === 'body') cells.insertRowAt(rect.r0); },
    onInsertRowBelow: () => { if (rect && rect.band === 'body') cells.insertRowAt(rect.r1 + 1); },
    onDuplicateRow: () => { if (focusRow >= 0 && rect?.band !== 'header') cells.duplicateRow(focusRow); },
    onDeleteRows: () => cells.deleteRows(),
    onInsertColumnLeft: () => { if (rect) cells.insertColumnAt(rect.c0); },
    onInsertColumnRight: () => { if (rect) cells.insertColumnAt(rect.c1 + 1); },
    onDuplicateColumn: () => { if (focusCol >= 0) cells.duplicateColumn(focusCol); },
    onDeleteColumns: () => cells.deleteColumns(),
  };
}

interface CustomCellControlsProps {
  /** The selected range — the header label derives from it (A1), so both
   *  surfaces show the same cell/range description. */
  rect: MergeRect | null;
  canMerge: boolean;
  canUnmerge: boolean;
  project: Project;
  /** Focus cell's effective style — the typography pickers' current values. */
  styleValue?: ReportCellStyle;
  /** The focused cell's editor handle — the shared body's exec target. */
  editorRef?: React.RefObject<RichTextEditorHandle | null>;
  /** Inline formatting state at the caret (lights the toggles). */
  active?: RichTextState;
  /** Multi-cell selection with differing overrides — object-level Mixed. */
  objectMixed?: { fontFamily: boolean; fontSize: boolean };
  readOnly?: boolean;
  /** Docked inspector layout: stacked ContentRows (context also drives them). */
  panel?: boolean;
  onMerge: () => void;
  onUnmerge: () => void;
  onStyle: (patch: Partial<ReportCellStyle>) => void;
  onReset: () => void;
  onSaveTextStyles?: (styles: ReportTextStyle[]) => void;
  /** Floating chrome only: switch to the docked inspector (the shared Dock
   *  inspector button, same command as the dock's mode control). */
  onToggleEditorMode?: () => void;
  /** Dock only: the rail's surface actions, in the same header slot the
   *  block/column editors use (never a second header row). */
  headerTrailing?: React.ReactNode;
  /** Row/column structure actions (insert/duplicate/delete) for the range. */
  structure?: CellStructureOps;
}

export const CustomCellControls: React.FC<CustomCellControlsProps> = ({
  rect, canMerge, canUnmerge, project, styleValue, editorRef, active, objectMixed, readOnly, panel,
  onMerge, onUnmerge, onStyle, onReset, onSaveTextStyles, onToggleEditorMode, headerTrailing, structure,
}) => {
  const label = cellA1Label(rect);
  const disabled = !!readOnly || !rect;

  const mergeActions = (
    <>
      <InspectorAction onClick={onMerge} disabled={disabled || !canMerge} title="Merge cells" className={TB_BTN_ICON}>
        <TableCellsMerge className="w-3 h-3" />
      </InspectorAction>
      <InspectorAction onClick={onUnmerge} disabled={disabled || !canUnmerge} title="Unmerge cells" className={TB_BTN_ICON}>
        <Ungroup className="w-3 h-3" />
      </InspectorAction>
    </>
  );
  const resetAction = (
    <InspectorAction onClick={onReset} disabled={disabled} title="Reset to table default — clears cell styles and inline formatting" className={TB_BTN_ICON}>
      <RotateCcw className="w-3 h-3" />
    </InspectorAction>
  );
  const modeAction = onToggleEditorMode ? <DockInspectorButton onClick={onToggleEditorMode} /> : null;
  // The dock's Structure rows own the range actions (no header cramp at 240);
  // the bar keeps them in its header beside the selection.
  const rangeInHeader = !panel || !structure;
  const headerTrailingNode = headerTrailing || modeAction ? (
    <>
      {headerTrailing && (
        <>
          <div className={TB_DIVIDER} />
          {headerTrailing}
        </>
      )}
      {modeAction && (
        <>
          <div className={TB_DIVIDER} />
          {modeAction}
        </>
      )}
    </>
  ) : undefined;

  return (
    <div className={panel ? 'flex flex-col gap-4 min-w-0 w-full' : 'flex min-w-0 flex-col gap-1.5'}>
      <ChromeHeader
        className={`w-full${panel ? ' sticky top-0 z-10' : ''}`}
        leading={
          <>
            <TableCellsMerge className="w-3 h-3 text-[color:var(--ui-text-muted)]" />
            <span className="text-[10px] font-semibold text-[color:var(--ui-text)] pr-1">{label}</span>
          </>
        }
        trailing={rangeInHeader ? (
          <>
            {mergeActions}
            <div className={TB_DIVIDER} />
            {resetAction}
            {headerTrailingNode}
          </>
        ) : headerTrailingNode}
      />
      {editorRef && (
        <RichTextControls
          project={project}
          editorRef={editorRef}
          active={active}
          disabled={disabled}
          value={{
            fontFamily: styleValue?.fontFamily,
            fontSize: styleValue?.fontSize,
            textStyle: styleValue?.textStyle,
            align: styleValue?.align,
            verticalAlign: styleValue?.verticalAlign,
          }}
          objectMixed={objectMixed}
          onDefaults={onStyle}
          onStyle={onStyle}
          verticalAlign
          onSaveTextStyles={onSaveTextStyles}
        />
      )}
      {structure && (
        <EditorSection label="Structure">
          {panel && (
            <ContentRow label="Range">
              <InspectorGroup>
                {mergeActions}
                <div className={TB_DIVIDER} />
                {resetAction}
              </InspectorGroup>
            </ContentRow>
          )}
          {!structure.headerSelection && (
            <ContentRow label="Row">
              <InspectorAction onClick={structure.onInsertRowAbove} disabled={disabled} title="Insert row above" className={TB_BTN_ICON}><ArrowUp className="w-3 h-3" /></InspectorAction>
              <InspectorAction onClick={structure.onInsertRowBelow} disabled={disabled} title="Insert row below" className={TB_BTN_ICON}><ArrowDown className="w-3 h-3" /></InspectorAction>
              <InspectorAction onClick={structure.onDuplicateRow} disabled={disabled} title="Duplicate row" className={TB_BTN_ICON}><CopyPlus className="w-3 h-3" /></InspectorAction>
              <InspectorAction onClick={structure.onDeleteRows} disabled={disabled || !structure.canDeleteRows} title="Delete row(s)" className={`${TB_BTN_ICON} ${TB_DANGER}`}><Trash2 className="w-3 h-3" /></InspectorAction>
            </ContentRow>
          )}
          <ContentRow label="Column">
            <InspectorAction onClick={structure.onInsertColumnLeft} disabled={disabled} title="Insert column left" className={TB_BTN_ICON}><ArrowLeft className="w-3 h-3" /></InspectorAction>
            <InspectorAction onClick={structure.onInsertColumnRight} disabled={disabled} title="Insert column right" className={TB_BTN_ICON}><ArrowRight className="w-3 h-3" /></InspectorAction>
            <InspectorAction onClick={structure.onDuplicateColumn} disabled={disabled} title="Duplicate column" className={TB_BTN_ICON}><CopyPlus className="w-3 h-3" /></InspectorAction>
            <InspectorAction onClick={structure.onDeleteColumns} disabled={disabled || !structure.canDeleteColumns} title="Delete column(s)" className={`${TB_BTN_ICON} ${TB_DANGER}`}><Trash2 className="w-3 h-3" /></InspectorAction>
          </ContentRow>
        </EditorSection>
      )}
    </div>
  );
};

export default CustomCellControls;
