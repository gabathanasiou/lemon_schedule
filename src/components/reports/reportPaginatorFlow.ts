import type { FlowRowPart, FlowTextSlice } from '../../lib/reportPagination';
import { mergeRowAtoms, mergeTextAtoms, sliceRowCellNodes, sliceTextNode } from '../../lib/reportFlow';
import type { FlatUnit } from './reportPaginatorFlatten';

// Oversized text/table-row flow slicing helpers for the report paginator (item 386).

export function textFlowRoot(el: HTMLElement): HTMLElement | null {
  const root = el.querySelector(':scope > .report-text-block');
  return root instanceof HTMLElement ? root : null;
}

export function flowRowId(unit: FlatUnit): string | null {
  if (unit.unitKind !== 'table' || unit.local < 0) return null;
  if (!unit.el.classList.contains('rm-row')) return null;
  if (!unit.el.querySelector(':scope > [data-col-ci], :scope > [data-table-col-ci]')) return null;
  const blockId = unit.blockEl.getAttribute('data-rm-block-id') || '';
  const pathKey = unit.path ? unit.path.map(s => `${s.item}.${s.child ?? ''}`).join('/') : '';
  return `${blockId}:r:${pathKey}:${unit.local}`;
}

export function flowTextId(unit: FlatUnit): string | null {
  if (unit.unitKind === 'table' || unit.unitKind === 'ribbon' || unit.unitKind === 'break') return null;
  if (!textFlowRoot(unit.el)) return null;
  const blockId = unit.blockEl.getAttribute('data-rm-block-id') || '';
  const pathKey = unit.path ? unit.path.map(s => `${s.item}.${s.child ?? ''}`).join('/') : '';
  return `${blockId}:t:${pathKey}:${unit.local}`;
}

export function buildFlowRowParts(rowUnits: FlatUnit[]): FlowRowPart[] {
  const parts: FlowRowPart[] = [];
  let i = 0;
  while (i < rowUnits.length) {
    const u = rowUnits[i]!;
    if (u.flowAtom?.kind === 'row') {
      const flowId = u.flowAtom.flowId;
      const run: FlatUnit[] = [];
      while (i < rowUnits.length) {
        const v = rowUnits[i]!;
        if (v.flowAtom?.kind !== 'row' || v.flowAtom.flowId !== flowId) break;
        run.push(v);
        i++;
      }
      const merged = mergeRowAtoms(run);
      parts.push({
        rowIndex: run[0]!.local,
        slice: { key: merged.key, cellNodes: sliceRowCellNodes(run[0]!.el, merged.cellRanges), first: merged.first, last: merged.last },
      });
    } else {
      parts.push({ rowIndex: u.local });
      i++;
    }
  }
  return parts;
}

export function buildFlowTextSlice(units: FlatUnit[]): FlowTextSlice | null {
  if (!units.length || units.some(u => u.flowAtom?.kind !== 'text')) return null;
  const root = textFlowRoot(units[0]!.el);
  if (!root) return null;
  const merged = mergeTextAtoms(units);
  return { key: merged.key, nodes: [sliceTextNode(root, merged.range)] };
}
