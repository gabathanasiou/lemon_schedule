import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ReportBlock, ReportCollection, ReportTextStyle, ReportViewMode } from '../../types';
import { ReportCtx, ReportCollectionItem, ReportScopeFilter, filterItemsByScope, applyItemFilter, resolveCollectionItems, resolveRelativeItems, scopedDayItem, RibbonPrintOptions } from '../../lib/reportData';
import { reportFieldValueByKey, resolveReportTokens, applyItemAffixes, blockAuxFor, ReportFieldDef, FieldAux } from '../../lib/reportFields';
import CustomTable from './CustomTable';
import { CustomCellSelection } from './useCustomTableCells';
import { RichTextEditorHandle, RichTextState } from './RichTextEditor';
import TextBlockView, { isEmptyValue, visibleFor } from './TextBlockView';
import { useTableColumnReorder } from './useTableColumnReorder';
import { getReportBlockBaseStyle, blockGapMargin, CALL_SHEET_EDIT_ZONE_STYLE, TABLE_CELL_WRAP } from './reportStyle';
import { getReportBorder, REPORT_TABLE_HEADER_BG } from '../../lib/reportLook';
import { ReportRibbonView } from './ReportRibbonView';
import { ReportMapView } from './ReportMapView';
import ReportGridBlock from './ReportGridBlock';
import ReportBudgetTable from './ReportBudgetTable';
import { ImageBlockView } from './ImageBlockView';
import ReportBlockTitle from './ReportBlockTitle';
import { ReportLocationLink } from './ReportLocationLink';
import { defaultIdentityField, summaryTableIds, tableItemCollection } from '../../lib/reportBlocks';
import { CellRef } from '../../lib/reportTableMerges';
import { PageChunk, FragmentPartUnit, FlowRowPart, FlowTextSlice, splittableKind } from '../../lib/reportPagination';
import ReportFlowFragment from './ReportFlowFragment';
import { imageAlignStyle } from '../../lib/reportImageLayout';
import { hasTableFooter, resolveTableFooterCells } from './reportTableFooter';

// Pure block renderer for reports (designer canvas + print). All data comes
// from the canonical ReportCtx; items are resolved by the parent repeat.

export interface ReportRenderProps {
  block: ReportBlock;
  ctx: ReportCtx;
  fieldMap: Record<string, ReportFieldDef>;
  item?: ReportCollectionItem;
  parentCategory?: string;
  parentCollection?: ReportCollection;
  scopeFilter?: ReportScopeFilter;
  hint?: boolean;
  /** Designer canvas: the surrounding block card is sized to the image box
   *  (roadmap 368), so the image fills it and the card owns the alignment. */
  imageBoxed?: boolean;
  /** Designer display/edit mode (roadmap 203): `fields` derives the key view
   *  and keeps text blocks live; omitted by preview/print (always values). */
  mode?: ReportViewMode;
  /** Designer canvas: empty token values render as their raw {{token}} text. */
  showUnresolved?: boolean;
  aux?: FieldAux;
  onceTable?: boolean;  // summary table inside a same-collection repeat: list all items
  ancestors?: ReportCollectionItem[]; // full parent-item chain, nearest first — for scopedToParent
  onColumnSelect?: (colIndex: number) => void;            // designer only (columns-mode tables)
  onColumnContextMenu?: (e: React.MouseEvent, colIndex: number) => void;
  onMoveColumn?: (from: number, to: number) => void;
  selectedColumn?: number | null;
  /** The parent repeat/relative's post-scope resolved list + the current
   *  item's index in it — the `relative` block slices this (roadmap 27). */
  parentItems?: ReportCollectionItem[];
  itemIndex?: number;
  /** Preview surfaces: full-schedule ribbon blocks render the first strips
   *  plus an "…N more" indicator instead of the whole schedule. */
  previewLimit?: boolean;
  /** Designer canvas only: tables render the first TABLE_PREVIEW_LIMIT rows
   *  plus a "+N more" row. Preview and print always render everything. */
  editorTableLimit?: boolean;
  /** Print-time ribbon overrides keyed by block id (custom report print). */
  ribbonOverrides?: Record<string, RibbonPrintOptions>;
  /** Measured-pagination ranges: render only a slice of a splittable block. */
  itemRange?: [number, number];        // repeat: item index range
  rowRange?: [number, number];         // table: row index range (into `shown`)
  repeatTableHeader?: boolean;         // table: continuation chunk repeats the header row
  /** Titled blocks (item 140): this pagination fragment holds the title unit.
   *  Undefined outside the paginator (designer / whole blocks). */
  showBlockTitle?: boolean;
  unitRange?: [number, number];        // ribbon: strip/row unit range
  /** Measured-pagination child slices for the rendered items: per item in
   *  [itemRange[0], itemRange[1]) a parts list (which children render and how
   *  far) or null (whole item). */
  partChildren?: (FragmentPartUnit[] | null)[];
  /** Measured pagination (roadmap 377): this fragment holds the repeat's
   *  summary tables (`.rm-once`) — the chunk carrying its last content unit.
   *  Undefined outside the paginator (designer / whole blocks → always shown). */
  showOnce?: boolean;
  /** Measured oversize-flow slices (item 386): cloned sanitized DOM. */
  flow?: FlowTextSlice;
  rowParts?: FlowRowPart[];
  showTableHeader?: boolean;
  /** Designer only: patch THIS block (free-table cell edits, item 10). */
  onPatchBlock?: (patch: Partial<ReportBlock>) => void;
  /** Designer canvas only: this block is the selected one (free tables
   *  use it to show the column-resize strip like collection tables do). */
  selected?: boolean;
  /** Free table only (roadmap 189): the designer-owned cell selection + its
   *  editor handle, so the floating chrome and the docked inspector share
   *  ONE selection and formatting target. */
  cellSelection?: CustomCellSelection | null;
  onCellSelectionChange?: (sel: CustomCellSelection | null) => void;
  cellEditorRef?: React.MutableRefObject<RichTextEditorHandle | null>;
  onCellRtStateChange?: (state: RichTextState) => void;
  /** True in docked ('toolbar') editor mode: the dock owns the cell controls,
   *  so the canvas must NOT float its own cell chrome. */
  cellDocked?: boolean;
  /** Floating cell chrome: switch to the docked inspector (header button). */
  onToggleEditorMode?: () => void;
  /** Persist named text styles edited from the free-table cell chrome. */
  onCellSaveTextStyles?: (styles: ReportTextStyle[]) => void;
  /** Designer canvas inline text editing (roadmap 191): true while THIS text
   *  block is being edited in place — renders the live rich-text editor
   *  instead of resolved HTML. Fields mode sets it always (roadmap 203). */
  editing?: boolean;
  /** Values mode only: entering edit focuses the editor (caret at end). Fields
   *  mode mounts editors unfocused — the click that lands in one focuses it. */
  textAutoFocus?: boolean;
  /** Free table (roadmap 203): true while THIS table is entered in Values mode
   *  — the whole table goes live and `focusCell` gets focus. */
  tableEditing?: boolean;
  focusCell?: CellRef | null;
  /** Values-static right-click on a free-table cell: enter editing there
   *  (roadmap 219) — the host selects the block and enters at the cell. */
  onEnterTableEdit?: (cell: CellRef) => void;
  /** The canvas text editor channel — the block publishes its editor handle
   *  here so the chrome/dock Format + Style body targets it. */
  textEditorRef?: React.MutableRefObject<RichTextEditorHandle | null>;
  onTextStateChange?: (state: RichTextState) => void;
  onTextSelectionChange?: (sel: { key: string; pos: number } | null) => void;
  /** End inline editing (click-away / Escape) — the editor commits per change. */
  onTextEditEnd?: () => void;
  /** The inline editor gained/lost DOM focus (canvas drag suppression). */
  onTextFocusChange?: (focused: boolean) => void;
}

/** Table rows are ITEMS of the iterating block, not the block's own item: a
 *  category row's Element List narrows to the block's Lego scene scope (the
 *  block's outerSceneScope excludes the block item, which is not the row). */
function rowScopeAux(aux?: FieldAux): FieldAux | undefined {
  return aux ? { ...aux, outerSceneScope: aux.sceneScope } : aux;
}

/** Field value as a React node: plain text, or a clickable anchor when the
 *  field is a link field (map links, emails, phones) or its value is itself a
 *  URL. Shared by field blocks and table cells so links work everywhere.
 *  Anchors inherit the surrounding typography — cells stay readable, links
 *  only exist as behavior (the explicit Link block keeps link styling). */
function fieldValueNode(
  ctx: ReportCtx,
  fieldMap: Record<string, ReportFieldDef>,
  field: string,
  item: any,
  aux?: FieldAux,
): React.ReactNode {
  const def = fieldMap[field];
  const value = reportFieldValueByKey(ctx, fieldMap, field, item, aux);
  const anchorStyle: React.CSSProperties = { color: 'inherit', textDecoration: 'none' };
  if (!value || def.multiValue) return value;
  if (def?.link) {
    const kind = def.linkKind || 'url';
    const href = kind === 'mailto' ? `mailto:${value}` : kind === 'tel' ? `tel:${value}` : value;
    if (!/^(https?:\/\/|mailto:|tel:)/i.test(href)) return value;
    const label = kind === 'url' && def.linkLabel ? def.linkLabel(ctx, item) : value;
    return <a href={href} target="_blank" rel="noreferrer" style={anchorStyle}>{label || href}</a>;
  }
  // Plain attributes holding a URL link like rich-text links do (scheme
  // guarded — a raw value can't inject javascript: URLs).
  const trimmed = value.trim();
  if (/^(https?:\/\/|mailto:|tel:)/i.test(trimmed)) {
    return <a href={trimmed} target="_blank" rel="noreferrer" style={anchorStyle}>{value}</a>;
  }
  return value;
}

function emptyHint(text: string, style: React.CSSProperties): React.ReactNode {
  return <div style={{ ...style, color: '#8f8f8f', fontStyle: 'italic' }}>{text}</div>;
}

/** Drops trailing pageBreak children (a trailing break would print a blank page). */
function dropTrailingBreaks(list: ReportBlock[]): ReportBlock[] {
  let end = list.length;
  while (end > 0 && list[end - 1].type === 'pageBreak') end--;
  return end === list.length ? list : list.slice(0, end);
}

export const ReportBlockView: React.FC<ReportRenderProps> = React.memo(
  ({ block, ctx, fieldMap, item, parentCategory, parentCollection, scopeFilter, hint, imageBoxed, mode, showUnresolved, aux, onceTable, ancestors, onColumnSelect, onColumnContextMenu, onMoveColumn, selectedColumn, previewLimit, editorTableLimit, ribbonOverrides, itemRange, rowRange, repeatTableHeader, showBlockTitle, unitRange, parentItems, itemIndex, partChildren, showOnce, flow, rowParts, showTableHeader, onPatchBlock, selected, cellSelection, onCellSelectionChange, cellEditorRef, onCellRtStateChange, cellDocked, onToggleEditorMode, onCellSaveTextStyles, editing, textAutoFocus, textEditorRef, onTextStateChange, onTextSelectionChange, onTextEditEnd, onTextFocusChange, tableEditing, focusCell, onEnterTableEdit }) => {
    // One mode → key seam: Fields drives today's key↔value behavior; preview
    // and print omit the mode (always values).
    const showKeys = mode === 'fields';
    const baseStyle = getReportBlockBaseStyle(block, ctx.project);
    // ONE aux builder for every surface (canvas / preview / print) — roadmap 380.
    const blockAux: FieldAux = blockAuxFor(ctx, block, item, ancestors, aux);

    // The optional title node (item 140) — a real text block (one renderer,
    // one chrome). `visible` is the pagination fragment flag for splittable
    // blocks; callers place it above (heading) or below (caption).
    const renderTitle = (owner: ReportBlock, visible?: boolean) => (
      <ReportBlockTitle
        block={owner}
        ctx={ctx}
        fieldMap={fieldMap}
        item={item}
        aux={blockAux}
        hint={hint}
        mode={mode}
        onPatchBlock={onPatchBlock}
        showUnresolved={showUnresolved}
        parentCollection={parentCollection}
        parentCategory={parentCategory}
        visible={visible}
        selected={selected}
        editing={editing}
        textAutoFocus={textAutoFocus}
        textEditorRef={textEditorRef}
        onTextStateChange={onTextStateChange}
        onTextSelectionChange={onTextSelectionChange}
        onTextEditEnd={onTextEditEnd}
        onTextFocusChange={onTextFocusChange}
      />
    );

    switch (block.type) {
      case 'text': {
        if (flow) return <ReportFlowFragment nodes={flow.nodes} />;
        // ONE text renderer (roadmap 191/203/140): the live inline editor in
        // the designer, resolved HTML everywhere else.
        return (
          <TextBlockView
            block={block}
            ctx={ctx}
            fieldMap={fieldMap}
            aux={blockAux}
            item={item}
            parentCollection={parentCollection}
            parentCategory={parentCategory}
            mode={mode}
            showUnresolved={showUnresolved}
            onPatchBlock={onPatchBlock}
            editing={editing}
            textAutoFocus={textAutoFocus}
            selected={selected}
            textEditorRef={textEditorRef}
            onStateChange={onTextStateChange}
            onSelectionChange={onTextSelectionChange}
            onEditEnd={onTextEditEnd}
            onFocusChange={onTextFocusChange}
          />
        );
      }
      case 'field': {
        if (!block.field) {
          return <div style={{ ...baseStyle, color: '#a1a1aa', fontStyle: 'italic' }}>Select field…</div>;
        }
        if (showKeys) {
          return <div style={{ ...baseStyle, color: '#8f8f8f', fontStyle: 'italic' }}>{fieldMap[block.field]?.label || block.field}</div>;
        }
        const value = reportFieldValueByKey(ctx, fieldMap, block.field, item, blockAux);
        const def = fieldMap[block.field];
        const shown = def?.multiValue && (block.itemPrefix != null || block.itemSuffix != null || block.itemSeparator != null)
          ? applyItemAffixes(value, { itemPrefix: block.itemPrefix, itemSuffix: block.itemSuffix, itemSeparator: block.itemSeparator })
          : value;
        const text = `${block.prefix ?? ''}${shown}${block.suffix ?? ''}`;
        if (!visibleFor(block, text)) return null;
        const st: React.CSSProperties = { ...baseStyle };
        if ((block.emptyBehavior ?? 'show') === 'hideText' && isEmptyValue(text)) st.display = 'none';
        // Link fields render a clickable anchor (prefix/suffix stay outside).
        const node = fieldValueNode(ctx, fieldMap, block.field, item, blockAux);
        if (node !== value) {
          return <div style={st}>{block.prefix}{node}{block.suffix}</div>;
        }
        return <div style={st}>{text || '\u00A0'}</div>;
      }
      case 'repeat': {
        return <ReportRepeatView block={block} ctx={ctx} fieldMap={fieldMap} item={item} parentCategory={parentCategory} scopeFilter={scopeFilter} hint={hint} mode={mode} showUnresolved={showUnresolved} aux={blockAux} ancestors={ancestors} ribbonOverrides={ribbonOverrides} itemRange={itemRange} partChildren={partChildren} showOnce={showOnce} parentItems={parentItems} itemIndex={itemIndex} title={renderTitle(block, showBlockTitle)} />;
      }
      case 'relative': {
        return <ReportRelativeView block={block} ctx={ctx} fieldMap={fieldMap} item={item} parentCategory={parentCategory} parentCollection={parentCollection} scopeFilter={scopeFilter} hint={hint} mode={mode} showUnresolved={showUnresolved} aux={blockAux} ancestors={ancestors} ribbonOverrides={ribbonOverrides} itemRange={itemRange} partChildren={partChildren} parentItems={parentItems} itemIndex={itemIndex} />;
      }
      case 'table': {
        return <ReportTableView block={block} ctx={ctx} fieldMap={fieldMap} item={item} parentCategory={parentCategory} parentCollection={parentCollection} scopeFilter={scopeFilter} hint={hint} mode={mode} showKeys={showKeys} aux={blockAux} showUnresolved={showUnresolved} onceTable={onceTable} ancestors={ancestors} onColumnSelect={onColumnSelect} onColumnContextMenu={onColumnContextMenu} onMoveColumn={onMoveColumn} selectedColumn={selectedColumn} rowRange={rowRange} repeatTableHeader={repeatTableHeader} rowParts={rowParts} showTableHeader={showTableHeader} editorTableLimit={editorTableLimit} onPatchBlock={onPatchBlock} selected={selected} cellSelection={cellSelection} onCellSelectionChange={onCellSelectionChange} cellEditorRef={cellEditorRef} onCellRtStateChange={onCellRtStateChange} cellDocked={cellDocked} onToggleEditorMode={onToggleEditorMode} onCellSaveTextStyles={onCellSaveTextStyles} tableEditing={tableEditing} focusCell={focusCell} onEnterTableEdit={onEnterTableEdit} title={renderTitle(block, showBlockTitle)} />;
      }
      case 'columns': {
        const cols = block.cols || [];
        const total = cols.reduce((a, c) => a + c.width, 0);
        return (
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            {cols.map(col => (
              <div key={col.id} style={{ flex: `${total > 0 ? col.width / total : 1 / cols.length} 1 0%`, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                { (col.blocks || []).map((cb, cbi) => (
                  <div key={cb.id} style={{ marginTop: blockGapMargin(cb, cbi === 0) }}>
                    <ReportBlockView block={cb} ctx={ctx} fieldMap={fieldMap} item={item} parentCategory={parentCategory} parentCollection={parentCollection} scopeFilter={scopeFilter} hint={hint} mode={mode} showUnresolved={showUnresolved} aux={blockAux} onceTable={onceTable} ancestors={ancestors} ribbonOverrides={ribbonOverrides} parentItems={parentItems} itemIndex={itemIndex} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        );
      }
      case 'ribbon': {
        return <ReportRibbonView block={block} ctx={ctx} item={item} hint={hint} ancestors={ancestors} previewLimit={previewLimit} overrides={ribbonOverrides?.[block.id]} unitRange={unitRange} />;
      }
      case 'pageBreak': {
        // Print/preview: invisible marker the measured paginator reads as a
        // hard page boundary (data-rm-pagebreak). The designer canvas renders
        // its own dashed "PAGE BREAK" separator — never this.
        return <div data-rm-pagebreak style={{ height: 0 }} aria-hidden />;
      }
      case 'spacer': {
        const h = block.height ?? 16;
        const style = block.spacerStyle ?? 'none';
        if (style === 'none') {
          // Designer canvas: an empty spacer is invisible — label it so the
          // block is obvious (print/preview stay clean).
          if (hint) {
            return (
              <div style={{ height: h, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 9, color: '#a1a1aa', fontStyle: 'italic', letterSpacing: '0.08em' }}>
                SPACER
              </div>
            );
          }
          return <div style={{ height: h }} aria-hidden />;
        }
        if (style === 'black') {
          return <div style={{ height: h, background: '#000' }} aria-hidden />;
        }
        return (
          <div style={{ height: h, display: 'flex', alignItems: 'center' }}>
            <div style={{ width: '100%', borderTop: style === 'dotted' ? '2px dotted #000' : `${block.spacerThickness ?? 1}px solid #000` }} />
          </div>
        );
      }
      case 'image': {
        if (!block.imageDataUrl) {
          return hint ? emptyHint('Attach an image…', baseStyle) : null;
        }
        // Width is a percent of the content width (roadmaps 214/368), so the
        // editor and print agree. In the designer the CARD is the box; the
        // caption below follows the same box width/alignment.
        const title = renderTitle(block);
        const titleBox = imageBoxed
          ? { width: '100%' as const }
          : { width: `${Math.min(100, Math.max(5, block.imageWidth ?? 100))}%`, ...imageAlignStyle(block.imageAlign) };
        return (
          <>
            <ImageBlockView
              block={block}
              boxed={imageBoxed}
              hint={hint}
              selected={selected}
              onPatchBlock={onPatchBlock}
            />
            {title ? <div style={titleBox}>{title}</div> : null}
          </>
        );
      }
      case 'map': {
        return <ReportMapView block={block} ctx={ctx} item={item} hint={hint} caption={renderTitle(block)} />;
      }
      case 'link': {
        // Resolve tokens in the visible label as well as the URL — otherwise a
        // link block with `{{locationName}}` prints the literal token.
        const label = resolveReportTokens(ctx, fieldMap, block.text || '', item, blockAux, { showUnresolved: hint });
        const rawUrl = resolveReportTokens(ctx, fieldMap, block.url || '', item, blockAux, { showUnresolved: hint });
        // Only real web/mail links — tokens can't inject javascript: URLs.
        const safeUrl = /^(https?:\/\/|mailto:)/i.test(rawUrl) ? rawUrl : '';
        if (!label && !safeUrl) {
          return hint ? emptyHint('Link…', baseStyle) : null;
        }
        const st: React.CSSProperties = { ...baseStyle, display: 'block' };
        if (!safeUrl) {
          return <div style={{ ...st, color: '#8f8f8f', textDecoration: 'underline', textDecorationColor: '#b6b6bd' }}>{label || rawUrl || '\u00A0'}</div>;
        }
        return (
          <ReportLocationLink
            href={safeUrl}
            label={label || rawUrl}
            style={{ ...st, color: '#1d4ed8', textDecoration: 'underline', cursor: 'pointer' }}
          />
        );
      }
      case 'callTimes':
      case 'crewTable':
      case 'precalls': {
        return <ReportGridBlock block={block} ctx={ctx} fieldMap={fieldMap} dayItem={item} hint={hint} mode={mode} showKeys={showKeys} rowRange={rowRange} repeatTableHeader={repeatTableHeader} onPatchBlock={onPatchBlock} showUnresolved={showUnresolved} parentCollection={parentCollection} title={renderTitle(block, showBlockTitle)} />;
      }
      case 'budgetTable': {
        // Project-wide budget table (roadmap 334). Rows/columns/totals come
        // from ctx.budget (computeBudget) via the lib/reportBudget read model.
        return <ReportBudgetTable block={block} ctx={ctx} hint={hint} showKeys={showKeys} rowRange={rowRange} repeatTableHeader={repeatTableHeader} title={renderTitle(block, showBlockTitle)} />;
      }
      case 'callSheetEdit': {
        // The per-day editable region of a call-sheet template. A host scoped
        // to one day supplies the day's stored blocks via `aux.callSheetBlocks`
        // (item 10); otherwise the template children render. The dashed border
        // is DESIGNER-ONLY (`hint`) — print/preview must look like real paper.
        const children = aux?.callSheetBlocks ?? block.children ?? [];
        if (children.length === 0) {
          if (hint) {
            return (
              <div style={{ ...CALL_SHEET_EDIT_ZONE_STYLE, padding: 10, textAlign: 'center', fontSize: 10, color: '#8f8f8f', fontStyle: 'italic' }}>
                Call Sheet Edit Zone — per-day content lives here (edit in Production → Days)
              </div>
            );
          }
          return null;
        }
        return (
          <div style={hint ? CALL_SHEET_EDIT_ZONE_STYLE : undefined}>
            {children.map(cb => (
              <ReportBlockView
                key={cb.id}
                block={cb}
                ctx={ctx}
                fieldMap={fieldMap}
                item={item}
                parentCategory={parentCategory}
                parentCollection={parentCollection}
                scopeFilter={scopeFilter}
                hint={hint}
                mode={mode}
                showUnresolved={showUnresolved}
                aux={aux}
                onceTable={onceTable}
                ancestors={ancestors}
                ribbonOverrides={ribbonOverrides}
                parentItems={parentItems}
                itemIndex={itemIndex}
              />
            ))}
          </div>
        );
      }
      default:
        return null;
    }
  },
  (a, b) =>
    a.block === b.block &&
    a.ctx === b.ctx &&
    a.fieldMap === b.fieldMap &&
    a.item === b.item &&
    a.parentCategory === b.parentCategory &&
    a.parentCollection === b.parentCollection &&
    a.scopeFilter === b.scopeFilter &&
    a.hint === b.hint &&
    a.imageBoxed === b.imageBoxed &&
    a.mode === b.mode &&
    a.showUnresolved === b.showUnresolved &&
    a.ancestors === b.ancestors &&
    a.aux === b.aux &&
    a.onceTable === b.onceTable &&
    a.onColumnSelect === b.onColumnSelect &&
    a.onColumnContextMenu === b.onColumnContextMenu &&
    a.onMoveColumn === b.onMoveColumn &&
    a.selectedColumn === b.selectedColumn &&
    a.previewLimit === b.previewLimit &&
    a.editorTableLimit === b.editorTableLimit &&
    a.ribbonOverrides === b.ribbonOverrides &&
    a.itemRange === b.itemRange &&
    a.rowRange === b.rowRange &&
    a.repeatTableHeader === b.repeatTableHeader &&
    a.showBlockTitle === b.showBlockTitle &&
    a.unitRange === b.unitRange &&
    a.parentItems === b.parentItems &&
    a.itemIndex === b.itemIndex &&
    a.partChildren === b.partChildren &&
    a.showOnce === b.showOnce &&
    a.flow === b.flow &&
    a.rowParts === b.rowParts &&
    a.showTableHeader === b.showTableHeader &&
    a.selected === b.selected &&
    a.onPatchBlock === b.onPatchBlock &&
    a.cellSelection === b.cellSelection &&
    a.onCellSelectionChange === b.onCellSelectionChange &&
    a.cellEditorRef === b.cellEditorRef &&
    a.onCellRtStateChange === b.onCellRtStateChange &&
    a.cellDocked === b.cellDocked &&
    a.onCellSaveTextStyles === b.onCellSaveTextStyles &&
    a.editing === b.editing &&
    a.textAutoFocus === b.textAutoFocus &&
    a.tableEditing === b.tableEditing &&
    a.focusCell === b.focusCell &&
    a.onEnterTableEdit === b.onEnterTableEdit &&
    a.textEditorRef === b.textEditorRef &&
    a.onTextStateChange === b.onTextStateChange &&
    a.onTextSelectionChange === b.onTextSelectionChange &&
    a.onTextEditEnd === b.onTextEditEnd &&
    a.onTextFocusChange === b.onTextFocusChange,
);

// ---- chunked page rendering (measured pagination) -----------------------------

/** One repeat/relative item's children, with optional measured-pagination
 *  splitting: `parts` limits rendering to the listed children (with
 *  ribbon/table rows/item ranges); pageBreak children are kept — they are
 *  invisible markers the paginator reads as hard page boundaries. */
const RepeatItemChildren: React.FC<{
  children: ReportBlock[];
  item: ReportCollectionItem;
  itemIndex?: number;
  ctx: ReportCtx;
  fieldMap: Record<string, ReportFieldDef>;
  scopeFilter?: ReportScopeFilter;
  hint?: boolean;
  mode?: ReportViewMode;
  showUnresolved?: boolean;
  aux: FieldAux;
  ancestors?: ReportCollectionItem[];
  previewLimit?: boolean;
  ribbonOverrides?: Record<string, RibbonPrintOptions>;
  parentCategory?: string;
  parentCollection?: ReportCollection;
  parentItems?: ReportCollectionItem[];
  /** Measured-pagination split: only these children render (default: all). */
  parts?: FragmentPartUnit[];
}> = ({ children, item, itemIndex, ctx, fieldMap, scopeFilter, hint, mode, showUnresolved, aux, ancestors, previewLimit, ribbonOverrides, parentCategory, parentCollection, parentItems, parts }) => {
  return (
    <>
      {children.map((cb, ci) => {
        const part = parts ? parts.find(p => p.childIndex === ci) : undefined;
        if (parts && !part) return null;
        return (
          <div key={cb.id} className="rm-frag-child" data-rm-kind={splittableKind(cb.type)} data-rm-title-repeat={cb.titleRepeat ? '1' : undefined} data-rm-header-repeat={cb.repeatHeader === false ? '0' : undefined} style={{ marginTop: blockGapMargin(cb, ci === 0) }}>
            <ReportBlockView
              block={cb}
              ctx={ctx}
              fieldMap={fieldMap}
              item={item}
              parentCategory={parentCategory}
              parentCollection={parentCollection}
              scopeFilter={scopeFilter}
              hint={hint}
              mode={mode}
              showUnresolved={showUnresolved}
              aux={aux}
              ancestors={ancestors}
              parentItems={parentItems}
              itemIndex={itemIndex}
              previewLimit={previewLimit}
              ribbonOverrides={ribbonOverrides}
              unitRange={part?.ribbonRange}
              rowRange={part?.tableRowRange}
              repeatTableHeader={part?.repeatTableHeader}
              showBlockTitle={part?.showTitle}
              flow={part?.flow}
              rowParts={part?.rowParts}
              showTableHeader={part?.showTableHeader}
              itemRange={part?.itemRange}
              partChildren={part?.itemParts}
              showOnce={part?.showOnce}
            />
          </div>
        );
      })}
    </>
  );
};

/** Renders one measured page chunk: header zone, body chunks, footer zone. */
export const ReportChunkPage: React.FC<{
  chunk: PageChunk;
  ctx: ReportCtx;
  fieldMap: Record<string, ReportFieldDef>;
  scopeFilter?: ReportScopeFilter;
  hint?: boolean;
  mode?: ReportViewMode;
  pageIndex?: number;
  pageCount?: number;
  headerBlocks?: ReportBlock[];
  footerBlocks?: ReportBlock[];
  previewLimit?: boolean;
  ribbonOverrides?: Record<string, RibbonPrintOptions>;
  /** Per-day call-sheet zone content (item 10). */
  callSheetBlocks?: ReportBlock[];
}> = ({ chunk, ctx, fieldMap, scopeFilter, hint, mode, pageIndex = 0, pageCount = 1, headerBlocks, footerBlocks, previewLimit, ribbonOverrides, callSheetBlocks }) => {
  const pageAux: FieldAux = { pageIndex, pageCount, callSheetBlocks };
  // Call-sheet parity (roadmap 380): the page day resolves the header/footer
  // and the zone content exactly like the edit canvas. The ITEM only — adding
  // it to `ancestors` would scene-scope a `days` repeat and drop an EMPTY day.
  const zoneItem = callSheetBlocks ? scopedDayItem(ctx, scopeFilter) : undefined;
  const zoneProps = zoneItem ? { item: zoneItem, parentCollection: 'days' as const } : {};
  return (
    <div className="report-page-body" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      {chunk.header && headerBlocks && headerBlocks.length > 0 && (
        <div className="report-page-header">
          {headerBlocks.map((b, bi) => (
            <div key={b.id} style={{ marginTop: blockGapMargin(b, bi === 0) }}>
              <ReportBlockView block={b} ctx={ctx} fieldMap={fieldMap} scopeFilter={scopeFilter} hint={hint} mode={mode} aux={pageAux} previewLimit={previewLimit} ribbonOverrides={ribbonOverrides} {...zoneProps} />
            </div>
          ))}
        </div>
      )}
      <div className="report-page-content" style={{ flex: 1 }}>
        {chunk.body.map((ci, i) => {
          switch (ci.kind) {
            case 'block':
              return <div key={ci.block.id} style={{ marginTop: blockGapMargin(ci.block, false) }}><ReportBlockView block={ci.block} ctx={ctx} fieldMap={fieldMap} scopeFilter={scopeFilter} hint={hint} mode={mode} aux={pageAux} previewLimit={previewLimit} ribbonOverrides={ribbonOverrides} flow={ci.flow} {...zoneProps} /></div>;
            case 'repeat':
              return <div key={ci.block.id} style={{ marginTop: blockGapMargin(ci.block, false) }}><ReportBlockView block={ci.block} ctx={ctx} fieldMap={fieldMap} scopeFilter={scopeFilter} hint={hint} mode={mode} aux={pageAux} previewLimit={previewLimit} ribbonOverrides={ribbonOverrides} itemRange={[ci.itemStart, ci.itemEnd]} partChildren={ci.perItemParts} showOnce={ci.showOnce} showBlockTitle={ci.showTitle} {...zoneProps} /></div>;
            case 'table':
              return <div key={ci.block.id} style={{ marginTop: blockGapMargin(ci.block, false) }}><ReportBlockView block={ci.block} ctx={ctx} fieldMap={fieldMap} scopeFilter={scopeFilter} hint={hint} mode={mode} aux={pageAux} previewLimit={previewLimit} ribbonOverrides={ribbonOverrides} rowRange={[ci.rowStart, ci.rowEnd]} repeatTableHeader={ci.repeatHeader} rowParts={ci.rowParts} showTableHeader={ci.showTableHeader} showBlockTitle={ci.showTitle} {...zoneProps} /></div>;
            case 'ribbon':
              return <div key={ci.block.id} style={{ marginTop: blockGapMargin(ci.block, false) }}><ReportBlockView block={ci.block} ctx={ctx} fieldMap={fieldMap} scopeFilter={scopeFilter} hint={hint} mode={mode} aux={pageAux} previewLimit={previewLimit} ribbonOverrides={ribbonOverrides} unitRange={[ci.unitStart, ci.unitEnd]} {...zoneProps} /></div>;
            default:
              return null;
          }
        })}
      </div>
      {chunk.footer && footerBlocks && footerBlocks.length > 0 && (
        <div className="report-page-footer">
          {footerBlocks.map((b, bi) => (
            <div key={b.id} style={{ marginTop: blockGapMargin(b, bi === 0) }}>
              <ReportBlockView block={b} ctx={ctx} fieldMap={fieldMap} scopeFilter={scopeFilter} hint={hint} mode={mode} aux={pageAux} previewLimit={previewLimit} ribbonOverrides={ribbonOverrides} {...zoneProps} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ---- repeat (vertical stack of children) ------------------------------------

const ReportRepeatView: React.FC<Omit<ReportRenderProps, 'block'> & { block: ReportBlock; title?: React.ReactNode }> = ({ block, ctx, fieldMap, item, parentCategory, scopeFilter, hint, mode, showUnresolved, aux, ancestors, ribbonOverrides, itemRange, partChildren, showOnce, previewLimit, parentItems, itemIndex, title }) => {
  const items = resolveCollectionItems(ctx, block.collection, block.category, item, parentCategory, block, ancestors) as ReportCollectionItem[];
  const scoped = filterItemsByScope(items, block.collection, block.collection === 'elements' ? block.category : undefined, scopeFilter, block.id);
  const filtered = applyItemFilter(scoped, block.itemFilter, (it, field) => String(reportFieldValueByKey(ctx, fieldMap, field, it, rowScopeAux(aux)) ?? ''));
  if (filtered.length === 0) {
    if (hint) return <>{title}{emptyHint('Empty — no items in this collection', getReportBlockBaseStyle(block, ctx.project))}</>;
    return null;
  }
  const gap = block.gap ?? 8;
  const children = block.children || [];
  const collection = block.collection as ReportCollection | undefined;
  // A table nested in an elementsOfCategory repeat is a SUMMARY table: it
  // renders ONCE per category, listing all of the category's elements — not
  // once per element. Transparent `columns` wrappers keep the summary (the
  // whole wrapper moves once); any other same-collection nesting stays
  // per-item. ONE detection shared with the designer canvas.
  const onceIds = summaryTableIds(children, collection);
  const onceTables = children.filter(cb => onceIds.has(cb.id));
  const perItemChildren = children.filter(cb => !onceIds.has(cb.id));
  const hasContent = perItemChildren.some(cb => cb.type !== 'pageBreak');

  const renderOnceTables = () => onceTables.map((cb, cbi) => (
    <div key={cb.id} className="rm-repeat-child" style={{ marginTop: blockGapMargin(cb, cbi === 0) }}>
      <ReportBlockView
        block={cb}
        ctx={ctx}
        fieldMap={fieldMap}
        item={item}
        parentCategory={collection === 'elements' || collection === 'elementsOfCategory' ? block.category || (item as any)?.key : parentCategory}
        parentCollection={collection}
        scopeFilter={scopeFilter}
        hint={hint}
        mode={mode}
        showUnresolved={showUnresolved}
        aux={aux}
        ancestors={[item, ...(ancestors || [])]}
        onceTable
        ribbonOverrides={ribbonOverrides}
      />
    </div>
  ));

  if (!hasContent) {
    return (
      <>
        {title}
        <div className="rm-repeat-col" style={{ display: 'flex', flexDirection: 'column', gap }}>
          {renderOnceTables()}
        </div>
      </>
    );
  }

  const total = filtered.length;
  const shown = itemRange ? filtered.slice(itemRange[0], itemRange[1]) : filtered;
  // Summary tables (`.rm-once`) render after the LAST item only, on the chunk
  // that holds the repeat's last CONTENT unit — the unit their height was
  // measured into. `showOnce` is the paginator's explicit signal, so a SPLIT
  // last item keeps its summary tables on the final fragment's chunk
  // (roadmap 377). Undefined outside the paginator → the whole repeat renders.
  const renderOnce = showOnce !== undefined
    ? showOnce
    : itemRange
      ? itemRange[1] === total && (partChildren ? partChildren[partChildren.length - 1] === null : true)
      : true;

  return (
    <>
      {title}
      <div className="rm-repeat-col" style={{ display: 'flex', flexDirection: 'column', gap }}>
        {shown.map((it, localI) => {
          const i = itemRange ? itemRange[0] + localI : localI;
          const itemChildren = i === filtered.length - 1 ? dropTrailingBreaks(perItemChildren) : perItemChildren;
          const parts = partChildren ? partChildren[localI] : undefined;
          return (
            <div key={i} className="rm-item">
              <RepeatItemChildren
                children={itemChildren}
                item={it}
                itemIndex={i}
                parts={parts}
                ctx={ctx}
                fieldMap={fieldMap}
                scopeFilter={scopeFilter}
                hint={hint}
                mode={mode}
                showUnresolved={showUnresolved}
                aux={{ ...aux, index: i, counterStart: block.counterStart ?? aux?.counterStart }}
                ancestors={[it, ...(ancestors || [])]}
                parentCategory={block.collection === 'elements' ? block.category : parentCategory}
                parentCollection={block.collection}
                parentItems={filtered}
                previewLimit={previewLimit}
                ribbonOverrides={ribbonOverrides}
              />
            </div>
          );
        })}
        {renderOnce && onceTables.length > 0 && (
          <div className="rm-once">{renderOnceTables()}</div>
        )}
      </div>
    </>
  );
};

// ---- relative (next/previous-item context shifter — a mini-repeater) ----------
// Slices the PARENT repeat's post-scope resolved list: `slice(idx + offset,
// idx + offset + count)`. Children render once per sliced item with the full
// Lego context (ancestors = [item, …]). The `.rm-repeat-col`/`.rm-item`
// wrappers mirror the repeat view so the measured paginator's fragment
// splitting applies untouched.

const ReportRelativeView: React.FC<Omit<ReportRenderProps, 'block'> & { block: ReportBlock }> = ({ block, ctx, fieldMap, item, parentCategory, parentCollection, scopeFilter, hint, mode, showUnresolved, aux, ancestors, ribbonOverrides, itemRange, partChildren, previewLimit, parentItems, itemIndex }) => {
  const items = resolveRelativeItems(ctx, block, parentCollection, parentCategory, scopeFilter, parentItems, item, itemIndex, ancestors);
  if (items.length === 0) {
    if (hint) return emptyHint('Empty — no previous/next item', getReportBlockBaseStyle(block, ctx.project));
    return null;
  }
  const gap = block.gap ?? 8;
  const allChildren = block.children || [];
  if (!allChildren.some(cb => cb.type !== 'pageBreak')) return null;
  const total = items.length;
  const shown = itemRange ? items.slice(itemRange[0], itemRange[1]) : items;
  return (
    <div className="rm-repeat-col" style={{ display: 'flex', flexDirection: 'column', gap }}>
      {shown.map((it, localI) => {
        const i = itemRange ? itemRange[0] + localI : localI;
        const itemChildren = i === total - 1 ? dropTrailingBreaks(allChildren) : allChildren;
        const parts = partChildren ? partChildren[localI] : undefined;
        return (
          <div key={i} className="rm-item">
            <RepeatItemChildren
              children={itemChildren}
              item={it}
              itemIndex={i}
              parts={parts}
              ctx={ctx}
              fieldMap={fieldMap}
              scopeFilter={scopeFilter}
              hint={hint}
              mode={mode}
              showUnresolved={showUnresolved}
              aux={{ ...aux, index: i, counterStart: block.counterStart ?? aux?.counterStart }}
              ancestors={[it, ...(ancestors || []).slice(1)]}
              parentCategory={parentCategory}
              parentCollection={parentCollection}
              parentItems={items}
              previewLimit={previewLimit}
              ribbonOverrides={ribbonOverrides}
            />
          </div>
        );
      })}
    </div>
  );
};

// ---- table (contextual repeat: attributes as columns or rows) ----------------

const TABLE_LABEL_W = 120;
const TABLE_ITEM_W = 72;

/** Preview surfaces cap tables at this many item rows (+N more indicator). */
const TABLE_PREVIEW_LIMIT = 6;

const ReportTableView: React.FC<Omit<ReportRenderProps, 'block'> & { block: ReportBlock; showKeys?: boolean; title?: React.ReactNode }> = ({ block, ctx, fieldMap, item, parentCategory, parentCollection, scopeFilter, hint, mode, showKeys, showUnresolved, aux, onceTable, ancestors, onColumnSelect, onColumnContextMenu, onMoveColumn, selectedColumn, editorTableLimit, rowRange, repeatTableHeader, rowParts, showTableHeader, onPatchBlock, selected, cellSelection, onCellSelectionChange, cellEditorRef, onCellRtStateChange, cellDocked, onToggleEditorMode, onCellSaveTextStyles, tableEditing, focusCell, onEnterTableEdit, title }) => {
  const nested = !!parentCollection;
  const itemCollection = tableItemCollection(block, parentCollection);
  // Per-item only when the effective collection IS the parent item type
  // (crew parents, same-collection tables). An EXPLICIT different collection
  // under a contextual-less parent must resolve normally.
  const isPerItem = nested && itemCollection === parentCollection && !onceTable;
  // Element tables filter by element category; location tables by location
  // type (the flat DB's `block.category`). Same key, two registries.
  const categoryFilter = itemCollection === 'elements' || itemCollection === 'elementsOfScene' || itemCollection === 'locations'
    ? block.category
    : undefined;
  const items = isPerItem
    ? (item ? [item] : [])
    : (resolveCollectionItems(ctx, itemCollection, categoryFilter, item, parentCategory, block, ancestors) as ReportCollectionItem[]);
  // Per-item rows were already scoped by the parent repeat — the print
  // inclusion list must not re-filter the one-item array by position.
  const scoped = isPerItem ? items : filterItemsByScope(items, itemCollection, itemCollection === 'elements' ? block.category : undefined, scopeFilter);
  const filtered = applyItemFilter(scoped, block.itemFilter, (it, field) => String(reportFieldValueByKey(ctx, fieldMap, field, it, rowScopeAux(aux)) ?? ''));

  const baseStyle = getReportBlockBaseStyle(block, ctx.project);
  const cellPad = { padding: `${block.paddingV ?? 2}px ${block.paddingH ?? 4}px` };
  const border = getReportBorder(block.showBorders !== false);
  const attributes = block.columns || [];
  if (attributes.length === 0) return null;

  // Optional title (item 140) — wrapped around every non-empty return so it
  // never renders when the table itself renders nothing (preview/print).
  const withTitle = (node: React.ReactNode) => <>{title}{node}</>;

  if (block.custom) {
    return withTitle(
      <CustomTable
        block={block}
        ctx={ctx}
        fieldMap={fieldMap}
        item={item}
        aux={aux}
        baseStyle={baseStyle}
        cellPad={cellPad}
        border={border}
        hint={hint}
        mode={mode ?? 'values'}
        tableEditing={tableEditing}
        focusCell={focusCell}
        onEnterTableEdit={onEnterTableEdit}
        rowRange={rowRange}
        repeatTableHeader={repeatTableHeader}
        onPatchBlock={onPatchBlock}
        selected={selected}
        cellSelection={cellSelection}
        onCellSelectionChange={onCellSelectionChange}
        cellEditorRef={cellEditorRef}
        onCellRtStateChange={onCellRtStateChange}
        cellDocked={cellDocked}
        onToggleEditorMode={onToggleEditorMode}
        showUnresolved={showUnresolved}
        parentCollection={parentCollection}
        parentCategory={parentCategory}
        onCellSaveTextStyles={onCellSaveTextStyles}
      />
    );
  }

  // Per-item tables (one row per parent item, e.g. a table inside an element
  // repeater) keep the parent repeat's index so the Counter numbers the
  // repetitions — not the single row. Declared BEFORE renderTable: the empty
  // skeleton path calls renderTable early.
  const perItemIndex = isPerItem ? (aux?.index ?? 0) : undefined;
  const renderTable = (items: ReportCollectionItem[], skeleton = false, footerCells?: string[]) =>
    (block.axis ?? 'columns') === 'rows'
      ? <TableRowsMatrix block={block} ctx={ctx} fieldMap={fieldMap} items={items} itemCollection={itemCollection} baseStyle={baseStyle} cellPad={cellPad} border={border} showKeys={showKeys} aux={aux} perItemIndex={perItemIndex} rowOffset={rowRange?.[0]} skeleton={skeleton} onColumnSelect={onColumnSelect} onColumnContextMenu={onColumnContextMenu} selectedColumn={selectedColumn} />
      : <TableColumnsGrid block={block} ctx={ctx} fieldMap={fieldMap} items={items} attributes={attributes} baseStyle={baseStyle} cellPad={cellPad} border={border} showKeys={showKeys} aux={aux} perItemIndex={perItemIndex} skeleton={skeleton} footerCells={footerCells} onColumnSelect={onColumnSelect} onColumnContextMenu={onColumnContextMenu} onMoveColumn={onMoveColumn} selectedColumn={selectedColumn} rowRange={rowRange} repeatTableHeader={repeatTableHeader} rowParts={rowParts} showTableHeader={showTableHeader} />;

  // Footer (RM-361 Wave 6): evaluated once on the final pagination fragment
  // from the full filtered row set (never per-page subtotals).
  const footerFor = (): string[] | undefined =>
    hasTableFooter(block) ? resolveTableFooterCells(block, ctx, fieldMap, filtered, item) ?? undefined : undefined;

  // Designer canvas: an empty collection still shows the table skeleton
  // (header + field-key row) so the layout is visible without data.
  if (filtered.length === 0) {
    if (hint && attributes.length > 0) return withTitle(renderTable([], true));
    if (hint) return emptyHint('Empty — no items in this collection', getReportBlockBaseStyle(block, ctx.project));
    return null;
  }

  // Per-column skip: hide items whose cell is empty in a column marked
  // skipEmpty (document fields like the counter always count as filled).
  // The legacy global skipEmptyRows flag still applies when set.
  const skipCols = attributes.some(c => c.skipEmpty);
  const shown = (block.skipEmptyRows || skipCols)
    ? filtered.filter((it: any) => attributes.every(c => {
        const def = fieldMap[c.field];
        if (def?.scope === 'document') return true;
        if (!c.skipEmpty && !block.skipEmptyRows) return true;
        // Same row aux the cell will render with — a scoped list must be
        // skipped exactly when the scoped VALUE is empty (roadmap 380).
        return reportFieldValueByKey(ctx, fieldMap, c.field, it, rowScopeAux(aux)).trim() !== '';
      }))
    : filtered;
  if (shown.length === 0) {
    if (hint && attributes.length > 0) return withTitle(renderTable([], true));
    return null;
  }

  // The designer canvas caps tables at the first TABLE_PREVIEW_LIMIT rows and
  // shows a "+N more" row; preview and print always render everything. A
  // rowRange chunk shows the bar only on its last fragment (the fragment
  // containing the final row).
  const isLastFragment = !rowRange || rowRange[1] === shown.length;
  if (editorTableLimit && isLastFragment && shown.length > TABLE_PREVIEW_LIMIT) {
    const more = shown.length - TABLE_PREVIEW_LIMIT;
    return withTitle(
      <>
        {renderTable(shown.slice(0, TABLE_PREVIEW_LIMIT), false, footerFor())}
        <div className="report-table-cols" style={{ border: 'none', borderLeft: border, borderRight: border, borderBottom: border }}>
          <div style={{ padding: '4px 8px', textAlign: 'center', fontStyle: 'italic', color: '#8f8f8f', fontSize: 10, background: '#fafafa' }}>
            +{more} more
          </div>
        </div>
      </>
    );
  }

  return withTitle(renderTable(
    rowParts ? shown : rowRange ? shown.slice(rowRange[0], rowRange[1]) : shown,
    false,
    isLastFragment ? footerFor() : undefined,
  ));
};

// ---- free table (item 10) ---------------------------------------------
// The editable table lives in `CustomTable.tsx` (roadmap 188); this file just
// routes the custom branch to it with the resolved style props.

const TableColumnsGrid: React.FC<{
  block: ReportBlock;
  ctx: ReportCtx;
  fieldMap: Record<string, ReportFieldDef>;
  items: ReportCollectionItem[];
  attributes: ReportBlock['columns'];
  baseStyle: React.CSSProperties;
  cellPad: React.CSSProperties;
  border: string;
  showKeys?: boolean;
  aux?: FieldAux;
  perItemIndex?: number;
  skeleton?: boolean;
  footerCells?: string[];
  onColumnSelect?: (colIndex: number) => void;
  onColumnContextMenu?: (e: React.MouseEvent, colIndex: number) => void;
  onMoveColumn?: (from: number, to: number) => void;
  selectedColumn?: number | null;
  rowRange?: [number, number];
  repeatTableHeader?: boolean;
  rowParts?: FlowRowPart[];
  showTableHeader?: boolean;
}> = ({ block, ctx, fieldMap, items, attributes, baseStyle, cellPad, border, showKeys, aux, perItemIndex, skeleton, footerCells, onColumnSelect, onColumnContextMenu, onMoveColumn, selectedColumn, rowRange, repeatTableHeader, rowParts, showTableHeader }) => {
  const headerStyle = { ...baseStyle, ...cellPad, ...TABLE_CELL_WRAP, fontWeight: 700, background: REPORT_TABLE_HEADER_BG } as React.CSSProperties;
  const keyCell = (field: string) => (
    <span style={{ color: '#8f8f8f', fontStyle: 'italic' }}>{`{{${field}}}`}</span>
  );
  const editable = !!onColumnSelect;
  const { startDrag, colOutline } = useTableColumnReorder({
    enabled: editable,
    selected: selectedColumn,
    onSelect: onColumnSelect,
    onMove: onMoveColumn,
  });

  const cellHandlers = (ci: number) => ({
    onPointerDown: editable ? ((e: React.PointerEvent) => startDrag(e, ci)) : undefined,
    onContextMenu: onColumnContextMenu ? ((e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); onColumnContextMenu(e, ci); }) : undefined,
  });

  return (
    <div className="report-table-cols" style={{ borderTop: border, borderLeft: border }}>
      {block.showHeader && (showTableHeader !== undefined ? showTableHeader : rowRange ? rowRange[0] === 0 || repeatTableHeader : true) && (
        <div className="rm-header" style={{ display: 'flex', pageBreakInside: 'avoid', breakInside: 'avoid' }}>
          {attributes.map((c, ci) => (
            <div key={c.id} data-col-ci={c.id} data-table-col-ci={ci} {...cellHandlers(ci)} style={{ ...headerStyle, width: `${c.width}%`, textAlign: c.align || 'left', borderRight: border, borderBottom: border, cursor: editable ? 'pointer' : undefined, ...colOutline(ci) }}>
              {fieldMap[c.field]?.label || c.field || ''}
              {editable && <span style={{ float: 'right', opacity: 0.35, fontSize: 9, lineHeight: '14px' }}>⠿</span>}
            </div>
          ))}
        </div>
      )}
      {skeleton ? (
        <div className="rm-row" style={{ display: 'flex', pageBreakInside: 'avoid', breakInside: 'avoid' }}>
          {attributes.map((c, ci) => (
            <div key={c.id} data-col-ci={c.id} data-table-col-ci={ci} {...cellHandlers(ci)} style={{ ...baseStyle, ...cellPad, ...TABLE_CELL_WRAP, width: `${c.width}%`, textAlign: c.align || 'left', borderRight: border, borderBottom: border, cursor: editable ? 'pointer' : undefined, ...colOutline(ci) }}>
              {keyCell(c.field)}
            </div>
          ))}
        </div>
      ) : (rowParts ?? items.map((_, i) => ({ rowIndex: i }))).map((part, pi) => {
        const i = part.rowIndex;
        const it = items[i];
        if (!it) return null;
        const slice = 'slice' in part ? part.slice : undefined;
        return (
          <div key={slice?.key ?? i} className="rm-row" style={{ display: 'flex', pageBreakInside: 'avoid', breakInside: 'avoid' }}>
            {attributes.map((c, ci) => (
              <div key={c.id} data-col-ci={c.id} data-table-col-ci={ci} {...cellHandlers(ci)} style={{ ...baseStyle, ...cellPad, ...TABLE_CELL_WRAP, ...(c.bold ? { fontWeight: 700 } : {}), ...(c.italic ? { fontStyle: 'italic' } : {}), width: `${c.width}%`, textAlign: c.align || 'left', borderRight: border, borderBottom: border, cursor: editable ? 'pointer' : undefined, ...colOutline(ci) }}>
                {slice
                  ? <ReportFlowFragment nodes={slice.cellNodes[c.id] ?? []} />
                  : showKeys
                    ? keyCell(c.field)
                    : (fieldValueNode(ctx, fieldMap, c.field, it, { ...rowScopeAux(aux), index: perItemIndex ?? i, counterStart: block.counterStart ?? aux?.counterStart }) || '\u00A0')}
              </div>
            ))}
          </div>
        );
      })}
      {!skeleton && footerCells && footerCells.length > 0 && (
        <div className="rm-row" data-rm-table-footer="1" style={{ display: 'flex', pageBreakInside: 'avoid', breakInside: 'avoid' }}>
          {attributes.map((c, ci) => (
            <div key={c.id} style={{ ...baseStyle, ...cellPad, ...TABLE_CELL_WRAP, fontWeight: 700, background: REPORT_TABLE_HEADER_BG, width: `${c.width}%`, textAlign: c.align || 'left', borderRight: border, borderBottom: border }}>
              {footerCells[ci] || '\u00A0'}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const TableRowsMatrix: React.FC<{
  block: ReportBlock;
  ctx: ReportCtx;
  fieldMap: Record<string, ReportFieldDef>;
  items: ReportCollectionItem[];
  itemCollection: ReportCollection;
  baseStyle: React.CSSProperties;
  cellPad: React.CSSProperties;
  border: string;
  showKeys?: boolean;
  aux?: FieldAux;
  perItemIndex?: number;
  rowOffset?: number;
  skeleton?: boolean;
  onColumnSelect?: (colIndex: number) => void;
  onColumnContextMenu?: (e: React.MouseEvent, colIndex: number) => void;
  selectedColumn?: number | null;
}> = ({ block, ctx, fieldMap, items, itemCollection, baseStyle, cellPad, border, showKeys, aux, perItemIndex, rowOffset = 0, skeleton, onColumnSelect, onColumnContextMenu, selectedColumn }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [chunk, setChunk] = useState(() => Math.max(1, Math.floor((800 - TABLE_LABEL_W) / TABLE_ITEM_W)));
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setChunk(Math.max(1, Math.floor((el.clientWidth - TABLE_LABEL_W) / TABLE_ITEM_W)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const attributes = block.columns || [];
  const identityField = block.headerField || defaultIdentityField(itemCollection);
  const keySpan = (field: string) => (
    <span style={{ color: '#8f8f8f', fontStyle: 'italic' }}>{`{{${field}}}`}</span>
  );
  const groups: ReportCollectionItem[][] = [];
  for (let i = 0; i < items.length; i += chunk) groups.push(items.slice(i, i + chunk));

  const labelStyle = { ...baseStyle, ...cellPad, ...TABLE_CELL_WRAP, fontWeight: 700, background: REPORT_TABLE_HEADER_BG } as React.CSSProperties;
  // Designer-only: a `block.columns` entry is the row label here, so the same
  // selection/context-menu affordances as a columns-mode column apply — every
  // cell of the row is clickable, not just the label.
  const selectable = !!onColumnSelect;
  const cellHandlers = (ai: number) => ({
    'data-table-col-ci': ai,
    onClick: onColumnSelect ? ((e: React.MouseEvent) => { e.stopPropagation(); onColumnSelect(ai); }) : undefined,
    onContextMenu: onColumnContextMenu ? ((e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); onColumnContextMenu(e, ai); }) : undefined,
  });
  const cellOutline = (ai: number): React.CSSProperties =>
    selectedColumn === ai ? { outline: '2px solid #3b82f6', outlineOffset: -2 } : {};

  if (skeleton) {
    return (
      <div ref={ref} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="report-table-cols" style={{ borderTop: border, borderLeft: border, pageBreakInside: 'avoid', breakInside: 'avoid' }}>
          <div style={{ display: 'flex' }}>
            <div style={{ ...labelStyle, width: TABLE_LABEL_W, borderRight: border, borderBottom: border }}>
              {fieldMap[identityField]?.label || identityField || ''}
            </div>
            <div style={{ ...labelStyle, flex: '1 1 0%', textAlign: 'center', borderRight: border, borderBottom: border }}>
              {keySpan(identityField)}
            </div>
          </div>
          {attributes.map((a, ai) => (
            <div key={a.id} style={{ display: 'flex' }}>
              <div {...cellHandlers(ai)} style={{ ...labelStyle, width: TABLE_LABEL_W, textAlign: 'left', borderRight: border, borderBottom: border, cursor: selectable ? 'pointer' : undefined, ...cellOutline(ai) }}>
                {fieldMap[a.field]?.label || a.field || ''}
              </div>
              <div {...cellHandlers(ai)} style={{ ...baseStyle, ...cellPad, ...TABLE_CELL_WRAP, flex: '1 1 0%', textAlign: a.align || 'left', borderRight: border, borderBottom: border, cursor: selectable ? 'pointer' : undefined, ...cellOutline(ai) }}>
                {keySpan(a.field)}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div ref={ref} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {groups.map((g, gi) => (
        <div key={gi} className="report-table-cols rm-row" style={{ borderTop: border, borderLeft: border, pageBreakInside: 'avoid', breakInside: 'avoid' }}>
          {g.length > 1 && (
            <div style={{ display: 'flex' }}>
              <div style={{ ...labelStyle, width: TABLE_LABEL_W, borderRight: border, borderBottom: border }}>&nbsp;</div>
              {g.map((it, ii) => {
                const gIndex = perItemIndex ?? rowOffset + gi * chunk + ii;
                return (
                  <div key={ii} style={{ ...labelStyle, flex: '1 1 0%', textAlign: 'center', borderRight: border, borderBottom: border }}>
                    {showKeys
                      ? keySpan(identityField)
                      : (fieldValueNode(ctx, fieldMap, identityField, it, { ...rowScopeAux(aux), index: gIndex, counterStart: block.counterStart ?? aux?.counterStart }) || '\u00A0')}
                  </div>
                );
              })}
            </div>
          )}
          {attributes.map((a, ai) => (
            <div key={a.id} style={{ display: 'flex' }}>
              <div {...cellHandlers(ai)} style={{ ...labelStyle, width: TABLE_LABEL_W, textAlign: 'left', borderRight: border, borderBottom: border, cursor: selectable ? 'pointer' : undefined, ...cellOutline(ai) }}>
                {fieldMap[a.field]?.label || a.field || ''}
              </div>
              {g.map((it, ii) => {
                const gIndex = perItemIndex ?? rowOffset + gi * chunk + ii;
                return (
                  <div key={ii} {...cellHandlers(ai)} style={{ ...baseStyle, ...cellPad, ...TABLE_CELL_WRAP, ...(a.bold ? { fontWeight: 700 } : {}), ...(a.italic ? { fontStyle: 'italic' } : {}), flex: '1 1 0%', textAlign: a.align || 'left', borderRight: border, borderBottom: border, cursor: selectable ? 'pointer' : undefined, ...cellOutline(ai) }}>
                    {showKeys
                      ? keySpan(a.field)
                      : (fieldValueNode(ctx, fieldMap, a.field, it, { ...rowScopeAux(aux), index: gIndex, counterStart: block.counterStart ?? aux?.counterStart }) || '\u00A0')}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};
