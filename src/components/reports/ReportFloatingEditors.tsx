import React from 'react';
import { BlockEditorContent } from './blockControls';
import { ColumnsColumnEditorContent, TableColumnEditorContent } from './reportColumnControls';
import { InspectorChrome } from './InspectorChrome';
import { DockInspectorButton } from './InspectorMode';

type ModeSwitch = { onToggleEditorMode?: () => void };

export function BlockChrome({ onToggleEditorMode, ...props }: React.ComponentProps<typeof BlockEditorContent> & ModeSwitch) {
  return (
    <InspectorChrome className="block-chrome">
      <BlockEditorContent {...props} trailing={onToggleEditorMode && <DockInspectorButton onClick={onToggleEditorMode} />} />
    </InspectorChrome>
  );
}

export function TableColumnChrome({ onToggleEditorMode, ...props }: React.ComponentProps<typeof TableColumnEditorContent> & ModeSwitch) {
  if (!props.block.columns?.[props.colIndex]) return null;
  return (
    <InspectorChrome className="table-column-chrome" target={`.report-table-cols [data-table-col-ci="${props.colIndex}"]`}>
      <TableColumnEditorContent {...props} headerTrailing={onToggleEditorMode && <DockInspectorButton onClick={onToggleEditorMode} />} />
    </InspectorChrome>
  );
}

export function ColumnBlockChrome({ onToggleEditorMode, ...props }: React.ComponentProps<typeof ColumnsColumnEditorContent> & ModeSwitch) {
  return (
    <InspectorChrome className="column-chrome">
      <ColumnsColumnEditorContent {...props} headerTrailing={onToggleEditorMode && <DockInspectorButton onClick={onToggleEditorMode} />} />
    </InspectorChrome>
  );
}
