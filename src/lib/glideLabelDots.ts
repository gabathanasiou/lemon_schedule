import type { DataEditorProps } from '@glideapps/glide-data-grid';
import { CONTROL_LANE, isKitPickerCell } from '@gabriel/ui-kit/glide-controls';

export type CellLabels = (row: number, key: string) => readonly { name: string; color?: string }[] | undefined;

/** Decorate only the text area. The kit still paints and owns the picker
 * lane, and Glide keeps the original cell for editing, copy and accessibility. */
export function drawLabelDots(columns: readonly { key: string }[], labels: CellLabels): DataEditorProps['drawCell'] {
  return ({ col, row, ctx, rect, cell, theme }, drawContent) => {
    const parts = labels(row, columns[col]?.key);
    if (!parts?.some(part => part.color)) return drawContent();
    const lane = isKitPickerCell(cell) ? CONTROL_LANE : 0;
    const right = rect.x + rect.width - lane;
    if (lane) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(right, rect.y, lane, rect.height);
      ctx.clip();
      drawContent();
      ctx.restore();
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, Math.max(0, rect.width - lane), rect.height);
    ctx.clip();
    ctx.font = `${theme.baseFontStyle} ${theme.fontFamily}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let x = rect.x + theme.cellHorizontalPadding;
    const y = rect.y + rect.height / 2;
    for (const [index, part] of parts.entries()) {
      if (x >= right) break;
      if (part.color) {
        ctx.beginPath();
        ctx.arc(x + 4, y, 4, 0, Math.PI * 2);
        ctx.fillStyle = part.color;
        ctx.fill();
        ctx.strokeStyle = theme.textLight;
        ctx.lineWidth = 0.75;
        ctx.stroke();
        x += 12;
      }
      const text = part.name + (index < parts.length - 1 ? ', ' : '');
      ctx.fillStyle = theme.textDark;
      ctx.fillText(text, x, y);
      x += ctx.measureText(text).width;
    }
    ctx.restore();
  };
}
