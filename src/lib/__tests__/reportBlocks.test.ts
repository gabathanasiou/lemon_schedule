import { describe, it, expect } from 'vitest';
import {
  makeReportBlock,
  insertAfter,
  insertInto,
  insertScopeFor,
  findBlock,
  removeBlock,
  moveBlock,
  paginateBlocks,
  collectRibbonBlocks,
  insertTableColumnAt,
  removeTableColumnAt,
  moveTableColumn,
  insertCustomRowAt,
  removeCustomRowAt,
  duplicateBlockWithId,
  dayGridOffenders,
  budgetTableOffenders,
  validCollections,
  collectBudgetBlocks,
  tableMenuCollections,
  tableFieldScope,
  summaryTableIds,
  blockAllowedIn,
  blockPlacementHint,
  countCallSheetZones,
  ribbonTimeOverrides,
} from '../reportBlocks';
import type { ReportBlock } from '../../types';

const b = (id: string, type: ReportBlock['type'] = 'text', over: Partial<ReportBlock> = {}): ReportBlock =>
  ({ id, type, ...over });

describe('makeReportBlock', () => {
  it('text defaults to empty', () => {
    const blk = makeReportBlock('text');
    expect(blk.type).toBe('text');
    expect(blk.text).toBe('');
    expect(blk.id).toBeTruthy();
  });
  it('repeat defaults to scenes children + gap 8', () => {
    const blk = makeReportBlock('repeat');
    expect(blk.collection).toBe('scenes');
    expect(blk.children).toEqual([]);
    expect(blk.gap).toBe(8);
  });
  it('applies partial fields but always mints a fresh id (a supplied id is ignored)', () => {
    const blk = makeReportBlock('text', { id: 'fixed', text: 'hi' });
    expect(blk.text).toBe('hi');
    expect(blk.id).toBeTruthy();
    expect(blk.id).not.toBe('fixed');
  });
});

describe('findBlock / insertAfter / removeBlock / moveBlock', () => {
  it('inserts after a root block', () => {
    const blocks = [b('a'), b('b')];
    const out = insertAfter(blocks, 'a', b('c'));
    expect(out.map(x => x.id)).toEqual(['a', 'c', 'b']);
  });

  it('finds nested blocks and removes them in place', () => {
    const child = b('child');
    const blocks = [b('root', 'repeat', { children: [child] })];
    expect(findBlock(blocks, 'child')?.block.id).toBe('child');
    const out = removeBlock(blocks, 'child');
    expect(findBlock(out, 'child')).toBeNull();
    expect(findBlock(out, 'root')).not.toBeNull();
  });

  it('moves a root block within bounds', () => {
    const blocks = [b('a'), b('b'), b('c')];
    expect(moveBlock(blocks, 'c', -1).map(x => x.id)).toEqual(['a', 'c', 'b']);
    expect(moveBlock(blocks, 'a', -1).map(x => x.id)).toEqual(['a', 'b', 'c']); // clamped
  });
});

describe('insertInto (roadmap 219 — tables are leaves)', () => {
  it('descends into repeats and relatives', () => {
    const blocks = [b('rep', 'repeat', { children: [] }), b('rel', 'relative', { children: [] })];
    expect((findBlock(insertInto(blocks, 'rep', b('x')), 'rep')!.block.children || []).map(c => c.id)).toEqual(['x']);
    expect((findBlock(insertInto(blocks, 'rel', b('y')), 'rel')!.block.children || []).map(c => c.id)).toEqual(['y']);
  });

  it('a table gets the insert as its SIBLING — never an invisible child', () => {
    const blocks = [b('t', 'table', { custom: true, collection: 'scenes' }), b('after')];
    const out = insertInto(blocks, 't', b('x'));
    expect(out.map(x => x.id)).toEqual(['t', 'x', 'after']);
    expect(findBlock(out, 't')!.block.children).toBeUndefined();
  });

  it('insertScopeFor a table is the parent scope (sibling insert)', () => {
    const nested: ReportBlock[] = [b('rep', 'repeat', { collection: 'days', children: [b('t', 'table', { collection: 'scenes' })] })];
    expect(insertScopeFor(nested, 't')).toBe('days');
    expect(insertScopeFor(nested, 'rep')).toBe('days');
    expect(insertScopeFor([b('t', 'table')], 't')).toBeNull();
  });
});

describe('paginateBlocks', () => {
  it('splits at page breaks', () => {
    const blocks = [b('a'), b('br', 'pageBreak'), b('b')];
    expect(paginateBlocks(blocks).map(p => p.map(x => x.id))).toEqual([['a'], ['b']]);
  });
  it('drops a trailing break and ignores a leading one', () => {
    expect(paginateBlocks([b('br', 'pageBreak'), b('a')]).map(p => p.map(x => x.id))).toEqual([['a']]);
    expect(paginateBlocks([b('a'), b('br', 'pageBreak')]).map(p => p.map(x => x.id))).toEqual([['a']]);
  });
  it('an empty design yields one empty page', () => {
    expect(paginateBlocks([])).toEqual([[]]);
  });
});

describe('collectRibbonBlocks', () => {
  it('collects ribbon blocks at every depth', () => {
    const design: ReportBlock[] = [
      b('r1', 'ribbon'),
      b('rep', 'repeat', { children: [b('r2', 'ribbon')] }),
      b('cols', 'columns', { cols: [{ id: 'c1', blocks: [b('r3', 'ribbon')] } as any] }),
    ];
    expect(collectRibbonBlocks(design).map(x => x.id)).toEqual(['r1', 'r2', 'r3']);
  });
});

describe('summaryTableIds (roadmap 377)', () => {
  const table = (id: string): ReportBlock => b(id, 'table', { collection: 'elementsOfCategory' });
  const columns = (id: string, ...blocks: ReportBlock[]): ReportBlock =>
    b(id, 'columns', { cols: [{ id: `${id}-col`, width: 1, blocks }] });

  it('finds a direct summary table in an elementsOfCategory repeat', () => {
    expect([...summaryTableIds([b('x'), table('t')], 'elementsOfCategory')]).toEqual(['t']);
  });

  it('moves a columns wrapper containing a summary table as a whole', () => {
    const ids = summaryTableIds([b('x'), columns('col', b('txt'), table('t'))], 'elementsOfCategory');
    expect(ids.has('col')).toBe(true);   // the wrapper joins the once area
    expect(ids.has('t')).toBe(true);     // its table is marked onceTable
    expect(ids.has('x')).toBe(false);
  });

  it('is a no-op outside elementsOfCategory and for columns without a summary', () => {
    expect(summaryTableIds([table('t')], 'elements').size).toBe(0);
    expect(summaryTableIds([columns('col', b('txt'))], 'elementsOfCategory').size).toBe(0);
  });
});

describe('free-table column ops keep cells aligned', () => {
  const custom = (): ReportBlock => b('t', 'table', {
    custom: true,
    columns: [
      { id: 'c1', field: '', width: 50, label: 'A' },
      { id: 'c2', field: '', width: 50, label: 'B' },
      { id: 'c3', field: '', width: 50, label: 'C' },
    ],
    customRows: [
      { id: 'r1', cells: ['a1', 'b1', 'c1'] },
      { id: 'r2', cells: ['a2', 'b2', 'c2'] },
    ],
  });

  it('insert inserts an empty cell at the column index', () => {
    const [t] = insertTableColumnAt([custom()], 't', 1);
    expect(t.columns!.map(c => c.id)).toEqual(['c1', expect.any(String), 'c2', 'c3']);
    expect(t.customRows!.map(r => r.cells)).toEqual([
      ['a1', '', 'b1', 'c1'],
      ['a2', '', 'b2', 'c2'],
    ]);
  });

  it('remove drops that column’s cell from every row', () => {
    const [t] = removeTableColumnAt([custom()], 't', 1);
    expect(t.columns!.map(c => c.id)).toEqual(['c1', 'c3']);
    expect(t.customRows!.map(r => r.cells)).toEqual([['a1', 'c1'], ['a2', 'c2']]);
  });

  it('move carries each cell with its column', () => {
    const [t] = moveTableColumn([custom()], 't', 0, 2);
    expect(t.columns!.map(c => c.id)).toEqual(['c2', 'c3', 'c1']);
    expect(t.customRows!.map(r => r.cells)).toEqual([
      ['b1', 'c1', 'a1'],
      ['b2', 'c2', 'a2'],
    ]);
  });
});

describe('collection-table summaryFooter follows column edits', () => {
  const sum = { op: 'sum' as const, field: 'reportedCrewOtCost', scope: { kind: 'parentRows' as const } };
  const table = (): ReportBlock => b('t', 'table', {
    collection: 'reportedCrew',
    columns: [
      { id: 'c1', field: 'reportedCrewName', width: 50 },
      { id: 'c2', field: 'reportedCrewOtCost', width: 50 },
      { id: 'c3', field: 'reportedCrewTotal', width: 50 },
    ],
    summaryFooter: { cells: ['Total', '', sum] },
  });

  it('moves footer cells with their columns and trims trailing blanks', () => {
    const [moved] = moveTableColumn([table()], 't', 0, 2);
    expect(moved.columns!.map(c => c.id)).toEqual(['c2', 'c3', 'c1']);
    expect(moved.summaryFooter?.cells).toEqual(['', sum, 'Total']);
    const [back] = moveTableColumn([moved], 't', 2, 0);
    expect(back.summaryFooter?.cells).toEqual(['Total', '', sum]);
  });

  it('drops a removed column footer cell and leaves inserted columns blank', () => {
    const [removed] = removeTableColumnAt([table()], 't', 2);
    expect(removed.columns!.map(c => c.id)).toEqual(['c1', 'c2']);
    expect(removed.summaryFooter?.cells).toEqual(['Total']);
    const [removedSum] = removeTableColumnAt([table()], 't', 1);
    expect(removedSum.summaryFooter?.cells).toEqual(['Total', sum]);
    const [inserted] = insertTableColumnAt([table()], 't', 1);
    expect(inserted.summaryFooter?.cells.slice(0, 3)).toEqual(['Total', '', '']);
    expect(inserted.summaryFooter?.cells[3]).toEqual(sum);
    const [endInsert] = insertTableColumnAt([table()], 't', 99);
    expect(endInsert.summaryFooter?.cells).toEqual(['Total', '', sum]);
  });

  it('removes summaryFooter entirely when no cells remain', () => {
    const two = table();
    two.columns = [two.columns![0], two.columns![1]];
    two.summaryFooter = { cells: ['Total', ''] };
    const [removed] = removeTableColumnAt([two], 't', 0);
    expect(removed.summaryFooter).toBeUndefined();
  });
});

describe('free-table structural edits drop cut merges (roadmap 189)', () => {
  const custom = (over: Partial<ReportBlock> = {}): ReportBlock => b('t', 'table', {
    custom: true,
    columns: [
      { id: 'c1', field: '', width: 50, label: 'A' },
      { id: 'c2', field: '', width: 50, label: 'B' },
      { id: 'c3', field: '', width: 50, label: 'C' },
    ],
    customRows: [
      { id: 'r1', cells: ['a1', 'b1', 'c1'] },
      { id: 'r2', cells: ['a2', 'b2', 'c2'] },
      { id: 'r3', cells: ['a3', 'b3', 'c3'] },
    ],
    cellMerges: [{ rowId: 'r1', colId: 'c1', colSpan: 2, rowSpan: 1 }],
    ...over,
  });

  it('column insert inside a span drops the merge; outside keeps it', () => {
    const [inside] = insertTableColumnAt([custom()], 't', 1);
    expect(inside.cellMerges).toEqual([]);
    const [before] = insertTableColumnAt([custom()], 't', 0);
    expect(before.cellMerges).toEqual([{ rowId: 'r1', colId: 'c1', colSpan: 2, rowSpan: 1 }]);
    const [after] = insertTableColumnAt([custom()], 't', 3);
    expect(after.cellMerges).toEqual([{ rowId: 'r1', colId: 'c1', colSpan: 2, rowSpan: 1 }]);
  });

  it('removing a covered column drops the merge', () => {
    const [t] = removeTableColumnAt([custom()], 't', 1);
    expect(t.cellMerges).toEqual([]);
    const [keep] = removeTableColumnAt([custom()], 't', 2);
    expect(keep.cellMerges).toEqual([{ rowId: 'r1', colId: 'c1', colSpan: 2, rowSpan: 1 }]);
  });

  it('moving a merged column drops the merge', () => {
    const [t] = moveTableColumn([custom()], 't', 0, 2);
    expect(t.cellMerges).toEqual([]);
  });

  it('row insert/remove drops a vertical merge it cuts', () => {
    const vertical = custom({ cellMerges: [{ rowId: 'r1', colId: 'c1', colSpan: 1, rowSpan: 2 }] });
    const [cut] = insertCustomRowAt([vertical], 't', 1, { id: 'rx', cells: ['', '', ''] });
    expect(cut.customRows!.map(r => r.id)).toEqual(['r1', 'rx', 'r2', 'r3']);
    expect(cut.cellMerges).toEqual([]);
    const [before] = insertCustomRowAt([vertical], 't', 0, { id: 'rx', cells: ['', '', ''] });
    expect(before.cellMerges).toEqual([{ rowId: 'r1', colId: 'c1', colSpan: 1, rowSpan: 2 }]);
    const [removed] = removeCustomRowAt([vertical], 't', 1);
    expect(removed.customRows!.map(r => r.id)).toEqual(['r1', 'r3']);
    expect(removed.cellMerges).toEqual([]);
  });

  it('row delete is a no-op with a single row', () => {
    const one = custom({ customRows: [{ id: 'r1', cells: ['', '', ''] }] });
    const [t] = removeCustomRowAt([one], 't', 0);
    expect(t.customRows).toHaveLength(1);
  });
});

describe('duplicateBlockWithId (roadmap 204)', () => {
  it('inserts the copy right after the source and returns its id', () => {
    const list = [b('a'), b('c'), b('d')];
    const { blocks: next, newId } = duplicateBlockWithId(list, 'c');
    expect(next.map(x => x.id)).toEqual(['a', 'c', newId, 'd']);
    expect(newId).toBeTruthy();
    expect(newId).not.toBe('c');
    expect(findBlock(next, newId!)?.block.type).toBe('text');
  });

  it('duplicates a nested child in place', () => {
    const list = [b('rep', 'repeat', { children: [b('x'), b('y')] })];
    const { blocks: next, newId } = duplicateBlockWithId(list, 'x');
    expect((findBlock(next, 'rep')!.block.children || []).map(x => x.id)).toEqual(['x', newId, 'y']);
  });

  it('unknown id returns the list unchanged and a null id', () => {
    const list = [b('a')];
    expect(duplicateBlockWithId(list, 'nope')).toEqual({ blocks: list, newId: null });
  });
});

describe('dayGridOffenders (day-grid blocks only inside a Days context)', () => {
  it('accepts grids inside a days repeat (and daysOfCast), flags them elsewhere', () => {
    expect([...dayGridOffenders([b('d', 'repeat', { collection: 'days', children: [b('g', 'precalls')] })]).keys()]).toEqual([]);
    // Sibling of the days repeat = outside.
    expect([...dayGridOffenders([
      b('d', 'repeat', { collection: 'days', children: [b('g', 'crewTable')] }),
      b('x', 'callTimes'),
    ]).keys()]).toEqual(['x']);
    // A non-days repeat loses the context.
    expect([...dayGridOffenders([b('r', 'repeat', { collection: 'scenes', children: [b('y', 'callTimes')] })]).keys()]).toEqual(['y']);
    // Columns pass the ambient context through.
    expect([...dayGridOffenders([b('c', 'columns', { cols: [{ id: 'c1', width: 50, blocks: [b('z', 'precalls')] }] })]).keys()]).toEqual(['z']);
  });
});

describe('blockAllowedIn — per-day call-sheet zone (roadmap 212)', () => {
  it('allows ordinary content, refuses day grids and a nested zone', () => {
    expect(blockAllowedIn('text', 'days', false, { callSheetZone: true })).toBe(true);
    expect(blockAllowedIn('table', 'days', false, { callSheetZone: true })).toBe(true);
    // Grids render live only at TEMPLATE level inside the days repeat.
    expect(blockAllowedIn('callTimes', 'days', false, { callSheetZone: true })).toBe(false);
    expect(blockAllowedIn('precalls', 'days', false, { callSheetZone: true })).toBe(false);
    // One zone per design — never nested inside the zone.
    expect(blockAllowedIn('callSheetEdit', 'days', false, { callSheetZone: true })).toBe(false);
    // …while the full designer may place the zone itself.
    expect(blockAllowedIn('callSheetEdit', 'days')).toBe(true);
  });

  it('keeps the template rules intact without the zone flag', () => {
    expect(blockAllowedIn('callTimes', 'days')).toBe(true);
    expect(blockAllowedIn('callTimes', 'scenes')).toBe(false);
    expect(blockAllowedIn('columns', 'scenes', true)).toBe(false);
    expect(blockAllowedIn('relative', null)).toBe(false);
  });

  it('explains the zone-specific placements', () => {
    expect(blockPlacementHint('callTimes', { callSheetZone: true })).toContain('template block');
    expect(blockPlacementHint('callSheetEdit', { callSheetZone: true })).toContain('one edit zone');
    expect(blockPlacementHint('callTimes')).toBe('This block only works inside a Repeat over Days.');
  });
});

describe('countCallSheetZones (one per-day zone per design)', () => {
  it('counts root, nested and column-hosted zones', () => {
    expect(countCallSheetZones([])).toBe(0);
    expect(countCallSheetZones([b('z1', 'callSheetEdit')])).toBe(1);
    expect(countCallSheetZones([
      b('d', 'repeat', { collection: 'days', children: [b('z1', 'callSheetEdit')] }),
      b('c', 'columns', { cols: [{ id: 'c1', width: 50, blocks: [b('z2', 'callSheetEdit')] }] }),
    ])).toBe(2);
  });
});

describe('ribbonTimeOverrides (item 114 — view-only Times aid)', () => {
  it('forces times/durations on every ribbon, preserving the other flags', () => {
    const out = ribbonTimeOverrides([
      b('r', 'ribbon', { ribbonId: 'rd1', ribbonNotes: false, ribbonBreaks: true, ribbonHeaders: true }),
      b('d', 'repeat', { collection: 'days', children: [b('r2', 'ribbon', { ribbonNotes: true })] }),
      b('t', 'text'),
    ]);
    expect(Object.keys(out).sort()).toEqual(['r', 'r2']);
    expect(out.r).toMatchObject({
      ribbonId: 'rd1', showCallTimes: true, showDurations: true,
      showNotes: false, showBreaks: true, showDayBreaks: true,
    });
    expect(out.r2).toMatchObject({ showCallTimes: true, showDurations: true, showNotes: true, showBreaks: false });
  });
});

describe('budget collections in the report tree (roadmap 363)', () => {
  it('gates budget collections to the top level or their own hierarchy', () => {
    expect(new Set(validCollections('budgetCategories'))).toEqual(new Set(['budgetAccounts', 'budgetLines']));
    expect(new Set(validCollections('budgetAccounts'))).toEqual(new Set(['budgetLinesOfAccount', 'budgetLines']));
    expect(validCollections('budgetLines')).toEqual([]);
    // Budget databases do not appear inside schedule repeats.
    expect(validCollections('scenes')).not.toContain('budgetCategories');
    expect(validCollections('days')).not.toContain('budgetLines');
    // ...but are available at the top level.
    expect(validCollections()).toContain('budgetCategories');
    expect(validCollections()).toContain('purchaseOrders');
  });

  it('puts the contextual child first in the nested table menu', () => {
    expect(tableMenuCollections(b('t', 'table', { collection: 'scenes' }), 'budgetCategories')[0]).toBe('budgetAccounts');
    expect(tableMenuCollections(b('t', 'table', { collection: 'scenes' }), 'budgetAccounts')[0]).toBe('budgetLinesOfAccount');
  });

  it('keeps the raw budget level in tableFieldScope so field pickers can filter', () => {
    expect(tableFieldScope(b('t', 'table', { collection: 'budgetLines' }), 'budgetAccounts')).toBe('budgetLines');
    expect(tableFieldScope(b('t', 'table', { collection: 'budgetAccounts' }), 'budgetCategories')).toBe('budgetAccounts');
  });

  it('seeds budget tables with useful columns summing to 100', () => {
    const table = makeReportBlock('table', { collection: 'budgetLines' });
    expect(table.columns?.map(c => c.field)).toEqual([
      'budgetDescription', 'budgetQty', 'budgetUnit', 'budgetRate', 'budgetMultiplier', 'budgetLineTotal',
    ]);
    expect(table.columns?.reduce((sum, c) => sum + c.width, 0)).toBe(100);
  });

  it('flags a budget table nested inside any repeat', () => {
    const nested = b('cat', 'repeat', {
      collection: 'budgetCategories',
      children: [b('bt', 'budgetTable')],
    });
    expect([...budgetTableOffenders([nested]).keys()]).toEqual(['bt']);
    expect(budgetTableOffenders([b('bt', 'budgetTable')]).size).toBe(0);
    expect(budgetTableOffenders([b('col', 'columns', { cols: [{ id: 'c1', width: 100, blocks: [b('bt', 'budgetTable')] }] })]).size).toBe(0);
  });
});

describe('collectBudgetBlocks (print scope coverage)', () => {
  it('finds budget tables, budget repeats and nested budget tables', () => {
    const design = [
      b('bt', 'budgetTable'),
      b('cat', 'repeat', { collection: 'budgetCategories', children: [
        b('acc', 'repeat', { collection: 'budgetAccounts', children: [b('lines', 'table', { collection: 'budgetLines' })] }),
      ] }),
      b('scenes', 'repeat', { collection: 'scenes', children: [b('bt2', 'budgetTable')] }),
      b('cols', 'columns', { cols: [{ id: 'c1', width: 100, blocks: [b('bt3', 'budgetTable')] }] }),
    ];
    expect(collectBudgetBlocks(design).map(x => x.id)).toEqual(['bt', 'cat', 'acc', 'lines', 'bt2', 'bt3']);
  });
});
