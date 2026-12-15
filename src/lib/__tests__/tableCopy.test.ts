import { describe, it, expect } from 'vitest';
import {
  buildTableCopyModel,
  copyTableTrailing,
  countTableCopyRows,
  escapeTableCopyField,
  formatCopyTableLabel,
  resolveTableCopyColumns,
  summarizeTableCopy,
  tableCopyToHTML,
  tableCopyToTSV,
  type TableCopyInput,
} from '../tableCopy';

interface Row extends Record<string, string> {
  id: string;
}

const columns = [
  { key: 'code', label: 'Code' },
  { key: 'name', label: 'Name' },
  { key: 'amount', label: 'Amount' },
  { key: 'notes', label: 'Notes' },
  { key: 'hidden', label: 'Hidden' },
  { key: 'restricted', label: 'Restricted' },
  { key: 'actions', label: '' },
  { key: 'info', label: '' },
  { key: 'disclosure', label: '' },
];

const viewColumns = columns.slice(0, 4);
const allColumns = columns;

const rows: Row[] = [
  { id: 'r1', code: '0012', name: 'ALICE', amount: '1234.50', notes: 'first', hidden: 'h1', restricted: 'secret' },
  { id: 'r2', code: '0007', name: 'BOB "THE BOSS"', amount: '0.99', notes: 'line one\nline two\twith tab', hidden: 'h2', restricted: 'secret2' },
];

function input(overrides: Partial<TableCopyInput<Row>> = {}): TableCopyInput<Row> {
  return {
    rows,
    viewColumns,
    allColumns,
    getValue: (row, key) => row[key] ?? '',
    isRestrictedColumn: key => key === 'restricted',
    ...overrides,
  };
}

/** Minimal RFC-4180-style TSV parser for round-trip assertions. */
function parseTSV(text: string): string[][] {
  const rowsOut: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"' && field === '') {
      inQuotes = true;
    } else if (ch === '\t') {
      row.push(field); field = '';
    } else if (ch === '\n') {
      row.push(field); rowsOut.push(row); row = []; field = '';
    } else {
      field += ch;
    }
  }
  row.push(field);
  rowsOut.push(row);
  return rowsOut;
}

describe('tableCopy — column projection', () => {
  it('copies current-view columns in view order with headers, excluding synthetic/restricted', () => {
    const model = buildTableCopyModel(input(), 'view');
    expect(model.headers).toEqual(['Code', 'Name', 'Amount', 'Notes']);
    expect(model.rows).toEqual([
      ['0012', 'ALICE', '1234.50', 'first'],
      ['0007', 'BOB "THE BOSS"', '0.99', 'line one\nline two\twith tab'],
    ]);
    expect(model.columnCount).toBe(4);
    expect(model.rowCount).toBe(2);
  });

  it('copies all permitted data columns (hidden included) in effective order, never synthetic/restricted', () => {
    const model = buildTableCopyModel(input(), 'all');
    expect(model.headers).toEqual(['Code', 'Name', 'Amount', 'Notes', 'Hidden']);
    expect(model.rows[0]).toEqual(['0012', 'ALICE', '1234.50', 'first', 'h1']);
    expect(model.rows[1][4]).toBe('h2');
    expect(model.hiddenColumnCount).toBe(1);
    expect(model.rows.flat()).not.toContain('secret');
    expect(model.headers).not.toContain('');
  });

  it('honours custom view order and dedupes columns', () => {
    const reordered = [viewColumns[2], viewColumns[0], viewColumns[0], viewColumns[1]];
    const model = buildTableCopyModel(input({ viewColumns: reordered }), 'view');
    expect(model.headers).toEqual(['Amount', 'Code', 'Name']);
    expect(model.rows[0]).toEqual(['1234.50', '0012', 'ALICE']);
  });

  it('resolves columns with custom synthetic keys and restrictions', () => {
    const cols = resolveTableCopyColumns({
      viewColumns: [
        { key: 'a', label: 'A' },
        { key: 'secret', label: 'Secret' },
        { key: 'customAction', label: '' },
      ],
      syntheticKeys: ['customAction'],
      isRestrictedColumn: key => key === 'secret',
    }, 'view');
    expect(cols).toEqual([{ key: 'a', label: 'A' }]);
  });

  it('skips phantom / add rows', () => {
    const withPhantom: Row[] = [...rows, { id: 'add', code: '', name: '', amount: '', notes: '', hidden: '', restricted: '' }];
    const copyInput = input({
      rows: withPhantom,
      isPhantomRow: row => !row.name,
    });
    const model = buildTableCopyModel(copyInput, 'view');
    expect(model.rowCount).toBe(2);
    expect(countTableCopyRows(withPhantom, row => !row.name)).toBe(2);
    expect(summarizeTableCopy(copyInput).rowCount).toBe(2);
  });

  it('empty table still copies the header row', () => {
    const model = buildTableCopyModel(input({ rows: [] }), 'view');
    expect(model.headers).toEqual(['Code', 'Name', 'Amount', 'Notes']);
    expect(model.rows).toEqual([]);
    expect(model.tsv).toBe('Code\tName\tAmount\tNotes');
    expect(model.html).toContain('<thead><tr><th>Code</th>');
    expect(model.html).toContain('<tbody></tbody>');
  });
});

describe('tableCopy — escaping and spreadsheet values', () => {
  it('quotes tabs, newlines and quotes in TSV and round-trips multiline text', () => {
    expect(escapeTableCopyField('plain')).toBe('plain');
    expect(escapeTableCopyField('has\ttab')).toBe('"has\ttab"');
    expect(escapeTableCopyField('two\nlines')).toBe('"two\nlines"');
    expect(escapeTableCopyField('say "hi"')).toBe('"say ""hi"""');
    const model = buildTableCopyModel(input(), 'view');
    const parsed = parseTSV(model.tsv);
    expect(parsed[0]).toEqual(['Code', 'Name', 'Amount', 'Notes']);
    expect(parsed[1]).toEqual(['0012', 'ALICE', '1234.50', 'first']);
    expect(parsed[2]).toEqual(['0007', 'BOB "THE BOSS"', '0.99', 'line one\nline two\twith tab']);
  });

  it('preserves leading-zero codes and numeric amounts as raw text', () => {
    const model = buildTableCopyModel(input(), 'view');
    expect(model.rows[0][0]).toBe('0012');
    expect(model.rows[0][2]).toBe('1234.50');
    const parsed = parseTSV(model.tsv);
    expect(parsed[1][0]).toBe('0012');
    expect(Number(parsed[1][2])).toBe(1234.5);
  });

  it('renders a valid escaped HTML table with leading-zero text formatting', () => {
    const html = tableCopyToHTML(['Name', 'Code'], [['A & <B>', '0012'], ['line\nbreak', '1.5']]);
    expect(html).toContain('<th>Name</th><th>Code</th>');
    expect(html).toContain('<td>A &amp; &lt;B&gt;</td>');
    expect(html).toContain(`<td style="mso-number-format:'\\@'">0012</td>`);
    expect(html).toContain('<td style="white-space:pre-wrap">line\nbreak</td>');
    expect(html).toContain('<td>1.5</td>');
    expect(html).not.toContain('<td>0012</td>');
  });

  it('numbers passed by a host are stringified without locale formatting', () => {
    const model = buildTableCopyModel<Record<string, number | string>>({
      rows: [{ n: 1234.5, code: '0042' }],
      viewColumns: [{ key: 'n', label: 'N' }, { key: 'code', label: 'Code' }],
      getValue: (row, key) => row[key],
    }, 'view');
    expect(model.tsv).toBe('N\tCode\n1234.5\t0042');
  });
});

describe('tableCopy — filter scope and labels', () => {
  it('discloses filtered row scope without silently changing the rows', () => {
    const filtered = input({ rows: rows.slice(0, 1), filtered: true, totalRowCount: 2 });
    const model = buildTableCopyModel(filtered, 'view');
    expect(model.rowCount).toBe(1);
    expect(model.filtered).toBe(true);
    expect(model.totalRowCount).toBe(2);
    expect(model.rows).toEqual([['0012', 'ALICE', '1234.50', 'first']]);
  });

  it('formats explicit view / all labels with counts, filter and hidden disclosure', () => {
    expect(formatCopyTableLabel('view', {
      rowCount: 2, viewColumnCount: 4, allColumnCount: 5, hiddenColumnCount: 1,
    })).toBe('Copy table (current view) — 2 rows, 4 columns');
    expect(formatCopyTableLabel('all', {
      rowCount: 1, viewColumnCount: 4, allColumnCount: 5, hiddenColumnCount: 1, filtered: true, totalRowCount: 10,
    })).toBe('Copy all data columns — 1 of 10 filtered rows, 5 columns (1 hidden in view)');
    expect(formatCopyTableLabel('view', {
      rowCount: 0, viewColumnCount: 1, allColumnCount: 1, hiddenColumnCount: 0, filtered: true, totalRowCount: 5,
    })).toBe('Copy table (current view) — 0 of 5 filtered rows, 1 column');
  });

  it('summarizes counts and compact menu trailing text', () => {
    const summary = summarizeTableCopy(input({ filtered: true, totalRowCount: 9 }));
    expect(summary).toMatchObject({
      rowCount: 2,
      viewColumnCount: 4,
      allColumnCount: 5,
      hiddenColumnCount: 1,
      filtered: true,
      totalRowCount: 9,
    });
    expect(copyTableTrailing('view', summary)).toBe('2 of 9 filtered · 4 cols');
    expect(copyTableTrailing('all', summary)).toBe('2 of 9 filtered · 5 cols · 1 hidden');
    expect(copyTableTrailing('all', { rowCount: 1, viewColumnCount: 1, allColumnCount: 1, hiddenColumnCount: 0 }))
      .toBe('1 row · 1 col');
  });

  it('discloses collapsed bands and category focus in labels, trailing and summary', () => {
    expect(formatCopyTableLabel('view', {
      rowCount: 5, viewColumnCount: 4, allColumnCount: 5, hiddenColumnCount: 1,
      totalRowCount: 7, hiddenByCollapse: 2,
    })).toBe('Copy table (current view) — 5 rows copied, 2 hidden in collapsed bands, 4 columns');
    expect(formatCopyTableLabel('all', {
      rowCount: 3, viewColumnCount: 4, allColumnCount: 5, hiddenColumnCount: 1,
      filtered: true, totalRowCount: 12, hiddenByCollapse: 1,
      focusLabel: '1000 ATL', focusTotalRowCount: 45,
    })).toBe('Copy all data columns — 3 rows copied (4 of 12 rows match filter, 1 hidden in collapsed bands) · category focus: 1000 ATL (12 of 45 rows), 5 columns (1 hidden in view)');
    expect(formatCopyTableLabel('view', {
      rowCount: 3, viewColumnCount: 4, allColumnCount: 5, hiddenColumnCount: 1,
      focusLabel: '1000 ATL', focusTotalRowCount: 45,
    })).toBe('Copy table (current view) — 3 rows · category focus: 1000 ATL (3 of 45 rows), 4 columns');

    const summary = summarizeTableCopy(input({
      rows: rows.slice(0, 1), filtered: true, totalRowCount: 12,
      hiddenByCollapse: 2, focusLabel: '1000 ATL', focusTotalRowCount: 45,
    }));
    expect(summary).toMatchObject({
      hiddenByCollapse: 2, focusLabel: '1000 ATL', focusTotalRowCount: 45,
    });
    expect(copyTableTrailing('view', summary)).toBe('3 of 12 filtered · 2 collapsed · focus 1000 ATL · 4 cols');
    expect(copyTableTrailing('all', { ...summary, hiddenByCollapse: undefined, focusLabel: undefined }))
      .toBe('1 of 12 filtered · 5 cols · 1 hidden');
  });

  it('carries collapse/focus disclosure metadata on the copy model without changing rows', () => {
    const model = buildTableCopyModel(input({
      rows: rows.slice(0, 1), filtered: true, totalRowCount: 2,
      hiddenByCollapse: 3, focusLabel: '1000 ATL', focusTotalRowCount: 12,
    }), 'view');
    expect(model.rowCount).toBe(1);
    expect(model.hiddenByCollapse).toBe(3);
    expect(model.focusLabel).toBe('1000 ATL');
    expect(model.focusTotalRowCount).toBe(12);
    expect(model.rows).toEqual([['0012', 'ALICE', '1234.50', 'first']]);
  });

  it('table TSV joins headers and rows without a trailing blank line', () => {
    expect(tableCopyToTSV(['A', 'B'], [['1', '2'], ['3', '4']])).toBe('A\tB\n1\t2\n3\t4');
  });

  it('projects 1500 offscreen rows without DOM/canvas access, preserving order and raw values', () => {
    const big: Row[] = Array.from({ length: 1500 }, (_, i) => ({
      id: `r${i}`,
      code: String(i).padStart(4, '0'),
      name: `NAME ${i}`,
      amount: (i + 0.5).toFixed(2),
      notes: i === 1400 ? 'multi\nline' : `note ${i}`,
      hidden: `h${i}`,
      restricted: 'secret',
    }));
    const model = buildTableCopyModel(input({ rows: big }), 'view');
    expect(model.rowCount).toBe(1500);
    expect(model.tsv.split('\n')[1]).toBe('0000\tNAME 0\t0.50\tnote 0');
    expect(parseTSV(model.tsv)).toHaveLength(1501);
    expect(parseTSV(model.tsv)[1401][3]).toBe('multi\nline');
    expect(model.rows[1499][0]).toBe('1499');
  });
});
