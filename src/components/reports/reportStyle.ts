import { ReportBlock, Project } from '../../types';
import { CSSProperties } from 'react';
import { getTextStyles } from '../../lib/reportTextStyles';
import { autoTextColor, blockOutlineStyle } from '../../lib/reportLook';

// Single source for report block typography/spacing (screen + print). Like
// getRibbonCellBaseStyle for the reports designer.
//
// A block can link to a named text style (`block.textStyle`): the style sets
// the base typography and explicit block props override it (direct formatting
// on top of a style — Word/Pages semantics). The project's style registry
// falls back to defaults when the project never customized it.

export function getReportBlockBaseStyle(b: ReportBlock, project?: Project): CSSProperties {
  const style = b.textStyle && project ? getTextStyles(project).find(s => s.id === b.textStyle) : undefined;
  return {
    fontFamily: b.fontFamily || style?.fontFamily || 'Helvetica',
    fontSize: b.fontSize ?? style?.fontSize ?? 10,
    fontWeight: b.bold ?? style?.bold ?? false ? 700 : 400,
    fontStyle: b.italic ?? style?.italic ?? false ? 'italic' : 'normal',
    textAlign: b.align || 'left',
    padding: `${b.paddingV ?? 2}px ${b.paddingH ?? 4}px`,
    // Auto text color: white on dark backgrounds, black on light (roadmap 28).
    color: autoTextColor(b.background),
    ...(b.background ? { background: b.background } : {}),
    ...blockOutlineStyle(b),
  };
}

// ---- block gap (roadmap 33) ---------------------------------------------------
// Every stacked block gets a vertical margin above it in the PREVIEW and PRINT
// (the designer canvas stays flush per the item 26 veto). The single global
// default matches the repeat item gap (`gap ?? 8`); there is NO per-block
// control (user decision). pageBreak blocks never get a margin; spacer blocks
// stay exact manual spacing tools. Repeat ITEM spacing remains the flex `gap`
// on `.rm-repeat-col` — item wrappers are not blocks, so the item gap is never
// doubled; the blocks INSIDE an item get this margin instead (first child of
// the item suppressed). The paginator reads the wrapper margin into `gapBefore`
// so page budgets include the spacing.

export const DEFAULT_BLOCK_GAP = 8;

/** Table cells honor their percentage width (flex/grid children default to
 *  min-width:auto) and wrap long unbroken emails/URLs + narrow header labels. */
export const TABLE_CELL_WRAP: CSSProperties = { minWidth: 0, overflowWrap: 'break-word' };

/** Designer-only dashed chrome for the `callSheetEdit` zone (item 10). ONE
 *  recipe shared by the reports designer (`ReportBlockView`) and the Call Sheet
 *  editor (`CallSheetCanvas`) so the zone looks identical in both. */
export const CALL_SHEET_EDIT_ZONE_STYLE: CSSProperties = {
  border: '1px dashed #a1a1aa',
  borderRadius: 6,
  padding: 8,
};

/** The vertical gap (px) above a block in a stacked list. The first block in
 *  each stack stays flush (clean page top); pageBreak/spacer blocks never get
 *  one. */
export function blockGapMargin(b: ReportBlock, isFirst: boolean): number {
  if (isFirst || b.type === 'pageBreak' || b.type === 'spacer') return 0;
  return DEFAULT_BLOCK_GAP;
}
