type Column = { key: string; width: number; compactWidth?: number; identity?: boolean; locked?: boolean };

/** The host subtracts the scrollbar and action lanes. Only unsaved columns
 * participate; the returned geometry is transient, never a personal preset. */
export function workspaceWidths(
  columns: readonly Column[], available: number, saved: Record<string, number>, scale: number,
): number[] {
  const widths = columns.map(c => Math.round((saved[c.key] ?? c.width) * scale));
  const flexible = columns.findIndex(c => c.identity && saved[c.key] == null);
  let remaining = Math.floor(available) - widths.reduce((sum, width) => sum + width, 0);
  if (remaining >= 0) {
    if (flexible >= 0) widths[flexible] += remaining;
    return widths;
  }

  // Spend description space first. Share any further deficit in proportion
  // to each field's remaining room, keeping the last column fully visible.
  const room = columns.map((c, i) => c.locked || saved[c.key] != null ? 0
    : Math.max(0, widths[i] - Math.round((c.compactWidth ?? c.width) * scale)));
  if (flexible >= 0) {
    const take = Math.min(room[flexible], -remaining);
    widths[flexible] -= take;
    remaining += take;
    room[flexible] = 0;
  }
  let capacity = room.reduce((sum, value) => sum + value, 0);
  for (let i = 0; i < columns.length && remaining < 0 && capacity > 0; i++) {
    const take = Math.min(room[i], Math.round(-remaining * room[i] / capacity));
    widths[i] -= take;
    remaining += take;
    capacity -= room[i];
  }
  return widths;
}
