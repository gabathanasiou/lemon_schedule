import React, { useState, useEffect, useRef } from 'react';
import { ComputedRowInput, daybreakRegionFromTarget } from '../../lib/daybreakUtils';
import { formatDuration, formatPageCount } from '../../lib/utils';
import { getRibbonCellBaseStyle, ribCellTextSize, getNoteBreakPad, getDayHeaderColors, getDayFooterColors, getSelectedStripColors, mixHexColors } from '../../lib/ribbonUtils';
import { RibbonCellText } from '../RibbonCellText';
import { CellInput } from '../CellInput';
import { RowRenderCtx } from './rowRenderTypes';
import { TEST_IDS } from '../../lib/testIds';

/** How bright the non-clicked half of a selected daybreak stays (1 = the full
 *  selection color). The SAME hue at reduced brightness — never blended with
 *  the region's own palette color, since header/footer colors differ. */
const SELECTION_DIM_FACTOR = 0.75;

export default function SortableRowDaybreak({ row, ctx }: { row: ComputedRowInput; ctx: RowRenderCtx }) {
  const {
    isSelected, isFaded, isCompact, focusedRowId, onRowNavigate, ribbon, colWidths,
    cellPaddingV, cellPaddingH, textSize, edgePadding, palette,
    inputClass, fmt, alignTextClass, nextDaybreakCallTime, onUpdateNextDaybreak, nextDateStr, nextViolationBadge,
  } = ctx;
  const dh = getDayHeaderColors(palette);
  const df = getDayFooterColors(palette);
  const sel = getSelectedStripColors(palette);
  const selected = isSelected && !isFaded;

  /* Which half of the row was clicked/right-clicked. A daybreak carries two
     days (footer above / header below), so when selected the clicked half
     keeps the full selection color and the other half dims toward its own
     palette color — otherwise you can't tell which part you hit. */
  const [clickedRegion, setClickedRegion] = useState<'header' | 'footer' | null>(null);
  const prevSelectedRef = useRef(selected);
  useEffect(() => {
    if (prevSelectedRef.current && !selected) setClickedRegion(null);
    prevSelectedRef.current = selected;
  }, [selected]);
  const handleRegionPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 2) return;
    setClickedRegion(daybreakRegionFromTarget(e.target));
  };
  const dimmedRegion = selected && !row.pinned && clickedRegion
    ? (clickedRegion === 'header' ? 'footer' : 'header')
    : null;
  const dimToward = (): React.CSSProperties => ({
    background: mixHexColors(sel.background, '#000000', SELECTION_DIM_FACTOR),
    color: sel.color,
  });
  const selStyle: React.CSSProperties = { background: sel.background, color: sel.color };
  const daybreakStyle: React.CSSProperties = selected
    ? (dimmedRegion === 'footer' ? dimToward() : selStyle)
    : { background: df.background, color: df.color };
  const headerStyle: React.CSSProperties = selected
    ? (dimmedRegion === 'header' ? dimToward() : selStyle)
    : { background: dh.background, color: dh.color };

  const sectionTotal = row.sectionTotal || 0;
  const sectionPages = row.sectionPages || 0;
  const sectionShoot = row.sectionShoot || 0;
  const sectionBreak = row.sectionBreak || 0;
  const sectionEndTime = row.sectionEndTime || '';
  const nextDaybreakNum = row.hasNextDaybreak ? parseInt((row.daybreakLabel || '').match(/\d+/)?.[0] || '0', 10) + 1 : 0;
  const nextLabel = nextDaybreakNum > 0 ? `START OF DAY ${nextDaybreakNum}` : '';
  const callTimeAriaLabel = nextDaybreakNum > 0 ? `Start of Day ${nextDaybreakNum} — Call time` : 'Day break — Call time';

  const cellBase = (cell, span = 1) => getRibbonCellBaseStyle(cell, cellPaddingV, cellPaddingH, span, ribCellTextSize(textSize, cell));
  const captionTs = (cell) => {
    const ts = ribCellTextSize(textSize, cell);
    return ts !== undefined ? { fontSize: `${ts}px` } : { fontSize: '8pt' };
  };

  if (ribbon && ribbon.length > 0 && !isCompact) {
    const cells = ribbon[0].cells;
    const cw = colWidths ?? cells.map(() => 100 / cells.length);
    const nonSpecial = cells
      .map((c, i) => ({i, w: cw[i] ?? 0, f: c.field}))
      .filter(x => x.f !== 'duration' && x.f !== 'callTime');
    const mainCellIdx = nonSpecial.length > 0
      ? nonSpecial.reduce((a, b) => a.w >= b.w ? a : b).i
      : cells.map((c, i) => ({i, w: cw[i] ?? 0})).reduce((a, b) => a.w >= b.w ? a : b, {i: 0, w: 0}).i;
    const notePadV = getNoteBreakPad(cellPaddingV ?? 6, ribbon?.length || 1);
    const daybreakPadV = Math.max(cellPaddingV ?? 6, Math.floor(notePadV / 2));
    const daybreakPadPx = `${daybreakPadV}px ${cellPaddingH ?? 6}px`;
    const lastCellIdx = cells.length - 1;
    const pageCountCell = (() => {
      for (const r of ribbon) {
        const found = r.cells.find(c => c.field === 'pageCount');
        if (found) return found;
      }
      return null;
    })();
    const pageCountColIdx = cells.findIndex((_, ci) =>
      ribbon.some(r => ci < r.cells.length && r.cells[ci].field === 'pageCount')
    );

    const durationColIdx = cells.findIndex(c => c.field === 'duration');
    const durationCell = (() => {
      for (const r of ribbon) {
        const found = r.cells.find(c => c.field === 'duration');
        if (found) return found;
      }
      return null;
    })();
    const estColIdx = mainCellIdx === cells.length - 1 && durationColIdx >= 0 ? durationColIdx : lastCellIdx;

    return (
      <div data-testid={TEST_IDS.daybreakRow} className="flex items-stretch min-w-0" onPointerDown={handleRegionPointerDown}>
        <div className="flex-1 min-w-0 flex flex-col">
            {!row.pinned && (
            <div className="flex-1 min-w-0 flex flex-col" style={{
              ...daybreakStyle,
              paddingLeft: edgePadding ?? 2,
              paddingRight: edgePadding ?? 2,
              ...(row.hasNextDaybreak ? { borderBottom: '2px solid #000' } : {}),
            }}>
              <div style={{ display: 'grid', gridTemplateColumns: cw.map(w => `${w}%`).join(' ') }}>
              {cells.map((cell, ci) => {
                if (ci === mainCellIdx) {
                  return (
                    <div key={cell.id} data-testid={TEST_IDS.sectionFooter} style={{
                      gridColumn: ci + 1, gridRow: 1,
                      ...cellBase(cell, 1),
                      padding: daybreakPadPx, overflow: 'visible',
                      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1,
                      position: 'relative',
                    }}>
                      <RibbonCellText cell={cell} textSize={textSize}>{row.daybreakLabel || 'End of Day'}</RibbonCellText>
                      {row.daybreakDate && (
                        <span style={{ fontSize: '7pt', opacity: 0.8 }}>
                          {(() => { const d = new Date(row.daybreakDate + 'T00:00:00'); return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }); })()}
                        </span>
                      )}
                    </div>
                  );
                }
                if (ci === estColIdx && sectionTotal > 0) {
                  const estCell = (estColIdx === durationColIdx && durationCell) ? durationCell : cell;
                  const estAlign = estCell.align === 'right' ? 'flex-end' : estCell.align === 'left' ? 'flex-start' : 'center';
                  return (
                    <div key={cell.id} style={{
                      gridColumn: ci + 1, gridRow: 1,
                      ...cellBase(estCell, 1),
                      padding: daybreakPadPx, overflow: 'visible',
                      whiteSpace: 'normal', wordBreak: 'break-word',
                      display: 'flex', flexDirection: 'column', alignItems: estAlign, justifyContent: 'center', gap: 1,
                    }}>
                      <span style={captionTs(cell)}>
                        EST: {formatDuration(sectionShoot)}{sectionBreak > 0 ? <span> + {formatDuration(sectionBreak)} break</span> : null}
                      </span>
                    </div>
                  );
                }
                if (ci === pageCountColIdx && sectionPages > 0) {
                  const pc = pageCountCell!;
                  return (
                    <div key={cell.id} style={{
                      gridColumn: ci + 1, gridRow: 1,
                      ...cellBase(pc, 1),
                      padding: daybreakPadPx, overflow: 'visible',
                      display: 'flex', flexDirection: 'column', alignItems: pc.align === 'right' ? 'flex-end' : pc.align === 'left' ? 'flex-start' : 'center', justifyContent: 'center', gap: 1,
                    }}>
                      <span style={{ fontSize: '7pt', opacity: 0.8 }}>Total:</span>
                      <RibbonCellText cell={pc} textSize={textSize}>{formatPageCount(sectionPages)} {pc.suffix || 'pgs'}</RibbonCellText>
                    </div>
                  );
                }
                if (cell.field === 'duration') {
                  return (
                    <div key={cell.id} style={{
                      gridColumn: ci + 1, gridRow: 1,
                      ...cellBase(cell, 1),
                      padding: daybreakPadPx, overflow: 'visible',
                    }} />
                  );
                }
                if (cell.field === 'callTime') {
                  return (
                    <div key={cell.id} style={{
                      gridColumn: ci + 1, gridRow: 1,
                      ...cellBase(cell, 1),
                      padding: daybreakPadPx, overflow: 'visible',
                    }}>
                      {sectionEndTime ? <RibbonCellText cell={cell} textSize={textSize}>{fmt(cell.prefix, sectionEndTime, cell.suffix)}</RibbonCellText> : ''}
                    </div>
                  );
                }
                return <div key={cell.id} style={{
                  gridColumn: ci + 1, gridRow: 1,
                  ...cellBase(cell, 1),
                  padding: daybreakPadPx, overflow: 'visible',
                }} />;
              })}
            </div>
          </div>
          )}

          {row.hasNextDaybreak && (
            <div style={{ ...headerStyle, paddingLeft: edgePadding ?? 2, paddingRight: edgePadding ?? 2 }}>
              <div style={{ display: 'grid', gridTemplateColumns: cw.map(w => `${w}%`).join(' ') }}>
                {cells.map((cell, ci) => {
                  if (ci === mainCellIdx) {
                    return (
                      <div key={cell.id} data-testid={TEST_IDS.nextDayHeader} style={{
                        gridColumn: ci + 1, gridRow: 1,
                        ...cellBase(cell, 1),
                        padding: daybreakPadPx, overflow: 'visible',
                        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1,
                      }}>
                        <RibbonCellText cell={cell} textSize={textSize}><strong>{nextLabel}</strong></RibbonCellText>
                        {nextDateStr && <span style={{ fontSize: '7pt', opacity: 0.8 }}>{nextDateStr}</span>}
                      </div>
                    );
                  }
                  if (cell.field === 'callTime') {
                    return (
                      <div key={cell.id} style={{
                        gridColumn: ci + 1, gridRow: 1,
                        ...cellBase(cell, 1),
                        padding: daybreakPadPx, overflow: 'visible',
                      }}>
                        <CellInput
                          value={nextDaybreakCallTime || '08:00'}
                          ariaLabel={callTimeAriaLabel}
                          onChange={val => onUpdateNextDaybreak?.(val)}
                          clearOnType
                          col="duration"
                          className={`${inputClass} ${alignTextClass(cell)}`}
                          suffix={cell.suffix}
                          noTruncate={!!cell.overflowVisible || cell.truncation === false}
                          onRowNavigate={onRowNavigate}
                        />
                      </div>
                    );
                  }
                  if (cell.field === 'duration') {
                    return (
                      <div key={cell.id} style={{
                        gridColumn: ci + 1, gridRow: 1,
                        ...cellBase(cell, 1),
                        padding: daybreakPadPx, overflow: 'visible',
                      }}>
                        <span style={{ fontSize: '7pt', opacity: 0.8 }}>CALL</span>
                      </div>
                    );
                  }
                  return (
                    <div key={cell.id} style={{
                      gridColumn: ci + 1, gridRow: 1,
                      ...cellBase(cell, 1),
                      padding: daybreakPadPx, overflow: 'visible',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}>
                      {ci === lastCellIdx && nextViolationBadge}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div data-testid={TEST_IDS.daybreakRow} className="flex items-stretch min-w-0" onPointerDown={handleRegionPointerDown}>
      <div className="flex-1 min-w-0 flex flex-col">
        {!row.pinned && (
        <table className="schedule-table flex-1 min-w-0">
          <tbody>
            <tr data-testid={TEST_IDS.sectionFooter} className="row-note" style={{ ...daybreakStyle, '--note-row-py': `${getNoteBreakPad(cellPaddingV ?? 6, ribbon?.length || 1)}px` } as any}>
              <td className="col-sc" />
              {!isCompact ? (
                <>
                  <td className="col-call">{sectionEndTime || row.computedCallTime}</td>
                  <td className="col-dur">{sectionTotal > 0 ? formatDuration(sectionTotal) : ''}</td>
                  <td className="col-ie" />
                  <td className="col-set" style={{textAlign: 'center'}}>
                    {row.daybreakLabel || 'End of Day'}
                  </td>
                  <td className="col-dn" />
                  <td className="col-cast" />
                <td className="col-pgs" style={{ textAlign: 'center', verticalAlign: 'middle' }}>
                    {sectionTotal > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
                        <span style={{ fontSize: '7pt', opacity: 0.75 }}>{formatPageCount(sectionPages)} pgs · EST: {formatDuration(sectionShoot)}{sectionBreak > 0 ? <span> + {formatDuration(sectionBreak)} break</span> : null}</span>
                      </div>
                    )}
                  </td>
                </>
              ) : (
                <td colSpan={4} className="col-set">
                  {row.daybreakLabel || 'End of Day'}
                </td>
              )}
            </tr>
          </tbody>
        </table>
        )}
        {nextDaybreakNum > 0 && (
          <table className="schedule-table flex-1 min-w-0">
            <tbody>
              <tr data-testid={TEST_IDS.nextDayHeader} className="row-note" style={{ ...headerStyle, '--note-row-py': `${getNoteBreakPad(cellPaddingV ?? 6, ribbon?.length || 1)}px` } as any}>
                <td className="col-sc" />
                <td className="col-call">
                  <CellInput
                    value={nextDaybreakCallTime || '08:00'}
                    ariaLabel={callTimeAriaLabel}
                    onChange={val => onUpdateNextDaybreak?.(val)}
                    clearOnType
                    col="duration"
                    className="bg-zinc-800 px-1.5 py-0.5 border border-transparent focus-within:border-zinc-500 text-center"
                    onRowNavigate={onRowNavigate}
                  />
                </td>
                <td className="col-dur" style={{ textAlign: 'center' }}>
                  <span style={{ fontSize: '7pt', opacity: 0.8 }}>CALL</span>
                </td>
                <td className="col-ie" />
                <td className="col-set" style={{ textAlign: 'center' }}>
                  <strong>{nextLabel}</strong>
                  {nextDateStr && <span style={{ fontSize: '7pt', opacity: 0.8, marginLeft: 6 }}>{nextDateStr}</span>}
                </td>
                <td className="col-dn" />
                <td className="col-cast" />
                <td className="col-pgs" style={{ textAlign: 'center' }}>
                  {nextViolationBadge}
                </td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
