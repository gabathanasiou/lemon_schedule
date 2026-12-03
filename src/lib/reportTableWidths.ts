/**
 * Whole-pixel column widths for report TABLE rows.
 *
 * Tables store RELATIVE weights (percentages) and render every cell with
 * `box-sizing: border-box`. Turning a weight into a fractional CSS width puts
 * every border edge on a sub-pixel coordinate: Chromium snaps borders to device
 * pixels, a non-browser PDF engine anti-aliases both sides, and a 1px shared
 * border then reads as a 2px line / the row's last horizontal rule sticks out
 * past the right edge. Whole pixels put every edge on a CSS pixel so Chromium
 * print and the WASM PDF engine draw the same grid.
 *
 * Largest-remainder (Hamilton) split: floor every exact share, then hand the
 * remaining pixels to the largest fractional parts (ties go leftmost). The
 * result ALWAYS sums exactly to `totalPx`, even when the weights don't sum to
 * 100 — real designs do not: the seeded Cast List sums 105% and Element
 * Breakdown 88%, so the helper divides by the ACTUAL weight sum instead of
 * assuming a 100% row. That exact sum is what keeps the row inside its
 * `.report-table-cols` container (the container's left border is already
 * excluded from `totalPx` — callers measure the container's content box /
 * inner width).
 */
export function integerColumnWidths(weights: readonly number[], totalPx: number): number[] {
  const count = weights.length;
  if (count === 0) return [];
  const total = Number.isFinite(totalPx) ? Math.max(0, Math.floor(totalPx)) : 0;
  if (total === 0) return weights.map(() => 0);

  // Non-finite / negative weights are gone from the persisted design already;
  // treat anything unusable as zero so the remaining columns still fill the row.
  const safe = weights.map(w => (Number.isFinite(w) && w > 0 ? w : 0));
  const weightSum = safe.reduce((sum, w) => sum + w, 0);
  if (weightSum <= 0) {
    // Degenerate row: equal columns (never hand back an empty grid).
    const base = Math.floor(total / count);
    const out = new Array<number>(count).fill(base);
    out[0] += total - base * count;
    return out;
  }

  const exact = safe.map(w => (w / weightSum) * total);
  const floors = exact.map(Math.floor);
  let remainder = total - floors.reduce((sum, w) => sum + w, 0);
  const order = exact
    .map((v, i) => ({ i, frac: v - floors[i] }))
    .sort((a, b) => (b.frac - a.frac) || (a.i - b.i));
  for (let k = 0; k < order.length && remainder > 0; k++, remainder--) {
    floors[order[k].i] += 1;
  }
  return floors;
}
