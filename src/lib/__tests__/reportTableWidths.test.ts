import { describe, it, expect } from 'vitest';
import { integerColumnWidths } from '../reportTableWidths';

/**
 * Report tables store relative column weights but must render WHOLE-PIXEL,
 * border-box cell widths: fractional widths put shared 1px borders on
 * half-pixel edges, where Chromium print and the WASM PDF engine disagree
 * (thick/doubled rules, a ragged right edge). The one invariant is that the
 * widths always sum exactly to the container's content box.
 */
const sum = (a: number[]) => a.reduce((s, w) => s + w, 0);

describe('integerColumnWidths', () => {
  it('splits the call-sheet 34/34/32 columns into whole pixels', () => {
    const widths = integerColumnWidths([34, 34, 32], 696);
    expect(widths).toEqual([237, 236, 223]);
    expect(sum(widths)).toBe(696);
  });

  it('handles a landscape content box', () => {
    const widths = integerColumnWidths([34, 34, 32], 960);
    expect(sum(widths)).toBe(960);
    expect(widths.every(w => Number.isInteger(w))).toBe(true);
  });

  it('splits equal columns without losing or inventing a pixel', () => {
    expect(integerColumnWidths([1, 1, 1], 697)).toEqual([233, 232, 232]);
    expect(integerColumnWidths([1, 1], 697)).toEqual([349, 348]);
  });

  it('normalizes weights that do not sum to 100', () => {
    const widths = integerColumnWidths([8, 45, 9, 12, 11, 15], 696);
    expect(widths).toEqual([56, 313, 63, 83, 77, 104]);
    expect(sum(widths)).toBe(696);
  });

  it('normalizes the real Cast List weights (sum 105%) to the content width', () => {
    const widths = integerColumnWidths([10, 40, 15, 20, 20], 696);
    expect(widths).toEqual([66, 265, 99, 133, 133]);
    expect(sum(widths)).toBe(696);
  });

  it('normalizes the real Element Breakdown weights (sum 88%) to the content width', () => {
    const widths = integerColumnWidths([10, 24, 10, 10, 10, 8, 16], 696);
    expect(widths).toEqual([79, 190, 79, 79, 79, 63, 127]);
    expect(sum(widths)).toBe(696);
  });

  it('keeps a valid percentage row exact at the page content width', () => {
    for (const total of [697, 960]) {
      const widths = integerColumnWidths([2.5, 2.5, 95], total);
      expect(sum(widths)).toBe(total);
      expect(widths.every(w => w > 0)).toBe(true);
    }
  });

  it('treats non-finite and negative weights as empty columns', () => {
    expect(integerColumnWidths([0, Number.NaN, -5, 100], 10)).toEqual([0, 0, 0, 10]);
  });

  it('falls back to equal columns when no weight is usable', () => {
    expect(integerColumnWidths([0, 0, 0], 7)).toEqual([3, 2, 2]);
  });

  it('returns no columns for an empty row or a zero budget', () => {
    expect(integerColumnWidths([], 697)).toEqual([]);
    expect(integerColumnWidths([10, 90], 0)).toEqual([0, 0]);
    expect(integerColumnWidths([10, 90], Number.NaN)).toEqual([0, 0]);
  });
});
