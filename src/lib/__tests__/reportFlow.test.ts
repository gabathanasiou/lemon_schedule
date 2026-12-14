import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import {
  expandOversizedFlowUnits,
  freshBodyBudget,
  mergeRowAtoms,
  mergeTextAtoms,
  planVisualLineAtoms,
  type FlowRange,
  type FlowUnitLike,
  type MeasuredFlowPlan,
} from '../reportFlow';

interface U extends FlowUnitLike { id: string; blockEl?: string }

const tuple = (a: number, b: number): FlowRange => [a, b];

const unit = (o: Partial<U> & { id: string; h: number }): U => ({
  gapBefore: 0, pageStartExtra: 0, local: 0, unitKind: 'whole', ...o,
});

describe('reportFlow expansion (flatten → fill)', () => {
  it('only measures units taller than a fresh body incl. pageStartExtra', () => {
    expect(freshBodyBudget({ pageStartExtra: 18 }, 100)).toBe(82);
    const getPlan = vi.fn(() => null);
    const flowIdOf = vi.fn((u: U) => (u.id === 'row' ? 'row:0' : null));
    const normal = unit({ id: 'n', h: 50 });
    const fitsWithHeader = unit({ id: 'fits', h: 82, pageStartExtra: 18, unitKind: 'table', local: 1 });
    const tallUnsupported = unit({ id: 'img', h: 200 });
    const out = expandOversizedFlowUnits([normal, fitsWithHeader, tallUnsupported], { budget: 100, flowIdOf, getPlan });
    expect(out.map(u => u.id)).toEqual(['n', 'fits', 'img']);
    expect(flowIdOf).toHaveBeenCalledTimes(1);
    expect(getPlan).not.toHaveBeenCalled();
  });

  it('atomizes text paragraphs with residual box overhead and multi-page fill', () => {
    const u = unit({ id: 'notes', h: 244, gapBefore: 8, blockEl: 'b' });
    const plan: MeasuredFlowPlan = {
      kind: 'text', sourceHeight: 244, fragmentOverhead: 4,
      atoms: Array.from({ length: 6 }, (_, i) => ({ range: tuple(i * 10, i * 10 + 9), h: 40 })),
    };
    const out = expandOversizedFlowUnits([u], { budget: 100, flowIdOf: () => 'notes', getPlan: () => plan });
    expect(out).toHaveLength(6);
    expect(out[0]).toMatchObject({ h: 40, gapBefore: 12, pageStartExtra: 4 });
    expect(out[3]).toMatchObject({ h: 40, gapBefore: 0, pageStartExtra: 4 });
    expect(out.every(a => a.flowAtom?.kind === 'text')).toBe(true);
    expect(out.map(a => [a.flowAtom!.first, a.flowAtom!.last])).toEqual([
      [true, false], [false, false], [false, false], [false, false], [false, false], [false, true],
    ]);
    expect(u.h).toBe(244);
    // 2 atoms per page (4 + 40 + 40 = 84, third would exceed 100).
    const pages: U[][] = [];
    let cur: U[] = []; let used = 0;
    for (const a of out) {
      const cost = cur.length === 0 ? a.pageStartExtra + a.h : a.gapBefore + a.h;
      if (cur.length && used + cost > 100) { pages.push(cur); cur = [a]; used = a.pageStartExtra + a.h; }
      else { used += cost; cur.push(a); }
    }
    if (cur.length) pages.push(cur);
    expect(pages).toHaveLength(3);
    expect(mergeTextAtoms(pages[0]!)).toMatchObject({ key: 'notes:0', range: [0, 19], first: true, last: false });
    expect(mergeTextAtoms(pages[2]!)).toMatchObject({ range: [40, 59], first: false, last: true });
  });

  it('atomizes a tall table row with header budget, folded title and row overhead', () => {
    const u = unit({
      id: 'row', unitKind: 'table', local: 0, blockEl: 'tbl', h: 70,
      gapBefore: 5, pageStartExtra: 10, titleOn: true, keepWithNext: true, onceTail: ['[]'],
    });
    const plan: MeasuredFlowPlan = {
      kind: 'row', sourceHeight: 66, fragmentOverhead: 4,
      atoms: [
        { cellRanges: { id: [0, 5], days: [0, 5] }, h: 30 },
        { cellRanges: { id: [5, 5], days: [5, 9] }, h: 30 },
      ],
    };
    const out = expandOversizedFlowUnits([u], { budget: 50, flowIdOf: () => 'row0', getPlan: () => plan });
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ h: 34, gapBefore: 9, pageStartExtra: 14, titleOn: true, keepWithNext: false });
    expect(out[1]).toMatchObject({ h: 30, gapBefore: 0, pageStartExtra: 14, keepWithNext: true, onceTail: ['[]'] });
    expect(out[0]!.pageStartExtra + out[0]!.h).toBeLessThanOrEqual(50);
    const slice = mergeRowAtoms(out);
    expect(slice.cellRanges).toEqual({ id: [0, 5], days: [0, 9] });
    expect(slice.first).toBe(true);
    expect(slice.last).toBe(true);
  });

  it('leaves unbreakable single-atom plans whole and ignores mismatched merge runs', () => {
    const u = unit({ id: 'big', h: 200 });
    const one: MeasuredFlowPlan = { kind: 'text', sourceHeight: 200, fragmentOverhead: 0, atoms: [{ range: [0, 5], h: 200 }] };
    expect(expandOversizedFlowUnits([u], { budget: 100, flowIdOf: () => 'big', getPlan: () => one })).toEqual([u]);

    const a = unit({ id: 'a', h: 10, flowAtom: { flowId: 'x', kind: 'text', range: [0, 5], first: true, last: false } });
    const b = unit({ id: 'b', h: 10, flowAtom: { flowId: 'y', kind: 'text', range: [5, 9], first: false, last: true } });
    expect(() => mergeTextAtoms([a, b])).toThrow();
    expect(() => mergeTextAtoms([])).toThrow();
  });
});


describe('planVisualLineAtoms — single paragraph / inline root line fallback', () => {
  const group = (a: number, b: number, top = 0) => ({ range: tuple(a, b), top, bottom: top + 10 });

  it('slices wrapped lines with no breaks and preserves summed content height', () => {
    const atoms = planVisualLineAtoms(
      [group(0, 10, 0), group(10, 22, 20), group(22, 28, 40), group(28, 36, 60)],
      [], 80, 20,
    );
    expect(atoms.map(a => a.range)).toEqual([[0, 10], [10, 22], [22, 28], [28, 36]]);
    expect(atoms.map(a => a.h)).toEqual([20, 20, 20, 20]);
  });

  it('keeps explicit <br> sentinels once without duplicating text ranges', () => {
    // L1<br>L2: break sentinel offset 5 sits between line text ranges.
    const one = planVisualLineAtoms([group(0, 5), group(6, 11)], [5], 40, 20);
    expect(one.map(a => a.range)).toEqual([[0, 6], [6, 11]]);
    expect(one.map(a => a.h)).toEqual([20, 20]);
    // L1<br><br>L2: two breaks create one blank line attached to the first atom.
    const blank = planVisualLineAtoms([group(0, 5), group(7, 12)], [5, 6], 60, 20);
    expect(blank.map(a => a.range)).toEqual([[0, 7], [7, 12]]);
    expect(blank.map(a => a.h)).toEqual([40, 20]);
    for (const b of [5, 6]) {
      expect(blank.filter(a => b >= a.range![0] && b < a.range![1]).length).toBe(1);
    }
  });

  it('keeps leading and trailing BR/newline blank lines in their own atom', () => {
    // <br><br>L1<br><br>: leading 2 breaks on first atom, trailing 2 on last.
    const single = planVisualLineAtoms([group(2, 7)], [0, 1, 7, 8], 80, 20);
    expect(single).toHaveLength(1);
    expect(single[0]!.range).toEqual([0, 9]);
    expect(single[0]!.h).toBe(80); // 2 leading blank lines + text line + 1 trailing blank
    // leading 2 on first line, normal 1 break to second line.
    const two = planVisualLineAtoms([group(2, 7, 40), group(9, 14, 60)], [0, 1, 7], 80, 20);
    expect(two.map(a => a.range)).toEqual([[0, 8], [9, 14]]);
    expect(two.map(a => a.h)).toEqual([60, 20]);
  });

  it('falls back to proportional heights when line-height does not match the content box', () => {
    const atoms = planVisualLineAtoms([group(0, 5), group(6, 12)], [5], 100, 20);
    expect(atoms).toHaveLength(2);
    expect(atoms.every(a => a.h === 50)).toBe(true);
    expect(atoms.reduce((s, a) => s + a.h, 0)).toBe(100);
  });
});

describe('reportFlow DOM slice safety', () => {
  it('uses clone/Range trimming only — no HTML string sinks or resolver parsing', () => {
    const src = fs.readFileSync(new URL('../reportFlow.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/\.innerHTML\s*=|dangerouslySetInnerHTML|insertAdjacentHTML|document\.write|outerHTML\s*=/);
    expect(src).not.toMatch(/resolveReportTokensHtml|sanitizeStoredReportHtml/);
  });
});
