import { describe, it, expect } from 'vitest';
import { contrastRatio } from '../contrast';
import { buildFormulaLineRefLabels } from '../budget/formula';
import { formulaHighlights } from '../budget/formulaHighlights';

const labels = {
  'dp-id': 'Director of Photography',
  'cam-id': 'Camera Operator',
};

const keyOf = (lineId: string, property: string) => `${lineId}.${property}`;

describe('budget formulaHighlights (roadmap 437)', () => {
  it('maps canonical refs in first-appearance order with optional leading =', () => {
    const expr = '=@dp-id.Total + @cam-id.qty * @dp-id.Total + @dp-id.Rate';
    const plain = formulaHighlights(expr, labels);
    const noEquals = formulaHighlights('@dp-id.Total + @cam-id.qty * @dp-id.Total + @dp-id.Rate', labels);
    expect(plain).toEqual(noEquals);
    expect(plain.map(item => [item.lineId, item.property])).toEqual([
      ['dp-id', 'Total'],
      ['cam-id', 'Qty'],
      ['dp-id', 'Rate'],
    ]);
    // Repeated refs reuse the same entry/color pair rather than duplicating.
    expect(plain).toHaveLength(3);
    expect(formulaHighlights('', labels)).toEqual([]);
    expect(formulaHighlights('=1 + 2', labels)).toEqual([]);
    expect(formulaHighlights(undefined, labels)).toEqual([]);
  });

  it('assigns unique stable readable colours per distinct line+property', () => {
    const expr = '@dp-id.Qty + @dp-id.Rate + @dp-id.Mult + @dp-id.Total + @cam-id.Qty + @cam-id.Total';
    const first = formulaHighlights(expr, labels);
    const second = formulaHighlights(expr, labels);
    expect(second).toEqual(first);
    expect(first).toHaveLength(6);
    expect(new Set(first.map(item => item.backgroundColor)).size).toBe(6);
    expect(new Set(first.map(item => item.color)).size).toBe(6);
    for (const item of first) {
      expect(item.backgroundColor).toMatch(/^#[0-9a-f]{6}$/i);
      expect(item.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(contrastRatio(item.color, item.backgroundColor)).toBeGreaterThanOrEqual(4.5);
    }
    // Reordering the expression keeps each ref's assigned pair stable.
    const reversed = formulaHighlights('@cam-id.Total + @dp-id.Total + @cam-id.Qty + @dp-id.Mult + @dp-id.Rate + @dp-id.Qty', labels);
    const colorOf = (items: ReturnType<typeof formulaHighlights>, lineId: string, property: string) =>
      items.find(item => item.lineId === lineId && item.property === property);
    for (const item of first) {
      expect(colorOf(reversed, item.lineId, item.property)).toEqual(item);
    }
  });

  it('reuses one colour when the same line+property repeats with different casing', () => {
    const items = formulaHighlights('@dp-id.total + @dp-id.TOTAL + @dp-id.Total', labels);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ lineId: 'dp-id', property: 'Total' });
  });

  it('leaves missing targets, blank labels and unknown properties unhighlighted', () => {
    const partial = {
      'dp-id': 'Director of Photography',
      'blank-id': '   ',
      'missing-value': undefined as string | undefined,
    };
    const items = formulaHighlights(
      '@dp-id.Qty + @deleted-line.Total + @blank-id.Qty + @missing-value.Rate + @dp-id.Foo',
      partial,
    );
    expect(items.map(item => [item.lineId, item.property])).toEqual([['dp-id', 'Qty']]);
    // No label map supplied: canonical refs still map (best-effort display).
    expect(formulaHighlights('@dp-id.Qty', undefined).map(item => [item.lineId, item.property]))
      .toEqual([['dp-id', 'Qty']]);
  });

  it('handles quoted label text, Map label maps and buildFormulaLineRefLabels output', () => {
    const quotedLabels = {
      'line-1': 'Camera "A"',
      'line-2': "Director's Cut",
      'line-3': 'SET 2.5 · "Unit B"',
    };
    const items = formulaHighlights('=@line-1.Qty + @line-2.Rate + @line-3.Total', quotedLabels);
    expect(items.map(item => [item.lineId, item.property])).toEqual([
      ['line-1', 'Qty'],
      ['line-2', 'Rate'],
      ['line-3', 'Total'],
    ]);
    const mapLabels = new Map(Object.entries(quotedLabels));
    expect(formulaHighlights('=@line-1.Qty + @line-2.Rate + @line-3.Total', mapLabels)).toEqual(items);
    const built = buildFormulaLineRefLabels([
      { id: 'dp-id', description: 'Director "A" of Photography', accountNumber: '2101' },
    ]);
    expect(formulaHighlights('@dp-id.Total', built).map(item => item.lineId)).toEqual(['dp-id']);
  });

  it('keeps .Total as its own property slot distinct from Qty/Rate/Mult', () => {
    const items = formulaHighlights('@dp-id.Qty + @dp-id.Rate + @dp-id.Mult + @dp-id.Total', labels);
    expect(items.map(item => item.property)).toEqual(['Qty', 'Rate', 'Mult', 'Total']);
    const total = items.find(item => item.property === 'Total')!;
    const rate = items.find(item => item.property === 'Rate')!;
    expect(total.backgroundColor).not.toBe(rate.backgroundColor);
    expect(keyOf(total.lineId, total.property)).toBe('dp-id.Total');
  });
});
