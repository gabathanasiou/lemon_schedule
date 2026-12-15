/**
 * Element Manager quick-add focus helpers (Glide).
 *
 * All lookups go through the caller's current document (main window or a
 * pop-out window) — never the global `document` — so focus recovery works in
 * pop-outs too.
 */

/** The Element Manager Glide grid root for one category in `doc`. */
export function elementManagerGlideRoot(doc: Document, category: string): HTMLElement | null {
  const scope = `element-manager:${category}`;
  const grids = Array.from(doc.querySelectorAll<HTMLElement>('[data-presence-grid]'));
  return grids.find(el => el.getAttribute('data-presence-grid') === scope) ?? null;
}

/**
 * Focus the actual Glide canvas (not the accessibility gridcell <td> Glide
 * parks focus on when the selection moves). Retries briefly so a selection
 * render that re-focuses the a11y cell can never leave typing dead — but stops
 * the moment the user moves focus to another control outside the grid.
 */
export function focusElementManagerGlideCanvas(
  doc: Document,
  category: string,
  opts: { force?: boolean; frames?: number } = {},
): void {
  const win = doc.defaultView as (Window & typeof globalThis) | null;
  const schedule: (cb: () => void) => number = win?.requestAnimationFrame
    ? win.requestAnimationFrame.bind(win)
    : typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame
      : cb => setTimeout(cb, 16) as unknown as number;
  let frames = Math.max(1, opts.frames ?? 18);
  let force = !!opts.force;
  const tick = () => {
    const root = elementManagerGlideRoot(doc, category);
    const canvas = root?.querySelector<HTMLCanvasElement>('canvas[data-testid="data-grid-canvas"]')
      ?? root?.querySelector<HTMLCanvasElement>('canvas')
      ?? null;
    if (!root || !canvas) {
      if (--frames > 0) schedule(tick);
      return;
    }
    const active = doc.activeElement as HTMLElement | null;
    const gridOwnsFocus = !active || active === doc.body || active === canvas || root.contains(active);
    if (force || gridOwnsFocus) {
      canvas.focus({ preventScroll: true });
    } else {
      return;
    }
    force = false;
    if (--frames > 0) schedule(tick);
  };
  tick();
}
