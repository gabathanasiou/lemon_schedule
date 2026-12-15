import { describe, it, expect } from 'vitest';
import {
  BUDGET_COLUMN_LAYOUT, BUDGET_SHEET_WIDTH, COST_COLUMN_LAYOUT, COST_SHEET_WIDTH, CORE_PRIORITY_MAX,
  budgetColumnDef, fullCopyColumnsFromLayout, glideColumnSpecsFromLayout,
} from '../budget/columnLayout';
import {
  readShowAllColumnsPreference, resolveResponsiveColumns, shouldAutoCollapseRail,
  showAllColumnsStorageKey, writeShowAllColumnsPreference, type ResponsivePrefStorage,
} from '../budget/responsiveColumns';

/**
 * Roadmap 407 — responsive column priorities (on top of 402 layouts/widths),
 * rail auto-collapse threshold and the explicit Show-all preference.
 */

function keys<T extends { key: string }>(columns: readonly T[]): string[] {
  return columns.map(column => column.key);
}

describe('column layout + priority model (roadmap 407)', () => {
  it('keeps the designed column order, priorities and 402 specs in one source', () => {
    expect(keys(BUDGET_COLUMN_LAYOUT)).toEqual([
      'disclosure', 'item', 'qty', 'unit', 'rate', 'x', 'cur', 'fringes', 'groups', 'total',
    ]);
    expect(keys(COST_COLUMN_LAYOUT)).toEqual([
      'disclosure', 'item', 'budget', 'actual', 'committed', 'etc', 'efc', 'variance', 'percent', 'reason',
    ]);
    expect(BUDGET_COLUMN_LAYOUT.find(c => c.key === 'disclosure')?.locked).toBe(true);
    expect(BUDGET_COLUMN_LAYOUT.find(c => c.key === 'item')?.identity).toBe(true);
    expect(BUDGET_COLUMN_LAYOUT.find(c => c.key === 'total')?.role).toBe('calculated');
    // Core = disclosure/item + qty/unit/rate/total (Budget) and budget/actual/efc/variance (Cost).
    expect(BUDGET_COLUMN_LAYOUT.filter(c => c.priority <= CORE_PRIORITY_MAX).map(c => c.key))
      .toEqual(['disclosure', 'item', 'qty', 'unit', 'rate', 'total']);
    expect(COST_COLUMN_LAYOUT.filter(c => c.priority <= CORE_PRIORITY_MAX).map(c => c.key))
      .toEqual(['disclosure', 'item', 'budget', 'actual', 'efc', 'variance']);
    // Optional priorities are distinct so the hide order is deterministic.
    expect(BUDGET_COLUMN_LAYOUT.filter(c => c.priority > 1).map(c => [c.key, c.priority]))
      .toEqual([['x', 3], ['cur', 2], ['fringes', 4], ['groups', 5]]);
    expect(COST_COLUMN_LAYOUT.filter(c => c.priority > 1).map(c => [c.key, c.priority]))
      .toEqual([['committed', 2], ['etc', 3], ['percent', 4], ['reason', 5]]);
    // Designed widths are the sum of the visible column widths.
    expect(BUDGET_SHEET_WIDTH).toBe(BUDGET_COLUMN_LAYOUT.reduce((sum, c) => sum + c.width, 0));
    expect(COST_SHEET_WIDTH).toBe(COST_COLUMN_LAYOUT.reduce((sum, c) => sum + c.width, 0));
  });

  it('feeds the 402 View menu specs with groups, labels and priorities', () => {
    const specs = glideColumnSpecsFromLayout(COST_COLUMN_LAYOUT);
    expect(specs.map(s => s.key)).toEqual(keys(COST_COLUMN_LAYOUT));
    const etc = specs.find(s => s.key === 'etc')!;
    expect(etc.label).toBe('ETC');
    expect(etc.group).toBe('Forecast');
    expect(etc.priority).toBe(3);
    expect(etc.description).toMatch(/estimate to complete/i);
    expect(specs.find(s => s.key === 'disclosure')).toMatchObject({ locked: true, priority: 0 });
    expect(specs.find(s => s.key === 'item')).toMatchObject({ identity: true, priority: 0 });
    expect(specs.every(s => s.defaultVisible)).toBe(true);
  });

  it('gives the blank locked disclosure lane a readable 402 manager/aria label', () => {
    // Visible grid header stays blank (layout.label === ''), but the column
    // manager checkbox/aria uses the friendly managerLabel, never the raw key.
    for (const layout of [BUDGET_COLUMN_LAYOUT, COST_COLUMN_LAYOUT]) {
      const disclosure = layout.find(c => c.key === 'disclosure')!;
      expect(disclosure.label).toBe('');
      expect(disclosure.locked).toBe(true);
      expect(disclosure.managerLabel).toBe('Row disclosure');
      const spec = glideColumnSpecsFromLayout(layout).find(s => s.key === 'disclosure')!;
      expect(spec.label).toBe('Row disclosure');
      expect(spec.label).not.toBe('disclosure');
      // Renderer header label remains blank/unchanged.
      expect(budgetColumnDef(disclosure).label).toBe('');
      expect(glideColumnSpecsFromLayout(layout).find(s => s.key === 'item')?.label).toBe('Account / Description');
    }
  });

  it('builds full canonical copy columns (including responsive-hidden optional columns, no synthetic lanes)', () => {
    for (const [layout, hiddenAt728] of [
      [BUDGET_COLUMN_LAYOUT, ['x', 'fringes', 'groups']],
      [COST_COLUMN_LAYOUT, ['committed', 'etc', 'percent', 'reason']],
    ] as const) {
      const full = fullCopyColumnsFromLayout(layout);
      expect(full.map(c => c.key)).toEqual(layout.map(c => c.key));
      // Synthetic info/actions lanes are never in the layout or copy list.
      expect(full.some(c => c.key === 'info' || c.key === 'actions')).toBe(false);
      // Width-hidden optional columns are still in the full copy list.
      const responsive = resolveResponsiveColumns({ columns: layout, availableWidth: 728 });
      for (const hidden of responsive.hidden) {
        const copyCol = full.find(c => c.key === hidden.key);
        expect(copyCol).toBeTruthy();
        expect(copyCol?.label).toBe(hidden.label);
      }
      expect(keys(responsive.hidden)).toEqual(expect.arrayContaining([...hiddenAt728]));
      // Locked disclosure stays in the defs (tableCopy's synthetic guard drops
      // it from copied data columns) with its blank header label preserved.
      expect(full.find(c => c.key === 'disclosure')?.label).toBe('');
      expect(full.find(c => c.key === 'item')?.label).toBe('Account / Description');
    }
    const budgetFull = fullCopyColumnsFromLayout(BUDGET_COLUMN_LAYOUT);
    expect(budgetFull.find(c => c.key === 'x')?.label).toBe('Mult');
    expect(budgetFull.find(c => c.key === 'cur')?.label).toBe('Currency');
    expect(budgetFull.find(c => c.key === 'fringes')?.label).toBe('Fringes');
    const costFull = fullCopyColumnsFromLayout(COST_COLUMN_LAYOUT);
    expect(costFull.find(c => c.key === 'etc')?.label).toBe('ETC');
    expect(costFull.find(c => c.key === 'reason')?.label).toBe('Reason');
    expect(costFull.find(c => c.key === 'percent')?.label).toBe('% Used');
    // Every hidden option's header label is non-empty and comes from the layout.
    for (const layout of [BUDGET_COLUMN_LAYOUT, COST_COLUMN_LAYOUT]) {
      for (const column of layout.filter(c => c.priority > CORE_PRIORITY_MAX)) {
        expect(fullCopyColumnsFromLayout(layout).find(c => c.key === column.key)?.label).toBe(column.label);
        expect(column.label.length).toBeGreaterThan(0);
      }
    }
  });
});

describe('resolveResponsiveColumns — core stays, optional columns adapt first', () => {
  it('shows every column before measurement and at wide widths', () => {
    const pending = resolveResponsiveColumns({ columns: BUDGET_COLUMN_LAYOUT, availableWidth: 0 });
    expect(pending.measured).toBe(false);
    expect(keys(pending.visible.map(v => v.column))).toEqual(keys(BUDGET_COLUMN_LAYOUT));
    expect(pending.hidden).toEqual([]);

    const wide = resolveResponsiveColumns({ columns: BUDGET_COLUMN_LAYOUT, availableWidth: 1440 });
    expect(wide.measured).toBe(true);
    expect(wide.hidden).toEqual([]);
    expect(wide.compacted).toBe(false);
    expect(keys(wide.visible.map(v => v.column))).toEqual(keys(BUDGET_COLUMN_LAYOUT));
  });

  it('Budget: 984px still fits every column; 816/728 hide optional columns first', () => {
    const at1024Collapsed = resolveResponsiveColumns({ columns: BUDGET_COLUMN_LAYOUT, availableWidth: 984 });
    expect(at1024Collapsed.hidden).toEqual([]);
    expect(at1024Collapsed.visible.map(v => v.width).reduce((s, w) => s + w, 0)).toBe(BUDGET_SHEET_WIDTH);

    // 1024 with the rail manually expanded (816px sheet): Fringes/Groups drop.
    const expandedRail = resolveResponsiveColumns({ columns: BUDGET_COLUMN_LAYOUT, availableWidth: 816 });
    expect(expandedRail.compacted).toBe(false);
    expect(keys(expandedRail.visible.map(v => v.column))).toEqual([
      'disclosure', 'item', 'qty', 'unit', 'rate', 'x', 'cur', 'total',
    ]);
    expect(keys(expandedRail.hidden)).toEqual(['fringes', 'groups']);

    // 768 with the collapsed rail (728px sheet): Currency stays, Mult/Fringes/Groups hide.
    const at768 = resolveResponsiveColumns({ columns: BUDGET_COLUMN_LAYOUT, availableWidth: 728 });
    expect(at768.compacted).toBe(false);
    expect(keys(at768.visible.map(v => v.column))).toEqual([
      'disclosure', 'item', 'qty', 'unit', 'rate', 'cur', 'total',
    ]);
    expect(keys(at768.hidden)).toEqual(['x', 'fringes', 'groups']);
  });

  it('Cost: 1024px hides Reason only; 768px keeps the core Budget/Actual/EFC/Variance', () => {
    const at1024 = resolveResponsiveColumns({ columns: COST_COLUMN_LAYOUT, availableWidth: 984 });
    expect(at1024.compacted).toBe(false);
    expect(keys(at1024.hidden)).toEqual(['reason']);
    expect(keys(at1024.visible.map(v => v.column))).toEqual([
      'disclosure', 'item', 'budget', 'actual', 'committed', 'etc', 'efc', 'variance', 'percent',
    ]);

    const expandedRail = resolveResponsiveColumns({ columns: COST_COLUMN_LAYOUT, availableWidth: 816 });
    expect(keys(expandedRail.hidden)).toEqual(['etc', 'percent', 'reason']);
    expect(keys(expandedRail.visible.map(v => v.column))).toEqual([
      'disclosure', 'item', 'budget', 'actual', 'committed', 'efc', 'variance',
    ]);

    const at768 = resolveResponsiveColumns({ columns: COST_COLUMN_LAYOUT, availableWidth: 728 });
    expect(at768.compacted).toBe(false);
    expect(keys(at768.hidden)).toEqual(['committed', 'etc', 'percent', 'reason']);
    expect(keys(at768.visible.map(v => v.column))).toEqual([
      'disclosure', 'item', 'budget', 'actual', 'efc', 'variance',
    ]);
  });

  it('falls back to readable compact core widths — never drops Total/Variance', () => {
    const budget = resolveResponsiveColumns({ columns: BUDGET_COLUMN_LAYOUT, availableWidth: 600 });
    expect(budget.compacted).toBe(true);
    expect(keys(budget.visible.map(v => v.column))).toEqual(['disclosure', 'item', 'qty', 'unit', 'rate', 'total']);
    expect(budget.visible.find(v => v.column.key === 'item')?.width).toBe(180);
    expect(budget.visible.reduce((s, v) => s + v.width, 0)).toBeLessThanOrEqual(598);
    expect(keys(budget.hidden)).toEqual(['x', 'cur', 'fringes', 'groups']);

    const cost = resolveResponsiveColumns({ columns: COST_COLUMN_LAYOUT, availableWidth: 650 });
    expect(cost.compacted).toBe(true);
    expect(keys(cost.visible.map(v => v.column))).toEqual([
      'disclosure', 'item', 'budget', 'actual', 'efc', 'variance',
    ]);
    expect(cost.visible.find(v => v.column.key === 'item')?.width).toBe(200);
    expect(cost.visible.reduce((s, v) => s + v.width, 0)).toBeLessThanOrEqual(648);
    // Even below the compact sum the core stays visible and the sheet scrolls.
    const tiny = resolveResponsiveColumns({ columns: COST_COLUMN_LAYOUT, availableWidth: 400 });
    expect(keys(tiny.visible.map(v => v.column))).toEqual([
      'disclosure', 'item', 'budget', 'actual', 'efc', 'variance',
    ]);
    expect(tiny.compacted).toBe(true);
  });

  it('respects saved user widths (no compacting, widths untouched, optional columns adapt around them)', () => {
    const saved = { item: 420, total: 120 };
    const at984 = resolveResponsiveColumns({
      columns: BUDGET_COLUMN_LAYOUT, availableWidth: 984, savedWidths: saved,
    });
    expect(at984.compacted).toBe(false);
    expect(at984.visible.find(v => v.column.key === 'item')?.width).toBe(420);
    expect(at984.visible.find(v => v.column.key === 'total')?.width).toBe(120);
    // Core with saved item width 420 = 754; + cur 72 = 826; + x 42 = 868; + fringes 118 = 986 > 982.
    expect(keys(at984.hidden)).toEqual(['fringes', 'groups']);

    // A saved width that blocks an optional column cuts the priority chain there.
    const savedCur = resolveResponsiveColumns({
      columns: BUDGET_COLUMN_LAYOUT, availableWidth: 816, savedWidths: { cur: 200 },
    });
    expect(keys(savedCur.hidden)).toEqual(['x', 'cur', 'fringes', 'groups']);
    expect(savedCur.visible.find(v => v.column.key === 'cur')).toBeUndefined();

    // When even saved core widths overflow, the user's widths win and the sheet scrolls.
    const savedWide = resolveResponsiveColumns({
      columns: BUDGET_COLUMN_LAYOUT, availableWidth: 500, savedWidths: { item: 500 },
    });
    expect(savedWide.compacted).toBe(false);
    expect(savedWide.visible.find(v => v.column.key === 'item')?.width).toBe(500);
    expect(keys(savedWide.hidden)).toEqual(['x', 'cur', 'fringes', 'groups']);
  });

  it('forceAll shows every eligible column with saved/designed widths (explicit Show all)', () => {
    const forced = resolveResponsiveColumns({
      columns: BUDGET_COLUMN_LAYOUT, availableWidth: 728, savedWidths: { item: 320 }, forceAll: true,
    });
    expect(forced.forced).toBe(true);
    expect(forced.hidden).toEqual([]);
    expect(keys(forced.visible.map(v => v.column))).toEqual(keys(BUDGET_COLUMN_LAYOUT));
    expect(forced.visible.find(v => v.column.key === 'item')?.width).toBe(320);
    expect(forced.compacted).toBe(false);
  });
});

describe('rail auto-collapse (roadmap 407)', () => {
  it('collapses only when the expanded rail + designed sheet cannot fit the workspace', () => {
    expect(shouldAutoCollapseRail(1440, 208, BUDGET_SHEET_WIDTH)).toBe(false);
    expect(shouldAutoCollapseRail(1200, 208, BUDGET_SHEET_WIDTH)).toBe(false);
    expect(shouldAutoCollapseRail(1177, 208, BUDGET_SHEET_WIDTH)).toBe(true);
    expect(shouldAutoCollapseRail(1024, 208, BUDGET_SHEET_WIDTH)).toBe(true);
    expect(shouldAutoCollapseRail(768, 208, BUDGET_SHEET_WIDTH)).toBe(true);
    // Cost needs more room, so it collapses the rail one step earlier.
    expect(shouldAutoCollapseRail(1440, 208, COST_SHEET_WIDTH)).toBe(false);
    expect(shouldAutoCollapseRail(1280, 208, COST_SHEET_WIDTH)).toBe(true);
    expect(shouldAutoCollapseRail(1024, 208, COST_SHEET_WIDTH)).toBe(true);
    // Unmeasured workspace never collapses (no flicker before the observer fires).
    expect(shouldAutoCollapseRail(0, 208, BUDGET_SHEET_WIDTH)).toBe(false);
    // A user-widened rail pushes the threshold out with it.
    expect(shouldAutoCollapseRail(1300, 380, BUDGET_SHEET_WIDTH)).toBe(true);
  });

  it('persists the explicit Show-all override per user/mode/project without touching 402 or width keys', () => {
    const data = new Map<string, string>();
    const storage: ResponsivePrefStorage = {
      getItem: key => (data.has(key) ? data.get(key)! : null),
      setItem: (key, value) => { data.set(key, value); },
    };
    const budgetKey = showAllColumnsStorageKey('budget', 'p1');
    const costKey = showAllColumnsStorageKey('cost', 'p1');
    const otherUserKey = showAllColumnsStorageKey('budget', 'p1', 'user-b');
    expect(budgetKey).toBe(showAllColumnsStorageKey('budget', 'p1', 'local'));
    expect(new Set([budgetKey, costKey, otherUserKey]).size).toBe(3);
    expect(budgetKey).not.toContain('glide-column-view');
    expect(budgetKey).not.toContain('glide_cols');
    expect(readShowAllColumnsPreference(budgetKey, storage)).toBe(false);
    writeShowAllColumnsPreference(budgetKey, true, storage);
    expect(readShowAllColumnsPreference(budgetKey, storage)).toBe(true);
    expect(readShowAllColumnsPreference(costKey, storage)).toBe(false);
    expect(readShowAllColumnsPreference(otherUserKey, storage)).toBe(false);
    // Another signed-in user's Show-all pref never leaks through the local key.
    writeShowAllColumnsPreference(otherUserKey, true, storage);
    expect(readShowAllColumnsPreference(otherUserKey, storage)).toBe(true);
    expect(readShowAllColumnsPreference(budgetKey, storage)).toBe(true);
    expect(new Set(data.keys())).toEqual(new Set([budgetKey, otherUserKey]));
    writeShowAllColumnsPreference(budgetKey, false, storage);
    expect(readShowAllColumnsPreference(budgetKey, storage)).toBe(false);
    // Storage failures degrade to false, never throw.
    expect(readShowAllColumnsPreference('k', null)).toBe(false);
    expect(() => writeShowAllColumnsPreference('k', true, null)).not.toThrow();
    expect(readShowAllColumnsPreference('k', { getItem: () => { throw new Error('nope'); }, setItem: () => {} })).toBe(false);
  });
});

describe('responsive fit math — font scale and relevant saved widths (R4 #15)', () => {
  it('measures rendered widths with the spreadsheet font scale (zoomed fonts hide more options early)', () => {
    const normal = resolveResponsiveColumns({ columns: BUDGET_COLUMN_LAYOUT, availableWidth: 984, fontScale: 1 });
    expect(keys(normal.hidden)).toEqual([]);
    const zoomed = resolveResponsiveColumns({ columns: BUDGET_COLUMN_LAYOUT, availableWidth: 984, fontScale: 1.25 });
    // Core 794px + Currency 90 + Mult 53 = 937 <= 982; Fringes/Groups no longer fit.
    expect(keys(zoomed.hidden)).toEqual(['fringes', 'groups']);
    expect(keys(zoomed.visible.map(v => v.column))).toEqual([
      'disclosure', 'item', 'qty', 'unit', 'rate', 'x', 'cur', 'total',
    ]);
    // Choice widths stay unscaled renderer inputs (InlineGlideTable applies the scale).
    expect(zoomed.visible.find(v => v.column.key === 'cur')?.width).toBe(72);
    // Wide enough still fits all columns at the same zoom.
    expect(resolveResponsiveColumns({ columns: BUDGET_COLUMN_LAYOUT, availableWidth: 1440, fontScale: 1.25 }).hidden).toEqual([]);
    // A huge font scale tightens core columns to compact widths even at 984.
    const huge = resolveResponsiveColumns({ columns: BUDGET_COLUMN_LAYOUT, availableWidth: 984, fontScale: 1.6 });
    expect(huge.compacted).toBe(true);
    expect(huge.visible.find(v => v.column.key === 'item')?.width).toBe(180);
  });

  it('ignores foreign/hidden saved keys and saved optional widths when compacting core columns', () => {
    // Legacy/foreign keys (info/actions/removed columns) no longer disable compacting.
    const foreign = resolveResponsiveColumns({
      columns: BUDGET_COLUMN_LAYOUT, availableWidth: 400,
      savedWidths: { info: 80, actions: 120, removedColumn: 300 },
    });
    expect(foreign.compacted).toBe(true);
    expect(foreign.visible.find(v => v.column.key === 'item')?.width).toBe(180);

    // A saved width on an optional column (hidden when core overflows) does not
    // block compacting the core either.
    const optionalSaved = resolveResponsiveColumns({
      columns: BUDGET_COLUMN_LAYOUT, availableWidth: 400,
      savedWidths: { groups: 300, fringes: 220 },
    });
    expect(optionalSaved.compacted).toBe(true);
    expect(optionalSaved.visible.find(v => v.column.key === 'item')?.width).toBe(180);

    // A saved CORE width still wins over compacting (user's explicit choice).
    const coreSaved = resolveResponsiveColumns({
      columns: BUDGET_COLUMN_LAYOUT, availableWidth: 400, savedWidths: { item: 380, legacy: 200 },
    });
    expect(coreSaved.compacted).toBe(false);
    expect(coreSaved.visible.find(v => v.column.key === 'item')?.width).toBe(380);

    // Saved widths are measured scaled (renderer scales saved widths too).
    const zoomSaved = resolveResponsiveColumns({
      columns: BUDGET_COLUMN_LAYOUT, availableWidth: 984, savedWidths: { item: 500 }, fontScale: 1.2,
    });
    // Rendered core: 26+600+65+82+106+122 = 1001 > 982; saved core width blocks compacting.
    expect(zoomSaved.compacted).toBe(false);
    expect(keys(zoomSaved.hidden)).toEqual(expect.arrayContaining(['cur', 'x', 'fringes', 'groups']));
  });
});
