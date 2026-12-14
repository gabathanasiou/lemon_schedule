import React from 'react';
import { ChromeHeader, TB_BTN_ICON, TB_DANGER, TB_PICKER } from '@gabriel/ui-kit';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, EyeOff, Plus, Trash2 } from 'lucide-react';
import { AlignmentButtons } from './RichTextControls';
import { Project, ReportBlock, ReportCollection, ReportTableColumn } from '../../types';
import { fieldsForScope } from '../../lib/reportFields';
import { tableFieldScope } from '../../lib/reportBlocks';
import { FieldPicker } from './FieldPicker';
import { ContentRow, EditorSection, editorFieldCls, useBlockEditorPanel } from './reportEditorLayout';
import { InspectorAction, InspectorGroup, InspectorRow, InspectorToggle } from '../inspector';
import { useReportControlContext } from './blockControls';

// ---- column editors (table columns AND columns-block columns) -------------------
interface ColumnProps {
  colIndex: number;
  colsCount: number;
  readOnly: boolean;
  onInsertAt: (at: number) => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
  orientation?: 'columns' | 'rows';
  headerTrailing?: React.ReactNode;
  /** Floating only: the field picker in the header, keeping the short
   *  positional identity first. The dock keeps it in the body. */
  headerField?: React.ReactNode;
}

/** Table columns, matrix rows and layout columns share one action layout. */
const ColumnEditor: React.FC<React.PropsWithChildren<ColumnProps>> = ({
  colIndex, colsCount, readOnly, onInsertAt, onMove, onDelete, orientation, headerTrailing, headerField, children,
}) => {
  const panel = useBlockEditorPanel();
  const rows = orientation === 'rows';
  return (
    <div className={`flex min-w-0 flex-col ${panel ? 'gap-4 w-full' : 'gap-2'}`}>
      <ChromeHeader
        className={`w-full${panel ? ' sticky top-0 z-10' : ''}`}
        leading={(
          <>
            <span className="shrink-0 text-[10px] font-semibold text-[color:var(--ui-text)]">{rows ? 'Row' : 'Column'} {colIndex + 1} of {colsCount}</span>
            {headerField}
          </>
        )}
        trailing={headerTrailing}
      />
      {children}
      <EditorSection label="Structure">
        <InspectorRow label="Insert">
          <InspectorGroup>
            <InspectorAction onClick={() => onInsertAt(colIndex)} disabled={readOnly} title={rows ? 'Insert row above' : 'Insert column before'} className={TB_BTN_ICON}><Plus className="w-3 h-3" /> {rows ? 'Above' : 'Before'}</InspectorAction>
            <InspectorAction onClick={() => onInsertAt(colIndex + 1)} disabled={readOnly} title={rows ? 'Insert row below' : 'Insert column after'} className={TB_BTN_ICON}><Plus className="w-3 h-3" /> {rows ? 'Below' : 'After'}</InspectorAction>
          </InspectorGroup>
        </InspectorRow>
        <InspectorRow label="Move">
          <InspectorGroup>
            <InspectorAction onClick={() => onMove(-1)} disabled={readOnly || colIndex <= 0} title={rows ? 'Move row up' : 'Move column left'} className={TB_BTN_ICON}>
              {rows ? <ArrowUp className="w-2.5 h-2.5" /> : <ArrowLeft className="w-2.5 h-2.5" />} {rows ? 'Up' : 'Left'}
            </InspectorAction>
            <InspectorAction onClick={() => onMove(1)} disabled={readOnly || colIndex >= colsCount - 1} title={rows ? 'Move row down' : 'Move column right'} className={TB_BTN_ICON}>
              {rows ? <ArrowDown className="w-2.5 h-2.5" /> : <ArrowRight className="w-2.5 h-2.5" />} {rows ? 'Down' : 'Right'}
            </InspectorAction>
          </InspectorGroup>
        </InspectorRow>
        <InspectorRow>
          <InspectorAction onClick={onDelete} disabled={readOnly || colsCount <= 1} title={rows ? 'Delete row' : 'Delete column'} className={`${TB_BTN_ICON} ${TB_DANGER}`}>
            <Trash2 className="size-3" /> Delete
          </InspectorAction>
        </InspectorRow>
      </EditorSection>
    </div>
  );
};

/** Table attribute editor body (columns-mode column / rows-mode row):
 *  attribute + per-entry style + structure. */
export const TableColumnEditorContent: React.FC<Omit<ColumnProps, 'colsCount' | 'orientation'> & {
  block: ReportBlock;
  project: Project;
  parentCollection?: ReportCollection;
  onPatch: (patch: Partial<ReportBlock>) => void;
  /** Rows-axis tables render the attribute list as matrix rows. */
  axis?: 'columns' | 'rows';
}> = ({ block, colIndex, project, parentCollection, readOnly, onPatch, onInsertAt, onMove, onDelete, axis = 'columns', headerTrailing }) => {
  const panel = useBlockEditorPanel();
  const rows = axis === 'rows';
  const { allFields } = useReportControlContext(project, parentCollection);
  const scope = tableFieldScope(block, parentCollection);
  const columns = block.columns || [];
  const col = columns[colIndex];
  if (!col) return null;
  const patchCol = (p: Partial<ReportTableColumn>) => onPatch({ columns: columns.map((c, i) => i === colIndex ? { ...c, ...p } : c) });
  const fieldPicker = (
    <FieldPicker
      value={col.field}
      fields={fieldsForScope(allFields, scope, block.category)}
      onChange={f => patchCol({ field: f })}
      disabled={readOnly}
      scope={scope}
      className={`${editorFieldCls(panel, 'w-44')} ${TB_PICKER}`}
    />
  );
  return (
    <ColumnEditor colIndex={colIndex} colsCount={columns.length} readOnly={readOnly} onDelete={onDelete} orientation={axis} headerTrailing={headerTrailing} headerField={panel ? undefined : fieldPicker} onMove={onMove} onInsertAt={onInsertAt}>
      <EditorSection label="Format">
        {panel && (
          <ContentRow label="Field">
            {fieldPicker}
          </ContentRow>
        )}
        <InspectorRow label="Text">
          <InspectorGroup>
            <InspectorToggle label="Bold" text="B" pressed={!!col.bold} onChange={on => patchCol({ bold: on })} disabled={readOnly} />
            <InspectorToggle label="Italic" text="I" pressed={!!col.italic} onChange={on => patchCol({ italic: on })} disabled={readOnly} />
            {!rows && (
              <InspectorToggle
                label="Hide rows where this column is empty"
                pressed={!!col.skipEmpty}
                onChange={on => patchCol({ skipEmpty: on })}
                icon={<EyeOff className="w-3 h-3" />}
                disabled={readOnly}
              />
            )}
          </InspectorGroup>
        </InspectorRow>
        <InspectorRow label="Align">
          <AlignmentButtons value={col.align} onChange={align => patchCol({ align })} disabled={readOnly} />
        </InspectorRow>
      </EditorSection>
    </ColumnEditor>
  );
};

/** Columns-block column editor body: structure ops only. */
export const ColumnsColumnEditorContent = ColumnEditor;
