import React, { useLayoutEffect, useRef, useState } from 'react';
import { FloatingChrome, ThemeScope } from '@gabriel/ui-kit';
import { autoUpdate } from '@floating-ui/react-dom';

const GAP = 8;
const MIN_HEIGHT = 144;      // hard minimum: never shrink a side below this
const COMFORT_HEIGHT = 240;  // an ordinary editor's comfortable floor
const CLIP_SLACK = 32;       // ignore clips this small (settings wobble)
const FLIP_MARGIN = 24;      // spare room the other side must keep when it wins

// The kit handles portal placement and horizontal clamping. Reserve the designer
// header and keep the chosen side while there's room for meaningful controls.
export function InspectorChrome({ className, target, children }: {
  className: string;
  target?: string;
  children: React.ReactNode;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<'top' | 'bottom'>('top');
  const [reference, setReference] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const marker = anchor.current!;
    const card = marker.closest('[data-block-id]');
    setReference((target && card?.querySelector<HTMLElement>(target)) || marker);
  }, [target]);

  useLayoutEffect(() => {
    const workspace = reference?.closest<HTMLElement>('[data-report-workspace]');
    const panel = body.current?.parentElement;
    if (!reference || !workspace || !panel) return;
    const win = reference.ownerDocument.defaultView!;
    let side: 'top' | 'bottom' | undefined;
    const measure = () => {
      const area = workspace.getBoundingClientRect();
      const rect = reference.getBoundingClientRect();
      const top = Math.max(area.top, win.visualViewport?.offsetTop ?? 0) + GAP;
      const bottom = Math.min(area.bottom, (win.visualViewport?.offsetTop ?? 0) + (win.visualViewport?.height ?? win.innerHeight)) - GAP;
      const above = rect.top - GAP - top;
      const below = bottom - rect.bottom - GAP;
      if (!side) {
        side = above >= below ? 'top' : 'bottom';
      } else {
        const room = side === 'top' ? above : below;
        const other = side === 'top' ? below : above;
        // No meaningful room here and the other side materially roomier.
        const cramped = room < MIN_HEIGHT && other > room + 64;
        // This side is below a comfortable editor height, clips the content
        // beyond wobble, and the other side clears the content (or an ordinary
        // editor) with room to spare. The comfort gate and slack keep a setting
        // that adds a row from moving a panel that already has room, and a
        // one-pixel resize from ping-ponging (after a flip the content fits, so
        // the reverse test fails until it is clipped again).
        const content = panel.scrollHeight;
        const roomier = room < COMFORT_HEIGHT
          && content - room > CLIP_SLACK
          && other >= Math.max(content, COMFORT_HEIGHT) + FLIP_MARGIN
          && other > room + FLIP_MARGIN;
        if (cramped || roomier) side = side === 'top' ? 'bottom' : 'top';
      }
      setPlacement(side);
      const available = side === 'top' ? above : below;
      panel.style.maxHeight = `${Math.min(Math.max(available, MIN_HEIGHT), Math.max(0, bottom - top))}px`;
      panel.style.maxWidth = `${Math.min(win.visualViewport?.width ?? win.innerWidth, area.width) - 2 * GAP}px`;
    };
    // Size once before paint. Coalesce subsequent changes outside the kit's
    // panel ResizeObserver cycle (especially during iPad rotation).
    let frame = 0;
    const stop = autoUpdate(reference, workspace, () => {
      if (!side) measure();
      else if (!frame) frame = win.requestAnimationFrame(() => { frame = 0; measure(); });
    });
    return () => { stop(); win.cancelAnimationFrame(frame); };
  }, [reference]);

  return (
    <>
      <div ref={anchor} className="ui-chrome-anchor" aria-hidden />
      {reference && (
        <FloatingChrome className={`${className} report-scroll report-scroll-dark`} reference={reference} placement={placement}>
          <div ref={body} className="contents">
            <ThemeScope mode="dark" surface="neutral" className="contents">{children}</ThemeScope>
          </div>
        </FloatingChrome>
      )}
    </>
  );
}
