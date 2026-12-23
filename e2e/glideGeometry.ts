import { glideMetrics } from '../src/lib/glideMetrics';
export { glideMetrics, GLIDE_HEADER_HEIGHT, GLIDE_ROW_HEIGHT } from '../src/lib/glideMetrics';

/** Offset from the scroller top for a visible, single-line row. */
export function glideRowCenter(row: number, scale = 1) {
  const { headerH, rowH } = glideMetrics(scale);
  return headerH + (row + 0.5) * rowH;
}
