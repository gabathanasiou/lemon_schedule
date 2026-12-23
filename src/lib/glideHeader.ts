import type { DrawHeaderCallback } from '@glideapps/glide-data-grid';

/** Uppercase only the canvas label. Keep the original header for accessibility and copy. */
export function drawGlideHeader(
  args: Parameters<DrawHeaderCallback>[0],
  drawContent: () => void,
  { centered = false, wrapHeaders = false, quietCell = false } = {},
) {
  const { ctx, rect, column, columnIndex, theme } = args;
  if (columnIndex < 0 || column.hasMenu || column.icon || column.indicatorIcon) return drawContent();
  const title = column.title.toUpperCase();
  const focused = args.isSelected || (args.hasSelectedCell && !quietCell);
  ctx.save();
  const inset = rect.x === 0 ? 0 : 1;
  ctx.fillStyle = focused ? theme.bgHeaderHasFocus : theme.bgHeader;
  ctx.fillRect(rect.x + inset, rect.y, rect.width - inset, rect.height);
  if (args.hoverAmount > 0 && !focused) {
    ctx.globalAlpha = args.hoverAmount;
    ctx.fillStyle = theme.bgHeaderHovered;
    ctx.fillRect(rect.x + 1, rect.y, rect.width - 2, rect.height);
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = focused ? theme.textDark : theme.textHeader;
  ctx.textAlign = centered ? 'center' : 'left';
  ctx.textBaseline = 'middle';
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.width, rect.height);
  ctx.clip();
  const x = centered ? rect.x + rect.width / 2 : rect.x + theme.cellHorizontalPadding;
  if (!wrapHeaders) {
    ctx.fillText(title, x, rect.y + rect.height / 2);
  } else {
    const lines: string[] = [];
    let line = '';
    const maxW = rect.width - 8;
    for (const word of title.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= maxW) { line = next; continue; }
      if (line) { lines.push(line); line = ''; }
      // A single word wider than the column hard-splits by characters —
      // the same last resort as the static table's CSS `break-word`.
      let chunk = '';
      for (const ch of word) {
        if (chunk && ctx.measureText(chunk + ch).width > maxW) { lines.push(chunk); chunk = ch; }
        else chunk += ch;
      }
      line = chunk;
    }
    if (line) lines.push(line);
    const lh = Math.min(14, rect.height / Math.max(1, lines.length));
    const startY = rect.y + rect.height / 2 - ((lines.length - 1) * lh) / 2;
    lines.forEach((l, i) => ctx.fillText(l, x, startY + i * lh));
  }
  ctx.restore();
}
