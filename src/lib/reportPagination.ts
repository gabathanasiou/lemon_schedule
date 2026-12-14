import { ReportBlock } from '../types';
import { paginateBlocks } from './reportBlocks';

// Page-level layout for reports. Structural pages come from `paginateBlocks`
// (top-level pageBreak splits only). A `pageBreak` block ANYWHERE in the
// render — top level or nested in repeat/relative children — forces a page
// break at its position; the measured paginator (components/reports) turns
// break markers into hard chunk boundaries. There is NO special "one page
// per item" expansion: a repeat whose children end with a pageBreak produces
// one page per item naturally.
//
// Measured-pagination chunks. `useReportPaginator` (components/reports)
// renders the structural pages offscreen, measures element heights and splits
// content into page-sized chunks. Whole blocks stay whole (BlockChunk) — a
// block is only chunked when it actually splits across pages.

/** Measured oversized-flow payloads (item 386). Nodes are detached cloned
 *  fragments of the already-sanitized measurement DOM; renderer mounts clones
 *  through ReportFlowFragment. */
export interface FlowTextSlice {
  /** Stable identity for chunk equality (`${flowId}:${rangeStart}`). */
  key: string;
  nodes: Node[];
}

export interface FlowRowSlice {
  key: string;
  cellNodes: Record<string, Node[]>;
  first: boolean;
  last: boolean;
}

export type FlowRowPart = { rowIndex: number } | { rowIndex: number; slice: FlowRowSlice };

export type BodyChunk =
  | { kind: 'block'; block: ReportBlock; flow?: FlowTextSlice }
  | {
      kind: 'repeat';
      block: ReportBlock;
      itemStart: number;
      itemEnd: number;
      /** Per item in [itemStart, itemEnd): `null` = whole item, an array =
       *  child-part slices (one part per repeat child present on this page). */
      perItemParts: (FragmentPartUnit[] | null)[];
      /** This fragment holds the title unit (item 140). */
      showTitle?: boolean;
      /** This fragment holds the repeat's summary tables (`.rm-once`, roadmap
       *  377): true on the chunk carrying the repeat's LAST content unit —
       *  including when that unit is a fragment of a split last item. */
      showOnce?: boolean;
    }
  | { kind: 'table'; block: ReportBlock; rowStart: number; rowEnd: number; repeatHeader: boolean; /** This fragment holds the title unit (item 140). */ showTitle?: boolean; /** Oversized row parts (item 386): authoritative row order when present. */ rowParts?: FlowRowPart[]; /** Explicit header decision overrides the rowRange heuristic. */ showTableHeader?: boolean }
  | { kind: 'ribbon'; block: ReportBlock; unitStart: number; unitEnd: number };

/** A slice of one child of a split repeat-item fragment. No range = the whole
 *  child renders. Exactly one of ribbonRange/tableRowRange/itemRange applies.
 *  A nested repeat child carries its own `itemRange` + `itemParts`, so the
 *  fragment path recurses to ANY depth (a tall nested item dissolves into its
 *  rows/strips instead of overflowing). */
export interface FragmentPartUnit {
  childIndex: number;
  ribbonRange?: [number, number];
  tableRowRange?: [number, number];
  repeatTableHeader?: boolean;
  /** The title unit (item 140) lives on this fragment. */
  showTitle?: boolean;
  /** Nested repeat child: item index range rendered, plus per-item parts
   *  (relative to `itemRange[0]`; a `null` entry = whole item). */
  itemRange?: [number, number];
  itemParts?: (FragmentPartUnit[] | null)[];
  /** Nested repeat child: this fragment holds the child repeat's summary
   *  tables (its `.rm-once` tail, roadmap 377). */
  showOnce?: boolean;
  /** Oversized text child slice (item 386). */
  flow?: FlowTextSlice;
  /** Oversized table-row fragments inside a repeated child table (item 386). */
  rowParts?: FlowRowPart[];
  showTableHeader?: boolean;
}

export interface PageChunk {
  header: boolean;
  footer: boolean;
  body: BodyChunk[];
}

/** The paginator's chunk granularity for a block type: repeat/relative items
 *  dissolve into their children, tables split between rows, ribbons between
 *  strips, everything else moves whole. ONE mapping shared by the measure
 *  container (top-level blocks) AND the fragment walker (nested children), so
 *  a nested repeat is never mistaken for the table it contains. */
export function splittableKind(type: ReportBlock['type']): 'repeat' | 'table' | 'ribbon' | 'block' {
  if (type === 'callTimes' || type === 'crewTable' || type === 'precalls' || type === 'budgetTable') return 'table';
  if (type === 'repeat' || type === 'relative') return 'repeat';
  if (type === 'table' || type === 'ribbon') return type;
  return 'block';
}

export { paginateBlocks };
