/* eslint-disable sonarjs/no-duplicate-string */
/* eslint-disable unicorn/no-for-loop */
import { CompactSelection, GridColumnIcon, GridCellKind, isInnerOnlyCell, } from "../data-grid-types.js";
import { CellSet } from "../cell-set.js";
import { cellIsSelected, cellIsInRange, getFreezeTrailingHeight, drawLastUpdateUnderlay, } from "./data-grid-lib.js";
import { mergeAndRealizeTheme } from "../../../common/styles.js";
import { blend, parseToRgba, withAlpha } from "../color-parser.js";
import { intersectRect } from "../../../common/math.js";
import { getSkipPoint, getSpanBounds, walkColumns, walkRowsInCol } from "./data-grid-render.walk.js";
/* fork: tinted-cell selection wash — must match the kit's
   GLIDE_SELECTION_WASH_ALPHA constant (guarded by glideCellTint.test.ts). */
const GLIDE_SELECTION_WASH_ALPHA = 0.18;
/* Shapes the fork can safely hand to parseToRgba/withAlpha. Anything else
   (e.g. `var(--x)` — parseToRgba falls back to black) keeps the opaque
   accentLight instead of turning into a black wash. Matches the kit's
   glideSelectionWash forms: hex, rgb(a), hsl(a). */
const GLIDE_WASH_COLOR_SHAPE = /^(?:#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\(\s*[-+]?[\d.]+%?(?:[\s,/]+[-+]?[\d.]+%?){2,3}\s*\)|hsla?\(\s*[-+]?[\d.]+(?:deg)?(?:[\s,/]+[-+]?[\d.]+%?){2,3}\s*\))$/i;
const loadingCell = {
    kind: GridCellKind.Loading,
    allowOverlay: false,
};
// preppable items:
// - font
// - fillStyle
// Column draw loop prep cycle
// - Prep item
// - Prep sets props
// - Prep returns list of cared about props
// - Draw item
// - Loop may set some items, if present in args list, set undefined
// - Prep next item, giving previous result
// - If next item type is different, de-prep
// - Result per column
export function drawCells(ctx, effectiveColumns, allColumns, height, totalHeaderHeight, translateX, translateY, cellYOffset, rows, getRowHeight, getCellContent, getGroupDetails, getRowThemeOverride, disabledRows, isFocused, drawFocus, freezeTrailingRows, hasAppendRow, drawRegions, damage, selection, prelightCells, highlightRegions, imageLoader, spriteManager, hoverValues, hoverInfo, drawCellCallback, hyperWrapping, outerTheme, enqueue, renderStateProvider, getCellRenderer, overrideCursor, minimumCellWidth) {
    let toDraw = damage?.size ?? Number.MAX_SAFE_INTEGER;
    const frameTime = performance.now();
    let font = outerTheme.baseFontFull;
    ctx.font = font;
    const deprepArg = { ctx };
    const cellIndex = [0, 0];
    const freezeTrailingRowsHeight = freezeTrailingRows > 0 ? getFreezeTrailingHeight(rows, freezeTrailingRows, getRowHeight) : 0;
    let result;
    let handledSpans = undefined;
    const skipPoint = getSkipPoint(drawRegions);
    walkColumns(effectiveColumns, cellYOffset, translateX, translateY, totalHeaderHeight, (c, drawX, colDrawStartY, clipX, startRow) => {
        const diff = Math.max(0, clipX - drawX);
        const colDrawX = drawX + diff;
        const colDrawY = totalHeaderHeight + 1;
        const colWidth = c.width - diff;
        const colHeight = height - totalHeaderHeight - 1;
        if (drawRegions.length > 0) {
            let found = false;
            for (let i = 0; i < drawRegions.length; i++) {
                const dr = drawRegions[i];
                if (intersectRect(colDrawX, colDrawY, colWidth, colHeight, dr.x, dr.y, dr.width, dr.height)) {
                    found = true;
                    break;
                }
            }
            if (!found)
                return;
        }
        const reclip = () => {
            ctx.save();
            ctx.beginPath();
            ctx.rect(colDrawX, colDrawY, colWidth, colHeight);
            ctx.clip();
        };
        const colSelected = selection.columns.hasIndex(c.sourceIndex);
        const groupTheme = getGroupDetails(c.group ?? "").overrideTheme;
        const colTheme = c.themeOverride === undefined && groupTheme === undefined
            ? outerTheme
            : mergeAndRealizeTheme(outerTheme, groupTheme, c.themeOverride);
        const colFont = colTheme.baseFontFull;
        if (colFont !== font) {
            font = colFont;
            ctx.font = colFont;
        }
        reclip();
        let prepResult = undefined;
        walkRowsInCol(startRow, colDrawStartY, height, rows, getRowHeight, freezeTrailingRows, hasAppendRow, skipPoint, (drawY, row, rh, isSticky, isTrailingRow) => {
            if (row < 0)
                return;
            cellIndex[0] = c.sourceIndex;
            cellIndex[1] = row;
            // if (damage !== undefined && !damage.some(d => d[0] === c.sourceIndex && d[1] === row)) {
            //     return;
            // }
            // if (
            //     drawRegions.length > 0 &&
            //     !drawRegions.some(dr => intersectRect(drawX, drawY, c.width, rh, dr.x, dr.y, dr.width, dr.height))
            // ) {
            //     return;
            // }
            // These are dumb versions of the above. I cannot for the life of believe that this matters but this is
            // the tightest part of the draw loop and the allocations above actually has a very measurable impact
            // on performance. For the love of all that is unholy please keep checking this again in the future.
            // As soon as this doesn't have any impact of note go back to the saner looking code. The smoke test
            // here is to scroll to the bottom of a test case first, then scroll back up while profiling and see
            // how many major GC collections you get. These allocate a lot of objects.
            if (damage !== undefined && !damage.has(cellIndex)) {
                return;
            }
            if (drawRegions.length > 0) {
                let found = false;
                for (let i = 0; i < drawRegions.length; i++) {
                    const dr = drawRegions[i];
                    if (intersectRect(drawX, drawY, c.width, rh, dr.x, dr.y, dr.width, dr.height)) {
                        found = true;
                        break;
                    }
                }
                if (!found)
                    return;
            }
            const rowSelected = selection.rows.hasIndex(row);
            const rowDisabled = disabledRows.hasIndex(row);
            const cell = row < rows ? getCellContent(cellIndex) : loadingCell;
            let cellX = drawX;
            let cellWidth = c.width;
            let drawingSpan = false;
            let skipContents = false;
            if (cell.span !== undefined) {
                const [startCol, endCol] = cell.span;
                const spanKey = `${row},${startCol},${endCol},${c.sticky}`; //alloc
                if (handledSpans === undefined)
                    handledSpans = new Set();
                if (!handledSpans.has(spanKey)) {
                    const areas = getSpanBounds(cell.span, drawX, drawY, c.width, rh, c, allColumns);
                    const area = c.sticky ? areas[0] : areas[1];
                    if (!c.sticky && areas[0] !== undefined) {
                        skipContents = true;
                    }
                    if (area !== undefined) {
                        cellX = area.x;
                        cellWidth = area.width;
                        handledSpans.add(spanKey);
                        ctx.restore();
                        prepResult = undefined;
                        ctx.save();
                        ctx.beginPath();
                        const d = Math.max(0, clipX - area.x);
                        ctx.rect(area.x + d, drawY, area.width - d, rh);
                        if (result === undefined) {
                            result = [];
                        }
                        result.push({
                            x: area.x + d,
                            y: drawY,
                            width: area.width - d,
                            height: rh,
                        });
                        ctx.clip();
                        drawingSpan = true;
                    }
                }
                else {
                    toDraw--;
                    return;
                }
            }
            const rowTheme = getRowThemeOverride?.(row);
            const trailingTheme = isTrailingRow && c.trailingRowOptions?.themeOverride !== undefined
                ? c.trailingRowOptions?.themeOverride
                : undefined;
            const theme = cell.themeOverride === undefined && rowTheme === undefined && trailingTheme === undefined
                ? colTheme
                : mergeAndRealizeTheme(colTheme, rowTheme, trailingTheme, cell.themeOverride); //alloc
            ctx.beginPath();
            /* fork: structural/action cells never receive the data-selection
               tint (merged headings, disclosure/info/trash controls). The fork
               focus ring + fill handle are role-aware too; see data-editor.js
               and data-grid.render.rings.js. */
            const glideRole = cell.glideRole;
            /* fork: inert cells never receive hover/selection paint (RM-463). */
            const selectableInert = cell.selectable === false;
            const glideInert = glideRole === "structural" || glideRole === "action" || selectableInert;
            const isSelected = !glideInert && cellIsSelected(cellIndex, cell, selection);
            let accentCount = glideInert ? 0 : cellIsInRange(cellIndex, cell, selection, drawFocus);
            const spanIsHighlighted = !glideInert &&
                cell.span !== undefined &&
                selection.columns.some(index => cell.span !== undefined && index >= cell.span[0] && index <= cell.span[1] //alloc
                );
            if (!glideInert) {
                if (isSelected && !isFocused && drawFocus) {
                    accentCount = 0;
                }
                else if (isSelected && drawFocus) {
                    accentCount = Math.max(accentCount, 1);
                }
                if (spanIsHighlighted) {
                    accentCount++;
                }
                if (!isSelected) {
                    if (rowSelected)
                        accentCount++;
                    if (colSelected && !isTrailingRow)
                        accentCount++;
                }
            }
            const bgCell = cell.kind === GridCellKind.Protected ? theme.bgCellMedium : theme.bgCell;
            /* fork: tinted-cell selection wash — ONLY deliberate tints (a cell
               with its own background not marked as an automatic role/hover
               surface: cell/row/column/trailing themeOverride.bgCell) keep
               their hue under selection: blend the accent as a LOW-ALPHA wash
               (withAlpha(accentLight, GLIDE_SELECTION_WASH_ALPHA) per layer)
               over the cell fill instead of the opaque accentLight slab.
               `cell.glideRoleBg === true` marks role/hover surfaces painted by
               kit GlideSheet (withGlideRoleSurface) or hosts such as Lemon's
               InlineGlideTable.withBg/applyGlideHoverTint: those keep the exact
               opaque accentLight selection tint. Default-bg cells keep it too.
               A host-supplied translucent accentLight is already a wash — use
               it as-is (never double-wash); stacked accents deepen the wash.
               Unparseable accent colours keep theme.accentLight (never a black
               wash); parseable opaque colours go through withAlpha. */
            const hasOwnBg = theme.bgCell !== outerTheme.bgCell;
            const hasTintBg = hasOwnBg && cell.glideRoleBg !== true;
            let fill;
            if (isSticky || bgCell !== outerTheme.bgCell) {
                fill = blend(bgCell, fill);
            }
            if (accentCount > 0 || rowDisabled) {
                if (rowDisabled) {
                    fill = blend(theme.bgHeader, fill);
                }
                let accentFill = theme.accentLight;
                if (hasTintBg &&
                    typeof accentFill === "string" &&
                    GLIDE_WASH_COLOR_SHAPE.test(accentFill.trim())) {
                    const accentRgba = parseToRgba(accentFill);
                    if (accentRgba[3] === 1) {
                        accentFill = withAlpha(accentFill, GLIDE_SELECTION_WASH_ALPHA);
                    }
                }
                for (let i = 0; i < accentCount; i++) {
                    fill = blend(accentFill, fill);
                }
            }
            else if (prelightCells !== undefined) {
                for (const pre of prelightCells) {
                    if (pre[0] === c.sourceIndex && pre[1] === row) {
                        fill = blend(theme.bgSearchResult, fill);
                        break;
                    }
                }
            }
            if (highlightRegions !== undefined) {
                for (let i = 0; i < highlightRegions.length; i++) {
                    const region = highlightRegions[i];
                    const r = region.range;
                    if (region.style !== "solid-outline" &&
                        r.x <= c.sourceIndex &&
                        c.sourceIndex < r.x + r.width &&
                        r.y <= row &&
                        row < r.y + r.height) {
                        fill = blend(region.color, fill);
                    }
                }
            }
            const isLastColumn = c.sourceIndex === allColumns.length - 1;
            const isLastRow = row === rows - 1;
            // fork: full-lane action cells repaint their whole cell so a full-cell hover fill clears cleanly (RM-464).
            const actionFull = glideRole === "action" && cell.data?.lane === "full";
            let didDamageClip = false;
            if (damage !== undefined) {
                // we want to clip each cell individually rather than form a super clip region. The reason for
                // this is passing too many clip regions to the GPU at once can cause a performance hit. This
                // allows us to damage a large number of cells at once without issue.
                const top = actionFull ? drawY : drawY + 1;
                const bottom = isSticky
                    ? top + (actionFull ? rh : rh - 1)
                    : Math.min(top + (actionFull ? rh : rh - 1), height - freezeTrailingRowsHeight);
                const h = bottom - top;
                // however, not clipping at all is even better. We want to clip if we are the left most col
                // or overlapping the bottom clip area.
                if (h !== (actionFull ? rh : rh - 1) || cellX + (actionFull ? 0 : 1) <= clipX) {
                    didDamageClip = true;
                    ctx.save();
                    ctx.beginPath();
                    ctx.rect(actionFull ? cellX : cellX + 1, top, actionFull ? cellWidth : cellWidth - 1, h);
                    ctx.clip();
                }
                // we also need to make sure to wipe the contents. Since the fill can do that lets repurpose
                // that call to avoid an extra draw call.
                fill = fill === undefined ? theme.bgCell : blend(fill, theme.bgCell);
            }
            if (fill !== undefined) {
                ctx.fillStyle = fill;
                if (prepResult !== undefined) {
                    prepResult.fillStyle = fill;
                }
                if (damage !== undefined) {
                    // this accounts for the fill handle outline being drawn inset on these cells. We do this
                    // because technically the bottom right corner of the outline are on other cells.
                    if (actionFull) {
                        ctx.fillRect(cellX, drawY, cellWidth, rh);
                    }
                    else {
                        ctx.fillRect(cellX + 1, drawY + 1, cellWidth - (isLastColumn ? 2 : 1), rh - (isLastRow ? 2 : 1));
                    }
                }
                else {
                    ctx.fillRect(cellX, drawY, cellWidth, rh);
                }
            }
            if (cell.style === "faded") {
                ctx.globalAlpha = 0.6;
            }
            let hoverValue;
            for (let i = 0; i < hoverValues.length; i++) {
                const hv = hoverValues[i];
                if (hv.item[0] === c.sourceIndex && hv.item[1] === row) {
                    hoverValue = hv;
                    break;
                }
            }
            if (cellWidth > minimumCellWidth && !skipContents) {
                const cellFont = theme.baseFontFull;
                if (cellFont !== font) {
                    ctx.font = cellFont;
                    font = cellFont;
                }
                /* fork: hoverMode 'none' paints no decorative hover fill in
                   custom/built-in renderers; focus, clicks and touch are kept. */
                const hoverAmount = outerTheme.glideHoverMode === "none" || selectableInert ? 0 : (hoverValue?.hoverAmount ?? 0);
                // fork: action focus lights the control like hover (RM-464).
                const focusedAction = actionFull && isFocused && drawFocus
                    && selection.current?.cell?.[0] === c.sourceIndex
                    && selection.current?.cell?.[1] === row;
                // fork: round the painted action surface, preserving the full hit target.
                const clipAction = actionFull && ctx.roundRect;
                if (clipAction) {
                    const bottom = drawY + rh >= height - 1;
                    const left = bottom && cellX <= 1 ? outerTheme.glideCorners?.left : 0;
                    const right = bottom && isLastColumn ? outerTheme.glideCorners?.right : 0;
                    ctx.save();
                    ctx.beginPath();
                    ctx.roundRect(cellX, drawY, cellWidth, rh,
                        [0, 0, right ?? 0, left ?? 0]);
                    ctx.clip();
                }
                prepResult = drawCell(ctx, cell, c.sourceIndex, row, isLastColumn, isLastRow, cellX, drawY, cellWidth, rh, accentCount > 0 || focusedAction, theme, fill ?? theme.bgCell, imageLoader, spriteManager, hoverAmount, hoverInfo, hyperWrapping, frameTime, drawCellCallback, prepResult, enqueue, renderStateProvider, getCellRenderer, overrideCursor);
                if (clipAction) ctx.restore();
            }
            if (didDamageClip) {
                ctx.restore();
            }
            if (cell.style === "faded") {
                ctx.globalAlpha = 1;
            }
            toDraw--;
            if (drawingSpan) {
                ctx.restore();
                prepResult?.deprep?.(deprepArg);
                prepResult = undefined;
                reclip();
                font = colFont;
                ctx.font = colFont;
            }
            return toDraw <= 0;
        });
        ctx.restore();
        return toDraw <= 0;
    });
    return result;
}
const allocatedItem = [0, 0];
const reusableRect = { x: 0, y: 0, width: 0, height: 0 };
const drawState = [undefined, () => undefined];
let animationFrameRequested = false;
function animRequest() {
    animationFrameRequested = true;
}
export function drawCell(ctx, cell, col, row, isLastCol, isLastRow, x, y, w, h, highlighted, theme, finalCellFillColor, imageLoader, spriteManager, hoverAmount, hoverInfo, hyperWrapping, frameTime, drawCellCallback, lastPrep, enqueue, renderStateProvider, getCellRenderer, overrideCursor) {
    let hoverX;
    let hoverY;
    if (hoverInfo !== undefined && hoverInfo[0][0] === col && hoverInfo[0][1] === row) {
        hoverX = hoverInfo[1][0];
        hoverY = hoverInfo[1][1];
    }
    let result = undefined;
    allocatedItem[0] = col;
    allocatedItem[1] = row;
    reusableRect.x = x;
    reusableRect.y = y;
    reusableRect.width = w;
    reusableRect.height = h;
    drawState[0] = renderStateProvider.getValue(allocatedItem);
    drawState[1] = (val) => renderStateProvider.setValue(allocatedItem, val); //alloc
    animationFrameRequested = false;
    const args = {
        //alloc
        ctx,
        theme,
        col,
        row,
        cell,
        rect: reusableRect,
        highlighted,
        cellFillColor: finalCellFillColor,
        hoverAmount,
        frameTime,
        hoverX,
        drawState,
        hoverY,
        imageLoader,
        spriteManager,
        hyperWrapping,
        overrideCursor: hoverX !== undefined ? overrideCursor : undefined,
        requestAnimationFrame: animRequest,
    };
    const needsAnim = drawLastUpdateUnderlay(args, cell.lastUpdated, frameTime, lastPrep, isLastCol, isLastRow, cell.flashDuration);
    const r = getCellRenderer(cell);
    if (r !== undefined) {
        if (lastPrep?.renderer !== r) {
            lastPrep?.deprep?.(args);
            lastPrep = undefined;
        }
        const partialPrepResult = r.drawPrep?.(args, lastPrep);
        if (drawCellCallback !== undefined && !isInnerOnlyCell(args.cell)) {
            drawCellCallback(args, () => r.draw(args, cell));
        }
        else {
            r.draw(args, cell);
        }
        result =
            partialPrepResult === undefined
                ? undefined
                : {
                    deprep: partialPrepResult?.deprep,
                    fillStyle: partialPrepResult?.fillStyle,
                    font: partialPrepResult?.font,
                    renderer: r,
                };
    }
    if (needsAnim || animationFrameRequested)
        enqueue?.(allocatedItem);
    return result;
}
