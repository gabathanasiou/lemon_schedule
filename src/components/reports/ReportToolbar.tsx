import React from 'react';
import { TB_DIVIDER } from '@gabriel/ui-kit';
import { ChevronRight } from 'lucide-react';
import { Project, ReportBlock, ReportCollection, ReportTextStyle, ReportBlockStyle } from '../../types';
import { BlockEditorContent } from './blockControls';
import { RichTextEditorHandle, RichTextState } from './RichTextEditor';
import { ColumnsColumnEditorContent, TableColumnEditorContent } from './reportColumnControls';
import { BlockEditorPanelContext, EditorGroup } from './reportEditorLayout';
import type { ColSel } from './ReportDesignerCanvas';

// The docked inspector rail's editor body. The rail's own actions (surface
// switch + hide) fold into the ACTIVE target's chrome header (roadmap 205), so
// the rail needs no separate header bar — the header itself stays put while the
// body scrolls. The floating surface hosts the same actions in its floating
// chrome's header; deselect is Esc / click-away.
//
// Target priority is the SAME on both surfaces (audit 2026-12-13): the most
// specific target leads — a selected cell (cell formatting first, the table
// behind a "Table settings" disclosure), then a selected column, then the
// block.

interface ReportToolbarProps {
  block: ReportBlock | null;
  parentCollection?: ReportCollection;
  parentCategory?: string;
  project: Project;
  readOnly: boolean;
  onPatch: (patch: Partial<ReportBlock>) => void;
  onSaveTextStyles?: (styles: ReportTextStyle[]) => void;
  onSaveBlockStyles?: (styles: ReportBlockStyle[]) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
  /** Rail actions rendered at the end of the active target's chrome header
   *  (surface switch, hide). The block editor gets a leading divider; the
   *  column/cell headers add their own. */
  headerActions?: React.ReactNode;
  /** The selected table/columns column + its owner block. */
  colSel?: ColSel | null;
  colBlock?: ReportBlock | null;
  onColPatch?: (patch: Partial<ReportBlock>) => void;
  onColInsertAt?: (at: number) => void;
  onColMove?: (dir: -1 | 1) => void;
  onColDelete?: () => void;
  /** Free-table cell controls (roadmap 189) — the docked host of the SAME
   *  controls the floating cell chrome renders. Leads the rail when present. */
  cellControls?: React.ReactNode;
  /** Inline text editing channel (roadmap 191) — the shared Format/Style body
   *  binds to the canvas text block's live editor. */
  editorRef?: React.MutableRefObject<RichTextEditorHandle | null>;
  active?: RichTextState;
  chipKey?: string | null;
}

const ReportToolbar: React.FC<ReportToolbarProps> = ({
  block, parentCollection, parentCategory, project, readOnly,
  onPatch, onSaveTextStyles, onSaveBlockStyles,
  onDuplicate, onRemove, onMove,
  colSel, colBlock, onColPatch, onColInsertAt, onColMove, onColDelete,
  cellControls, editorRef, active, chipKey, headerActions,
}) => {
  const noop = () => {};

  const blockEditor = !block ? null : (
    <BlockEditorContent
      block={block}
      project={project}
      parentCollection={parentCollection}
      parentCategory={parentCategory}
      readOnly={readOnly}
      onPatch={onPatch}
      onSaveTextStyles={onSaveTextStyles}
      onSaveBlockStyles={onSaveBlockStyles}
      panel
      onDuplicate={onDuplicate}
      onRemove={onRemove}
      onMove={onMove}
      editorRef={editorRef}
      active={active}
      chipKey={chipKey}
      trailing={!cellControls && headerActions ? (
        <EditorGroup>
          <div className={TB_DIVIDER} />
          {headerActions}
        </EditorGroup>
      ) : undefined}
    />
  );

  const body = cellControls ? (
    <>
      {cellControls}
      <details className="group mt-3 border-t border-[color:var(--ui-border)]">
        <summary className="flex cursor-pointer items-center gap-2 px-2 py-3 text-xs font-semibold hover:text-[color:var(--ui-text-strong)]">
          <ChevronRight className="size-3 group-open:rotate-90" />
          Table settings
        </summary>
        {blockEditor}
      </details>
    </>
  ) : colBlock && colSel ? (
      colBlock.type === 'table' ? (
        <TableColumnEditorContent
          block={colBlock}
          colIndex={colSel.colIndex}
          project={project}
          parentCollection={parentCollection}
          readOnly={readOnly}
          onPatch={onColPatch || noop}
          onInsertAt={onColInsertAt || noop}
          onMove={onColMove || noop}
          onDelete={onColDelete || noop}
          axis={colBlock.axis ?? 'columns'}
          headerTrailing={headerActions}
        />
      ) : (
        <ColumnsColumnEditorContent
          colIndex={colSel.colIndex}
          colsCount={colBlock.cols?.length ?? 0}
          readOnly={readOnly}
          onInsertAt={onColInsertAt || noop}
          onMove={onColMove || noop}
          onDelete={onColDelete || noop}
          headerTrailing={headerActions}
        />
      )
  ) : blockEditor;
  return (
    <BlockEditorPanelContext.Provider value="panel">
      <div key={block?.id ?? colBlock?.id} className="report-scroll flex-1 min-h-0 overflow-y-auto px-2 py-3" onClick={e => e.stopPropagation()}>
        {body}
      </div>
    </BlockEditorPanelContext.Provider>
  );
};

export default ReportToolbar;
