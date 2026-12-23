/** Canvas geometry at the default spreadsheet zoom. */
export const GLIDE_ROW_HEIGHT = 28;
export const GLIDE_HEADER_HEIGHT = 30;

export function glideMetrics(scale = 1, headerHeight = GLIDE_HEADER_HEIGHT) {
  return { rowH: Math.round(GLIDE_ROW_HEIGHT * scale), headerH: Math.round(headerHeight * scale) };
}
