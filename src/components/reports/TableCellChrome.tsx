import React from 'react';
import type { CellRef } from '../../lib/reportTableMerges';
import { InspectorChrome } from './InspectorChrome';

const TableCellChrome: React.FC<{ focus: CellRef; children: React.ReactNode }> = ({ focus, children }) => (
  <InspectorChrome className="table-cell-chrome" target={`[data-cell="${CSS.escape(`${focus.rowId}:${focus.colId}`)}"]`}>
    <div className="py-1.5">{children}</div>
  </InspectorChrome>
);

export default TableCellChrome;
