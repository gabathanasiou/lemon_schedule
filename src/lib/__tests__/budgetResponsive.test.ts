import { describe, it, expect } from 'vitest';
import {
  BUDGET_COLUMN_LAYOUT, BUDGET_SHEET_WIDTH, COST_COLUMN_LAYOUT, COST_SHEET_WIDTH, CORE_PRIORITY_MAX,
  budgetColumnDef, fullCopyColumnsFromLayout, glideColumnSpecsFromLayout,
} from '../budget/columnLayout';
import { shouldAutoCollapseRail } from '../budget/responsiveColumns';
import { workspaceWidths } from '../glideWorkspaceWidths';

describe('workspace sizing', () => {
  for (const layout of [BUDGET_COLUMN_LAYOUT, COST_COLUMN_LAYOUT]) {
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    const min = sum(layout.map(c => c.compactWidth));
    const preferred = sum(layout.map(c => c.width));
    it(`fits ${layout[2].label} sheet down to its readable minimum`, () => {
      for (let target = min - 1; target <= preferred + 1; target++) {
        const widths = workspaceWidths(layout, target, {}, 1);
        expect(sum(widths)).toBe(Math.max(target, min));
        expect(widths.every((w, i) => w >= layout[i].compactWidth)).toBe(true);
      }
      expect(workspaceWidths(layout, preferred - 12, {}, 1)[1]).toBe(layout[1].width - 12);
    });
    it(`preserves saved ${layout[2].label} through zoom, hiding and reorder`, () => {
      const visible = [layout[2], layout[1], layout[0]];
      const saved = { [layout[2].key]: 120, [layout[3].key]: 220 };
      const widths = workspaceWidths(visible, 800, saved, 1.25);
      expect(widths[0]).toBe(150);
      expect(sum(widths)).toBe(800);
      expect(workspaceWidths(visible, 300, saved, 1.25)[0]).toBe(150);
    });
  }
});

/**
 * Budget / Cost sheet column layout + workspace rail threshold.
 * Budget and Cost Report always render EVERY layout column (personal 402
 * views may still hide/order columns; window width never hides them — the
 * sheet scrolls horizontally when its natural/fill widths exceed the grid).
 */

function keys<T extends { key: string }>(columns: readonly T[]): string[] {
  return columns.map(column => column.key);
}

describe('column layout + priority model', () => {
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
    expect(BUDGET_COLUMN_LAYOUT.filter(c => c.priority <= CORE_PRIORITY_MAX).map(c => c.key))
      .toEqual(['disclosure', 'item', 'qty', 'unit', 'rate', 'total']);
    expect(COST_COLUMN_LAYOUT.filter(c => c.priority <= CORE_PRIORITY_MAX).map(c => c.key))
      .toEqual(['disclosure', 'item', 'budget', 'actual', 'efc', 'variance']);
    expect(BUDGET_COLUMN_LAYOUT.filter(c => c.priority > 1).map(c => [c.key, c.priority]))
      .toEqual([['x', 3], ['cur', 2], ['fringes', 4], ['groups', 5]]);
    expect(COST_COLUMN_LAYOUT.filter(c => c.priority > 1).map(c => [c.key, c.priority]))
      .toEqual([['committed', 2], ['etc', 3], ['percent', 4], ['reason', 5]]);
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
    for (const layout of [BUDGET_COLUMN_LAYOUT, COST_COLUMN_LAYOUT]) {
      const disclosure = layout.find(c => c.key === 'disclosure')!;
      expect(disclosure.label).toBe('');
      expect(disclosure.locked).toBe(true);
      expect(disclosure.managerLabel).toBe('Row disclosure');
      const spec = glideColumnSpecsFromLayout(layout).find(s => s.key === 'disclosure')!;
      expect(spec.label).toBe('Row disclosure');
      expect(spec.label).not.toBe('disclosure');
      expect(budgetColumnDef(disclosure).label).toBe('');
      expect(glideColumnSpecsFromLayout(layout).find(s => s.key === 'item')?.label).toBe('Account / Description');
    }
  });

  it('always renders every layout column with its designed width (no responsive hiding)', () => {
    for (const layout of [BUDGET_COLUMN_LAYOUT, COST_COLUMN_LAYOUT]) {
      const all = fullCopyColumnsFromLayout(layout);
      expect(keys(all)).toEqual(keys(layout));
      expect(all.some(c => c.key === 'info' || c.key === 'actions')).toBe(false);
      // Every column — optional or core — is present at its designed width.
      layout.forEach((column, index) => {
        expect(all[index]).toMatchObject({ key: column.key, label: column.label, width: column.width });
      });
    }
    const budgetFull = fullCopyColumnsFromLayout(BUDGET_COLUMN_LAYOUT);
    expect(budgetFull.find(c => c.key === 'x')?.label).toBe('Mult');
    expect(budgetFull.find(c => c.key === 'cur')?.label).toBe('Currency');
    expect(budgetFull.find(c => c.key === 'fringes')?.label).toBe('Fringes');
    const costFull = fullCopyColumnsFromLayout(COST_COLUMN_LAYOUT);
    expect(costFull.find(c => c.key === 'etc')?.label).toBe('ETC');
    expect(costFull.find(c => c.key === 'reason')?.label).toBe('Reason');
    expect(costFull.find(c => c.key === 'percent')?.label).toBe('% Used');
  });
});

describe('rail auto-collapse', () => {
  it('collapses only when the expanded rail + designed sheet cannot fit the workspace', () => {
    expect(shouldAutoCollapseRail(1440, 208, BUDGET_SHEET_WIDTH)).toBe(false);
    expect(shouldAutoCollapseRail(1200, 208, BUDGET_SHEET_WIDTH)).toBe(false);
    expect(shouldAutoCollapseRail(1177, 208, BUDGET_SHEET_WIDTH)).toBe(true);
    expect(shouldAutoCollapseRail(1024, 208, BUDGET_SHEET_WIDTH)).toBe(true);
    expect(shouldAutoCollapseRail(768, 208, BUDGET_SHEET_WIDTH)).toBe(true);
    expect(shouldAutoCollapseRail(1440, 208, COST_SHEET_WIDTH)).toBe(false);
    expect(shouldAutoCollapseRail(1280, 208, COST_SHEET_WIDTH)).toBe(true);
    expect(shouldAutoCollapseRail(1024, 208, COST_SHEET_WIDTH)).toBe(true);
    expect(shouldAutoCollapseRail(0, 208, BUDGET_SHEET_WIDTH)).toBe(false);
    expect(shouldAutoCollapseRail(1300, 380, BUDGET_SHEET_WIDTH)).toBe(true);
  });
});
