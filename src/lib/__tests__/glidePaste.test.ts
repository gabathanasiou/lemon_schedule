import { describe, it, expect } from 'vitest';
import { expandRangeFill, parseGlideClipboardTSV } from '../glidePaste';
import { buildCopyText } from '../glideCells';

const COLUMNS = [{ key: 'id' }, { key: 'name' }, { key: 'call' }, { key: 'actions' }];

/** Roadmap 139 — a single edit committed over a multi-cell selection. */
describe('glidePaste — expandRangeFill', () => {
  it('fills every row of a rect down one column', () => {
    const out = expandRangeFill({ x: 2, y: 1, width: 1, height: 3 }, COLUMNS, '07:30');
    expect(out).toEqual([
      { row: 1, colKey: 'call', val: '07:30' },
      { row: 2, colKey: 'call', val: '07:30' },
      { row: 3, colKey: 'call', val: '07:30' },
    ]);
  });

  it('spans multiple columns and skips the actions column', () => {
    const out = expandRangeFill({ x: 0, y: 0, width: 4, height: 1 }, COLUMNS, 'x');
    expect(out.map(e => e.colKey)).toEqual(['id', 'name', 'call']);
  });

  it('restricts the spread to one column when asked (heterogeneous grids)', () => {
    const out = expandRangeFill({ x: 0, y: 0, width: 3, height: 2 }, COLUMNS, 'v', 1);
    expect(out).toEqual([
      { row: 0, colKey: 'name', val: 'v' },
      { row: 1, colKey: 'name', val: 'v' },
    ]);
  });
});

describe('glidePaste — parseGlideClipboardTSV (quoted fields, R4 #12)', () => {
  it('parses ordinary unquoted TSV exactly like the legacy split', () => {
    expect(parseGlideClipboardTSV('a\tb\nc\td')).toEqual([['a', 'b'], ['c', 'd']]);
    expect(parseGlideClipboardTSV('a\tb\r\nc\td\r\n')).toEqual([['a', 'b'], ['c', 'd'], ['']]);
    expect(parseGlideClipboardTSV('42\t2\tEXT\tCITY STREET\tDAY\tA pasted row\t9\t'))
      .toEqual([['42', '2', 'EXT', 'CITY STREET', 'DAY', 'A pasted row', '9', '']]);
    expect(parseGlideClipboardTSV('')).toEqual([['']]);
    expect(parseGlideClipboardTSV('single')).toEqual([['single']]);
  });

  it('handles quoted fields with embedded tabs, newlines, CRLF and doubled quotes', () => {
    expect(parseGlideClipboardTSV('"line one\nline two"\t"tab\there"')).toEqual([
      ['line one\nline two', 'tab\there'],
    ]);
    expect(parseGlideClipboardTSV('"CRLF\r\nline"\tnext')).toEqual([['CRLF\r\nline', 'next']]);
    expect(parseGlideClipboardTSV('"say ""hi"""\tplain')).toEqual([['say "hi"', 'plain']]);
    expect(parseGlideClipboardTSV('a\t"x\ny"\nb\tc')).toEqual([['a', 'x\ny'], ['b', 'c']]);
  });

  it('round-trips buildCopyText output with multiline/tab/quote cells', () => {
    const columns = [
      { key: 'name', label: 'Name', width: 100 },
      { key: 'notes', label: 'Notes', width: 200 },
    ];
    const rows = [
      { name: 'BOAT', notes: 'hull\npaint\tblue "satiny"' },
      { name: 'CAR', notes: 'plain' },
    ];
    const text = buildCopyText(rows, columns, { x: 0, y: 0, width: 2, height: 2 });
    expect(parseGlideClipboardTSV(text)).toEqual([
      ['BOAT', 'hull\npaint\tblue "satiny"'],
      ['CAR', 'plain'],
    ]);
  });
});
