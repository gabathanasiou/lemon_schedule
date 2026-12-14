// Oversize report-flow (item 386): only units taller than a fresh body
// (content budget minus their own repeated header/title reservation) are
// atomized into paragraph/line units. Rendering slices measured, already
// sanitized DOM via clone + Range trimming — no HTML parsing/resolving here.

export type FlowRange = [start: number, end: number];

export interface FlowAtomMeta {
  flowId: string;
  kind: 'text' | 'row';
  rowIndex?: number;
  range?: FlowRange;
  cellRanges?: Record<string, FlowRange>;
  first: boolean;
  last: boolean;
}

/** Structural subset of the paginator's FlatUnit used by the expander. */
export interface FlowUnitLike {
  h: number;
  gapBefore: number;
  pageStartExtra: number;
  local: number;
  unitKind?: 'whole' | 'ribbon' | 'table' | 'repeat' | 'break';
  path?: unknown[];
  blockEl?: unknown;
  keepWithNext?: boolean;
  titleOn?: boolean;
  breakBefore?: boolean;
  onceTail?: string[];
  gridHeaderRepeat?: boolean;
  flowAtom?: FlowAtomMeta;
}

export interface MeasuredFlowAtom {
  range?: FlowRange;
  cellRanges?: Record<string, FlowRange>;
  h: number;
}

export interface MeasuredFlowPlan {
  kind: 'text' | 'row';
  sourceHeight: number;
  fragmentOverhead: number;
  atoms: MeasuredFlowAtom[];
}

export function freshBodyBudget(unit: Pick<FlowUnitLike, 'pageStartExtra'>, budget: number): number {
  return Math.max(0, budget - Math.max(0, unit.pageStartExtra));
}

/** Splice 1 (flatten → fill): atoms are normal units; fillPages needs no
 *  overflow policy. `getPlan` is called ONLY for oversized units. */
export function expandOversizedFlowUnits<T extends FlowUnitLike>(
  units: T[],
  opts: { budget: number; flowIdOf: (unit: T) => string | null; getPlan: (unit: T) => MeasuredFlowPlan | null },
): T[] {
  const out: T[] = [];
  for (const unit of units) {
    if (unit.flowAtom || unit.h <= freshBodyBudget(unit, opts.budget) + 1e-6) {
      out.push(unit);
      continue;
    }
    const flowId = opts.flowIdOf(unit);
    if (!flowId) { out.push(unit); continue; }
    const plan = opts.getPlan(unit);
    const atoms = plan ? plan.atoms.filter(a => a.h > 0) : [];
    if (!plan || atoms.length < 2) { out.push(unit); continue; }
    const overhead = Math.max(0, plan.fragmentOverhead);
    const header = Math.max(0, unit.pageStartExtra);
    const folded = Math.max(0, unit.h - plan.sourceHeight);
    const lastIdx = atoms.length - 1;
    atoms.forEach((atom, i) => {
      const first = i === 0;
      const last = i === lastIdx;
      out.push({
        ...unit,
        h: atom.h + (first ? folded : 0),
        gapBefore: first ? Math.max(0, unit.gapBefore) + overhead : 0,
        pageStartExtra: header + overhead,
        flowAtom: {
          flowId,
          kind: plan.kind,
          ...(plan.kind === 'row' ? { rowIndex: unit.local } : {}),
          ...(atom.range ? { range: tupleRange(atom.range[0], atom.range[1]) } : {}),
          ...(atom.cellRanges ? { cellRanges: cloneRanges(atom.cellRanges) } : {}),
          first,
          last,
        },
        titleOn: first ? unit.titleOn : undefined,
        breakBefore: first ? unit.breakBefore : undefined,
        keepWithNext: last ? unit.keepWithNext : false,
        onceTail: last ? unit.onceTail : undefined,
      });
    });
  }
  return out;
}

function tupleRange(start: number, end: number): FlowRange {
  return [start, end];
}

function cloneRanges(r: Record<string, FlowRange>): Record<string, FlowRange> {
  const out: Record<string, FlowRange> = {};
  for (const k of Object.keys(r)) out[k] = [r[k]![0], r[k]![1]];
  return out;
}

/** Merge page atoms of one text block into one range + stable key. */
export function mergeTextAtoms<T extends FlowUnitLike>(units: T[]): { key: string; range: FlowRange; first: boolean; last: boolean } {
  const metas = units.map(u => u.flowAtom!);
  if (!metas.length || metas.some(m => m.kind !== 'text' || !m.range)) throw new Error('mergeTextAtoms: invalid run');
  const first = metas[0]!;
  const last = metas[metas.length - 1]!;
  if (metas.some(m => m.flowId !== first.flowId)) throw new Error('mergeTextAtoms: flowId mismatch');
  return { key: `${first.flowId}:${first.range![0]}`, range: [first.range![0], last.range![1]], first: first.first, last: last.last };
}

/** Merge page atoms of one table row into per-cell ranges. Empty cell atoms
 *  carry the cell cursor [end,end] so unions stay monotonic. */
export function mergeRowAtoms<T extends FlowUnitLike>(units: T[]): { key: string; cellRanges: Record<string, FlowRange>; first: boolean; last: boolean } {
  const metas = units.map(u => u.flowAtom!);
  if (!metas.length || metas.some(m => m.kind !== 'row' || !m.cellRanges)) throw new Error('mergeRowAtoms: invalid run');
  const first = metas[0]!;
  if (metas.some(m => m.flowId !== first.flowId || m.rowIndex !== first.rowIndex)) throw new Error('mergeRowAtoms: mismatch');
  const keys = new Set<string>();
  for (const m of metas) for (const k of Object.keys(m.cellRanges!)) keys.add(k);
  const cellRanges: Record<string, FlowRange> = {};
  for (const key of keys) {
    let start: number | null = null;
    let end = 0;
    for (const m of metas) {
      const r = m.cellRanges![key];
      if (!r) continue;
      if (start === null) start = r[0];
      end = Math.max(end, r[1]);
    }
    cellRanges[key] = [start ?? 0, end];
  }
  const last = metas[metas.length - 1]!;
  const anchor = Math.min(...Object.values(cellRanges).map(r => r[0]));
  return { key: `${first.flowId}:${Number.isFinite(anchor) ? anchor : 0}`, cellRanges, first: first.first, last: last.last };
}

// ---- shared flat-text map + Range trim (measured, already-sanitized DOM) ----
// Flat offsets count text-node code units AND one sentinel unit per <br> so
// line slices can keep explicit breaks / blank lines without string building.
interface TextMapEntry { node: Text | Element; start: number; len: number }
interface TextMap { entries: TextMapEntry[]; total: number; nodeAt: Map<Text, number> }

function textMap(root: Node): TextMap {
  const entries: TextMapEntry[] = [];
  const nodeAt = new Map<Text, number>();
  let total = 0;
  const push = (node: Text | Element, len: number) => {
    entries.push({ node, start: total, len });
    if (node instanceof Text) nodeAt.set(node, total);
    total += len;
  };
  const walk = (n: Node) => {
    if (n instanceof Text) {
      if (n.data) push(n, n.data.length);
      return;
    }
    if (n instanceof Element && n.tagName.toUpperCase() === 'BR') {
      push(n, 1);
      return;
    }
    for (let c = n.firstChild; c; c = c.nextSibling) walk(c);
  };
  walk(root);
  return { entries, total, nodeAt };
}

interface FlowPoint { node: Node; offset: number }

function locate(map: TextMap, offset: number, side: 'start' | 'end'): FlowPoint | null {
  if (!map.entries.length) return null;
  const n = Math.max(0, Math.min(offset, map.total));
  const brBoundary = (br: Element, after: boolean): FlowPoint | null => {
    const parent = br.parentNode;
    if (!parent) return null;
    const index = Array.prototype.indexOf.call(parent.childNodes, br);
    if (index < 0) return null;
    return { node: parent, offset: index + (after ? 1 : 0) };
  };
  const pointStart = (i: number, side: 'start' | 'end'): FlowPoint | null => {
    const e = map.entries[i]!;
    if (e.node instanceof Text) {
      if (side === 'end' && i > 0) return pointEnd(i - 1, 'end');
      return { node: e.node, offset: 0 };
    }
    return brBoundary(e.node, false);
  };
  const pointEnd = (i: number, side: 'start' | 'end'): FlowPoint | null => {
    const e = map.entries[i]!;
    if (e.node instanceof Text) {
      if (side === 'start' && i + 1 < map.entries.length && map.entries[i + 1]!.start === e.start + e.len) {
        return pointStart(i + 1, 'start');
      }
      return { node: e.node, offset: e.len };
    }
    return brBoundary(e.node, true);
  };
  for (let i = 0; i < map.entries.length; i++) {
    const e = map.entries[i]!;
    if (e.node instanceof Text) {
      if (side === 'end') {
        if (n <= e.start + e.len) {
          if (n === e.start && i > 0) return pointEnd(i - 1, 'end');
          return { node: e.node, offset: n - e.start };
        }
      } else {
        if (n < e.start + e.len) return { node: e.node, offset: n - e.start };
        if (n === e.start + e.len) {
          if (i + 1 < map.entries.length && map.entries[i + 1]!.start === n) return pointStart(i + 1, 'start');
          return { node: e.node, offset: e.len };
        }
      }
    } else {
      if (n <= e.start) return pointStart(i, 'start');
      if (n === e.start + e.len) {
        if (side === 'start' && i + 1 < map.entries.length && map.entries[i + 1]!.start === n) {
          return pointStart(i + 1, 'start');
        }
        return pointEnd(i, 'end');
      }
      if (n > e.start + e.len) continue;
      return side === 'end' ? pointEnd(i, 'end') : pointStart(i, 'start');
    }
  }
  return pointEnd(map.entries.length - 1, side);
}

/** Keep only [start,end) of an already-sanitized element clone. Tail is
 *  deleted first, then head (Range.deleteContents keeps inline wrappers). */
export function cloneFlowSlice(sourceEl: Element, range: FlowRange): Element {
  const cloned = sourceEl.cloneNode(true);
  if (!(cloned instanceof Element)) return sourceEl;
  const clone = cloned;
  const doc = clone.ownerDocument;
  if (!doc) return clone;
  const map = textMap(clone);
  if (!map.total) return clone;
  const start = Math.max(0, Math.min(range[0], map.total));
  const end = Math.max(start, Math.min(range[1], map.total));
  if (end < map.total) {
    const pt = locate(map, end, 'end');
    if (pt) {
      const r = doc.createRange();
      r.setStart(pt.node, pt.offset);
      r.setEnd(clone, clone.childNodes.length);
      r.deleteContents();
    }
  }
  if (start > 0) {
    const map2 = textMap(clone);
    const pt = locate(map2, Math.min(start, map2.total), 'start');
    if (pt) {
      const r = doc.createRange();
      r.setStart(clone, 0);
      r.setEnd(pt.node, pt.offset);
      r.deleteContents();
    }
  }
  return clone;
}

/** Clone one measured row and trim every cell by its merged range; returns
 *  cloned cell childNodes keyed by `data-col-ci` (same keys as renderer). */
export function sliceRowCellNodes(rowEl: Element, cellRanges: Record<string, FlowRange>): Record<string, Node[]> {
  const out: Record<string, Node[]> = {};
  const cells = Array.from(rowEl.children).filter((c): c is HTMLElement => c.nodeType === 1);
  cells.forEach((cell, i) => {
    const key = cell.getAttribute('data-col-ci') || cell.getAttribute('data-table-col-ci') || String(i);
    const range = cellRanges[key] ?? [0, 0];
    const trimmed = cloneFlowSlice(cell, range);
    out[key] = Array.from(trimmed.childNodes).map(n => n.cloneNode(true));
  });
  return out;
}

/** Clone a measured `.report-text-block` root trimmed to the merged range. */
export function sliceTextNode(root: Element, range: FlowRange): Node {
  return cloneFlowSlice(root, range);
}

// ---- DOM measurement ----
const px = (v: string | null | undefined) => { const n = parseFloat(v || '0'); return Number.isFinite(n) ? n : 0; };
const lineHeight = (s: CSSStyleDeclaration) => {
  const lh = parseFloat(s.lineHeight);
  return Number.isFinite(lh) && lh > 0 ? lh : (parseFloat(s.fontSize) || 12) * 1.2;
};

interface Frag { start: number; end: number; top: number; bottom: number; left: number; right: number }

/** Visual line fragments for one text node. Per-character probing runs only
 *  on oversized units during measurement. */
function nodeFragments(node: Text, base: number): Frag[] {
  const doc = node.ownerDocument;
  const text = node.data;
  if (!doc || !text) return [];
  const r = doc.createRange();
  const out: Frag[] = [];
  let cur: Frag | null = null;
  let cursor = base;
  for (let k = 0; k < text.length; k++) {
    const next = base + k + 1;
    if (text[k] === '\n' || text[k] === '\r') {
      if (cur) { out.push(cur); cur = null; }
      cursor = next;
      continue;
    }
    r.setStart(node, k);
    r.setEnd(node, k + 1);
    const rects = r.getClientRects();
    const rc = rects.length ? rects[0]! : r.getBoundingClientRect();
    if (!rc || (!rc.width && !rc.height)) { if (cur) cur.end = next; cursor = next; continue; }
    if (!cur) {
      cur = { start: cursor, end: next, top: rc.top, bottom: rc.bottom, left: rc.left, right: rc.right };
    } else {
      const tol = Math.max(1.5, Math.min(cur.bottom - cur.top, rc.height) * 0.5);
      if (Math.abs((rc.top + rc.bottom) / 2 - (cur.top + cur.bottom) / 2) <= tol) {
        cur.end = next;
        cur.top = Math.min(cur.top, rc.top);
        cur.bottom = Math.max(cur.bottom, rc.bottom);
      } else {
        out.push(cur);
        cur = { start: cursor, end: next, top: rc.top, bottom: rc.bottom, left: rc.left, right: rc.right };
      }
    }
    cursor = next;
  }
  if (cur) { cur.end = cursor; out.push(cur); }
  return out;
}

function visualLines(scope: Node, map: TextMap): Array<{ range: FlowRange; top: number; bottom: number }> {
  const frags: Frag[] = [];
  for (const entry of map.entries) {
    if (!(entry.node instanceof Text)) continue;
    if (!scope.contains(entry.node)) continue;
    frags.push(...nodeFragments(entry.node, map.nodeAt.get(entry.node)!));
  }
  frags.sort((a, b) => a.top - b.top || a.left - b.left);
  const groups: Frag[] = [];
  for (const f of frags) {
    const last = groups[groups.length - 1];
    if (last && f.top < last.bottom - 0.5 && f.bottom > last.top + 0.5) {
      last.start = Math.min(last.start, f.start);
      last.end = Math.max(last.end, f.end);
      last.top = Math.min(last.top, f.top);
      last.bottom = Math.max(last.bottom, f.bottom);
    } else groups.push({ ...f });
  }
  groups.sort((a, b) => a.top - b.top);
  return groups.map(g => ({ range: tupleRange(g.start, g.end), top: g.top, bottom: g.bottom }));
}

function subtreeRange(el: Node, map: TextMap): FlowRange | null {
  let first = -1;
  let last = -1;
  for (let i = 0; i < map.entries.length; i++) {
    if (el.contains(map.entries[i]!.node)) { if (first < 0) first = i; last = i; }
  }
  if (first < 0 || last < 0) return null;
  const a = map.entries[first]!;
  const b = map.entries[last]!;
  return [a.start, b.start + b.len];
}

function contentBoxHeight(el: Element): number {
  const style = getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  return Math.max(0, rect.height - px(style.paddingTop) - px(style.paddingBottom) - px(style.borderTopWidth) - px(style.borderBottomWidth));
}

function breakOffsetsIn(scope: Node, map: TextMap, preserveNewlines: boolean): number[] {
  const out: number[] = [];
  for (const entry of map.entries) {
    if (!scope.contains(entry.node)) continue;
    if (entry.node instanceof Text) {
      if (!preserveNewlines) continue;
      for (let i = 0; i < entry.node.data.length; i++) {
        if (entry.node.data.charCodeAt(i) === 10) out.push(entry.start + i);
      }
    } else {
      out.push(entry.start);
    }
  }
  return out.sort((a, b) => a - b);
}

/** Pure line-atom planner (exported for unit tests): turns visual line groups
 *  + explicit break offsets into complete-line atoms. Inter-line/trailing
 *  breaks attach to the preceding atom (their blank-line height is budgeted);
 *  leading breaks attach to the first atom. Every break sentinel is kept once. */
export function planVisualLineAtoms(
  groups: Array<{ range: FlowRange; top: number; bottom: number }>,
  breaks: number[],
  contentHeight: number,
  lh: number,
): MeasuredFlowAtom[] {
  if (!groups.length) return [];
  const sorted = [...breaks].sort((a, b) => a - b);
  const firstStart = groups[0]!.range[0];
  const lastEnd = groups[groups.length - 1]!.range[1];
  const leading = sorted.filter(b => b < firstStart);
  const trailing = sorted.filter(b => b >= lastEnd);
  const plans = groups.map((g, i) => {
    let start = g.range[0];
    let end = g.range[1];
    let units = 1;
    if (i === 0 && leading.length) {
      start = leading[0]!;
      units += leading.length;
    }
    if (i < groups.length - 1) {
      const next = groups[i + 1]!.range[0];
      const gap = sorted.filter(b => b >= g.range[1] && b < next);
      if (gap.length) {
        end = gap[gap.length - 1]! + 1;
        units += Math.max(0, gap.length - 1);
      }
    } else if (trailing.length) {
      end = trailing[trailing.length - 1]! + 1;
      units += Math.max(0, trailing.length - 1);
    }
    return { range: tupleRange(start, end), units };
  });
  const totalUnits = plans.reduce((s, p) => s + p.units, 0);
  if (!(contentHeight > 0) || !(totalUnits > 0)) return [];
  const useLineH = Number.isFinite(lh) && lh > 0 && Math.abs(contentHeight - totalUnits * lh) <= Math.max(1.5, lh * 0.25);
  const heights = plans.map(p => (useLineH ? p.units * lh : contentHeight * p.units / totalUnits));
  const sum = heights.reduce((s, h) => s + h, 0);
  heights[heights.length - 1] = Math.max(0, heights[heights.length - 1]! + (contentHeight - sum));
  return plans.map((p, i) => ({ range: p.range, h: heights[i]! })).filter(a => a.h > 0);
}

function lineAtomsForScope(scope: Element, map: TextMap, preserveNewlines: boolean): MeasuredFlowAtom[] {
  const groups = visualLines(scope, map);
  const height = contentBoxHeight(scope);
  if (!(height > 0)) return [];
  const breaks = breakOffsetsIn(scope, map, preserveNewlines);
  if (!groups.length) {
    if (!breaks.length) return [];
    return [{ range: tupleRange(breaks[0]!, breaks[breaks.length - 1]! + 1), h: height }];
  }
  return planVisualLineAtoms(groups, breaks, height, lineHeight(getComputedStyle(scope)));
}

/** Rich text block: paragraph/div children are atoms; residual box
 *  (padding/borders) becomes fragmentOverhead. When a paragraph exceeds the
 *  fresh-page body (`freshBodyHeight`, optional latest-paginator call), or for
 *  a single-paragraph / inline-root block, fall back to complete visual-line
 *  atoms with BR/newline breaks preserved. */
export function measureTextBlockFlow(root: Element, freshBodyHeight?: number): MeasuredFlowPlan | null {
  const sourceHeight = root.getBoundingClientRect().height;
  if (!sourceHeight) return null;
  const map = textMap(root);
  const style = getComputedStyle(root);
  const preserveNewlines = /\b(pre|pre-wrap|pre-line|break-spaces)\b/.test(style.whiteSpace);
  const blocks: Element[] = [];
  let blockOnly = true;
  for (let c = root.firstChild; c; c = c.nextSibling) {
    if (c instanceof Text) {
      if (c.data.trim()) blockOnly = false;
      continue;
    }
    if (!(c instanceof Element)) continue;
    const tag = c.tagName.toUpperCase();
    if (tag === 'P' || tag === 'DIV') blocks.push(c);
    else if (tag === 'BR' || (c.textContent || '').trim() || c.querySelector('br')) blockOnly = false;
  }
  let atoms: MeasuredFlowAtom[] = [];
  if (blockOnly && blocks.length > 0) {
    const raw = blocks.map(el => ({ el, h: el.getBoundingClientRect().height })).filter(r => r.h > 0);
    if (!raw.length) return null;
    const rawSum = raw.reduce((s, r) => s + r.h, 0);
    const baseOverhead = Math.max(0, sourceHeight - rawSum);
    for (const r of raw) {
      const split = freshBodyHeight !== undefined
        ? baseOverhead + r.h > freshBodyHeight + 1e-6
        : raw.length === 1;
      if (split) atoms.push(...lineAtomsForScope(r.el, map, preserveNewlines));
      else atoms.push({ range: subtreeRange(r.el, map) ?? tupleRange(0, 0), h: r.h });
    }
  } else {
    atoms = lineAtomsForScope(root, map, preserveNewlines);
  }
  atoms = atoms.filter(a => a.h > 0);
  if (!atoms.length) return null;
  const sum = atoms.reduce((s, a) => s + a.h, 0);
  return { kind: 'text', sourceHeight, fragmentOverhead: Math.max(0, sourceHeight - sum), atoms };
}

/** Table row: line bands across cells with per-cell ranges; residual cell
 *  padding/borders become fragmentOverhead. */
export function measureTableRowFlow(rowEl: Element): MeasuredFlowPlan | null {
  const sourceHeight = rowEl.getBoundingClientRect().height;
  if (!sourceHeight) return null;
  const cells = Array.from(rowEl.children).filter((c): c is HTMLElement => c.nodeType === 1);
  if (!cells.length) return null;
  interface Cell { key: string; top: number; bottom: number; lines: Array<{ range: FlowRange; y0: number; y1: number }>; cursor: number }
  const info: Cell[] = [];
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i]!;
    const key = cell.getAttribute('data-col-ci') || cell.getAttribute('data-table-col-ci') || String(i);
    const style = getComputedStyle(cell);
    const rect = cell.getBoundingClientRect();
    const top = rect.top + px(style.borderTopWidth) + px(style.paddingTop);
    const bottom = rect.bottom - px(style.borderBottomWidth) - px(style.paddingBottom);
    const contentH = Math.max(0, bottom - top);
    const groups = visualLines(cell, textMap(cell));
    const lines: Cell['lines'] = [];
    if (groups.length && contentH > 0) {
      // Flex rows stretch every cell to the tallest cell's height; a short
      // cell's layout box is tall but its text line box is still one line-height.
      // Use logical complete lines (never the stretched box) so a one-line cell
      // cannot span/union-lock every line atom of the tall cell.
      const lh = lineHeight(style);
      groups.forEach((g, li) => {
        const y0 = top + li * lh;
        const y1 = Math.min(bottom, y0 + lh);
        if (y1 > y0) lines.push({ range: g.range, y0, y1 });
      });
    }
    info.push({ key, top, bottom, lines, cursor: 0 });
  }
  const rowTop = Math.min(...info.map(c => c.top));
  const rowBottom = Math.max(...info.map(c => c.bottom));
  const contentH = Math.max(0, rowBottom - rowTop);
  if (!(contentH > 0)) return null;
  const entries: Array<{ key: string; range: FlowRange; y0: number; y1: number }> = [];
  for (const c of info) for (const l of c.lines) {
    entries.push({ key: c.key, range: l.range, y0: Math.max(0, Math.min(contentH, l.y0 - rowTop)), y1: Math.max(0, Math.min(contentH, l.y1 - rowTop)) });
  }
  if (!entries.length) return null;

  // Boundaries are unions of all line intervals; never split a line.
  const raw = [0, contentH];
  for (const e of entries) raw.push(e.y0, e.y1);
  raw.sort((a, b) => a - b);
  const bounds: number[] = [];
  for (const v of raw) if (!bounds.length || v - bounds[bounds.length - 1]! > 0.25) bounds.push(v);
  if (bounds[0]! > 0.25) bounds.unshift(0);
  if (contentH - bounds[bounds.length - 1]! > 0.25) bounds.push(contentH);
  const segs = bounds.length - 1;
  const parent = Array.from({ length: segs }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const uni = (a: number, b: number) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent[rb] = ra; };
  for (const e of entries) for (let k = 1; k < bounds.length - 1; k++) {
    if (bounds[k]! > e.y0 + 0.01 && bounds[k]! < e.y1 - 0.01) uni(k - 1, k);
  }
  const spans: Array<{ y0: number; y1: number }> = [];
  let start = 0;
  for (let i = 1; i < segs; i++) if (find(i) !== find(start)) {
    spans.push({ y0: bounds[start]!, y1: bounds[i]! });
    start = i;
  }
  spans.push({ y0: bounds[start]!, y1: bounds[segs]! });

  const atoms: MeasuredFlowAtom[] = [];
  for (const span of spans) {
    const h = span.y1 - span.y0;
    if (h <= 0.01) continue;
    const cellRanges: Record<string, FlowRange> = {};
    for (const c of info) {
      let range: FlowRange | null = null;
      for (const e of entries) {
        if (e.key !== c.key || e.y0 < span.y0 - 0.01 || e.y1 > span.y1 + 0.01) continue;
        range = range ? [Math.min(range[0], e.range[0]), Math.max(range[1], e.range[1])] : [e.range[0], e.range[1]];
      }
      if (range) c.cursor = Math.max(c.cursor, range[1]);
      cellRanges[c.key] = range ?? [c.cursor, c.cursor];
    }
    atoms.push({ cellRanges, h });
  }
  if (!atoms.length) return null;
  const sum = atoms.reduce((s, a) => s + a.h, 0);
  atoms[atoms.length - 1]!.h += contentH - sum;
  return { kind: 'row', sourceHeight, fragmentOverhead: Math.max(0, sourceHeight - contentH), atoms };
}
