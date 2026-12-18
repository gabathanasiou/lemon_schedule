import { describe, it, expect } from 'vitest';
import {
  formulaRefArrowSelection,
  formulaRefBackspace,
  formulaRefDelete,
  formulaRefForSelection,
  formulaRefRanges,
} from '../budget/formulaRefEditing';

const baseOwners = {
  '@Director of Photography': 'dp-id',
  '@Camera (2)': 'cam-id',
  '@DP': 'dp-id',
};

describe('formulaRefRanges (RM-433)', () => {
  it('finds longest display labels, properties and canonical range pieces', () => {
    const draft = '@Director of Photography.Qty + @DP.Rate * @Camera (2).Total';
    expect(formulaRefRanges(draft, baseOwners)).toEqual([
      {
        start: 0, end: 28, baseEnd: 24, propertyStart: 25,
        base: '@Director of Photography', lineId: 'dp-id', property: 'Qty',
      },
      {
        start: 31, end: 39, baseEnd: 34, propertyStart: 35,
        base: '@DP', lineId: 'dp-id', property: 'Rate',
      },
      {
        start: 42, end: 59, baseEnd: 53, propertyStart: 54,
        base: '@Camera (2)', lineId: 'cam-id', property: 'Total',
      },
    ]);
  });

  it('skips unbound bases, unknown properties and partial refs', () => {
    expect(formulaRefRanges('@Unknown.Qty + @DP.Foo + @DP. + @DP', baseOwners)).toEqual([]);
    expect(formulaRefRanges('@DP.qty', baseOwners)[0]?.property).toBe('Qty');
  });
});

describe('formulaRefArrowSelection', () => {
  const ranges = formulaRefRanges('1 + @DP.Qty + 2', baseOwners);
  // "1 + " is 4 chars → @DP.Qty is [4, 11], baseEnd 7, propertyStart 8.

  it('crosses a whole reference in one step from outside or inside', () => {
    expect(formulaRefArrowSelection(ranges, { start: 11, end: 11 }, 'ArrowLeft', false))
      .toEqual({ start: 4, end: 4 });
    expect(formulaRefArrowSelection(ranges, { start: 4, end: 4 }, 'ArrowRight', false))
      .toEqual({ start: 11, end: 11 });
    expect(formulaRefArrowSelection(ranges, { start: 8, end: 8 }, 'ArrowLeft', false))
      .toEqual({ start: 4, end: 4 });
    expect(formulaRefArrowSelection(ranges, { start: 8, end: 8 }, 'ArrowRight', false))
      .toEqual({ start: 11, end: 11 });
    expect(formulaRefArrowSelection(ranges, { start: 12, end: 12 }, 'ArrowLeft', false)).toBeNull();
    expect(formulaRefArrowSelection(ranges, { start: 3, end: 3 }, 'ArrowRight', false)).toBeNull();
  });

  it('selects exactly one reference with Shift from before/after and leaves non-empty selections to native', () => {
    expect(formulaRefArrowSelection(ranges, { start: 11, end: 11 }, 'ArrowLeft', true))
      .toEqual({ start: 4, end: 11 });
    expect(formulaRefArrowSelection(ranges, { start: 4, end: 4 }, 'ArrowRight', true))
      .toEqual({ start: 4, end: 11 });
    expect(formulaRefForSelection(ranges, { start: 4, end: 11 })?.lineId).toBe('dp-id');
    expect(formulaRefForSelection(ranges, { start: 4, end: 10 })).toBeNull();
    expect(formulaRefArrowSelection(ranges, { start: 5, end: 10 }, 'ArrowLeft', true)).toBeNull();
  });
});

describe('formulaRefBackspace / Delete', () => {
  const draft = '@DP.Qty + 1';
  const ranges = formulaRefRanges(draft, baseOwners);

  it('Backspace at the end peels only the property, keeping a dot and opening property choices', () => {
    const result = formulaRefBackspace(draft, ranges, 7);
    expect(result).toEqual({ draft: '@DP. + 1', selection: { start: 4, end: 4 } });
    // The incomplete draft is a bare line with dot; it cannot be mistaken for Qty.
    const peeled = formulaRefRanges(result!.draft, baseOwners);
    expect(peeled).toEqual([]);
  });

  it('a second Backspace removes the bare line reference; ordinary Backspace stays native', () => {
    expect(formulaRefBackspace('@DP. + 1', [], 4, baseOwners))
      .toEqual({ draft: ' + 1', selection: { start: 0, end: 0 } });
    expect(formulaRefBackspace(draft, ranges, 3)).toBeNull();
    expect(formulaRefBackspace('2 + 3', [], 3)).toBeNull();
  });

  it('Delete before a reference removes the whole atom, never a partial property', () => {
    expect(formulaRefDelete(draft, ranges, { start: 0, end: 0 }))
      .toEqual({ draft: ' + 1', selection: { start: 0, end: 0 } });
    expect(formulaRefDelete(draft, ranges, { start: 1, end: 1 })).toBeNull();
    expect(formulaRefDelete(draft, ranges, { start: 0, end: 7 })).toBeNull();
  });
});
